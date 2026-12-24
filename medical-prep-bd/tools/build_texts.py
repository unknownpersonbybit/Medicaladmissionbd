#!/usr/bin/env python3
"""Lists every editable sentence of the site (all t("...") calls in js/) into data/texts-catalog.json.
The admin panel's "লেখা পরিবর্তন" tab reads this file. Run it again whenever you add or change t("...") texts:
    python3 tools/build_texts.py
"""
import json, re, pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent
GROUPS = [  # (file, Bangla label shown in admin)
    ("js/app.js", "মেনু, ফুটার ও সাধারণ বার্তা"),
    ("js/util.js", "সাধারণ বার্তা"),
    ("js/views/home.js", "হোম ও বিষয়ের পাতা"),
    ("js/views/study.js", "পড়া, অনুশীলন ও ফ্ল্যাশকার্ড"),
    ("js/qcard.js", "প্রশ্নের কার্ড, ব্যাখ্যা ও ভুল রিপোর্ট"),
    ("js/views/exam.js", "টেস্ট ও ফলাফল"),
    ("js/views/me.js", "অগ্রগতি, নোট, যোগাযোগ ও সেটিংস"),
    ("js/views/review.js", "রিভিশন ও স্টাডি হাব"),
    ("js/ads.js", "বিজ্ঞাপনের বার্তা"),
]
LIT = re.compile(r'\bt\("((?:[^"\\\n]|\\.)*)"')
seen, out = set(), []
manifest = json.loads((ROOT / "data/manifest.json").read_text(encoding="utf-8"))
subj = [m["name"] for m in manifest["subjects"]]
out.append({"id": "subjects", "label": "বিষয়ের নাম", "items": subj}); seen.update(subj)
for f, label in GROUPS:
    p = ROOT / f
    if not p.exists(): continue
    items = []
    for m in LIT.finditer(p.read_text(encoding="utf-8")):
        s = json.loads('"' + m.group(1) + '"')
        if s not in seen and re.search(r"[\u0980-\u09FF]", s):
            seen.add(s); items.append(s)
    if items: out.append({"id": f, "label": label, "items": items})
(ROOT / "data/texts-catalog.json").write_text(json.dumps({"groups": out}, ensure_ascii=False, indent=1), encoding="utf-8")
print("groups", len(out), "texts", len(seen))
