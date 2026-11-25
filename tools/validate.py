#!/usr/bin/env python3
"""
Validerer eksamensfiler (exams/<id>/exam.json) og oppdaterer exams/manifest.json.

Bruk:
    python3 tools/validate.py exams/<id>        # valider én eksamen (+ oppdater manifest)
    python3 tools/validate.py --all             # valider alle eksamener (+ oppdater manifest)
    python3 tools/validate.py --no-manifest exams/<id>   # bare valider (trygt ved parallelle konverteringer)

Ved oppdatering skrives også exams/manifest.js og exams/<id>/exam.js, slik at skallet
fungerer når det åpnes direkte som fil (file://) uten server.

Avslutter med kode 1 hvis det finnes feil. Advarsler stopper ikke.
Kun standardbiblioteket brukes.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXAMS = ROOT / "exams"
ID_RE = re.compile(r"^[A-Za-z0-9_.-]+$")
FIELD_RE = re.compile(r"\[\[\s*([A-Za-z0-9_.-]+)\s*\]\]")
SRC_RE = re.compile(r"""\s(?:src|href)\s*=\s*["']([^"']+)["']""", re.I)

BLOCK_TYPES = {"html", "image", "choice", "essay", "matrix", "code"}
FIELD_TYPES = {"text", "number", "dropdown"}
TYPE_LABEL = {
    "choice": "Flervalg", "choiceMultiple": "Flervalg (flere svar)", "text": "Tekstfelt",
    "number": "Numerisk", "dropdown": "Nedtrekk", "essay": "Langsvar", "matrix": "Matrise",
}


class Report:
    def __init__(self, name: str):
        self.name = name
        self.errors: list[str] = []
        self.warnings: list[str] = []

    def err(self, where: str, msg: str):
        self.errors.append(f"{where}: {msg}")

    def warn(self, where: str, msg: str):
        self.warnings.append(f"{where}: {msg}")


def as_list(v):
    if v is None:
        return []
    return v if isinstance(v, list) else [v]


def is_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def check_local_file(rep: Report, exam_dir: Path, where: str, src: str):
    if re.match(r"^(https?:|data:|mailto:|#)", src):
        return
    if src.startswith("/"):
        rep.warn(where, f"absolutt sti '{src}' – bruk sti relativ til eksamensmappen")
        return
    p = (exam_dir / src).resolve()
    try:
        p.relative_to(exam_dir.resolve())
    except ValueError:
        rep.err(where, f"filen '{src}' ligger utenfor eksamensmappen")
        return
    if not p.exists():
        rep.err(where, f"finner ikke filen '{src}' (forventet {p.relative_to(ROOT)})")


def check_html(rep: Report, exam_dir: Path, where: str, html: str):
    if not isinstance(html, str):
        rep.err(where, "html må være en streng")
        return
    if re.search(r"<script", html, re.I):
        rep.err(where, "<script> er ikke tillatt i innhold")
    opens = html.count("\\(")
    closes = html.count("\\)")
    if opens != closes:
        rep.err(where, f"ubalanserte matte-skilletegn: {opens}× '\\(' men {closes}× '\\)'")
    if html.count("\\[") != html.count("\\]"):
        rep.warn(where, "ulikt antall '\\[' og '\\]' – sjekk display-matte")
    if html.count("$$") % 2:
        rep.err(where, "oddetall '$$' – display-matte er ikke lukket")
    stripped = html.replace("$$", "")
    if re.search(r"(?<![\\\w])\$[^$\s][^$]*\$", stripped):
        rep.warn(where, "fant $...$ – enkel $ støttes ikke som matte. Bruk \\( ... \\) for inline-matte")
    for seg in re.findall(r"\\\(.*?\\\)|\\\[.*?\\\]|\$\$.*?\$\$", html, re.S):
        if re.search(r"<[A-Za-z!/?]", seg):
            rep.err(where, f"'<' i matte leses som en HTML-tagg og ødelegger formelen: {seg[:50]!r} – bruk \\lt")
    for src in SRC_RE.findall(html):
        check_local_file(rep, exam_dir, where, src)


def check_field(rep: Report, where: str, name: str, d: dict):
    if not isinstance(d, dict):
        rep.err(where, f"felt '{name}' må være et objekt")
        return None
    t = d.get("type")
    if t not in FIELD_TYPES:
        rep.err(where, f"felt '{name}' har ukjent type {t!r} (gyldig: {sorted(FIELD_TYPES)})")
        return None
    if "points" in d and not is_num(d["points"]):
        rep.err(where, f"felt '{name}': points må være et tall")
    corr = as_list(d.get("correct"))
    if t == "number":
        if not corr:
            rep.warn(where, f"felt '{name}' (number) mangler 'correct' – kan ikke rettes")
        for c in corr:
            if not is_num(c):
                rep.err(where, f"felt '{name}': correct={c!r} må være tall (ikke streng)")
        for k in ("tolerance", "relTolerance"):
            if k in d and (not is_num(d[k]) or d[k] < 0):
                rep.err(where, f"felt '{name}': {k} må være et ikke-negativt tall")
    elif t == "text":
        if not corr:
            rep.warn(where, f"felt '{name}' (text) mangler 'correct' – kan ikke rettes")
        if any(not isinstance(c, str) for c in corr):
            rep.err(where, f"felt '{name}': correct må være streng(er)")
        if d.get("regex"):
            for c in corr:
                try:
                    re.compile(c)
                except re.error as e:
                    rep.err(where, f"felt '{name}': ugyldig regex {c!r}: {e}")
    elif t == "dropdown":
        opts = d.get("options")
        if not isinstance(opts, list) or len(opts) < 2:
            rep.err(where, f"felt '{name}' (dropdown) trenger 'options' med minst 2 strenger")
            opts = []
        if any(not isinstance(o, str) for o in opts):
            rep.err(where, f"felt '{name}': options må være strenger")
        if len(set(opts)) != len(opts):
            rep.err(where, f"felt '{name}': options inneholder duplikater")
        if not corr:
            rep.warn(where, f"felt '{name}' (dropdown) mangler 'correct'")
        for c in corr:
            if c not in opts:
                rep.err(where, f"felt '{name}': correct={c!r} finnes ikke i options")
    return "number" if t == "number" else t


def check_question(rep: Report, exam_dir: Path, q: dict, where: str, kinds: list):
    if not isinstance(q, dict):
        rep.err(where, "oppgaven må være et objekt")
        return 0.0
    content = q.get("content")
    if not isinstance(content, list) or not content:
        rep.err(where, "mangler 'content' (liste med blokker)")
        return 0.0
    used_ids: set[str] = set()
    total = 0.0
    n_inter = 0

    def claim(iid, w):
        if not isinstance(iid, str) or not ID_RE.match(iid):
            rep.err(w, f"ugyldig/manglende id {iid!r} (bruk bokstaver, tall, _ . -)")
            return
        if iid in used_ids:
            rep.err(w, f"id '{iid}' er brukt flere ganger i samme oppgave")
        used_ids.add(iid)

    for bi, b in enumerate(content):
        w = f"{where} › content[{bi}]"
        if isinstance(b, str):
            check_html(rep, exam_dir, w, b)
            if FIELD_RE.search(b):
                rep.err(w, "[[felt]] krever en html-blokk med 'fields' – ikke en ren streng")
            continue
        if not isinstance(b, dict):
            rep.err(w, "blokk må være objekt eller streng")
            continue
        t = b.get("type")
        if t not in BLOCK_TYPES:
            rep.err(w, f"ukjent blokktype {t!r} (gyldig: {sorted(BLOCK_TYPES)})")
            continue
        if t == "html":
            html = b.get("html", "")
            check_html(rep, exam_dir, w, html)
            fields = b.get("fields") or {}
            if not isinstance(fields, dict):
                rep.err(w, "'fields' må være et objekt {navn: definisjon}")
                fields = {}
            refs = FIELD_RE.findall(html if isinstance(html, str) else "")
            for r in refs:
                if r not in fields:
                    rep.err(w, f"[[{r}]] brukes i html men er ikke definert i 'fields'")
            if len(refs) != len(set(refs)):
                rep.err(w, "samme [[felt]] er brukt flere ganger")
            for name, d in fields.items():
                if name not in refs:
                    rep.err(w, f"felt '{name}' er definert men ikke plassert med [[{name}]] i html")
                claim(name, w)
                k = check_field(rep, w, name, d)
                if k:
                    kinds.append(k)
                    n_inter += 1
                    total += d.get("points", 1) if isinstance(d, dict) and is_num(d.get("points", 1)) else 1
                    if isinstance(d, dict) and d.get("explanation"):
                        check_html(rep, exam_dir, f"{w} › {name}.explanation", d["explanation"])
        elif t == "image":
            src = b.get("src")
            if not isinstance(src, str) or not src:
                rep.err(w, "bilde mangler 'src'")
            else:
                check_local_file(rep, exam_dir, w, src)
            if not b.get("alt"):
                rep.warn(w, "bilde mangler 'alt'-tekst")
        elif t == "code":
            if not isinstance(b.get("code"), str):
                rep.err(w, "code-blokk mangler 'code' (streng)")
        elif t == "choice":
            claim(b.get("id"), w)
            n_inter += 1
            opts = b.get("options")
            if not isinstance(opts, list) or len(opts) < 2:
                rep.err(w, "flervalg trenger 'options' med minst 2 alternativer")
                opts = []
            oids = []
            for oi, o in enumerate(opts):
                if not isinstance(o, dict) or not isinstance(o.get("id"), str):
                    rep.err(w, f"options[{oi}] må være {{'id': ..., 'html': ...}}")
                    continue
                oids.append(o["id"])
                if "html" not in o and "text" not in o:
                    rep.err(w, f"options[{oi}] mangler 'html'")
                else:
                    check_html(rep, exam_dir, f"{w} › options[{oi}]", o.get("html", o.get("text", "")))
            if len(set(oids)) != len(oids):
                rep.err(w, "alternativ-id-er må være unike")
            corr = as_list(b.get("correct"))
            if not corr:
                rep.warn(w, "mangler 'correct' – kan ikke rettes automatisk")
            for c in corr:
                if c not in oids:
                    rep.err(w, f"correct={c!r} finnes ikke blant alternativ-id-ene {oids}")
            if not b.get("multiple") and len(corr) > 1:
                rep.warn(w, f"ett-svar-flervalg med {len(corr)} godkjente svar – OK bare hvis flere alternativer "
                            "faktisk godtas (f.eks. etter sensurmerknad); ellers sett 'multiple': true")
            if b.get("scoring") not in (None, "all-or-nothing", "partial"):
                rep.err(w, "scoring må være 'all-or-nothing' eller 'partial'")
            kinds.append("choiceMultiple" if b.get("multiple") else "choice")
            pts = b.get("points", 1)
            if not is_num(pts):
                rep.err(w, "points må være et tall")
                pts = 0
            total += pts
            if b.get("explanation"):
                check_html(rep, exam_dir, f"{w} › explanation", b["explanation"])
        elif t == "essay":
            claim(b.get("id"), w)
            n_inter += 1
            kinds.append("essay")
            pts = b.get("points", 1)
            if not is_num(pts):
                rep.err(w, "points må være et tall")
                pts = 0
            total += pts
            if not b.get("solution"):
                rep.warn(w, "langsvar uten 'solution' (løsningsforslag)")
            else:
                check_html(rep, exam_dir, f"{w} › solution", b["solution"])
        elif t == "matrix":
            claim(b.get("id"), w)
            n_inter += 1
            kinds.append("matrix")
            cols = b.get("columns")
            rows = b.get("rows")
            if not isinstance(cols, list) or len(cols) < 2:
                rep.err(w, "matrise trenger 'columns' med minst 2 kolonner")
                cols = []
            if not isinstance(rows, list) or not rows:
                rep.err(w, "matrise trenger 'rows'")
                rows = []
            cids = [c.get("id") for c in cols if isinstance(c, dict)]
            if len(set(cids)) != len(cids) or any(not isinstance(c, str) for c in cids):
                rep.err(w, "kolonne-id-er må være unike strenger")
            rids = []
            for ri, r in enumerate(rows):
                if not isinstance(r, dict) or not isinstance(r.get("id"), str):
                    rep.err(w, f"rows[{ri}] må ha 'id'")
                    continue
                rids.append(r["id"])
                rc = as_list(r.get("correct"))
                if not rc:
                    rep.warn(w, f"rows[{ri}] mangler 'correct'")
                for c in rc:
                    if c not in cids:
                        rep.err(w, f"rows[{ri}].correct={c!r} finnes ikke blant kolonnene {cids}")
                if not b.get("multiple") and len(rc) > 1:
                    rep.err(w, f"rows[{ri}] har flere riktige men 'multiple' er ikke true")
            if len(set(rids)) != len(rids):
                rep.err(w, "rad-id-er må være unike")
            if is_num(b.get("points")):
                total += b["points"]
            else:
                total += (b.get("pointsPerRow", 1) if is_num(b.get("pointsPerRow", 1)) else 1) * len(rows)
    if n_inter == 0:
        rep.warn(where, "oppgaven har ingen svarfelt – bruk type 'info' hvis det er en informasjonsside")
    if is_num(q.get("maxScore")):
        return float(q["maxScore"])
    return total


def validate(exam_dir: Path) -> tuple[Report, dict | None]:
    rep = Report(exam_dir.name)
    path = exam_dir / "exam.json"
    if not path.exists():
        rep.err(str(path.relative_to(ROOT)), "finnes ikke")
        return rep, None
    text = path.read_text(encoding="utf-8")
    try:
        exam = json.loads(text)
    except json.JSONDecodeError as e:
        line = text.splitlines()[e.lineno - 1] if 0 < e.lineno <= len(text.splitlines()) else ""
        hint = ""
        if "Invalid \\escape" in e.msg:
            hint = "  (Tips: i JSON må backslash dobles – skriv \\\\( for \\( og \\\\frac for \\frac)"
        rep.err("exam.json", f"ugyldig JSON linje {e.lineno} kol {e.colno}: {e.msg}{hint}\n      {line.strip()[:160]}")
        return rep, None

    if not ID_RE.match(exam_dir.name):
        rep.err("mappe", f"mappenavnet '{exam_dir.name}' kan bare inneholde bokstaver, tall, _ . -")
    if not isinstance(exam, dict):
        rep.err("exam.json", "toppnivået må være et objekt")
        return rep, None
    if not isinstance(exam.get("title"), str) or not exam["title"].strip():
        rep.err("exam", "mangler 'title'")
    if "id" in exam and exam["id"] != exam_dir.name:
        rep.warn("exam", f"'id' ({exam['id']}) er ulik mappenavnet ({exam_dir.name}); mappenavnet brukes")
    if "durationMinutes" in exam and not is_num(exam["durationMinutes"]):
        rep.err("exam", "durationMinutes må være et tall")
    for i, r in enumerate(exam.get("resources") or []):
        if not isinstance(r, dict) or not r.get("title") or not r.get("href"):
            rep.err(f"resources[{i}]", "trenger 'title' og 'href'")
        else:
            check_local_file(rep, exam_dir, f"resources[{i}]", r["href"])

    sections = exam.get("sections")
    if not isinstance(sections, list) or not sections:
        rep.err("exam", "mangler 'sections' (ikke-tom liste)")
        return rep, None

    all_ids: set[str] = set()
    n_questions = 0
    max_total = 0.0
    kinds: list[str] = []

    def claim_item(iid, where):
        if iid is None:
            rep.warn(where, "mangler 'id' – får automatisk id. Sett en stabil id så lagrede svar ikke forsvinner ved endringer")
            return
        if not isinstance(iid, str) or not ID_RE.match(iid):
            rep.err(where, f"ugyldig id {iid!r}")
            return
        if iid in all_ids:
            rep.err(where, f"id '{iid}' er brukt flere ganger i eksamenen")
        all_ids.add(iid)

    for si, sec in enumerate(sections):
        sw = f"sections[{si}]"
        if not isinstance(sec, dict):
            rep.err(sw, "må være et objekt")
            continue
        if not sec.get("title"):
            rep.warn(sw, "mangler 'title' (vises i oversikten)")
        items = sec.get("items")
        if not isinstance(items, list) or not items:
            rep.err(sw, "mangler 'items'")
            continue
        for ii, it in enumerate(items):
            w = f"{sw}.items[{ii}]" + (f" ({it.get('id')})" if isinstance(it, dict) and it.get("id") else "")
            if not isinstance(it, dict):
                rep.err(w, "må være et objekt")
                continue
            t = it.get("type", "question")
            claim_item(it.get("id"), w)
            if t == "info":
                content = it.get("content")
                if not isinstance(content, list):
                    rep.err(w, "info trenger 'content' (liste)")
                    continue
                for bi, b in enumerate(content):
                    bw = f"{w} › content[{bi}]"
                    if isinstance(b, str):
                        check_html(rep, exam_dir, bw, b)
                    elif isinstance(b, dict) and b.get("type") in ("html", "image", "code"):
                        if b.get("type") == "html":
                            check_html(rep, exam_dir, bw, b.get("html", ""))
                            if b.get("fields"):
                                rep.err(bw, "info-sider kan ikke ha svarfelt")
                        elif b.get("type") == "image":
                            check_local_file(rep, exam_dir, bw, b.get("src", ""))
                    else:
                        rep.err(bw, "info-sider kan bare ha html-, image- eller code-blokker")
            elif t == "question":
                n_questions += 1
                max_total += check_question(rep, exam_dir, it, w, kinds)
            elif t == "group":
                n_questions += 1
                stim = it.get("stimulus")
                if not isinstance(stim, list) or not stim:
                    rep.err(w, "gruppe trenger 'stimulus' (felles innhold til venstre)")
                else:
                    for bi, b in enumerate(stim):
                        bw = f"{w} › stimulus[{bi}]"
                        if isinstance(b, str):
                            check_html(rep, exam_dir, bw, b)
                        elif isinstance(b, dict) and b.get("type") == "html":
                            check_html(rep, exam_dir, bw, b.get("html", ""))
                        elif isinstance(b, dict) and b.get("type") == "image":
                            check_local_file(rep, exam_dir, bw, b.get("src", ""))
                        elif isinstance(b, dict) and b.get("type") == "code":
                            pass
                        else:
                            rep.err(bw, "stimulus kan bare ha html-, image- eller code-blokker")
                qs = it.get("questions")
                if not isinstance(qs, list) or not qs:
                    rep.err(w, "gruppe trenger 'questions'")
                    continue
                for qi, q in enumerate(qs):
                    qw = f"{w}.questions[{qi}]"
                    if isinstance(q, dict):
                        claim_item(q.get("id"), qw)
                    max_total += check_question(rep, exam_dir, q, qw, kinds)
            else:
                rep.err(w, f"ukjent type {t!r} (gyldig: info, question, group)")

    counts: dict[str, int] = {}
    for k in kinds:
        label = TYPE_LABEL.get(k, k)
        counts[label] = counts.get(label, 0) + 1
    meta = {
        "id": exam_dir.name,
        "title": exam.get("title", exam_dir.name),
        "course": exam.get("course"),
        "category": exam.get("category"),
        "subtitle": exam.get("subtitle"),
        "date": exam.get("date"),
        "durationMinutes": exam.get("durationMinutes"),
        "questions": n_questions,
        "maxScore": round(max_total, 2),
        "interactionTypes": counts,
    }
    return rep, meta


def write_manifest(metas: list[dict]):
    metas = sorted(metas, key=lambda m: (m.get("date") or "", m["title"]), reverse=True)
    out = {"generated": "tools/validate.py", "exams": [{k: v for k, v in m.items() if v is not None} for m in metas]}
    order_file = EXAMS / "categories.json"   # valgfri: ["Tidligere eksamener", "Prøveeksamener"] = rekkefølge på startsiden
    if order_file.exists():
        out["categoryOrder"] = json.loads(order_file.read_text(encoding="utf-8"))
    (EXAMS / "manifest.json").write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    # JS-kopi for file:// (nettlesere tillater ikke fetch() fra lokale filer)
    (EXAMS / "manifest.js").write_text(
        "window.INSPERA_MANIFEST = " + json.dumps(out, ensure_ascii=False) + ";\n", encoding="utf-8")


def write_exam_js(exam_dir: Path):
    exam = json.loads((exam_dir / "exam.json").read_text(encoding="utf-8"))
    js = ("window.INSPERA_EXAMS = window.INSPERA_EXAMS || {};\n"
          f"window.INSPERA_EXAMS[{json.dumps(exam_dir.name)}] = " + json.dumps(exam, ensure_ascii=False) + ";\n")
    (exam_dir / "exam.js").write_text(js, encoding="utf-8")


def print_report(rep: Report, meta: dict | None):
    ok = not rep.errors
    head = "OK " if ok else "FEIL"
    print(f"[{head}] {rep.name}" + (f" – {meta['questions']} oppgaver, {meta['maxScore']:g} poeng, typer: "
                                    + ", ".join(f"{k} ×{v}" for k, v in meta["interactionTypes"].items()) if meta else ""))
    for e in rep.errors:
        print(f"   ✗ {e}")
    for w in rep.warnings:
        print(f"   ! {w}")


def main(argv: list[str]) -> int:
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return 0
    no_manifest = "--no-manifest" in argv
    argv = [a for a in argv if a != "--no-manifest"]
    all_dirs = sorted(p for p in EXAMS.iterdir() if p.is_dir() and (p / "exam.json").exists()) if EXAMS.exists() else []
    targets = all_dirs if argv and argv[0] == "--all" else [Path(a).resolve() for a in argv]
    failed = False
    for d in targets:
        if d.is_file():
            d = d.parent
        rep, meta = validate(d)
        print_report(rep, meta)
        failed |= bool(rep.errors)
    if no_manifest:
        return 1 if failed else 0
    # Manifest: alle eksamener som validerer uten feil
    metas = []
    for d in all_dirs:
        rep, meta = validate(d)
        if meta and not rep.errors:
            metas.append(meta)
            write_exam_js(d)
    write_manifest(metas)
    print(f"\nexams/manifest.json oppdatert ({len(metas)} eksamen(er)).")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
