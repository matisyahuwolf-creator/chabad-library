"""Turn an unpacked EPUB of a finished translation into reader files.

Usage: python3 epub_book.py <unpacked-epub-dir> <book-id> <out-dir>

Writes <out-dir>/p01.js, p02.js … (one per reader part, via window.CIE_LOAD) and
<out-dir>/index.js (contents, glossary, via window.CIE_BOOK), the same format parse_book.py
writes for the PDF books.

How the EPUB is read:
  - level-1 sections that are only a heading ("Volume I …", "Part One …") start a group;
  - level-2 sections holding only a short intro (class "gintro", the Siddur's Gates) start a
    sub-group, and the intro is shown at the top of the first part in it;
  - "Glossary" becomes the book's glossary; "Index" and everything after it is left out;
  - every other chapter is a part. A chapter with several h2.ap groups (the guide's
    Appendix A) is split into one part per group.
All text is re-escaped; only a fixed set of tags and classes is kept.
"""
import html, json, os, re, sys
from html.parser import HTMLParser

SRC, BOOK, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
EP = os.path.join(SRC, "EPUB")

KEEP = {"p", "em", "strong", "b", "i", "br", "blockquote", "ul", "ol", "li", "table", "thead", "tbody",
        "tr", "td", "th", "h2", "h3", "h4", "div", "span", "hr", "sup", "sub"}
VOID = {"br", "hr"}
CLASSES = {"he", "src", "qb", "q", "en", "at", "ins", "insh", "ae", "an", "ap", "apn", "rb", "rbn", "rbd", "rbt",
           "lab", "cap", "gh", "partsub"}
DROP = {"img", "script", "style", "head", "title", "meta", "link", "colgroup", "col"}


class Clean(HTMLParser):
    """Keeps only whitelisted tags, classes and lang/dir; turns links into plain text."""
    def __init__(self, hmap):
        super().__init__(convert_charrefs=True)
        self.out, self.stack, self.skip, self.hmap = [], [], 0, hmap

    def handle_starttag(self, tag, attrs):
        if tag in DROP:
            if tag not in ("meta", "link", "col", "img"):
                self.skip += 1
            return
        if self.skip:
            return
        tag = self.hmap.get(tag, tag)
        if tag not in KEEP:
            self.stack.append(None)
            return
        a = dict(attrs)
        keep = []
        cls = [c for c in (a.get("class") or "").split() if c in CLASSES]
        if cls:
            keep.append(f'class="{" ".join(cls)}"')
        if a.get("lang") == "he":
            keep.append('lang="he"')
        if a.get("dir") in ("rtl", "auto"):
            keep.append(f'dir="{a["dir"]}"')
        if tag in VOID:
            self.out.append(f"<{tag}>")
            return
        if tag == "span" and not keep:
            self.stack.append(None)
            return
        self.out.append(f"<{tag}{' ' if keep else ''}{' '.join(keep)}>")
        self.stack.append(tag)

    def handle_endtag(self, tag):
        if tag in DROP:
            if tag not in ("meta", "link", "col", "img"):
                self.skip = max(0, self.skip - 1)
            return
        if self.skip or tag in VOID or self.hmap.get(tag, tag) in VOID:
            return
        if not self.stack:
            return
        t = self.stack.pop()
        if t:
            self.out.append(f"</{t}>")

    def handle_data(self, d):
        if not self.skip:
            self.out.append(html.escape(d, quote=False))


def clean(fragment, hmap):
    c = Clean(hmap)
    c.feed(fragment)
    c.close()
    s = "".join(c.out)
    s = re.sub(r"<(p|div|span|li|em|strong|b|i)(?: [^>]*)?>\s*</\1>", "", s)
    s = re.sub(r"\n\s*\n+", "\n", s)
    return s.strip()


def text(s):
    s = re.sub(r"</?(em|i|b|strong|span|sup|sub)(\s[^>]*)?>", "", s)
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s))).strip()


def body_of(s):
    return s[s.find("<body"):]


opf = open(os.path.join(EP, "content.opf"), encoding="utf-8").read()
manifest = dict(re.findall(r'<item id="([^"]+)" href="([^"]+)"', opf))
spine = [manifest[i] for i in re.findall(r'<itemref idref="([^"]+)"', opf)]
files = [f for f in spine if re.search(r"ch\d+\.xhtml$", f)]

parts, glossary = [], []
vol, gate, gate_intro, pending_intro = "", "", "", ""
for f in files:
    s = open(os.path.join(EP, f), encoding="utf-8").read()
    b = body_of(s)
    lvl = re.search(r'<section[^>]*class="level(\d)', b)
    lvl = int(lvl.group(1)) if lvl else 1
    hm = re.search(r"<h([1-4])[^>]*>(.*?)</h\1>", b, re.S)
    title = text(hm.group(2)) if hm else ""
    words = len(text(b).split())
    if title == "Index":
        break
    if title == "Glossary":
        for he_, en_ in re.findall(r'<div class="glh"[^>]*>(.*?)</div>\s*<div class="gle">(.*?)</div>', b, re.S):
            keys = [text(k) for k in re.findall(r"<em>(.*?)</em>", en_)]
            glossary.append([", ".join(keys) if keys else text(en_), text(en_), text(he_)])
        for he_, cell in re.findall(r'<td class="gh"[^>]*>(.*?)</td>\s*<td>(.*?)</td>', b, re.S):
            m = re.match(r"\s*<b>(.*?)</b>\s*<br\s*/?>(.*)", cell, re.S)
            if m:
                glossary.append([text(m.group(1)), text(m.group(2)), text(he_)])
        continue
    if lvl == 1 and words <= 25:                       # "Volume I · …", "Part One: …"
        vol, gate, gate_intro = title, "", ""
        continue
    if lvl == 1:                                        # a stand-alone chapter ends the current group
        vol, gate = ("Appendices" if title.startswith("Appendix") else ""), ""
    if 'class="gintro"' in b:                           # a Gate: heading plus a short intro
        gate = title
        gi = re.search(r'<div class="gintro">(.*?)</div>', b, re.S)
        pending_intro = clean(gi.group(1), {}) if gi else ""
        continue

    he_ = re.search(r'<div class="he"[^>]*>(.*?)</div>', b, re.S)
    src = re.search(r'<div class="src"[^>]*>(.*?)</div>', b, re.S)
    inner = b
    if hm:
        inner = inner.replace(hm.group(0), "", 1)
    if he_:
        inner = inner.replace(he_.group(0), "", 1)
    if src:
        inner = inner.replace(src.group(0), "", 1)
    inner = re.sub(r"^<body[^>]*>", "", inner).replace("</body>", "").replace("</html>", "")
    # Section headings inside a part become h2 (the reader lists h2s as sections).
    hmap = {"h4": "h2", "h3": "h2"} if "<h4" in inner else {"h3": "h2", "h2": "h2"}
    chunks = [(title, inner)]
    aps = list(re.finditer(r'<h2 class="ap"[^>]*>(.*?)</h2>', inner, re.S))
    if len(aps) > 1:                                    # Appendix A: one part per group of sources
        lead = inner[:aps[0].start()]
        chunks = []
        for k, m in enumerate(aps):
            end = aps[k + 1].start() if k + 1 < len(aps) else len(inner)
            name = text(re.sub(r'<span class="apn">.*?</span>', "", m.group(1)))
            see = re.search(r'<span class="apn">(.*?)</span>', m.group(1))
            body = (lead if k == 0 else "") + inner[m.end():end]
            chunks.append((f"{title.split(':')[0]} · {name}", body, text(see.group(1)) if see else ""))
    for ch in chunks:
        t_, body = ch[0], ch[1]
        h = clean(body, hmap)
        intro = ""
        if pending_intro:
            intro = f'<div class="gate"><p class="gatelab">{html.escape(gate)}</p>{pending_intro}</div>\n'
            pending_intro = ""
        h = intro + h
        secs = [text(x) for x in re.findall(r"<h2[^>]*>(.*?)</h2>", h, re.S)]
        sub = " · ".join(x for x in (vol, gate) if x)
        if len(ch) > 2 and ch[2]:
            sub = (sub + " · " if sub else "") + ch[2][0].upper() + ch[2][1:]
        parts.append(dict(n=len(parts) + 1, title=t_, he=text(he_.group(1)) if he_ else "",
                          sub=sub, vol=vol, gate=gate, src=text(src.group(1)) if src else "",
                          words=len(text(h).split()), sections=secs, html=h))

os.makedirs(OUT, exist_ok=True)
toc = []
for p in parts:
    meta = {k: v for k, v in p.items() if k != "html"}
    toc.append(meta)
    with open(os.path.join(OUT, f"p{p['n']:02d}.js"), "w", encoding="utf-8") as fh:
        fh.write("window.CIE_LOAD(" + json.dumps(BOOK) + "," + str(p["n"]) + "," + json.dumps(p, ensure_ascii=False) + ");\n")
with open(os.path.join(OUT, "index.js"), "w", encoding="utf-8") as fh:
    fh.write("window.CIE_BOOK(" + json.dumps(BOOK) + "," + json.dumps(dict(parts=toc, glossary=glossary, onelines=[]), ensure_ascii=False) + ");\n")
print(BOOK, "parts", len(parts), "words", sum(p["words"] for p in parts), "glossary", len(glossary), file=sys.stderr)
