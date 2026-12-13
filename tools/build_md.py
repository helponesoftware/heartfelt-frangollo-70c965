#!/usr/bin/env python3
"""Build Markdown copies of HelpOne pages for agents (md/<page>.md) and llms-full.txt.

Run from the repo root after any content change:  python3 tools/build_md.py
Standard library only. Reads the published HTML, so the Markdown never drifts from the page.
Never touches self.__next_f chunks (scripts are skipped entirely).
"""
import html, os, re, sys
from html.parser import HTMLParser

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = "https://www.helponesoftware.com"
SKIP = {"script", "style", "svg", "noscript", "nav", "footer", "form", "template", "iframe", "video", "audio", "picture", "img", "select", "option", "textarea", "input"}
BLOCK = {"p", "div", "section", "article", "header", "main", "aside", "figure", "figcaption", "blockquote", "ul", "ol", "table", "tr", "details", "summary", "dl", "dt", "dd"}
VOID = {"br", "hr", "img", "input", "meta", "link", "source", "wbr", "area", "base", "col", "embed", "param", "track"}
FULL_ORDER = ["index", "pricing", "product", "faq", "insight", "memberships", "volunteer-management", "fundraising",
              "event-management", "donors-and-contacts", "finances", "board-management", "switch-to-helpone",
              "getting-started", "wild-apricot-alternative", "signupgenius-alternative", "compare", "about-us", "affiliations"]


class MD(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out, self.skip, self.lists, self.href, self.link_text = [], 0, [], None, []
        self.stack, self.row = [], None

    def nl(self, n=2):
        cur = "".join(self.out)
        stripped = cur.rstrip(" ")
        have = len(stripped) - len(stripped.rstrip("\n"))
        if stripped and have < n:
            self.out.append("\n" * (n - have))

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in VOID:
            if tag == "br" and not self.skip:
                self.out.append("  \n")
            return
        hidden = a.get("aria-hidden") == "true" or "hidden" in a or "sr-only" in (a.get("class") or "")
        self.stack.append((tag, bool(tag in SKIP or hidden)))
        if tag in SKIP or hidden:
            self.skip += 1
            return
        if self.skip:
            return
        if re.fullmatch(r"h[1-6]", tag):
            self.nl(); self.out.append("#" * int(tag[1]) + " ")
        elif tag in ("ul", "ol"):
            self.lists.append([tag, 0]); self.nl(1)
        elif tag == "li":
            self.nl(1)
            depth = max(len(self.lists) - 1, 0)
            if self.lists and self.lists[-1][0] == "ol":
                self.lists[-1][1] += 1; self.out.append("  " * depth + f"{self.lists[-1][1]}. ")
            else:
                self.out.append("  " * depth + "- ")
        elif tag == "a":
            h = a.get("href") or ""
            if h.startswith("/"):
                h = SITE + h
            self.href = h if h.startswith(("http", "mailto:")) else None
            self.link_text = []
            self.out.append("\x00LINK\x00")
        elif tag in ("strong", "b"):
            self.out.append("**")
        elif tag == "tr":
            self.row = []; self.nl(1)
        elif tag in ("td", "th"):
            self.out.append("\x00CELL\x00")
        elif tag == "summary":
            self.nl(); self.out.append("**")
        elif tag == "blockquote":
            self.nl(); self.out.append("> ")
        elif tag in BLOCK:
            self.nl()

    def handle_endtag(self, tag):
        if tag in VOID:
            return
        # pop to matching tag
        while self.stack:
            t, sk = self.stack.pop()
            if sk:
                self.skip -= 1
            if t == tag:
                break
        else:
            return
        if self.skip:
            return
        if re.fullmatch(r"h[1-6]", tag):
            self.nl()
        elif tag in ("ul", "ol"):
            if self.lists: self.lists.pop()
            self.nl()
        elif tag == "a":
            cur = "".join(self.out)
            i = cur.rfind("\x00LINK\x00")
            text = re.sub(r"\s+", " ", cur[i + 6:]).strip() if i >= 0 else ""
            base = cur[:i] if i >= 0 else cur
            if text and self.href and not self.href.startswith("https://app.helponesoftware.com"):
                base += f"[{text}]({self.href})"
            else:
                base += text
            self.out = [base + " "]; self.href = None
        elif tag in ("strong", "b", "summary"):
            cur = "".join(self.out)
            if cur.endswith("**"):
                self.out = [cur[:-2]]
            else:
                self.out.append("** ")
            if tag == "summary": self.nl()
        elif tag in ("td", "th"):
            pass
        elif tag == "tr":
            cur = "".join(self.out)
            i = cur.rfind("\n")
            line = cur[i + 1:]
            cells = [re.sub(r"\s+", " ", c).strip() for c in line.split("\x00CELL\x00")[1:]]
            self.out = [cur[:i + 1] + ("| " + " | ".join(cells) + " |" if cells else line)]
            self.nl(1)
        elif tag in BLOCK:
            self.nl()

    def handle_data(self, data):
        if self.skip:
            return
        t = re.sub(r"\s+", " ", data)
        if t.strip() or (self.out and not "".join(self.out[-1:]).endswith((" ", "\n"))):
            self.out.append(t)

    def text(self):
        s = "".join(self.out).replace("\x00LINK\x00", "").replace("\x00CELL\x00", " ")
        lines = [re.sub(r"[ \t]+", " ", l).rstrip() for l in s.split("\n")]
        lines = [re.sub(r"^ (?=[^ ])", "", l) for l in lines]
        s = "\n".join(lines)
        s = re.sub(r"\*\*\s*\*\*", "", s)
        s = re.sub(r" +([.,;:!?)])", r"\1", s)
        s = re.sub(r"^(#+ |- |\d+\. )?\s*$", "", s, flags=re.M)
        s = re.sub(r"\n{3,}", "\n\n", s)
        # drop table header separator need: add one after first row of each table block
        out, prev_table = [], False
        for l in s.split("\n"):
            is_t = l.startswith("| ")
            out.append(l)
            if is_t and not prev_table:
                out.append("|" + " --- |" * (l.count(" | ") + 1))
            prev_table = is_t
        return "\n".join(out).strip() + "\n"


def page_content(html_text):
    # Time-limited offers stay out of the agent copies (they expire and would go stale).
    html_text = re.sub(r"<!-- GIVING-TUESDAY-BANNER START.*?GIVING-TUESDAY-BANNER END -->", "", html_text, flags=re.S)
    a = html_text.find("<main")
    b = html_text.rfind("</main>")
    if a < 0 or b < 0:
        a = html_text.find("</nav>"); b = html_text.find("<footer")
        a = 0 if a < 0 else a
        b = len(html_text) if b < 0 else b
    return html_text[a:b]


def title_of(s):
    m = re.search(r"<title>(.*?)</title>", s, re.S)
    return html.unescape(m.group(1)).strip() if m else ""


def indexable_pages():
    sm = open(os.path.join(ROOT, "sitemap.xml"), encoding="utf-8").read()
    pages = []
    for loc in re.findall(r"<loc>(.*?)</loc>", sm):
        path = loc.replace(SITE, "") or "/"
        name = "index" if path == "/" else path.strip("/")
        if os.path.exists(os.path.join(ROOT, name + ".html")):
            pages.append((name, path))
    return pages


def build():
    os.makedirs(os.path.join(ROOT, "md"), exist_ok=True)
    keep, docs = set(), {}
    for name, path in indexable_pages():
        src = open(os.path.join(ROOT, name + ".html"), encoding="utf-8").read()
        p = MD(); p.feed(page_content(src)); body = p.text()
        url = SITE + ("" if path == "/" else path)
        doc = f"# {title_of(src)}\n\nSource: {url}\n\n{body}"
        docs[name] = doc
        fn = f"{name}.md"
        keep.add(fn)
        with open(os.path.join(ROOT, "md", fn), "w", encoding="utf-8") as f:
            f.write(doc)
    for fn in os.listdir(os.path.join(ROOT, "md")):
        if fn.endswith(".md") and fn not in keep:
            os.remove(os.path.join(ROOT, "md", fn))
    # llms-full.txt: summary sections from llms.txt, then the page bodies in a fixed order
    llms = open(os.path.join(ROOT, "llms.txt"), encoding="utf-8").read()
    head = llms.split("\n## Product\n")[0].rstrip() + "\n"
    parts = [head.replace("# HelpOne\n", "# HelpOne (full text)\n", 1),
             "\nThis file joins the main pages of helponesoftware.com as plain Markdown. Each page starts with its title and source URL.\n"]
    for name in FULL_ORDER:
        if name in docs:
            parts.append("\n---\n\n" + docs[name])
    full = "".join(parts)
    full = full.replace("no monthly email limit", "Unlimited emails")  # llms-full.txt only; md copies mirror the pages
    with open(os.path.join(ROOT, "llms-full.txt"), "w", encoding="utf-8") as f:
        f.write(full)
    print(f"md files: {len(keep)}; llms-full.txt: {len(full.encode('utf-8'))} bytes")


if __name__ == "__main__":
    build()
