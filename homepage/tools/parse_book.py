"""Parse 'Shaarei Orah in Clear English' (pdftohtml -xml output) into reader parts.

Output: one JS file per part (window.CIE_LOAD(bookId, n, {...})) plus a toc/glossary JSON on stdout.
Every piece of text is HTML-escaped here; the only markup emitted is the fixed set of tags below.
"""
import re, sys, json, html, os, collections

SRC, OUT = sys.argv[1], sys.argv[2]
BOOK = sys.argv[3] if len(sys.argv) > 3 else "shaarei-orah"
s = open(SRC, encoding="utf-8").read()

specs = {}
for fid, sz, fam, col in re.findall(r'<fontspec id="(\d+)" size="(\d+)" family="([^"]+)" color="([^"]+)"', s):
    specs[fid] = (int(sz), fam.split("+", 1)[-1], col)

HEB = re.compile(r"[֐-׿]")

def fix_hebrew(t):
    """pdftohtml gives Hebrew in visual order: reverse each run of Hebrew-bearing words."""
    if not HEB.search(t):
        return t
    toks = re.split(r"(\s+)", t)
    out, run = [], []
    def flush():
        if not run:
            return
        # strip trailing whitespace tokens from run so they stay in place
        tail = []
        while run and run[-1].isspace():
            tail.insert(0, run.pop())
        seg = "".join(run)[::-1]
        seg = re.sub(r"\d+", lambda m: m.group(0)[::-1], seg)
        out.append(seg)
        out.extend(tail)
        run.clear()
    for tok in toks:
        if HEB.search(tok) or (run and (tok.isspace() or re.fullmatch(r"[\W\d_]+", tok or "x") and tok not in ("“", "”"))):
            run.append(tok)
        else:
            flush()
            out.append(tok)
    flush()
    return "".join(out)

def clean_frag(raw):
    b = "<b>" in raw
    i = "<i>" in raw
    t = html.unescape(re.sub(r"<[^>]+>", "", raw))
    return t, b, i

pages = re.findall(r'<page number="(\d+)"[^>]*>(.*?)</page>', s, re.S)

# ---------- collect lines ----------
lines = []  # dicts
for pno, body in pages:
    pno = int(pno)
    frags = []
    for top, left, width, height, font, raw in re.findall(
            r'<text top="(-?\d+)" left="(-?\d+)" width="(\d+)" height="(\d+)" font="(\d+)">(.*?)</text>', body, re.S):
        top, left, width = int(top), int(left), int(width)
        sz, fam, col = specs[font]
        t, b, i = clean_frag(raw)
        if not t.strip():
            continue
        if top < 75 and sz == 13 and col == "#555555":
            continue  # running head / page number
        frags.append(dict(top=top, left=left, right=left + width, sz=sz, fam=fam, col=col, b=b, i=i, t=t))
    frags.sort(key=lambda f: (f["top"], f["left"]))
    rows = []
    for f in frags:
        if rows and abs(rows[-1][0]["top"] - f["top"]) <= 3:
            rows[-1].append(f)
        else:
            rows.append([f])
    for r in rows:
        r.sort(key=lambda f: f["left"])
        main = max(r, key=lambda f: len(f["t"].strip()))
        lines.append(dict(page=pno, top=min(f["top"] for f in r), left=r[0]["left"], right=max(f["right"] for f in r),
                          frags=r, sz=main["sz"], fam=main["fam"], col=main["col"], b=main["b"], i=main["i"],
                          text="".join(f["t"] for f in r)))

# page right edges for body text
pr = collections.defaultdict(int)
for L in lines:
    if L["sz"] in (15, 16) and L["fam"] == "NR":
        pr[L["page"]] = max(pr[L["page"]], L["right"])

def kind(L):
    sz, fam, col, b, i = L["sz"], L["fam"], L["col"], L["b"], L["i"]
    t = L["text"].strip()
    if fam.startswith("FR") and sz >= 40: return "parthe"
    if fam.startswith("FR") and sz >= 17 and HEB.search(t) and not re.search(r"[A-Za-z]", t): return "heb"
    if fam == "NRD" and sz == 33: return "parttitle"
    if fam == "NRD" and sz == 16 and col == "#555555": return "kicker"
    if fam == "NRD-Semi" and sz == 32: return "h2"
    if fam == "NRD-Semi" and sz == 19: return "h3"
    if fam == "NRD-Semi" and sz == 28: return "h2"
    if sz == 15 and col == "#444444": return "partquote"
    if sz == 14 and col == "#555555" and i: return "partdesc"
    if sz == 14 and col == "#444444": return "label"
    if sz == 13 and col == "#444444" and b: return "oneline_label"
    if sz == 14 and col == "#333333" and i: return "verse"
    if sz == 12 and col == "#666666": return "chap"
    if sz == 13 and col == "#111111": return "table"
    if sz == 14 and col == "#111111": return "note"
    if sz == 15: return "panel"
    if sz == 16: return "p"
    return "other"

for L in lines:
    L["k"] = kind(L)

# ---------- render inline ----------
def inline(frags):
    out = []
    for f in frags:
        t = fix_hebrew(f["t"])
        e = html.escape(t, quote=False)
        if HEB.search(t) and not re.search(r"[A-Za-z]", t):
            e = f'<span lang="he" dir="rtl">{e}</span>'
        if f["b"]: e = f"<b>{e}</b>"
        if f["i"]: e = f"<i>{e}</i>"
        out.append(e)
    return "".join(out)

def join_lines(parts):
    """parts: list of html strings of consecutive physical lines."""
    out = ""
    for p in parts:
        p = re.sub(r"\s{2,}", " ", p)
        p = re.sub(r"\s+((</[bi]>)+)$", r"\1", p)
        p = re.sub(r"^((<[bi]>)+)\s+", r"\1", p)
        if not out:
            out = p.strip(); continue
        if re.search(r"‐(</[bi]>)*$", out):
            out = re.sub(r"‐((</[bi]>)*)$", r"\1", out) + p.lstrip()
        elif re.search(r"[-–—/](</[bi]>)*$", out) and not out.endswith(" -"):
            out = out + p.lstrip()
        else:
            out = out + " " + p.lstrip()
    out = re.sub(r"</b>(\s*)<b>", r"\1", out)
    out = re.sub(r"</i>(\s*)<i>", r"\1", out)
    return out.strip()

LIST_RE = re.compile(r"^\s*(•|\d+\.)\s*$")

# ---------- find parts ----------
PART_RE = re.compile(r"^(Part|Maamar) \d+")
part_starts = [ix for ix, L in enumerate(lines) if L["k"] == "kicker" and PART_RE.match(L["text"].strip())]
_gl = [ix for ix, L in enumerate(lines) if L["k"] == "h2" and L["text"].strip() == "Glossary"]
gloss_ix = _gl[-1] if _gl else len(lines)
print("parts", len(part_starts), "glossary line", gloss_ix, file=sys.stderr)

def build(seg):
    blocks = []      # (type, html)
    meta = dict(title="", he="", sub="", quote="", desc="")
    cur = None       # current paragraph accumulator: dict(type, parts, last)
    in_panel = False
    pending_table = None

    def close():
        nonlocal cur
        if cur:
            h = join_lines(cur["parts"])
            if h:
                blocks.append((cur["type"], h))
        cur = None

    def close_table():
        nonlocal pending_table
        if pending_table:
            blocks.append(("table", pending_table))
        pending_table = None

    prev = None
    for L in seg:
        k = L["k"]
        txt = L["text"].strip()
        if k != "table":
            close_table()
        if k == "kicker":
            close()
            if PART_RE.match(txt):
                meta["sub"] = txt.split("·", 1)[-1].strip()
            else:
                blocks.append(("kick", html.escape(txt)))
            prev = L; continue
        if k == "parttitle":
            meta["title"] = (meta["title"] + " " + txt).strip(); prev = L; continue
        if k == "parthe":
            meta["he"] = (meta["he"] + " " + fix_hebrew(txt)).strip(); prev = L; continue
        if k == "partquote":
            meta["quote"] = (meta["quote"] + " " + txt).strip(); prev = L; continue
        if k == "partdesc":
            meta["desc"] = (meta["desc"] + " " + txt).strip(); prev = L; continue
        if k in ("h2", "h3"):
            if cur and cur["type"] == k and prev is not None and prev["k"] == k and L["page"] == prev["page"] and L["top"] - prev["top"] < 45:
                cur["parts"].append(inline(L["frags"])); prev = L; continue
            close()
            if in_panel and k == "h2":
                blocks.append(("panel_end", "")); in_panel = False
            cur = dict(type=k, parts=[inline(L["frags"])]); prev = L; continue
        if k == "label":
            close()
            if txt.startswith("What it means"):
                if in_panel: blocks.append(("panel_end", ""))
                blocks.append(("panel_start", "")); in_panel = True
                blocks.append(("label", inline(L["frags"])))
            else:
                if in_panel: blocks.append(("panel_end", "")); in_panel = False
                blocks.append(("label", inline(L["frags"])))
            prev = L; continue
        if k == "oneline_label":
            close()
            if in_panel: blocks.append(("panel_end", "")); in_panel = False
            cur = dict(type="oneline", parts=[], started=True)
            prev = L; continue
        if k == "chap":
            close(); blocks.append(("chap", html.escape(txt))); prev = L; continue
        if k == "heb":
            if cur and cur["type"] == "heb" and prev is not None and prev["k"] == "heb" and L["top"] - prev["top"] < 50 and L["page"] == prev["page"]:
                cur["parts"].insert(0, inline(L["frags"])) if False else cur["parts"].append(inline(L["frags"]))
            else:
                close(); cur = dict(type="heb", parts=[inline(L["frags"])])
            prev = L; continue
        if k == "table":
            close()
            frs = L["frags"]
            cells, cellx = [], []
            for f in frs:
                if cells and f["left"] - prevright < 14:
                    cells[-1].append(f)
                else:
                    cells.append([f]); cellx.append(f["left"])
                prevright = f["right"]
            if pending_table is None:
                pending_table = dict(cols=[], rows=[], lasttop=L["top"], page=L["page"])
            t = pending_table
            gap = L["top"] - t["lasttop"] if L["page"] == t["page"] else 99
            ch = [inline(c) for c in cells]
            if not t["rows"] or gap > 24:
                if len(cellx) > len(t.get("xs", [])): t["xs"] = cellx
                xs = t["xs"]
                row = [[] for _ in xs]
                t["rows"].append(row)
            else:
                xs = t["xs"]; row = t["rows"][-1]
            for c, x in zip(ch, cellx):
                j = min(range(len(xs)), key=lambda q: abs(xs[q] - x))
                row[j].append(c)
            t["lasttop"] = L["top"]; t["page"] = L["page"]
            prev = L; continue
        # flowing text: p, panel, note, verse, other
        typ = {"p": "p", "panel": "p", "note": "note", "verse": "verse"}.get(k, "p")
        first = L["frags"][0]["t"]
        is_li = bool(LIST_RE.match(first)) or bool(re.match(r"^(•|\d+\.)\s", first.strip()))
        cont = False
        if cur and cur["type"] in ("p", "note", "verse", "li", "oli", "oneline") and prev is not None:
            same_page = L["page"] == prev["page"]
            gap = L["top"] - prev["top"]
            if same_page:
                cont = gap <= {16: 29, 15: 27, 14: 23, 13: 24}.get(L["sz"], 22) and not is_li
                if cur["type"] in ("li", "oli") and cont and L["left"] < cur["indent"] - 4:
                    cont = False
            else:
                full = prev["right"] >= pr.get(prev["page"], 0) - 30
                cont = full and not is_li and prev["k"] == k
            if cur["type"] == "oneline" and not cur["parts"]:
                cont = True
        if cont:
            cur["parts"].append(inline(L["frags"]))
        else:
            close()
            if is_li:
                marker = first.strip().split()[0]
                rest = list(L["frags"])
                # drop the marker fragment / prefix
                if LIST_RE.match(rest[0]["t"]):
                    rest = rest[1:]
                    indent = rest[0]["left"] if rest else L["left"]
                else:
                    rest = [dict(rest[0], t=re.sub(r"^\s*(•|\d+\.)\s*", "", rest[0]["t"]))] + rest[1:]
                    indent = L["left"] + 10
                cur = dict(type="oli" if marker[0].isdigit() else "li", parts=[inline(rest)], indent=indent)
            else:
                cur = dict(type=typ, parts=[inline(L["frags"])])
        prev = L
    close(); close_table()
    if in_panel: blocks.append(("panel_end", ""))
    return meta, blocks

def to_html(blocks):
    out = []
    lst = None
    for typ, h in blocks:
        if typ not in ("li", "oli") and lst:
            out.append("</ul>" if lst == "li" else "</ol>"); lst = None
        if typ in ("li", "oli"):
            if lst != typ:
                if lst: out.append("</ul>" if lst == "li" else "</ol>")
                out.append("<ul>" if typ == "li" else "<ol>"); lst = typ
            out.append(f"<li>{h}</li>")
        elif typ == "kick": out.append(f'<p class="kick2">{h}</p>')
        elif typ == "h2": out.append(f"<h2>{h}</h2>")
        elif typ == "h3": out.append(f"<h3>{h}</h3>")
        elif typ == "heb": out.append(f'<p class="key" lang="he" dir="rtl">{h}</p>')
        elif typ == "verse": out.append(f'<p class="verse">{h}</p>')
        elif typ == "label": out.append(f'<p class="lab">{h}</p>')
        elif typ == "panel_start": out.append('<div class="panel2">')
        elif typ == "panel_end": out.append("</div>")
        elif typ == "oneline": out.append(f'<p class="oneline"><b>In one line</b> {h}</p>')
        elif typ == "chap": out.append(f'<p class="chap">{h}</p>')
        elif typ == "note": out.append(f'<p class="note2">{h}</p>')
        elif typ == "table":
            rows = "".join("<tr>" + "".join("<td>" + join_lines(c) + "</td>" for c in r) + "</tr>" for r in h["rows"] if any(r))
            out.append(f'<div class="tw"><table>{rows}</table></div>')
        else: out.append(f"<p>{h}</p>")
    if lst: out.append("</ul>" if lst == "li" else "</ol>")
    return "\n".join(out)

os.makedirs(OUT, exist_ok=True)
toc = []
ONELINES = []
bounds = part_starts + [gloss_ix]
for n in range(len(part_starts)):
    seg = lines[bounds[n]:bounds[n + 1]]
    meta, blocks = build(seg)
    sections = [re.sub(r"<[^>]+>", "", h) for t, h in blocks if t == "h2"]
    body = re.sub(r"(\w)‐\s?(\w)", r"\1\2", to_html(blocks))
    for k in meta: meta[k] = re.sub(r"(\w)‐\s?(\w)", r"\1\2", meta[k])
    words = len(re.sub(r"<[^>]+>", " ", body).split())
    rec = dict(n=n + 1, title=meta["title"], he=meta["he"], sub=meta["sub"], quote=meta["quote"], desc=meta["desc"],
               pages=[seg[0]["page"], seg[-1]["page"]], words=words, sections=sections)
    toc.append(rec)
    last = ""
    for t_, h_ in blocks:
        if t_ == "h2": last = re.sub(r"<[^>]+>", "", h_)
        if t_ == "oneline":
            ONELINES.append([n + 1, last, re.sub(r"(\w)‐\s?(\w)", r"\1\2", re.sub(r"<[^>]+>", "", h_)).strip()])
    with open(os.path.join(OUT, f"p{n+1:02d}.js"), "w", encoding="utf-8") as f:
        f.write("window.CIE_LOAD(" + json.dumps(BOOK) + "," + str(n + 1) + "," + json.dumps(dict(rec, html=body), ensure_ascii=False) + ");\n")

# glossary: two-column table after the Glossary heading
gl = []
for L in lines[gloss_ix + 1:]:
    if L["k"] in ("table", "note", "p", "panel") and len(L["frags"]) >= 1:
        frs = L["frags"]
        if frs[0]["b"] and len(frs) >= 2:
            gl.append([fix_hebrew(frs[0]["t"]).strip(), "".join(fix_hebrew(f["t"]) for f in frs[1:]).strip()])
        elif gl:
            gl[-1][1] = (gl[-1][1] + " " + L["text"].strip()).strip()
gl = [g for g in gl if g[0] != "Term"]
# Rows that wrap inside a cell come out as extra rows: fold them back into the entry above.
def _join(a, b):
    a, b = a.rstrip(), b.strip()
    if not a: return b
    if not b: return a
    return a[:-1] + b if a.endswith("‐") else a + " " + b
def _tail(g):                                           # "(22) dilsata": a term word that fell after the part number
    mm = re.match(r"^(.*\(\d+\))\s+(\S+)$", g[1])
    if mm: g[0], g[1] = _join(g[0], mm.group(2)), mm.group(1)
# "Ahavah (אהו״ה)": a Hebrew word in brackets can come out as its own row before the term.
_fixed = []
for t, m in gl:
    if _fixed and t.rstrip().endswith("(") and m.lstrip().startswith(")") and re.search(r"[\u0590-\u05FF]", _fixed[-1][0]):
        he_, hm = _fixed.pop()
        t, m = t.rstrip() + he_.strip() + ")", (hm + " " + m.lstrip()[1:].strip()).strip()
    _fixed.append([t, m])
gl = _fixed
merged = []
for t, m in gl:
    if merged:
        pt, pm = merged[-1]
        if m.lstrip().startswith(")") and not pt.endswith(("/", "‐", "(")):
            merged[-1][1] = _join(pm, t + " " + m)          # a bold word inside the meaning column
            continue
        if t[:1].islower() or pt.endswith(("/", "‐", "(")) or re.fullmatch(r"\(\d+\)", m.strip()):
            merged[-1] = [_join(pt, t), _join(pm, m)]
            _tail(merged[-1])
            continue
    merged.append([t, m])
    _tail(merged[-1])
gl = [[re.sub(r"(\w)‐\s?(\w)", r"\1\2", x) for x in g] for g in merged]
json.dump(dict(toc=toc, glossary=gl), open(os.path.join(OUT, "_toc.json"), "w"), ensure_ascii=False, indent=1)
with open(os.path.join(OUT, "index.js"), "w", encoding="utf-8") as f:
    f.write("window.CIE_BOOK(" + json.dumps(BOOK) + "," + json.dumps(dict(parts=toc, glossary=gl, onelines=ONELINES), ensure_ascii=False) + ");\n")
print(json.dumps([(t["n"], t["title"], t["sub"], t["words"], len(t["sections"])) for t in toc], ensure_ascii=False), file=sys.stderr)
print("glossary", len(gl), gl[:3], file=sys.stderr)
