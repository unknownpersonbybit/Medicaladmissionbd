/* Reads question files the admin uploads (JSON or CSV/TSV) and turns them into clean {q, o[4], a, e} rows.
   Nothing here talks to the network, so it can be tested on its own. */

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";
const toAscii = (s) => String(s).replace(/[০-৯]/g, (d) => BN_DIGITS.indexOf(d));
const norm = (s) => toAscii(s).replace(/[\u200c\u200d]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const clean = (s) => String(s == null ? "" : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/[ \t]+/g, " ").trim();
const LETTER = { "ক": 0, "খ": 1, "গ": 2, "ঘ": 3, a: 0, b: 1, c: 2, d: 3, "1": 0, "2": 1, "3": 2, "4": 3 };

const pick = (obj, names) => { for (const n of names) if (obj[n] != null && obj[n] !== "") return obj[n]; return undefined; };

function readOptions(o) {
  const arr = pick(o, ["options", "o", "choices"]);
  if (Array.isArray(arr)) return arr.map(clean);
  if (arr && typeof arr === "object") {
    for (const set of [["ক", "খ", "গ", "ঘ"], ["A", "B", "C", "D"], ["a", "b", "c", "d"], ["1", "2", "3", "4"]]) if (set.every((k) => arr[k] != null)) return set.map((k) => clean(arr[k]));
  }
  for (const set of [["ক", "খ", "গ", "ঘ"], ["A", "B", "C", "D"], ["a", "b", "c", "d"], ["option1", "option2", "option3", "option4"], ["opt1", "opt2", "opt3", "opt4"], ["1", "2", "3", "4"]]) if (set.every((k) => o[k] != null)) return set.map((k) => clean(o[k]));
  return null;
}

function readAnswer(o, opts) {
  // compact rows from this site use a zero based "a"
  if (Number.isInteger(o.a) && o.a >= 0 && o.a <= 3 && o.answer == null && o.correctOption == null) return o.a;
  const raw = pick(o, ["correctOption", "answer", "correct", "ans", "correctAnswer", "সঠিক", "উত্তর", "a"]);
  if (raw == null) return -1;
  const s = clean(raw).replace(/[.)\s]+$/g, "");
  const key = toAscii(s).toLowerCase();
  if (key in LETTER) return LETTER[key];
  if (s in LETTER) return LETTER[s];
  const i = opts.findIndex((t) => norm(t) === norm(raw));
  return i;
}

/** one object from a JSON file or a CSV row -> {row} or {error} */
export function normalizeItem(o) {
  if (!o || typeof o !== "object") return { error: "এটি প্রশ্ন নয়" };
  const q = clean(pick(o, ["question", "q", "text", "প্রশ্ন"]));
  if (!q) return { error: "প্রশ্ন খালি" };
  if (q.length > 1200) return { error: "প্রশ্ন ১২০০ অক্ষরের বেশি" };
  const opts = readOptions(o);
  if (!opts) return { error: "চারটি অপশন পাওয়া যায়নি" };
  if (opts.length !== 4) return { error: "ঠিক চারটি অপশন লাগবে (আছে " + opts.length + "টি)" };
  if (opts.some((t) => !t)) return { error: "কোনো অপশন খালি" };
  if (opts.some((t) => t.length > 500)) return { error: "অপশন ৫০০ অক্ষরের বেশি" };
  if (new Set(opts.map(norm)).size !== 4) return { error: "দুটি অপশন হুবহু এক" };
  const a = readAnswer(o, opts);
  if (!(a >= 0 && a <= 3)) return { error: "সঠিক উত্তর বোঝা যায়নি (ক/খ/গ/ঘ বা A/B/C/D লিখুন)" };
  const e = clean(pick(o, ["explanation", "e", "ব্যাখ্যা", "explain"]) || "");
  if (e.length > 2000) return { error: "ব্যাখ্যা ২০০০ অক্ষরের বেশি" };
  return { row: { q, o: opts, a, e } };
}

/** minimal CSV/TSV parser with quotes */
export function parseCsv(text) {
  text = String(text).replace(/^\uFEFF/, "");
  const first = text.split(/\r?\n/, 1)[0];
  const delim = first.includes("\t") ? "\t" : (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ";" : ",";
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === delim) { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cur); cur = ""; if (row.some((x) => x.trim())) rows.push(row); row = []; }
    else cur += c;
  }
  row.push(cur); if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

const HEADS = { question: "question", q: "question", প্রশ্ন: "question", a: "A", b: "B", c: "C", d: "D", "ক": "ক", "খ": "খ", "গ": "গ", "ঘ": "ঘ",
  option1: "1", option2: "2", option3: "3", option4: "4", "অপশন১": "1", "অপশন২": "2", "অপশন৩": "3", "অপশন৪": "4",
  answer: "answer", correct: "answer", "উত্তর": "answer", "সঠিক": "answer", correctoption: "answer", explanation: "explanation", "ব্যাখ্যা": "explanation" };

/** text of the uploaded file -> { items: [{line, row?|error}] } where line starts at 1 */
export function parseQuestionFile(text) {
  text = String(text || "").trim();
  if (!text) return { items: [], fatal: "ফাইল খালি" };
  const out = [];
  if (text[0] === "[" || text[0] === "{") {
    let data;
    try { data = JSON.parse(text); } catch (e) { return { items: [], fatal: "JSON ঠিকমতো লেখা নয়: " + e.message }; }
    if (!Array.isArray(data)) data = data.questions || data.items || data.data || (Array.isArray(Object.values(data)[0]) ? Object.values(data)[0] : null);
    if (!Array.isArray(data)) return { items: [], fatal: "প্রশ্নের তালিকা (array) পাওয়া যায়নি" };
    data.forEach((o, i) => out.push({ line: i + 1, ...normalizeItem(o) }));
    return { items: out };
  }
  const rows = parseCsv(text);
  if (rows.length < 2) return { items: [], fatal: "CSV-তে হেডার ও অন্তত একটি প্রশ্ন লাগবে" };
  const head = rows[0].map((h) => HEADS[clean(h).toLowerCase()] || HEADS[clean(h)] || clean(h));
  if (!head.includes("question")) return { items: [], fatal: "হেডারে “question” (বা “প্রশ্ন”) কলাম নেই" };
  rows.slice(1).forEach((r, i) => {
    const o = {}; head.forEach((k, j) => { if (r[j] != null) o[k] = r[j]; });
    out.push({ line: i + 2, ...normalizeItem(o) });
  });
  return { items: out };
}

/** mark duplicates against the existing questions (list of {q, o}) and inside the file itself */
export function markDuplicates(items, existing) {
  const seen = new Set(existing.map((x) => norm(x.q)));
  for (const it of items) {
    if (!it.row) continue;
    const k = norm(it.row.q);
    if (seen.has(k)) it.dup = true; else seen.add(k);
  }
  return items;
}

/** ids and explanations from a file: {"biology-12": "text"} | [{id, explanation}] | CSV id,explanation */
export function parseExplanationFile(text) {
  text = String(text || "").trim();
  const out = {}, errors = [];
  if (!text) return { items: out, errors: ["ফাইল খালি"] };
  const put = (id, e, where) => {
    id = clean(id); e = String(e == null ? "" : e).replace(/\r/g, "").trim();
    if (!/^[a-z0-9_-]{3,40}$/i.test(id)) return errors.push(where + ": প্রশ্ন আইডি ঠিক নয়");
    if (e.length > 2000) return errors.push(where + ": ব্যাখ্যা ২০০০ অক্ষরের বেশি");
    if (e) out[id] = e;
  };
  if (text[0] === "[" || text[0] === "{") {
    let d; try { d = JSON.parse(text); } catch (e) { return { items: out, errors: ["JSON ঠিকমতো লেখা নয়: " + e.message] }; }
    if (Array.isArray(d)) d.forEach((o, i) => put(o && (o.id || o.qid), o && (o.explanation != null ? o.explanation : o.e), "সারি " + (i + 1)));
    else Object.entries(d).forEach(([k, v]) => put(k, typeof v === "object" && v ? (v.explanation != null ? v.explanation : v.e) : v, k));
  } else {
    const rows = parseCsv(text);
    const hasHead = /^(id|qid)$/i.test(clean(rows[0][0]));
    rows.slice(hasHead ? 1 : 0).forEach((r, i) => put(r[0], r[1], "লাইন " + (i + 1 + (hasHead ? 1 : 0))));
  }
  return { items: out, errors };
}
