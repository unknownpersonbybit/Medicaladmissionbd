/* ONE file format for adding questions together with their explanations (CSV or JSON).
   Pure functions, no network, no DOM: the admin panel uses them in the browser and the Worker uses them again to re-check.
   Row kinds:  new  = a new question (+ optional explanation)
               update = an existing serial with question columns filled
               expl = an existing serial with ONLY explanation columns filled (the question is not touched) */

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";
export const toAscii = (s) => String(s == null ? "" : s).replace(/[০-৯]/g, (d) => BN_DIGITS.indexOf(d));
const toBn = (n) => String(n).replace(/\d/g, (d) => BN_DIGITS[d]);
export const normText = (s) => toAscii(s).replace(/[\u200c\u200d]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const clean = (s) => String(s == null ? "" : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/\r/g, "").replace(/[ \t]+/g, " ").trim();
export const LETTERS = ["ক", "খ", "গ", "ঘ"];
const LETTER = { "ক": 0, "খ": 1, "গ": 2, "ঘ": 3, a: 0, b: 1, c: 2, d: 3, "1": 0, "2": 1, "3": 2, "4": 3 };

export const LIMITS = { question: 1200, option: 500, explanation: 1500, reference: 200, rows: 1000 };
export const EXAMPLE = "উদাহরণ";
export const SAMPLE_QUESTION = "বাংলাদেশের রাজধানী কোনটি?";

/* ---------------- templates (also saved as real files in /templates) ---------------- */
export const CSV_HEADER = ["serial", "question", "option_ক", "option_খ", "option_গ", "option_ঘ", "correct", "explanation", "reference", "free", "status"];
const q = (s) => '"' + String(s).replace(/"/g, '""') + '"';
export const TEMPLATE_CSV = "\uFEFF" + CSV_HEADER.join(",") + "\n" + [EXAMPLE, SAMPLE_QUESTION, "ঢাকা", "চট্টগ্রাম", "রাজশাহী", "খুলনা", "ক", "বাংলাদেশের রাজধানী ঢাকা।", "সাধারণ জ্ঞান (উদাহরণ)", "না", "খসড়া"].map(q).join(",") + "\n";
export const TEMPLATE_JSON = JSON.stringify([{
  serial: EXAMPLE, question: SAMPLE_QUESTION, options: { "ক": "ঢাকা", "খ": "চট্টগ্রাম", "গ": "রাজশাহী", "ঘ": "খুলনা" },
  correctOption: "ক", explanation: "বাংলাদেশের রাজধানী ঢাকা।", reference: "সাধারণ জ্ঞান (উদাহরণ)", free: false, status: "খসড়া",
}], null, 2) + "\n";

/* ---------------- stripping and small parsers ---------------- */
export function stripHtml(s) {
  return String(s == null ? "" : s).replace(/<\s*br\s*\/?>/gi, "\n").replace(/<\/(p|div|li)>/gi, "\n").replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n");
}
export function parseBool(v) {
  const s = normText(v).replace(/[.]/g, "");
  if (s === "") return { value: false, empty: true };
  if (["হ্যাঁ", "হ্যা", "হাঁ", "1", "true", "yes", "y", "ফ্রি"].includes(s)) return { value: true };
  if (["না", "0", "false", "no", "n"].includes(s)) return { value: false };
  return { error: true };
}
export function parseStatus(v) {
  const s = normText(v);
  if (!s) return { empty: true };
  if (["খসড়া", "draft"].includes(s)) return { value: "draft" };
  if (["যাচাইকৃত", "যাচাই করা", "reviewed", "verified", "review"].includes(s)) return { value: "reviewed" };
  return { error: true };
}
export function parseAnswer(v, opts) {
  if (v == null || v === "") return -1;
  const raw = clean(v), s = toAscii(raw).replace(/[.)\s:]+$/g, "").replace(/^[(\s]+/, "").toLowerCase();
  if (s in LETTER) return LETTER[s];
  if (raw in LETTER) return LETTER[raw];
  const m = s.match(/^(?:option_?|opt_?|অপশন_?)([a-d1-4ক-ঘ])$/);
  if (m && m[1] in LETTER) return LETTER[m[1]];
  if (opts) { const i = opts.findIndex((t) => t && normText(t) === normText(raw)); if (i >= 0) return i; }
  return -1;
}

/* ---------------- CSV ---------------- */
export function parseCsv(text) {
  text = String(text).replace(/^\uFEFF/, "");
  const first = text.split(/\r?\n/, 1)[0];
  const delim = first.includes("\t") ? "\t" : (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ";" : ",";
  const rows = []; let row = [], cur = "", inq = false, line = 1, start = 1;
  const push = () => { row.push(cur); cur = ""; if (row.some((x) => x.trim())) rows.push({ cells: row, line: start }); row = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inq) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else inq = false; } else { cur += c; if (c === "\n") line++; } }
    else if (c === '"' && cur === "") inq = true;
    else if (c === delim) { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; push(); line++; start = line; }
    else cur += c;
  }
  if (cur !== "" || row.length) push();
  return rows;
}

/* header names (Bangla or English, any order) -> field */
const canon = (h) => toAscii(h).replace(/[\u200c\u200d]/g, "").trim().toLowerCase().replace(/[\s\-.]+/g, "_");
const OPT_KEYS = [["ক", "a", "1"], ["খ", "b", "2"], ["গ", "c", "3"], ["ঘ", "d", "4"]];
const HEADS = (() => {
  const m = {};
  const add = (field, names) => names.forEach((n) => { m[canon(n)] = field; });
  add("serial", ["serial", "sl", "sl_no", "no", "number", "n", "id", "ক্রম", "ক্রমিক", "ক্রমিক_নং", "সিরিয়াল", "নং"]);
  add("question", ["question", "q", "text", "প্রশ্ন"]);
  add("correct", ["correct", "correctoption", "correct_option", "answer", "ans", "right", "সঠিক", "সঠিক_উত্তর", "উত্তর"]);
  add("correctText", ["correctanswer", "correct_answer", "answer_text", "সঠিক_উত্তরের_লেখা"]);
  add("explanation", ["explanation", "explain", "expl", "e", "ব্যাখ্যা"]);
  add("reference", ["reference", "ref", "source", "সূত্র", "রেফারেন্স"]);
  add("free", ["free", "ফ্রি"]);
  add("status", ["status", "অবস্থা", "স্ট্যাটাস"]);
  OPT_KEYS.forEach((ks, i) => ks.forEach((k) => ["option_" + k, "opt_" + k, "option" + k, "অপশন_" + k, "অপশন" + k, k].forEach((n) => { m[canon(n)] = "o" + i; })));
  m[canon("a")] = "o0"; m[canon("b")] = "o1"; m[canon("c")] = "o2"; m[canon("d")] = "o3";
  return m;
})();

/* ---------------- reading a whole file ---------------- */
/** text of the uploaded file -> { rows: [{line, raw}], fatal? }   (raw = {serial, question, options[4]|null, correct, ...}) */
export function readFile(text) {
  text = String(text || "").replace(/^\uFEFF/, "").trim();
  if (!text) return { rows: [], fatal: "ফাইল খালি" };
  const rows = [];
  if (text[0] === "[" || text[0] === "{") {
    let data;
    try { data = JSON.parse(text); } catch (e) { return { rows: [], fatal: "JSON ঠিকমতো লেখা নয়: " + e.message }; }
    if (!Array.isArray(data)) data = data.questions || data.items || data.data || (Object.values(data).find(Array.isArray) || null);
    if (!Array.isArray(data)) return { rows: [], fatal: "প্রশ্নের তালিকা (array) পাওয়া যায়নি" };
    data.forEach((o, i) => rows.push({ line: i + 1, raw: fromJsonItem(o) }));
    return { rows };
  }
  const table = parseCsv(text);
  if (table.length < 2) return { rows: [], fatal: "CSV-তে হেডার ও অন্তত একটি সারি লাগবে" };
  const head = table[0].cells.map((h) => HEADS[canon(h)] || "");
  if (!head.includes("question") && !head.includes("explanation") && !head.includes("serial")) return { rows: [], fatal: "হেডারে “question” (বা “প্রশ্ন”) কলাম নেই। টেমপ্লেট ডাউনলোড করে ব্যবহার করুন" };
  for (const r of table.slice(1)) {
    const raw = { options: [null, null, null, null] };
    head.forEach((f, j) => {
      if (!f || r.cells[j] == null) return;
      if (/^o[0-3]$/.test(f)) raw.options[Number(f[1])] = r.cells[j]; else raw[f] = r.cells[j];
    });
    rows.push({ line: r.line, raw });
  }
  return { rows };
}

function fromJsonItem(o) {
  if (!o || typeof o !== "object" || Array.isArray(o)) return { invalid: true };
  const g = (...ks) => { for (const k of ks) if (o[k] != null && o[k] !== "") return o[k]; return undefined; };
  let options = [null, null, null, null];
  const arr = g("options", "o", "choices");
  if (Array.isArray(arr)) options = [0, 1, 2, 3].map((i) => (arr[i] != null ? arr[i] : null));
  else {
    const src = arr && typeof arr === "object" ? arr : o;
    for (const set of [["ক", "খ", "গ", "ঘ"], ["A", "B", "C", "D"], ["a", "b", "c", "d"], ["option_ক", "option_খ", "option_গ", "option_ঘ"], ["option_a", "option_b", "option_c", "option_d"], ["option1", "option2", "option3", "option4"], ["opt1", "opt2", "opt3", "opt4"], ["1", "2", "3", "4"]]) {
      if (set.some((k) => src[k] != null)) { options = set.map((k) => (src[k] != null ? src[k] : null)); break; }
    }
  }
  // compact rows made by this site use a zero based numeric "a" with "q"/"o"
  const compact = Array.isArray(o.o) && Number.isInteger(o.a) && g("correct", "correctOption", "answer") === undefined;
  return {
    serial: g("serial", "n", "id", "number", "ক্রম", "সিরিয়াল"), question: g("question", "q", "text", "প্রশ্ন"), options,
    correct: compact ? LETTERS[o.a] : g("correctOption", "correct", "answer", "ans", "সঠিক", "উত্তর"),
    correctText: g("correctAnswer", "correct_answer"), explanation: g("explanation", "e", "ব্যাখ্যা", "explain"),
    reference: g("reference", "ref", "সূত্র"), free: o.free, status: g("status", "অবস্থা"),
  };
}

/* ---------------- one row ---------------- */
const TAIL_OK = /[।.)\]”’"]$/;
/** checks for the problems build_data.py also looks for. They do not stop the import: the question is saved hidden. */
export function questionFlags(question, opts) {
  const f = [];
  if ((question.match(/[?？]/g) || []).length >= 2) f.push("multiq");
  const m = question.match(/[?？]\s*(\S.*)$/s);
  if (m && !(TAIL_OK.test(m[1].trim()) || /=/.test(m[1]) || /^[(\[]/.test(m[1].trim()))) f.push("tail");
  if (new Set(opts.map(normText)).size !== opts.length) f.push("dupopt");
  if (opts.some((o) => /\n/.test(o) || /(^|\s)[ক-ঘ][).]\s+\S+.*\s[ক-ঘ][).]\s/.test(o) || /\s[(][ক-ঘ][)]\s/.test(o))) f.push("merged");
  return f;
}
export const FLAG_TEXT = {
  multiq: "প্রশ্নে একাধিক প্রশ্নচিহ্ন (দুটি প্রশ্ন জোড়া লেগে থাকতে পারে)", tail: "প্রশ্নচিহ্নের পরে বাড়তি লেখা",
  dupopt: "দুটি অপশন হুবহু এক", merged: "একাধিক অপশন জোড়া লেগে আছে", anskey: "সঠিক উত্তরের লেখা আর বাছাই করা অপশন মেলে না",
};

/** raw row -> normalized row with Bangla messages. errors = cannot import; flags = imported but kept hidden; warnings = just a note. */
export function normalizeRow(raw, line) {
  const r = { line, n: null, kind: "", q: "", o: [], a: -1, e: "", ref: "", free: null, status: "", errors: [], flags: [], warnings: [], example: false };
  const at = (msg) => "সারি " + toBn(line) + ": " + msg;
  if (!raw || raw.invalid) { r.errors.push(at("এটি সারি নয়")); return r; }
  // serial
  const sRaw = clean(raw.serial);
  if (sRaw === EXAMPLE || sRaw.replace(/\s/g, "") === EXAMPLE) { r.example = true; r.errors.push(at("উদাহরণ সারিটি মুছে ফেলুন")); return r; }
  if (sRaw) {
    const s = toAscii(sRaw);
    if (!/^\d{1,7}$/.test(s) || Number(s) < 1) r.errors.push(at("ক্রম (serial) একটি সংখ্যা হতে হবে"));
    else r.n = Number(s);
  }
  // text fields
  r.q = clean(raw.question);
  const opts = (raw.options || [null, null, null, null]).map((x) => (x == null ? "" : clean(x)));
  const anyOpt = opts.some(Boolean);
  r.e = stripHtml(raw.explanation == null ? "" : raw.explanation).replace(/[ \t]+/g, " ").trim();
  r.ref = clean(stripHtml(raw.reference == null ? "" : raw.reference));
  if (r.e.length > LIMITS.explanation) r.errors.push(at("ব্যাখ্যা " + toBn(LIMITS.explanation) + " অক্ষরের বেশি"));
  if (r.ref.length > LIMITS.reference) r.errors.push(at("সূত্র " + toBn(LIMITS.reference) + " অক্ষরের বেশি"));
  if (r.e && !r.ref) r.warnings.push(at("সূত্র (reference) নেই"));
  // free / status
  if (raw.free != null && raw.free !== "") {
    const b = typeof raw.free === "boolean" ? { value: raw.free } : parseBool(raw.free);
    if (b.error) r.errors.push(at("ফ্রি কলামে হ্যাঁ বা না লিখুন")); else r.free = b.value;
  }
  if (raw.status != null && raw.status !== "") {
    const st = parseStatus(raw.status);
    if (st.error) r.errors.push(at("অবস্থা হবে খসড়া বা যাচাইকৃত")); else r.status = st.value || "";
  }
  const hasQ = !!r.q || anyOpt;
  if (!hasQ) {
    // explanation-only row
    r.kind = "expl";
    if (r.n == null) r.errors.push(at("শুধু ব্যাখ্যার সারিতে ক্রম (serial) লাগবে"));
    else if (!r.e && !r.ref) r.errors.push(at("প্রশ্ন বা ব্যাখ্যা কিছুই নেই"));
    return r;
  }
  // full question row
  r.kind = r.n == null ? "new" : "?";
  if (!r.q) r.errors.push(at("প্রশ্ন খালি"));
  else if (r.q.length > LIMITS.question) r.errors.push(at("প্রশ্ন " + toBn(LIMITS.question) + " অক্ষরের বেশি"));
  if (raw.question === SAMPLE_QUESTION && r.n == null && sRaw === "") { /* the sample is only rejected through its serial word */ }
  let gaps = 0;
  opts.forEach((o, i) => {
    if (!o) { gaps++; r.errors.push(at(LETTERS[i] + " অপশন খালি")); }
    else if (o.length > LIMITS.option) r.errors.push(at(LETTERS[i] + " অপশন " + toBn(LIMITS.option) + " অক্ষরের বেশি"));
  });
  r.o = opts;
  const a = parseAnswer(raw.correct, opts);
  if (raw.correct == null || raw.correct === "") {
    if (raw.correctText != null && raw.correctText !== "") {
      const i = opts.findIndex((o) => o && normText(o) === normText(raw.correctText));
      if (i < 0) r.errors.push(at("সঠিক উত্তর কোনো অপশনের সাথে মেলে না")); else r.a = i;
    } else r.errors.push(at("সঠিক উত্তর ক/খ/গ/ঘ হতে হবে"));
  } else if (a < 0) r.errors.push(at("সঠিক উত্তর ক/খ/গ/ঘ হতে হবে"));
  else r.a = a;
  if (r.a >= 0 && raw.correctText != null && raw.correctText !== "" && opts[r.a] && normText(opts[r.a]) !== normText(raw.correctText)) r.flags.push("anskey");
  if (!gaps && r.q) for (const f of questionFlags(r.q, opts)) r.flags.push(f);
  return r;
}

/* ---------------- whole file against what already exists ----------------
   ctx = { existing: Map(serial -> questionText), maxSerial: number, byText: Map(normalizedText -> serial) }   mode: "new" | "update" | "replace" */
export function analyse(rows, ctx, mode = "new") {
  const items = rows.map((x) => { const r = normalizeRow(x.raw, x.line); r.rawRow = x.raw; return r; });
  let next = ctx.maxSerial || 0;
  const usedSerial = new Set(), seenText = new Map();
  for (const it of items) it.serialGiven = it.n != null;
  // serials written in the file come first, so auto serials never collide with them
  for (const it of items) if (it.n != null && it.n > next && !ctx.existing.has(it.n)) next = Math.max(next, it.n);
  for (const it of items) {
    if (it.errors.length) continue;
    const exists = it.n != null && ctx.existing.has(it.n);
    if (it.kind === "expl") {
      if (!exists) { it.errors.push("সারি " + toBn(it.line) + ": ক্রম " + toBn(it.n) + "-এর প্রশ্ন পাওয়া যায়নি"); continue; }
      it.act = "expl";
    } else if (it.n == null) { it.act = "new"; it.n = ++next; it.auto = true; }
    else if (exists) {
      it.act = mode === "new" ? "skip" : "update";
      if (mode === "new" && (it.e || it.ref)) it.act = "expl-only"; // keep the question, attach the explanation
    } else it.act = "new";
    if (it.act === "new" || it.act === "update") {
      const key = normText(it.q);
      const other = ctx.byText.get(key);
      if (other != null && other !== it.n) { it.dup = true; it.dupOf = other; }
      else if (seenText.has(key) && seenText.get(key) !== it.n) { it.dup = true; it.dupOf = seenText.get(key); }
      else seenText.set(key, it.n);
    }
    if (it.n != null) {
      if (usedSerial.has(it.n) && it.act !== "expl" && it.act !== "expl-only") { it.errors.push("সারি " + toBn(it.line) + ": ক্রম " + toBn(it.n) + " ফাইলে একাধিকবার আছে"); continue; }
      if (it.act === "new" || it.act === "update") usedSerial.add(it.n);
    }
  }
  const sum = { total: items.length, new: 0, update: 0, withExpl: 0, noExpl: 0, expl: 0, dup: 0, bad: 0, skip: 0, flagged: 0 };
  for (const it of items) {
    if (it.errors.length) { sum.bad++; continue; }
    if (it.dup) { sum.dup++; continue; }
    if (it.act === "new") { sum.new++; if (it.flags.length) sum.flagged++; (it.e ? sum.withExpl++ : sum.noExpl++); }
    else if (it.act === "update") { sum.update++; if (it.flags.length) sum.flagged++; if (it.e) sum.withExpl++; }
    else if (it.act === "expl" || it.act === "expl-only") { sum.expl++; sum.withExpl += it.e ? 1 : 0; }
    else if (it.act === "skip") sum.skip++;
  }
  return { items, sum };
}

/** rows the Worker needs: only the ones that will be written */
export function toPayload(items, opts = {}) {
  const out = [];
  for (const it of items) {
    if (it.errors.length || it.dup || it.act === "skip" || !it.act) continue;
    const row = { act: it.act === "expl-only" ? "expl" : it.act, n: it.n };
    if (row.act === "new" || row.act === "update") { row.q = it.q; row.o = it.o; row.a = it.a; if (it.flags.length) row.f = it.flags; }
    if (it.e !== "" || it.ref !== "" || opts.replace) { row.e = it.e; row.ref = it.ref; }
    row.free = it.free == null ? null : !!it.free;
    row.st = it.status || "";
    out.push(row);
  }
  return out;
}

/** the Worker re-checks every canonical row with the same rules; returns {error?, row?} */
export function checkPayloadRow(p) {
  if (!p || typeof p !== "object") return { error: "bad_row" };
  if (!["new", "update", "expl"].includes(p.act)) return { error: "bad_act" };
  if (!Number.isInteger(p.n) || p.n < 1 || p.n > 9999999) return { error: "bad_serial" };
  const out = { act: p.act, n: p.n };
  if (p.act !== "expl") {
    const raw = { question: p.q, options: Array.isArray(p.o) ? p.o : [], correct: LETTERS[p.a] };
    const r = normalizeRow(raw, 0);
    if (r.errors.length) return { error: "bad_question" };
    out.q = r.q; out.o = r.o; out.a = r.a;
    out.f = r.flags.slice();
    if (Array.isArray(p.f)) for (const f of p.f) if (typeof f === "string" && /^[a-z]{2,12}$/.test(f) && !out.f.includes(f)) out.f.push(f);
  }
  if (p.e != null) {
    const e = stripHtml(String(p.e)).replace(/[ \t]+/g, " ").trim();
    if (e.length > LIMITS.explanation) return { error: "explanation_too_long" };
    out.e = e;
  }
  if (p.ref != null) { out.ref = clean(stripHtml(String(p.ref))).slice(0, LIMITS.reference); }
  out.free = p.free == null ? null : !!p.free;
  out.st = p.st === "reviewed" ? "reviewed" : p.st === "draft" ? "draft" : "";
  return { row: out };
}

/** CSV with only the failing rows plus a Bangla "সমস্যা" column, so it can be fixed and uploaded again */
export function errorCsv(items) {
  const cell = (s) => '"' + String(s == null ? "" : s).replace(/"/g, '""') + '"';
  const out = [CSV_HEADER.concat("সমস্যা").join(",")];
  for (const it of items) {
    if (!it.errors.length) continue;
    const raw = it.rawRow || {};
    const o = raw.options || [];
    out.push([raw.serial, raw.question, o[0], o[1], o[2], o[3], raw.correct != null ? raw.correct : raw.correctText, raw.explanation, raw.reference, raw.free, raw.status, it.errors.map((e) => e.replace(/^সারি [০-৯]+: /, "")).join("; ")].map(cell).join(","));
  }
  return "\uFEFF" + out.join("\n") + "\n";
}

/** export in the same template format (used for per-subject export) */
export function toTemplateCsv(list) {
  const cell = (s) => '"' + String(s == null ? "" : s).replace(/"/g, '""') + '"';
  const out = [CSV_HEADER.join(",")];
  for (const x of list) out.push([x.n, x.q, x.o[0], x.o[1], x.o[2], x.o[3], LETTERS[x.a], x.e || "", x.ref || "", x.free ? "হ্যাঁ" : "না", x.st === "reviewed" ? "যাচাইকৃত" : x.e ? "খসড়া" : ""].map(cell).join(","));
  return "\uFEFF" + out.join("\n") + "\n";
}
