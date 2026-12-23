/* Admin tabs: add questions in bulk, explanations, ads, and editable site texts. (Split from admin.js to keep files short.) */
import { h, icon, bn, fmtDate, toast, confirmBox, downloadFile, LETTERS, norm, pct } from "../util.js";
import { S, loadAll, loadSubject, subjectKeys, subjectName, getQ, addAdminQuestion, dropAdminQuestion, refreshOverride, setting, adsConfig } from "../data.js";
import { setTexts, parseTexts } from "../texts.js";
import { parseQuestionFile, markDuplicates, normalizeItem, parseExplanationFile } from "../importer.js";
import { renderSlot, slotUsable } from "../ads.js";

const readText = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsText(file); });
const readDataUrl = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
const chunk = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };
const MAX_FILE = 3_000_000;

function fileOrPaste(label, accept, onText) {
  const ta = h("textarea", { rows: 6, placeholder: "এখানে পেস্ট করুন, অথবা নিচের বোতাম দিয়ে ফাইল বেছে নিন", "aria-label": label, style: { fontFamily: "monospace", fontSize: "0.85rem" } });
  const file = h("input", { type: "file", accept, class: "hide", onchange: async (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > MAX_FILE) return toast("ফাইল ৩ এমবির বেশি। ভাগ করে দিন", "err");
    ta.value = await readText(f); e.target.value = ""; onText(ta.value);
  } });
  const pickBtn = h("button", { class: "btn btn-sm", type: "button", onclick: () => file.click() }, h("span", { html: icon("upload") }), "ফাইল বেছে নিন");
  return { ta, file, pickBtn };
}

/* ======================================================================
   নতুন প্রশ্ন: batch upload + one-by-one
   ====================================================================== */
export async function addTab(box, ctx) {
  const keys = subjectKeys();
  const subjSel = h("select", { "aria-label": "বিষয়" }, keys.map((k) => h("option", { value: k }, subjectName(k))));
  const preview = h("div", { style: { marginTop: "1rem" } });
  let parsed = null;
  const fp = fileOrPaste("প্রশ্নের ফাইল", ".json,.csv,.tsv,.txt,application/json,text/csv", () => check());
  const skipDup = h("input", { type: "checkbox", checked: true });

  async function check() {
    preview.innerHTML = "";
    if (!fp.ta.value.trim()) return toast("আগে ফাইল বা লেখা দিন", "err");
    const key = subjKey();
    await loadSubject(key);
    parsed = parseQuestionFile(fp.ta.value);
    if (parsed.fatal) return preview.append(h("p", { class: "notice" }, parsed.fatal));
    markDuplicates(parsed.items, S.subjects[key].list);
    draw();
  }
  const subjKey = () => subjSel.value;

  function draw() {
    preview.innerHTML = "";
    const ok = parsed.items.filter((x) => x.row), bad = parsed.items.filter((x) => x.error), dup = ok.filter((x) => x.dup);
    const toAdd = ok.filter((x) => !(skipDup.checked && x.dup));
    preview.append(h("div", { class: "row" }, h("span", { class: "chip ok" }, "ঠিক আছে " + bn(ok.length - dup.length)), h("span", { class: "chip warn" }, "আগে থেকেই আছে " + bn(dup.length)), h("span", { class: "chip bad" }, "ভুল আছে " + bn(bad.length))));
    if (bad.length) preview.append(h("div", { class: "panel", style: { margin: "0.8rem 0" } }, h("b", {}, "যে সারিগুলোতে ভুল আছে (ঠিক করে আবার দিন)"), h("ul", { class: "small", style: { margin: "0.4rem 0 0", paddingLeft: "1.1rem" } }, bad.slice(0, 30).map((x) => h("li", {}, "সারি " + bn(x.line) + ": " + x.error)), bad.length > 30 ? h("li", {}, "…আরও " + bn(bad.length - 30) + "টি") : null)));
    if (ok.length) {
      preview.append(h("p", { class: "muted small", style: { marginTop: "0.8rem" } }, "প্রথম কয়েকটি প্রশ্নের নমুনা (সঠিক উত্তর সবুজ):"),
        h("div", { class: "ruled" }, ok.slice(0, 5).map((x) => h("div", { class: "q nonum" }, h("p", { class: "q-text" }, x.row.q + (x.dup ? "  [আগে আছে]" : "")),
          h("div", { class: "q-side" }, x.row.o.map((t, i) => h("div", { class: "opt " + (i === x.row.a ? "correct" : "dim") }, h("span", { class: "bubble" }, h("b", {}, LETTERS[i])), h("span", { class: "t" }, t)))), x.row.e ? h("p", { class: "muted small" }, "ব্যাখ্যা: " + x.row.e) : null))));
      preview.append(h("label", { class: "check", style: { margin: "0.8rem 0" } }, skipDup, h("span", { class: "bubble" }, h("b", {}, "✓")), "আগে থেকে থাকা প্রশ্ন বাদ দিন"));
      skipDup.onchange = draw;
      preview.append(h("button", { class: "btn btn-primary", type: "button", disabled: !toAdd.length, onclick: () => doImport(toAdd.map((x) => x.row)) }, h("span", { html: icon("plus") }), bn(toAdd.length) + "টি প্রশ্ন যোগ করুন"));
    }
  }

  async function doImport(rows) {
    const key = subjKey();
    if (!(await confirmBox("প্রশ্ন যোগ করবেন?", bn(rows.length) + "টি প্রশ্ন " + subjectName(key) + " বিষয়ে যোগ হবে এবং ছাত্ররা সঙ্গে সঙ্গে দেখতে পাবে।", "যোগ করুন", "ফিরে যাই"))) return;
    await loadSubject(key);
    let n = Math.max(0, ...S.subjects[key].list.map((q) => q.n));
    const items = {};
    for (const r of rows) { n++; items[`${key}-${n}`] = { q: r.q, o: r.o, a: r.a, ...(r.e ? { e: r.e } : {}), added: true, k: key, n, verified: true }; }
    try {
      for (const part of chunk(Object.entries(items), 300)) await ctx.call("/api/admin/overrides/import", { method: "POST", body: { items: Object.fromEntries(part) } });
    } catch (e) { return toast(ctx.errText(e), "err"); }
    for (const [id, ov] of Object.entries(items)) { S.overrides[id] = ov; addAdminQuestion(id, ov); }
    toast(bn(rows.length) + "টি প্রশ্ন যোগ হয়েছে");
    preview.innerHTML = ""; preview.append(h("div", { class: "notice info" }, bn(rows.length) + "টি প্রশ্ন যোগ হয়েছে। ", h("button", { class: "btn btn-sm", type: "button", onclick: () => ctx.goto("questions", { status: "added" }) }, "যোগ করা প্রশ্ন দেখুন")));
    fp.ta.value = ""; parsed = null;
  }

  /* one question by hand */
  const mq = h("textarea", { rows: 3, placeholder: "প্রশ্ন", "aria-label": "প্রশ্ন" });
  const mo = LETTERS.map((l) => h("input", { type: "text", placeholder: "অপশন " + l, "aria-label": "অপশন " + l }));
  let mAns = 0;
  const mr = LETTERS.map((l, i) => h("label", { class: "check" }, h("input", { type: "radio", name: "man-ans", checked: i === 0, onchange: () => (mAns = i) }), h("span", { class: "bubble" }, h("b", {}, l)), "সঠিক"));
  const me = h("textarea", { rows: 2, placeholder: "ব্যাখ্যা (ঐচ্ছিক)", "aria-label": "ব্যাখ্যা" });
  const mmsg = h("p", { class: "notice hide" });
  const addOne = async () => {
    mmsg.classList.add("hide");
    const r = normalizeItem({ question: mq.value, options: mo.map((i) => i.value), answer: LETTERS[mAns], explanation: me.value });
    if (r.error) { mmsg.textContent = r.error; mmsg.classList.remove("hide"); return; }
    const key = subjKey();
    await loadSubject(key);
    if (markDuplicates([{ row: r.row }], S.subjects[key].list)[0].dup && !(await confirmBox("একই প্রশ্ন আগে আছে", "এই প্রশ্নের লেখা আগে থেকেই আছে। তবুও যোগ করবেন?", "যোগ করুন", "না"))) return;
    const n = Math.max(0, ...S.subjects[key].list.map((q) => q.n)) + 1, id = `${key}-${n}`;
    const ov = { q: r.row.q, o: r.row.o, a: r.row.a, ...(r.row.e ? { e: r.row.e } : {}), added: true, k: key, n, verified: true };
    try { await ctx.call("/api/admin/override/" + id, { method: "PUT", body: ov }); } catch (e) { mmsg.textContent = ctx.errText(e); mmsg.classList.remove("hide"); return; }
    S.overrides[id] = ov; addAdminQuestion(id, ov);
    mq.value = ""; mo.forEach((i) => (i.value = "")); me.value = "";
    toast("প্রশ্ন যোগ হয়েছে (" + id + ")");
  };

  const sampleJson = () => downloadFile("questions-sample.json", JSON.stringify([
    { question: "মানবদেহে রক্তের গ্রুপ আবিষ্কার করেন কে?", options: { "ক": "কার্ল ল্যান্ডস্টেইনার", "খ": "লুই পাস্তুর", "গ": "রবার্ট হুক", "ঘ": "জেমস ওয়াটসন" }, correctOption: "ক", explanation: "১৯০১ সালে কার্ল ল্যান্ডস্টেইনার ABO রক্তের গ্রুপ আবিষ্কার করেন।" },
    { question: "Choose the correct spelling.", options: ["Recieve", "Receive", "Receeve", "Receve"], answer: "খ" },
  ], null, 1));
  const sampleCsv = () => downloadFile("questions-sample.csv", "\uFEFFquestion,ক,খ,গ,ঘ,answer,explanation\n\"পানির রাসায়নিক সংকেত কী?\",H2O,CO2,NaCl,O2,ক,\"দুটি হাইড্রোজেন ও একটি অক্সিজেন পরমাণু\"\n", "text/csv");

  box.append(h("div", { class: "cards2" },
    h("div", { class: "panel" }, h("h3", {}, "ফাইল থেকে একসঙ্গে অনেক প্রশ্ন"),
      h("p", { class: "muted small" }, "JSON বা CSV ফাইল দিন। প্রতিটি প্রশ্নে প্রশ্ন, চারটি অপশন ও সঠিক উত্তর (ক/খ/গ/ঘ বা A/B/C/D) থাকতে হবে, ব্যাখ্যা থাকলে ভালো। আগে পরীক্ষা করে দেখানো হবে, তারপর আপনি নিশ্চিত করলে যোগ হবে। আপনার আগের ফাইলের ফরম্যাটও (serial, question, options, correctOption) চলবে।"),
      h("div", { class: "field" }, h("label", {}, "বিষয়"), subjSel), fp.ta,
      h("div", { class: "row", style: { marginTop: "0.6rem" } }, fp.pickBtn, fp.file, h("button", { class: "btn btn-brand btn-sm", type: "button", onclick: check }, "পরীক্ষা করুন"),
        h("button", { class: "btn btn-sm btn-ghost", type: "button", onclick: sampleJson }, "JSON নমুনা"), h("button", { class: "btn btn-sm btn-ghost", type: "button", onclick: sampleCsv }, "CSV নমুনা")),
      preview),
    h("div", { class: "panel" }, h("h3", {}, "একটি প্রশ্ন হাতে যোগ করুন"),
      h("p", { class: "muted small" }, "উপরের বিষয়টিতেই যোগ হবে।"),
      h("div", { class: "field" }, mq), mo.map((i) => h("div", { class: "field", style: { marginBottom: "0.4rem" } }, i)), h("div", { class: "checks", style: { margin: "0.6rem 0" } }, mr), h("div", { class: "field" }, me), mmsg,
      h("button", { class: "btn btn-primary", type: "button", onclick: addOne }, h("span", { html: icon("plus") }), "প্রশ্ন যোগ করুন"))),
    h("p", { class: "muted small", style: { marginTop: "1rem" } }, "যোগ করা প্রশ্ন ডেটাবেসে থাকে। স্থায়ীভাবে GitHub-এ রাখতে “ডেটা ও ব্যাকআপ” থেকে সংশোধিত ফাইল নামিয়ে data ফোল্ডারে বসান।"));
}

/* ======================================================================
   ব্যাখ্যা: requests from students, bulk upload, export of questions without explanation
   ====================================================================== */
export async function explTab(box, ctx) {
  await loadAll();
  let reqs = [];
  try { const r = await ctx.call("/api/admin/reports?status=open"); reqs = r.items.filter((x) => x.reason === "need_explanation"); } catch {}
  const byQ = new Map();
  for (const r of reqs) byQ.set(r.qid, (byQ.get(r.qid) || []).concat(r));

  const stat = subjectKeys().map((k) => { const l = S.subjects[k].list; const n = l.filter((q) => q.e).length; return h("div", { class: "sbar" }, h("span", {}, subjectName(k)), h("div", { class: "bar" }, h("i", { style: { width: pct(n, l.length) + "%" } })), h("span", { class: "small" }, bn(n) + "/" + bn(l.length))); });

  async function saveMany(items) {
    for (const part of chunk(Object.entries(items), 200)) await ctx.call("/api/admin/explanations", { method: "POST", body: { items: Object.fromEntries(part) } });
    for (const [id, e] of Object.entries(items)) { S.overrides[id] = { ...(S.overrides[id] || {}), ...(e ? { e } : {}) }; if (!e) delete S.overrides[id].e; refreshOverride(id); }
  }

  const reqBox = h("div");
  if (!byQ.size) reqBox.append(h("p", { class: "muted" }, "এখন কোনো ছাত্র ব্যাখ্যা চায়নি।"));
  for (const [qid, list] of byQ) {
    const q = getQ(qid);
    if (!q) continue;
    const ta = h("textarea", { rows: 3, placeholder: "ব্যাখ্যা লিখুন", "aria-label": "ব্যাখ্যা" }); ta.value = q.e || "";
    reqBox.append(h("div", { class: "panel", style: { marginBottom: "0.7rem" } },
      h("div", { class: "row" }, h("b", {}, qid), h("span", { class: "chip bad" }, bn(list.length) + " জন চেয়েছে")),
      h("p", { lang: q.lang, style: { fontFamily: "var(--font-paper)", margin: "0.4rem 0" } }, q.q), h("p", { class: "small" }, "সঠিক উত্তর: " + LETTERS[q.a] + ". " + q.o[q.a]), ta,
      h("div", { class: "row", style: { marginTop: "0.5rem" } }, h("button", { class: "btn btn-sm btn-brand", type: "button", onclick: async (e) => {
        if (!ta.value.trim()) return toast("ব্যাখ্যা লিখুন", "err");
        e.currentTarget.disabled = true;
        try { await saveMany({ [qid]: ta.value }); for (const r of list) await ctx.call("/api/admin/reports/" + r.id, { method: "PATCH", body: { status: "resolved" } }); } catch (er) { e.currentTarget.disabled = false; return toast(ctx.errText(er), "err"); }
        toast("ব্যাখ্যা সংরক্ষিত"); ctx.goto("expl");
      } }, "সংরক্ষণ"))));
  }

  /* bulk upload */
  const prev = h("div", { style: { marginTop: "0.8rem" } });
  const fp = fileOrPaste("ব্যাখ্যার ফাইল", ".json,.csv,.tsv,.txt,application/json,text/csv", () => check());
  let parsed = null;
  function check() {
    prev.innerHTML = "";
    parsed = parseExplanationFile(fp.ta.value);
    const ids = Object.keys(parsed.items), unknown = ids.filter((id) => !getQ(id));
    prev.append(h("div", { class: "row" }, h("span", { class: "chip ok" }, "ঠিক " + bn(ids.length - unknown.length)), unknown.length ? h("span", { class: "chip warn" }, "অচেনা আইডি " + bn(unknown.length)) : null, parsed.errors.length ? h("span", { class: "chip bad" }, "ভুল " + bn(parsed.errors.length)) : null));
    if (parsed.errors.length || unknown.length) prev.append(h("ul", { class: "small", style: { paddingLeft: "1.1rem" } }, parsed.errors.slice(0, 15).map((x) => h("li", {}, x)), unknown.slice(0, 15).map((x) => h("li", {}, x + ": এই আইডির প্রশ্ন নেই"))));
    const good = ids.filter((id) => getQ(id));
    if (good.length) prev.append(h("button", { class: "btn btn-primary", type: "button", onclick: async () => {
      try { await saveMany(Object.fromEntries(good.map((id) => [id, parsed.items[id]]))); } catch (e) { return toast(ctx.errText(e), "err"); }
      toast(bn(good.length) + "টি ব্যাখ্যা সংরক্ষিত"); fp.ta.value = ""; prev.innerHTML = ""; ctx.goto("expl");
    } }, bn(good.length) + "টি ব্যাখ্যা সংরক্ষণ করুন"));
  }

  /* export questions without explanations */
  const expSubj = h("select", { "aria-label": "বিষয়" }, keys().map((k) => h("option", { value: k }, subjectName(k))));
  const expN = h("select", { "aria-label": "কতগুলো" }, [50, 100, 200, 500].map((n) => h("option", { value: n }, bn(n) + "টি")));
  function keys() { return subjectKeys(); }
  const exportMissing = () => {
    const list = S.subjects[expSubj.value].list.filter((q) => !q.e && !q.hidden && !q.f.length).slice(0, Number(expN.value));
    if (!list.length) return toast("এই বিষয়ে সব প্রশ্নেই ব্যাখ্যা আছে", "err");
    downloadFile(expSubj.value + "-explanations-todo.json", JSON.stringify(list.map((q) => ({ id: q.id, question: q.q, options: q.o, correctAnswer: LETTERS[q.a] + ". " + q.o[q.a], explanation: "" })), null, 1));
    toast(bn(list.length) + "টি প্রশ্ন নামানো হয়েছে");
  };

  box.append(h("div", { class: "cards2" },
    h("div", { class: "panel" }, h("h3", {}, "ব্যাখ্যা আছে কতটুকু"), stat),
    h("div", { class: "panel" }, h("h3", {}, "ছাত্রদের চাওয়া ব্যাখ্যা (" + bn(byQ.size) + "টি প্রশ্ন)"), h("p", { class: "muted small" }, "ছাত্ররা ভুল উত্তর দেওয়ার পর “ব্যাখ্যা চাই” চাপলে এখানে আসে। বেশি চাওয়া প্রশ্ন আগে লিখলে বেশি কাজে লাগে।"), reqBox),
    h("div", { class: "panel" }, h("h3", {}, "ফাইল থেকে অনেক ব্যাখ্যা একসঙ্গে"),
      h("p", { class: "muted small" }, "JSON এভাবে: {\"biology-12\": \"ব্যাখ্যা…\"} অথবা [{\"id\":\"biology-12\",\"explanation\":\"…\"}]। CSV হলে প্রথম কলামে আইডি, দ্বিতীয়টিতে ব্যাখ্যা।"), fp.ta, h("div", { class: "row", style: { marginTop: "0.6rem" } }, fp.pickBtn, fp.file, h("button", { class: "btn btn-brand btn-sm", type: "button", onclick: check }, "পরীক্ষা করুন")), prev),
    h("div", { class: "panel" }, h("h3", {}, "ব্যাখ্যা ছাড়া প্রশ্ন নামান"), h("p", { class: "muted small" }, "প্রশ্নগুলো একটি ফাইলে নামিয়ে শিক্ষক বা সহকারীকে দিন। ব্যাখ্যা লিখে ফাইলটি উপরের অংশে আবার দিন। কোনো এআই দিয়ে লেখালে প্রকাশের আগে অবশ্যই শিক্ষক দিয়ে যাচাই করুন, কারণ এআই ভুল লিখতে পারে।"),
      h("div", { class: "row" }, expSubj, expN, h("button", { class: "btn btn-sm", type: "button", onclick: exportMissing }, h("span", { html: icon("download") }), "নামান")))));
}

/* ======================================================================
   বিজ্ঞাপন
   ====================================================================== */
const SLOT_INFO = {
  interstitial: ["টেস্ট শুরুর আগে (পূর্ণ পর্দা)", "ছাত্র “টেস্ট শুরু” চাপলে এই বিজ্ঞাপন দেখা যাবে। কয়েক সেকেন্ড পর “শুরু করুন” বোতাম চালু হয়।"],
  home: ["হোম পাতার ব্যানার", "বিষয়ের তালিকার নিচে।"],
  study: ["পড়ার পাতার ব্যানার", "শিখুন তালিকার নিচে ও অনুশীলন শেষের পাতায়।"],
  practice: ["অনুশীলনের মাঝখানে", "প্রতি কয়েকটি প্রশ্ন পর পর। টাইমারওয়ালা টেস্টের ভিতরে কখনও বিজ্ঞাপন দেখানো হয় না।"],
  result: ["ফলাফল পাতার ব্যানার", "টেস্টের ফলাফলের নিচে।"],
};

export async function adsTab(box, ctx) {
  const cur = adsConfig();
  const cfg = JSON.parse(JSON.stringify({ on: cur.on, interstitial: cur.interstitial, practiceEvery: cur.practiceEvery, slots: cur.slots }));
  const bool = (v) => v === true || v === "true";
  const slotFns = {};

  const master = h("input", { type: "checkbox", checked: bool(cfg.on), onchange: (e) => (cfg.on = e.target.checked) });

  function slotPanel(name) {
    const s = (cfg.slots[name] = cfg.slots[name] || { on: false, type: "code", mode: "safe", html: "", image: "", link: "", height: name === "interstitial" ? 250 : 100 });
    const [title, desc] = SLOT_INFO[name];
    const on = h("input", { type: "checkbox", checked: bool(s.on), onchange: (e) => (s.on = e.target.checked) });
    const type = h("select", { onchange: (e) => { s.type = e.target.value; sync(); } }, [["code", "বিজ্ঞাপনের কোড (নেটওয়ার্ক থেকে পাওয়া)"], ["image", "নিজের ছবি ও লিংক"]].map(([v, t]) => h("option", { value: v, selected: (s.type || "code") === v }, t)));
    const mode = h("select", { onchange: (e) => (s.mode = e.target.value) }, [["safe", "নিরাপদ (আলাদা ফ্রেমে, প্রস্তাবিত)"], ["direct", "সরাসরি পাতায় (AdSense ইত্যাদির জন্য)"]].map(([v, t]) => h("option", { value: v, selected: (s.mode || "safe") === v }, t)));
    const html = h("textarea", { rows: 4, placeholder: "<script …></script> বা <ins class=…></ins> — নেটওয়ার্কের দেওয়া কোড এখানে পেস্ট করুন", style: { fontFamily: "monospace", fontSize: "0.82rem" }, oninput: (e) => (s.html = e.target.value) }); html.value = s.html || "";
    const image = h("input", { type: "text", placeholder: "https://… ছবির ঠিকানা", oninput: (e) => (s.image = e.target.value) }); image.value = s.image && !s.image.startsWith("data:") ? s.image : (s.image ? "(আপলোড করা ছবি)" : "");
    const imgFile = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp", class: "hide", onchange: async (e) => {
      const f = e.target.files[0]; if (!f) return;
      if (f.size > 120000) return toast("ছবি ১২০ কেবির বেশি। ছোট করুন, বা ছবির লিংক দিন", "err");
      s.image = await readDataUrl(f); image.value = "(আপলোড করা ছবি)"; toast("ছবি বেছে নেওয়া হয়েছে");
    } });
    const link = h("input", { type: "text", placeholder: "https://… ছবিতে ক্লিক করলে যেখানে যাবে", oninput: (e) => (s.link = e.target.value) }); link.value = s.link || "";
    const height = h("input", { type: "number", min: 50, max: 600, step: 10, oninput: (e) => (s.height = Number(e.target.value)) }); height.value = s.height || 100;
    const codeBox = h("div", {}, h("div", { class: "field" }, h("label", {}, "কোড"), html), h("div", { class: "field" }, h("label", {}, "কীভাবে চলবে"), mode),
      h("p", { class: "small muted" }, "“সরাসরি” মোডে কোডটি আপনার সাইটের ভিতরেই চলে, তাই শুধু নিজের বিশ্বাসযোগ্য নেটওয়ার্কের কোড দিন।"));
    const imgBox = h("div", {}, h("div", { class: "field" }, h("label", {}, "ছবি"), h("div", { class: "row" }, h("div", { class: "grow" }, image), h("button", { class: "btn btn-sm", type: "button", onclick: () => imgFile.click() }, h("span", { html: icon("upload") }), "আপলোড"), imgFile)), h("div", { class: "field" }, h("label", {}, "লিংক"), link));
    const preview = h("div", { style: { marginTop: "0.6rem" } });
    const sync = () => { codeBox.classList.toggle("hide", s.type === "image"); imgBox.classList.toggle("hide", s.type !== "image"); };
    const prevBtn = h("button", { class: "btn btn-sm btn-ghost", type: "button", onclick: () => { preview.innerHTML = ""; if (!slotUsable({ ...s, on: true })) return preview.append(h("p", { class: "notice" }, s.type === "image" ? "ছবির ঠিকানা ও লিংক (https://) দুটোই দিন।" : "কোড ফাঁকা।")); preview.append(renderSlot({ ...s, on: true })); } }, "দেখে নিন");
    sync();
    return h("div", { class: "panel" }, h("h3", {}, title), h("p", { class: "muted small" }, desc),
      h("label", { class: "check", style: { marginBottom: "0.8rem" } }, on, h("span", { class: "bubble" }, h("b", {}, "✓")), "এই জায়গায় বিজ্ঞাপন দেখান"),
      h("div", { class: "field" }, h("label", {}, "ধরন"), type), codeBox, imgBox, h("div", { class: "field" }, h("label", {}, "উচ্চতা (পিক্সেল)"), height),
      name === "interstitial" ? h("div", { class: "row", style: { alignItems: "start" } },
        h("div", { class: "field" }, h("label", {}, "কত সেকেন্ড অপেক্ষা (০-১৫)"), numField(cfg.interstitial, "skipSec", 0, 15)),
        h("div", { class: "field" }, h("label", {}, "পরপর কত মিনিটে একবার (০ = প্রতিবার)"), numField(cfg.interstitial, "everyMin", 0, 240))) : null,
      name === "practice" ? h("div", { class: "field" }, h("label", {}, "কয়টি প্রশ্ন পরপর (০ = বন্ধ)"), numField(cfg, "practiceEvery", 0, 50)) : null,
      prevBtn, preview);
  }
  function numField(obj, key, min, max) { const el = h("input", { type: "number", min, max, oninput: (e) => (obj[key] = Math.min(max, Math.max(min, Number(e.target.value) || 0))) }); el.value = obj[key] ?? 0; return el; }

  const save = h("button", { class: "btn btn-primary", type: "button", onclick: async () => {
    const out = JSON.stringify({ on: !!cfg.on, interstitial: { skipSec: cfg.interstitial.skipSec, everyMin: cfg.interstitial.everyMin }, practiceEvery: cfg.practiceEvery || 0, slots: cfg.slots });
    if (out.length > 59000) return toast("বিজ্ঞাপনের কোড বা ছবি অনেক বড়। ছোট করুন", "err");
    for (const [n, s] of Object.entries(cfg.slots)) if (s.on && s.type === "image" && !(/^https:\/\//i.test(s.link || ""))) return toast(SLOT_INFO[n][0] + ": ছবির লিংক https:// দিয়ে শুরু হতে হবে", "err");
    try { await ctx.call("/api/admin/settings", { method: "PUT", body: { ads: out } }); } catch (e) { return toast(e.message.endsWith("_too_large") ? "বিজ্ঞাপনের তথ্য অনেক বড়" : ctx.errText(e), "err"); }
    S.settings.ads = out; toast(cfg.on ? "বিজ্ঞাপন সংরক্ষিত ও চালু আছে" : "সংরক্ষিত। বিজ্ঞাপন এখন বন্ধ আছে");
  } }, "সংরক্ষণ করুন");

  box.append(
    h("div", { class: "panel ink", style: { marginBottom: "1rem" } }, h("h3", {}, "বিজ্ঞাপনের মূল সুইচ"),
      h("label", { class: "check" }, master, h("span", { class: "bubble" }, h("b", {}, "✓")), "বিজ্ঞাপন চালু রাখুন (বন্ধ করলে সব জায়গা থেকে একসঙ্গে সরে যায়)"),
      h("p", { class: "muted small", style: { marginTop: "0.6rem" } }, "আপনার বিজ্ঞাপন নেটওয়ার্কের (যেমন Google AdSense) নিয়ম মেনে চলুন। ছাত্রদের ক্লিক করতে বলা বা ভুল করে ক্লিক করানোর মতো নকশা নেটওয়ার্ক নিষিদ্ধ করে। AdSense-এর ads.txt ফাইলটি রিপোজিটরির মূল ফোল্ডারে রাখতে হয়।")),
    h("div", { class: "cards2" }, Object.keys(SLOT_INFO).map(slotPanel)),
    h("div", { style: { marginTop: "1rem" } }, save));
}

/* ======================================================================
   লেখা পরিবর্তন: every sentence on the site
   ====================================================================== */
export async function textsTab(box, ctx) {
  let catalog;
  try { catalog = await (await fetch("data/texts-catalog.json", { cache: "no-cache" })).json(); } catch { return box.append(h("p", { class: "notice" }, "লেখার তালিকা (data/texts-catalog.json) লোড করা যায়নি।")); }
  const map = { ...parseTexts(setting("texts", "")) };
  const inputs = new Map();
  const counter = h("b", {});
  const search = h("input", { type: "search", placeholder: "খুঁজুন (আসল লেখা বা আপনার লেখা)", "aria-label": "খুঁজুন" });
  const groupsBox = h("div");
  const changedCount = () => Object.keys(map).length;
  const paintCount = () => (counter.textContent = bn(changedCount()) + "টি লেখা বদলানো আছে");

  for (const g of catalog.groups) {
    const rows = g.items.map((orig) => {
      const long = orig.length > 70 || orig.includes("\n");
      const el = h(long ? "textarea" : "input", { type: long ? undefined : "text", rows: long ? 2 : undefined, "aria-label": orig });
      el.value = map[orig] != null ? map[orig] : orig;
      const reset = h("button", { class: "btn btn-sm btn-ghost", type: "button", title: "আগের লেখা ফিরিয়ে আনুন", onclick: () => { el.value = orig; delete map[orig]; row.classList.remove("edited"); paintCount(); } }, "আগেরটি");
      const warn = h("span", { class: "small", style: { color: "var(--warn)" } });
      const row = h("div", { class: "trow" + (map[orig] != null ? " edited" : ""), dataset: { s: norm(orig + " " + (map[orig] || "")) } },
        h("div", { class: "orig small muted" }, orig), h("div", { class: "row", style: { flexWrap: "nowrap", alignItems: "start" } }, h("div", { class: "grow" }, el), reset), warn);
      el.addEventListener("input", () => {
        const v = el.value;
        if (!v.trim() || v === orig) { delete map[orig]; row.classList.remove("edited"); warn.textContent = ""; }
        else {
          map[orig] = v; row.classList.add("edited");
          const need = [...orig.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((k) => !v.includes("{" + k + "}"));
          warn.textContent = need.length ? "সতর্কতা: " + need.map((k) => "{" + k + "}").join(", ") + " বাদ পড়েছে। এটি সংখ্যা বা নাম দেখানোর জায়গা, রাখুন।" : "";
        }
        row.dataset.s = norm(orig + " " + v); paintCount();
      });
      inputs.set(orig, el);
      return row;
    });
    groupsBox.append(h("details", { class: "tgroup", open: g.id === "js/views/home.js" ? "" : null }, h("summary", {}, g.label + " (" + bn(g.items.length) + ")"), rows));
  }
  search.addEventListener("input", () => {
    const q = norm(search.value);
    groupsBox.querySelectorAll(".trow").forEach((r) => r.classList.toggle("hide", !!q && !r.dataset.s.includes(q)));
    if (q) groupsBox.querySelectorAll("details").forEach((d) => (d.open = true));
  });
  const save = h("button", { class: "btn btn-primary", type: "button", onclick: async () => {
    const out = JSON.stringify(map);
    if (out.length > 149000) return toast("অনেক বেশি লেখা বদলানো হয়েছে, কিছু আগের অবস্থায় ফেরান", "err");
    try { await ctx.call("/api/admin/settings", { method: "PUT", body: { texts: out } }); } catch (e) { return toast(ctx.errText(e), "err"); }
    S.settings.texts = out; setTexts(map); window.dispatchEvent(new Event("mpb:settings"));
    toast("সংরক্ষিত। ছাত্ররা নতুন লেখা দেখবে");
  } }, "সংরক্ষণ করুন");
  const clear = h("button", { class: "btn btn-danger btn-sm", type: "button", onclick: async () => {
    if (!(await confirmBox("সব লেখা আগের অবস্থায় ফেরাবেন?", "আপনার বদলানো সব লেখা মুছে মূল লেখা ফিরে আসবে।", "ফেরান", "না", true))) return;
    try { await ctx.call("/api/admin/settings", { method: "PUT", body: { texts: "" } }); } catch (e) { return toast(ctx.errText(e), "err"); }
    S.settings.texts = ""; setTexts({}); toast("মূল লেখা ফিরে এসেছে"); ctx.goto("texts");
  } }, "সব মূল অবস্থায় ফেরান");
  paintCount();
  box.append(h("p", { class: "muted" }, "সাইটের প্রতিটি লেখা এখান থেকে বদলানো যায়। ডান পাশের ঘরে নতুন লেখা দিন, শেষে সংরক্ষণ চাপুন। {n} এর মতো চিহ্ন সংখ্যা বা নাম দেখানোর জায়গা, ওগুলো রেখে দিন।"),
    h("div", { class: "row", style: { margin: "0.6rem 0" } }, h("div", { class: "grow" }, search), counter, save, clear), groupsBox,
    h("div", { style: { marginTop: "1rem" } }, h("button", { class: "btn btn-primary", type: "button", onclick: () => save.click() }, "সংরক্ষণ করুন")),
    h("p", { class: "muted small", style: { marginTop: "1rem" } }, "পদার্থ ও রসায়নের সূত্রের নোট data/notes.json ফাইলে আছে। সাইটের নাম, লোগো, ট্যাগলাইন, ডেভেলপারের তথ্য “সাইট সেটিংস” থেকে বদলান।"));
}
