// Serves a Markdown copy of a page to agents that ask for it with "Accept: text/markdown".
// Normal browser requests (Accept: text/html) pass straight through untouched.
// Markdown files live in /md and are built by tools/build_md.py.
// Every response this function touches carries "Vary: Accept" so caches keep the two versions apart.
// It reads the host from the request, so it behaves the same on www and on the bare domain
// whenever a request actually reaches it (Netlify's domain-level apex redirect answers first).
import type { Config, Context } from "@netlify/edge-functions";

const MD_HEADERS = {
  "content-type": "text/markdown; charset=utf-8",
  "vary": "Accept",
  "cache-control": "public, max-age=0, must-revalidate",
  "x-content-type-options": "nosniff",
};

const NOT_FOUND =
  "# Page not found (404)\n\nThe page you asked for does not exist on helponesoftware.com. It may have moved or the address may be mistyped.\n\nStart here instead:\n\n- [Site summary for agents (llms.txt)](https://www.helponesoftware.com/llms.txt)\n- [Sitemap (sitemap.xml)](https://www.helponesoftware.com/sitemap.xml)\n- [Home page](https://www.helponesoftware.com/)\n";

// Quality value for one media type in an Accept header (0 when absent).
function quality(accept: string, type: string): number {
  let best = 0;
  for (const part of accept.split(",")) {
    const [range, ...params] = part.trim().split(";").map((s) => s.trim().toLowerCase());
    if (range !== type) continue;
    const q = params.find((p) => p.startsWith("q="));
    const v = q ? parseFloat(q.slice(2)) : 1;
    if (!Number.isNaN(v) && v > best) best = v;
  }
  return best;
}

export default async (req: Request, context: Context) => {
  if (req.method !== "GET" && req.method !== "HEAD") return;
  const accept = (req.headers.get("accept") || "").toLowerCase();
  const wantsMd = quality(accept, "text/markdown");
  // Markdown only when the client asks for it and does not prefer HTML more.
  if (wantsMd <= 0 || wantsMd < quality(accept, "text/html")) return; // browsers and analytics: unchanged

  const url = new URL(req.url);
  const path = url.pathname === "/" ? "/index" : url.pathname.replace(/\/$/, "").replace(/\.html$/, "");
  if (path.includes(".")) return; // files such as images or scripts

  const md = await fetch(new URL("/md" + path + ".md", url));
  if (md.ok) return new Response(req.method === "HEAD" ? null : await md.text(), { status: 200, headers: MD_HEADERS });

  // No Markdown copy: serve the normal page if it exists, otherwise a Markdown 404 (status stays 404).
  const page = await context.next();
  if (page.status === 404) return new Response(req.method === "HEAD" ? null : NOT_FOUND, { status: 404, headers: MD_HEADERS });
  const headers = new Headers(page.headers);
  headers.set("vary", "Accept");
  return new Response(page.body, { status: page.status, headers });
};

export const config: Config = {
  path: "/*",
  excludedPath: [
    "/_next/*", "/assets/*", "/md/*", "/.netlify/*",
    "/*.txt", "/*.xml", "/*.ico", "/*.png", "/*.webp", "/*.jpg", "/*.jpeg", "/*.svg", "/*.pdf",
    "/*.js", "/*.css", "/*.json", "/*.woff2", "/*.mp4",
  ],
};
