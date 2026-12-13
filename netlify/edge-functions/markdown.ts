// Serves a Markdown copy of a page to agents that ask for it with "Accept: text/markdown".
// Normal browser requests (Accept: text/html) pass straight through untouched.
// Markdown files live in /md and are built by tools/build_md.py.
import type { Config, Context } from "@netlify/edge-functions";

const MD_HEADERS = {
  "content-type": "text/markdown; charset=utf-8",
  "vary": "Accept",
  "cache-control": "public, max-age=0, must-revalidate",
  "x-content-type-options": "nosniff",
};

const NOT_FOUND =
  "# Page not found\n\nThis page does not exist on helponesoftware.com. Start from the site summary at https://www.helponesoftware.com/llms.txt, the sitemap at https://www.helponesoftware.com/sitemap.xml, or the home page at https://www.helponesoftware.com/.\n";

export default async (req: Request, context: Context) => {
  const accept = req.headers.get("accept") || "";
  if (!/text\/markdown/i.test(accept)) return; // browsers and analytics: unchanged

  const url = new URL(req.url);
  const path = url.pathname === "/" ? "/index" : url.pathname.replace(/\/$/, "").replace(/\.html$/, "");
  if (path.includes(".")) return; // files such as images or scripts

  const md = await fetch(new URL("/md" + path + ".md", url));
  if (md.ok) return new Response(await md.text(), { status: 200, headers: MD_HEADERS });

  // No Markdown copy: serve the normal page if it exists, otherwise a Markdown 404.
  const page = await context.next();
  if (page.status === 404) return new Response(NOT_FOUND, { status: 404, headers: MD_HEADERS });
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
