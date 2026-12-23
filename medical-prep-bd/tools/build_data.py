#!/usr/bin/env python3
"""
build_data.py - turns the raw question files in source-data/ into the compact
files the website loads from data/.

What it does (and what it deliberately does NOT do)
---------------------------------------------------
* Normalizes: trims whitespace, removes zero-width junk, sorts options as ক খ গ ঘ.
* Repairs ONLY what is deterministic: an option that swallowed the next option's
  label ("... খ. text") is split back into two options.
* Detects damaged questions (leaked fragments, truncated text, stray foreign
  characters, duplicate options, ...) and FLAGS them. It never rewrites wording,
  because nobody can verify medical facts by code.
* Flagged questions are hidden from students until an admin fixes or confirms
  them in the admin panel (or you edit data/*.json and re-run this script).

Usage:   python3 tools/build_data.py
Output:  data/<subject>.json  data/manifest.json  data/data-report.json
"""
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "source-data"
OUT = ROOT / "data"

LETTERS = ["ক", "খ", "গ", "ঘ"]

# key, display name, raw file, language of the question text
SUBJECTS = [
    ("biology", "জীববিজ্ঞান", "biology.json", "bn"),
    ("chemistry", "রসায়ন", "chemistry.json", "bn"),
    ("physics", "পদার্থবিজ্ঞান", "physics.json", "bn"),
    ("english", "English", "english.json", "en"),
    ("gk", "সাধারণ জ্ঞান ও মেধা যাচাই", "general_knowledge_professional_aptitude.json", "bn"),
]

# Flag codes (stored in data files as the "f" list)
FLAG_HELP = {
    "tail": "প্রশ্নের শেষে ? এর পরে অতিরিক্ত শব্দ (অপশনের অংশ প্রশ্নে চলে এসেছে)",
    "multiq": "প্রশ্নে একাধিক প্রশ্নচিহ্ন (দুটি প্রশ্ন জুড়ে গেছে)",
    "badstart": "লেখা অসম্পূর্ণভাবে শুরু হয়েছে",
    "script": "অন্য ভাষার অপ্রাসঙ্গিক অক্ষর আছে",
    "dupopt": "দুটি অপশন হুবহু এক",
    "dangling": "অপশন অসম্পূর্ণ (ও / এবং / — দিয়ে শেষ)",
    "missing": "চারটি অপশন পাওয়া যায়নি",
    "conflict": "একই প্রশ্নে ভিন্ন উত্তর পাওয়া গেছে",
    "mixlang": "ইংরেজি প্রশ্নে বাংলা অংশ ঢুকে গেছে",
    "badans": "সঠিক উত্তরের অপশন পাওয়া যায়নি",
}

BENGALI = re.compile(r"[\u0980-\u09FF]")
COMBINING_START = re.compile(r"^[\u0981-\u0983\u09BC\u09BE-\u09CD\u09D7\u09E2\u09E3]")
FOREIGN = re.compile(
    "[\u0900-\u0963\u0966-\u097F"  # Devanagari (danda U+0964/0965 allowed)
    "\u0A00-\u0DFF"  # Gurmukhi..Sinhala (Gujarati, Tamil, Telugu, Kannada, Malayalam, Sinhala)
    "\u0E00-\u0EFF"  # Thai, Lao
    "\u0400-\u04FF"  # Cyrillic
    "\u0600-\u06FF"  # Arabic
    "\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]"  # CJK, kana, hangul
)
ZERO_WIDTH = re.compile("[\u200b\u200e\u200f\ufeff\u2060]")
LABEL_IN_TEXT = re.compile(r"(ক|খ|গ|ঘ)\.\s*")
DANGLING_END = re.compile(r"(\sও|\sএবং|\sকিন্তু|\sবা|\sযেখানে|—|–|-)$")
PAIR_STEM = re.compile(r"কোন জোড়া|যথাক্রমে")


def clean_text(s):
    s = ZERO_WIDTH.sub("", str(s))
    return re.sub(r"\s+", " ", s).strip()


def split_merged_options(opts):
    """Repair 'text খ. other text' where the label of the next option is missing."""
    opts = dict(opts)
    missing = [l for l in LETTERS if l not in opts]
    changed = False
    # iterate in label order so ক is processed before খ
    for key in [l for l in LETTERS if l in opts]:
        if not missing:
            break
        txt = opts[key]
        for m in LABEL_IN_TEXT.finditer(txt):
            lab = m.group(1)
            if lab in missing and lab != key:
                before, after = txt[: m.start()].strip(), txt[m.end():].strip()
                if before and after:
                    opts[key] = before
                    opts[lab] = after
                    missing.remove(lab)
                    changed = True
                    txt = before
                    break
    return opts, changed


def tail_fragment(q):
    """Text after the last question mark, or ''."""
    m = re.search(r"[?？]\s*(\S.*)$", q)
    return m.group(1) if m else ""


def tail_is_legit(stem, frag):
    if PAIR_STEM.search(stem):
        return False  # pair-type stems always end at the question mark
    if frag.endswith(("।", ".", ")", "]", "”", "’", '"')):
        return True
    if "=" in frag or frag.startswith(("(", "[")):
        return True
    return False


def flags_for(q, opts, lang):
    f = []
    text_all = q + " " + " ".join(opts)
    if FOREIGN.search(text_all):
        f.append("script")
    if COMBINING_START.match(q) or any(COMBINING_START.match(o) for o in opts if o):
        f.append("badstart")
    if len(re.findall(r"[?？]", q)) >= 2:
        f.append("multiq")
    frag = tail_fragment(q)
    if frag:
        stem = q[: q.rfind("?")] if "?" in q else q
        if not tail_is_legit(stem, frag):
            f.append("tail")
    if lang == "en":
        if BENGALI.search(q):
            f.append("mixlang")
        elif re.search(r"[.?!”’]\s+[a-z][a-z' -]{0,25}\.?$", q):
            f.append("tail")
    vals = [o for o in opts if o]
    if len(set(vals)) != len(vals):
        f.append("dupopt")
    if any(DANGLING_END.search(o) for o in vals):
        f.append("dangling")
    return sorted(set(f))


def main():
    OUT.mkdir(exist_ok=True)
    manifest, report = [], {"subjects": {}, "generated_by": "tools/build_data.py"}
    for key, name, fname, lang in SUBJECTS:
        path = SRC / fname
        if not path.exists():
            print(f"!! missing {path}", file=sys.stderr)
            continue
        raw = json.loads(path.read_text(encoding="utf-8"))
        rows, seen = [], {}
        stats = Counter()
        flagged_codes = Counter()
        dup_removed = []
        stems = defaultdict(set)  # stem -> set(correct answer text)
        for r in raw:
            serial = int(r["serial"])
            q = clean_text(r["question"])
            opts = {clean_text(k): clean_text(v) for k, v in (r.get("options") or {}).items()}
            opts = {k: v for k, v in opts.items() if k in LETTERS}
            opts, split = split_merged_options(opts)
            if split:
                stats["split_options"] += 1
            correct_letter = clean_text(r.get("correctOption", ""))
            o = [opts.get(l, "") for l in LETTERS]
            f = flags_for(q, o, lang)
            if any(x == "" for x in o):
                f.append("missing")
            a = LETTERS.index(correct_letter) if correct_letter in LETTERS else -1
            if a < 0 or not o[a]:
                f.append("badans")
                a = max(a, 0)
            row = {"i": serial, "q": q, "o": o, "a": a}
            expl = clean_text(r.get("explanation", "") or "")  # optional: a later raw file may carry explanations
            if expl:
                row["e"] = expl[:2000]
            if f:
                row["f"] = sorted(set(f))
            if split:
                row["x"] = "split"
            # exact duplicates (same stem and same option set) are dropped
            sig = (q, tuple(sorted(o)))
            if sig in seen:
                dup_removed.append(serial)
                continue
            seen[sig] = serial
            stems[q].add(o[a] if o[a] else "")
            rows.append(row)
        # conflicting duplicates: same stem, different correct answer text
        conflict_stems = {s for s, ans in stems.items() if len(ans) > 1}
        for row in rows:
            if row["q"] in conflict_stems:
                row["f"] = sorted(set(row.get("f", []) + ["conflict"]))
        for row in rows:
            for code in row.get("f", []):
                flagged_codes[code] += 1
        flagged = sum(1 for r in rows if r.get("f"))
        rows.sort(key=lambda r: r["i"])
        (OUT / f"{key}.json").write_text(
            json.dumps(rows, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
        )
        manifest.append(
            {
                "key": key,
                "name": name,
                "lang": lang,
                "file": f"{key}.json",
                "total": len(rows),
                "clean": len(rows) - flagged,
                "flagged": flagged,
            }
        )
        report["subjects"][key] = {
            "raw": len(raw),
            "kept": len(rows),
            "clean": len(rows) - flagged,
            "flagged": flagged,
            "flag_codes": dict(flagged_codes),
            "split_options_repaired": stats["split_options"],
            "exact_duplicates_removed": dup_removed,
        }
        print(
            f"{key:10s} raw={len(raw):5d} kept={len(rows):5d} clean={len(rows)-flagged:5d} "
            f"flagged={flagged:5d} repaired={stats['split_options']:3d} dups_removed={len(dup_removed)}"
        )
    report["flag_help"] = FLAG_HELP
    (OUT / "manifest.json").write_text(
        json.dumps({"subjects": manifest, "flag_help": FLAG_HELP}, ensure_ascii=False, indent=1),
        encoding="utf-8",
    )
    (OUT / "data-report.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8"
    )
    tot = sum(m["total"] for m in manifest)
    clean = sum(m["clean"] for m in manifest)
    print(f"TOTAL kept={tot} clean={clean} flagged={tot-clean}")


if __name__ == "__main__":
    main()
