/* Admin tabs: ONE-FILE upload of questions with explanations, the explanation manager, ads, and editable site texts. (Split from admin.js to keep files short.) */
import { h, icon, bn, fmtDate, toast, confirmBox, downloadFile, LETTERS, norm, pct } from "../util.js";
import { S, loadAll, loadSubject, loadRemote, subjectKeys, subjectName, getQ, refreshOverride, setting, adsConfig, explFor } from "../data.js";
import { setTexts, parseTexts } from "../texts.js";
import { TEMPLATE_CSV, TEMPLATE_JSON, readFile, analyse, toPayload, errorCsv, toTemplateCsv, normText, LIMITS, FLAG_TEXT } from "../importer.js";
import { renderSlot, slotUsable } from "../ads.js";

const readText = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsText(file); });
const readDataUrl = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
const chunk = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };
const MAX_FILE = 3_000_000;
const JOB = "mpb-import-job";
const jobRead = () => { try { return JSON.parse(localStorage.getItem(JOB) || "null"); } catch { return null; } };
const jobWrite = (j) => { try { if (j) localStorage.setItem(JOB, JSON.stringify(j)); else localStorage.removeItem(JOB); } catch { /* storage full or blocked: the upload still works, only "resume" is lost */ } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** make the site see what was just uploaded: new manifest, reload the subject, forget cached explanations */
async function refreshAfterImport(subject) {
  await loadRemote();
  S.xdone = new Set(); S.expl = {}; S.xlocked = new Set();
  const sub = S.subjects[subject];
  if (sub) { sub.list = null; sub.byId = new Map(); sub.loading = null; await loadSubject(subject); }
}

function fileOrPaste(label, accept, onText) {
  const ta = h("textarea", { rows: 6, placeholder: "এখানে পেস্ট করুন, অথবা নিচের বোতাম দিয়ে ফাইল বেছে নিন", "aria-label": label, style: { fontFamily: "monospace", fontSize: "0.85rem" } });
  const file = h("input", { type: "file", accept, class: "hide", onchange: async (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > MAX_FILE) return toast("ফাইল ৩ এমবির বেশি। ভাগ করে দিন", "err");
    ta.value = await readText(f); e.target.value = ""; onText(ta.value, f.name);
  } });
  const pickBtn = h("button", { class: "btn btn-sm", type: "button", onclick: () => file.click() }, h("span", { html: icon("upload") }), "ফাইল বেছে নিন");
  return { ta, file, pickBtn };
}

/* ======================================================================
   প্রশ্ন ও ব্যাখ্যা আপলোড (এক ফাইলে প্রশ্ন + ব্যাখ্যা)
   ====================================================================== */
const MODE_TEXT = { new: "শুধু নতুনগুলো যোগ করুন (প্রস্তাবিত)", update: "বিদ্যমান প্রশ্নও আপডেট করুন", replace: "প্রতিস্থাপন করুন (ব্যাখ্যাও ফাঁকা হলে মুছবে)" };
const ACT_LABEL = { new: ["নতুন", "ok"], update: ["আপডেট", "warn"], expl: ["শুধু ব্যাখ্যা", "ok"], "expl-only": ["শুধু ব্যাখ্যা", "ok"], skip: ["আগে থেকে আছে", ""] };

export async function uploadTab(box, ctx) {
  const st = { subject: subjectKeys()[0], mode: "new", name: "", analysis: null, reviewed: false, reviewer: "", rights: false, running: false };
  const keys = subjectKeys();
  const subjSel = h("select", { "aria-label": "বিষয়", onchange: () => { st.subject = subjSel.value; check(); } }, keys.map((k) => h("option", { value: k }, subjectName(k))));
  const modeSel = h("select", { "aria-label": "পদ্ধতি", onchange: () => { st.mode = modeSel.value; check(); } }, Object.entries(MODE_TEXT).map(([v, l]) => h("option", { value: v }, l)));
  const fp = fileOrPaste("প্রশ্ন ও ব্যাখ্যার ফাইল", ".csv,.json,.tsv,.txt,text/csv,application/json", (text, name) => { st.name = name || ""; check(); });
  fp.ta.addEventListener("input", () => { st.name = ""; clearTimeout(fp.t); fp.t = setTimeout(check, 350); });
  const preview = h("div", { style: { marginTop: "0.8rem" } }), history = h("div"), resumeBox = h("div");
  const rightsIn = h("input", { type: "checkbox", onchange: (e) => { st.rights = e.target.checked; sync(); } });
  const revIn = h("input", { type: "checkbox", onchange: (e) => { st.reviewed = e.target.checked; revName.disabled = !st.reviewed; sync(); } });
  const revName = h("input", { type: "text", placeholder: "যাচাইকারীর নাম (যেমন: ডা. রহমান)", disabled: true, maxlength: 60, oninput: (e) => { st.reviewer = e.target.value; sync(); } });
  const go = h("button", { class: "btn btn-primary", type: "button", disabled: true, onclick: () => start() }, h("span", { html: icon("upload") }), "আপলোড শুরু করুন");
  const bar = h("div", { class: "bar hide", style: { height: "10px", margin: "0.6rem 0" } }, h("i", { style: { width: "0%" } })), status = h("p", { class: "muted small" });
  const sync = () => { go.disabled = st.running || !st.analysis || !st.analysis.payload.length || !st.rights || (st.reviewed && !st.reviewer.trim()); };

  async function context() {
    await loadSubject(st.subject);
    const list = S.subjects[st.subject].list || [];
    const existing = new Map(), byText = new Map();
    let maxSerial = 0;
    for (const q of list) { existing.set(q.n, q.q); byText.set(normText(q.q), q.n); if (q.n > maxSerial) maxSerial = q.n; }
    return { existing, byText, maxSerial };
  }
  async function check() {
    preview.innerHTML = ""; st.analysis = null; sync();
    const text = fp.ta.value.trim();
    if (!text) return;
    const rd = readFile(text);
    if (rd.fatal) return preview.append(h("p", { class: "notice" }, rd.fatal));
    if (rd.rows.length > LIMITS.rows) return preview.append(h("p", { class: "notice" }, `একসঙ্গে সর্বোচ্চ ${bn(LIMITS.rows)}টি সারি আপলোড করা যায় (ফাইলে আছে ${bn(rd.rows.length)}টি)। ফাইল ভাগ করে দিন।`));
    const cx = await context();
    const a = analyse(rd.rows, cx, st.mode);
    a.payload = toPayload(a.items, { replace: st.mode === "replace" });
    a.cx = cx; st.analysis = a;
    draw(a); sync();
  }
  function draw(a) {
    preview.innerHTML = "";
    const s = a.sum;
    const chip = (n, l, k) => (n ? h("span", { class: "chip " + (k || "") }, bn(n) + " " + l) : null);
    preview.append(h("div", { class: "row wrap", style: { gap: "0.4rem" } },
      chip(s.new, "নতুন প্রশ্ন", "ok"), chip(s.withExpl, "ব্যাখ্যা সহ", "ok"), chip(s.noExpl, "ব্যাখ্যা ছাড়া", "warn"), chip(s.update, "বিদ্যমান আপডেট", "warn"), chip(s.expl, "শুধু ব্যাখ্যা যোগ", "ok"),
      chip(s.dup, "ডুপ্লিকেট (বাদ)", "bad"), chip(s.flagged, "সমস্যাযুক্ত (লুকানো থাকবে)", "warn"), chip(s.skip, "আগে থেকে আছে (বাদ)", ""), chip(s.bad, "ত্রুটি (বাদ)", "bad")));
    const bads = a.items.filter((x) => x.errors.length);
    if (bads.length) {
      preview.append(h("div", { class: "panel", style: { margin: "0.7rem 0" } }, h("b", {}, "যেসব সারি আপলোড হবে না"),
        h("ul", { class: "small", style: { paddingLeft: "1.1rem", maxHeight: "9rem", overflow: "auto" } }, bads.slice(0, 60).flatMap((x) => x.errors.map((e) => h("li", {}, e)))),
        h("button", { class: "btn btn-sm", type: "button", onclick: () => downloadFile("errors.csv", errorCsv(a.items), "text/csv;charset=utf-8") }, h("span", { html: icon("download") }), "ত্রুটিযুক্ত সারির CSV নামান")));
    }
    const rows = h("tbody");
    for (const it of a.items.slice(0, 150)) {
      const lab = it.errors.length ? ["ত্রুটি", "bad"] : it.dup ? ["ডুপ্লিকেট", "bad"] : ACT_LABEL[it.act] || ["", ""];
      const old = it.act === "update" && a.cx.existing.get(it.n);
      rows.append(h("tr", {},
        h("td", {}, bn(it.line)), h("td", {}, it.n != null ? bn(it.n) + (it.auto ? "*" : "") : "—"),
        h("td", { style: { maxWidth: "26rem" } }, (it.q || "").slice(0, 110) || h("i", { class: "muted" }, "(শুধু ব্যাখ্যা)"),
          old && old !== it.q ? h("div", { class: "small muted" }, "আগে: " + old.slice(0, 90)) : null,
          it.flags.length ? h("div", { class: "small", style: { color: "var(--warn)" } }, it.flags.map((f) => FLAG_TEXT[f] || f).join("; ")) : null,
          it.warnings.length ? h("div", { class: "small muted" }, it.warnings.map((w) => w.replace(/^সারি [০-৯]+: /, "")).join("; ")) : null),
        h("td", {}, it.a >= 0 ? LETTERS[it.a] : "—"), h("td", {}, it.e ? "✓" : "—"), h("td", {}, h("span", { class: "chip " + lab[1] }, lab[0]))));
    }
    preview.append(h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, ["সারি", "ক্রম", "প্রশ্ন", "উত্তর", "ব্যাখ্যা", "অবস্থা"].map((x) => h("th", {}, x)))), rows)),
      a.items.length > 150 ? h("p", { class: "muted small" }, `প্রথম ১৫০টি সারি দেখানো হলো। মোট ${bn(a.items.length)}টি।`) : null,
      a.items.some((x) => x.auto) ? h("p", { class: "muted small" }, "* ক্রম ফাঁকা থাকায় নিজে থেকে বসানো হয়েছে।") : null);
  }

  async function post(job, seq, rows) {
    let lastErr;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await ctx.call("/api/admin/import", { method: "POST", body: { batchId: job.batchId || undefined, key: job.key, seq, subject: job.subject, mode: job.mode, rows, rights: true, total: job.total, name: job.name, opts: job.opts } });
      } catch (e) {
        lastErr = e;
        if (e.status && e.status < 500 && e.status !== 429) throw e; // a real "no" from the Worker is not retried
        await sleep(800 * (attempt + 1));
      }
    }
    throw lastErr;
  }
  async function run(job) {
    st.running = true; sync(); bar.classList.remove("hide");
    const parts = chunk(job.rows, 250);
    const errors = []; let counts = null;
    try {
      for (let seq = 0; seq < parts.length; seq++) {
        if (job.done.includes(seq)) continue;
        status.textContent = `আপলোড হচ্ছে… ${bn(Math.min((seq + 1) * 250, job.rows.length))} / ${bn(job.rows.length)}`;
        const r = await post(job, seq, parts[seq]);
        job.batchId = r.batchId; job.done.push(seq); counts = r.counts; errors.push(...(r.errors || []));
        jobWrite(job);
        bar.firstChild.style.width = pct(job.done.length, parts.length) + "%";
      }
      jobWrite(null);
      status.textContent = "";
      await refreshAfterImport(job.subject);
      done(counts || {}, errors, job);
    } catch (e) {
      status.textContent = "";
      toast(ctx.errText(e), "err");
      preview.prepend(h("p", { class: "notice" }, "আপলোড মাঝপথে থেমে গেছে। নিচের “আবার চালু করুন” বোতামে যেখানে থেমেছিল সেখান থেকে চলবে (কোনো প্রশ্ন দুইবার যোগ হবে না)।"));
      showResume();
    } finally { st.running = false; sync(); }
  }
  function done(c, errors, job) {
    bar.classList.add("hide"); preview.innerHTML = "";
    preview.append(h("div", { class: "panel ink" }, h("h3", {}, "আপলোড শেষ"),
      h("p", {}, `নতুন প্রশ্ন ${bn(c.new || 0)}টি, আপডেট ${bn(c.update || 0)}টি, শুধু ব্যাখ্যা যোগ ${bn(c.expl || 0)}টি।` + (c.skipped ? ` বাদ ${bn(c.skipped)}টি।` : "") + (c.bad ? ` ত্রুটি ${bn(c.bad)}টি।` : "")),
      errors.length ? h("ul", { class: "small" }, errors.slice(0, 20).map((e) => h("li", {}, `ক্রম ${bn(e.n || "?")}: সারিটি ঠিক নয়`))) : null,
      h("p", { class: "muted small" }, "ভুল হয়ে থাকলে নিচের ইতিহাস থেকে “শেষ ব্যাচ বাতিল করুন” চাপুন।")));
    fp.ta.value = ""; st.analysis = null; loadHistory();
  }
  async function start() {
    const a = st.analysis;
    if (!a || !a.payload.length) return;
    if (st.mode === "replace" && !(await confirmBox("প্রতিস্থাপন করবেন?", "ফাইলে ফাঁকা রাখা ব্যাখ্যাও পুরনো ব্যাখ্যা মুছে দেবে। আপলোডের পরে শুধু শেষ ব্যাচটি বাতিল করা যায়।", "হ্যাঁ, করুন", "না", true))) return;
    const job = { key: Math.random().toString(36).slice(2, 10) + Date.now().toString(36), subject: st.subject, mode: st.mode, name: st.name || "পেস্ট করা", total: a.payload.length, rows: a.payload, opts: { status: st.reviewed ? "reviewed" : "", reviewer: st.reviewed ? st.reviewer.trim() : "" }, done: [], batchId: 0 };
    jobWrite(job);
    await run(job);
  }
  function showResume() {
    resumeBox.innerHTML = "";
    const job = jobRead();
    if (!job || st.running) return;
    resumeBox.append(h("div", { class: "notice" }, h("b", {}, "অসমাপ্ত আপলোড আছে: "), `${subjectName(job.subject)} · ${bn(job.rows.length)}টি সারির মধ্যে ${bn(Math.min(job.rows.length, job.done.length * 250))}টি হয়েছে। `,
      h("button", { class: "btn btn-sm btn-primary", type: "button", onclick: () => run(job).then(showResume) }, "আবার চালু করুন"), " ",
      h("button", { class: "btn btn-sm btn-ghost", type: "button", onclick: () => { jobWrite(null); showResume(); } }, "বাদ দিন")));
  }

  async function loadHistory() {
    history.innerHTML = "";
    let r;
    try { r = await ctx.call("/api/admin/import/history"); } catch { return; }
    box.querySelector("#hist-panel").classList.toggle("hide", !r.items.length);
    if (!r.items.length) return;
    const lastLive = r.items.find((x) => !x.undone);
    history.append(h("h3", {}, "আপলোডের ইতিহাস"), h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, ["তারিখ", "বিষয়", "ফাইল", "ফলাফল", ""].map((x) => h("th", {}, x)))),
      h("tbody", {}, r.items.map((b) => {
        const c = (b.summary && b.summary.counts) || {};
        return h("tr", {}, h("td", {}, fmtDate(b.created * 1000)), h("td", {}, subjectName(b.subject)), h("td", {}, b.name || "—"),
          h("td", {}, b.undone ? h("span", { class: "chip" }, "বাতিল") : `নতুন ${bn(c.new || 0)}, আপডেট ${bn(c.update || 0)}, ব্যাখ্যা ${bn(c.expl || 0)}`),
          h("td", {}, lastLive && b.id === lastLive.id ? h("button", { class: "btn btn-sm btn-danger", type: "button", onclick: async (e) => {
            const btn = e.currentTarget;
            if (!(await confirmBox("শেষ ব্যাচ বাতিল করবেন?", "এই আপলোডে যোগ হওয়া প্রশ্ন ও ব্যাখ্যা আগের অবস্থায় ফিরবে।", "বাতিল করুন", "না", true))) return;
            btn.disabled = true;
            try { await ctx.call(`/api/admin/import/${b.id}/undo`, { method: "POST" }); await refreshAfterImport(b.subject); toast("ব্যাচ বাতিল হয়েছে"); } catch (er) { toast(ctx.errText(er), "err"); }
            loadHistory();
          } }, "শেষ ব্যাচ বাতিল করুন") : null));
      })))));
  }

  /* export a subject in the same template format, so it can be edited and uploaded again */
  const expSel = h("select", { "aria-label": "বিষয়" }, keys.map((k) => h("option", { value: k }, subjectName(k))));
  async function exportSubject(kind) {
    await loadSubject(expSel.value);
    let ex = {};
    try { ex = (await ctx.call("/api/admin/bank/x/" + expSel.value)).items || {}; } catch { /* only the legacy explanations */ }
    const list = S.subjects[expSel.value].list.filter((q) => !q.f.length || q.fixed || q.admin).map((q) => { const e = ex[q.n]; return { n: q.n, q: q.q, o: q.o, a: q.a, e: e ? e.t : q.e || "", ref: e ? e.r : "", st: e ? e.s : "" }; });
    if (kind === "csv") downloadFile(expSel.value + "-questions.csv", toTemplateCsv(list), "text/csv;charset=utf-8");
    else downloadFile(expSel.value + "-questions.json", JSON.stringify(list.map((x) => ({ serial: x.n, question: x.q, options: Object.fromEntries(x.o.map((t, i) => [LETTERS[i], t])), correctOption: LETTERS[x.a], explanation: x.e, reference: x.ref, status: x.st === "reviewed" ? "যাচাইকৃত" : x.e ? "খসড়া" : "" })), null, 2), "application/json");
    toast(bn(list.length) + "টি প্রশ্ন নামানো হয়েছে");
  }

  const help = h("details", { class: "panel" }, h("summary", {}, h("b", {}, "নিয়ম ও উদাহরণ দেখুন")),
    h("ul", { class: "small", style: { paddingLeft: "1.1rem", lineHeight: 1.8 } },
      h("li", {}, "একটি ফাইলেই প্রশ্ন, চারটি অপশন, সঠিক উত্তর, ব্যাখ্যা ও সূত্র থাকতে পারে। CSV বা JSON, দুটোই চলবে। কলামের ক্রম যেকোনো হতে পারে; বাংলা বা ইংরেজি হেডার চলে।"),
      h("li", {}, "কলাম: serial (ক্রম, ফাঁকা রাখলে নিজে বসবে), question, option_ক … option_ঘ, correct (ক/খ/গ/ঘ), explanation, reference, status (খসড়া/যাচাইকৃত), free (হ্যাঁ/না: ফ্রি নমুনা)।"),
      h("li", {}, "টেমপ্লেটের উদাহরণ সারিটি (ক্রম “উদাহরণ”) মুছে তারপর আপলোড করুন, নইলে সারিটি ত্রুটি দেখাবে।"),
      h("li", {}, "বিদ্যমান ক্রমে শুধু ব্যাখ্যা দিলে (প্রশ্ন ফাঁকা) প্রশ্ন না ছুঁয়ে শুধু ব্যাখ্যা যোগ হয়। ব্যাখ্যা শুধু লেখা (HTML বাদ যায়), সর্বোচ্চ " + bn(LIMITS.explanation) + " অক্ষর। সূত্র না থাকলে সতর্কতা দেখাবে।"),
      h("li", {}, "ব্যাখ্যা ফাঁকা থাকলে পুরনো ব্যাখ্যা মোছে না। মুছতে চাইলে “প্রতিস্থাপন” পদ্ধতি বেছে নিন।"),
      h("li", {}, "একই প্রশ্ন আগে থাকলে ডুপ্লিকেট ধরে বাদ যায়। একাধিক প্রশ্নচিহ্ন, জোড়া লাগা অপশন ইত্যাদি সমস্যা থাকলে প্রশ্নটি যোগ হয় কিন্তু ঠিক না করা পর্যন্ত ছাত্রদের কাছে লুকানো থাকে।"),
      h("li", {}, "একসঙ্গে সর্বোচ্চ " + bn(LIMITS.rows) + "টি সারি। বড় ফাইল নিজে থেকে ছোট ছোট অংশে যায়; নেট কেটে গেলে আবার চালু করা যায়।")));

  box.append(
    resumeBox,
    h("div", { class: "panel" }, h("h3", {}, "এক ফাইলে প্রশ্ন ও ব্যাখ্যা আপলোড"),
      h("p", { class: "muted small" }, "প্রথমে টেমপ্লেট নামান, ফাইল ভরে এখানে দিন। আপলোডের আগে নিচে পুরো হিসাব দেখতে পাবেন, কিছুই সঙ্গে সঙ্গে সাইটে যায় না।"),
      h("div", { class: "row wrap", style: { gap: "0.5rem", marginBottom: "0.7rem" } },
        h("button", { class: "btn btn-sm", type: "button", onclick: () => downloadFile("questions-template.csv", TEMPLATE_CSV, "text/csv;charset=utf-8") }, h("span", { html: icon("download") }), "CSV টেমপ্লেট ডাউনলোড"),
        h("button", { class: "btn btn-sm", type: "button", onclick: () => downloadFile("questions-template.json", TEMPLATE_JSON, "application/json") }, h("span", { html: icon("download") }), "JSON টেমপ্লেট ডাউনলোড")),
      help,
      h("div", { class: "row", style: { margin: "0.8rem 0" } }, h("div", { class: "field" }, h("label", {}, "বিষয়"), subjSel), h("div", { class: "field grow" }, h("label", {}, "পদ্ধতি"), modeSel)),
      fp.ta, h("div", { class: "row", style: { marginTop: "0.5rem" } }, fp.pickBtn, fp.file, h("button", { class: "btn btn-sm btn-ghost", type: "button", onclick: () => { fp.ta.value = ""; check(); } }, "মুছুন")),
      preview,
      h("div", { style: { marginTop: "0.8rem" } },
        h("label", { class: "check" }, revIn, h("span", { class: "bubble" }, h("b", {}, "✓")), "এই ব্যাচের সব ব্যাখ্যা “বিশেষজ্ঞ যাচাইকৃত” চিহ্নিত করুন"), revName,
        h("label", { class: "check", style: { marginTop: "0.6rem" } }, rightsIn, h("span", { class: "bubble" }, h("b", {}, "✓")), "এই প্রশ্ন ও ব্যাখ্যাগুলো আমার নিজের লেখা বা ব্যবহারের অনুমতি আছে")),
      bar, status, h("div", { class: "row", style: { marginTop: "0.6rem" } }, go)),
    h("div", { class: "panel" }, h("h3", {}, "বিষয়ের প্রশ্ন ও ব্যাখ্যা নামান"), h("p", { class: "muted small" }, "একই টেমপ্লেট ফরম্যাটে নামে, সম্পাদনা করে আবার আপলোড করা যায়।"),
      h("div", { class: "row" }, expSel, h("button", { class: "btn btn-sm", type: "button", onclick: () => exportSubject("csv") }, "CSV"), h("button", { class: "btn btn-sm", type: "button", onclick: () => exportSubject("json") }, "JSON"))),
    h("div", { class: "panel", id: "hist-panel" }, history));
  await loadHistory(); showResume();
}

/* ======================================================================
   ব্যাখ্যা ব্যবস্থাপনা
   ====================================================================== */
export async function explTab(box, ctx) {
  await loadAll();
  const keys = subjectKeys();
  let reqs = new Map();
  try { const r = await ctx.call("/api/admin/reports?status=open"); for (const x of r.items.filter((x) => x.reason === "need_explanation")) reqs.set(x.qid, (reqs.get(x.qid) || []).concat(x)); } catch { /* reports are optional here */ }
  const f = { subject: keys[0], status: "none", text: "", page: 0 };
  let X = {}; const picked = new Set();
  const PAGE = 10;
  const subj = h("select", { "aria-label": "বিষয়" }, keys.map((k) => h("option", { value: k }, subjectName(k))));
  const stat = h("select", { "aria-label": "অবস্থা" }, [["none", "ব্যাখ্যা নেই"], ["draft", "খসড়া"], ["reviewed", "যাচাইকৃত"], ["asked", "ছাত্ররা চেয়েছে"], ["free", "ফ্রি নমুনা"], ["all", "সব"]].map(([v, l]) => h("option", { value: v }, l)));
  const search = h("input", { type: "search", placeholder: "শব্দ বা ক্রম", "aria-label": "খুঁজুন" });
  const cover = h("div"), list = h("div"), pager = h("div", { class: "pager" }), count = h("p", { class: "muted small" });
  const reviewer = h("input", { type: "text", placeholder: "যাচাইকারীর নাম", maxlength: 60 });
  async function load() {
    f.subject = subj.value; list.innerHTML = ""; list.append(h("div", { class: "skel" }));
    try { X = (await ctx.call("/api/admin/bank/x/" + f.subject)).items || {}; } catch (e) { X = {}; toast(ctx.errText(e), "err"); }
    picked.clear(); f.page = 0; draw();
  }
  const entry = (q) => { const e = X[q.n]; return e ? { t: e.t, r: e.r || "", s: e.s || "draft", rv: e.rv || "", f: !!e.f } : q.e ? { t: q.e, r: "", s: "", rv: "", f: false, legacy: true } : null; };
  function drawCover() {
    cover.innerHTML = "";
    for (const k of keys) {
      const l = S.subjects[k].list.filter((q) => !q.hidden && !q.f.length), info = (S.bank.x && S.bank.x[k]) || { n: 0, reviewed: 0 };
      const have = k === f.subject ? l.filter((q) => entry(q)).length : Math.min(l.length, info.n || 0);
      cover.append(h("div", { class: "sbar" }, h("span", {}, subjectName(k)), h("div", { class: "bar" }, h("i", { style: { width: pct(have, l.length) + "%" } })), h("span", { class: "muted small" }, bn(have) + "/" + bn(l.length) + (info.reviewed ? " (যাচাইকৃত " + bn(info.reviewed) + ")" : ""))));
    }
  }
  const match = () => {
    const needle = norm(f.text);
    return S.subjects[f.subject].list.filter((q) => {
      const e = entry(q);
      const ok = f.status === "all" || (f.status === "none" && !e) || (f.status === "draft" && e && e.s !== "reviewed") || (f.status === "reviewed" && e && e.s === "reviewed") || (f.status === "asked" && reqs.has(q.id)) || (f.status === "free" && e && e.f);
      return ok && (!needle || String(q.n) === needle || (q._s || "").includes(needle));
    });
  };
  function draw() {
    drawCover();
    const cur = match(); const pages = Math.max(1, Math.ceil(cur.length / PAGE)); f.page = Math.min(f.page, pages - 1);
    count.textContent = bn(cur.length) + "টি প্রশ্ন";
    list.innerHTML = "";
    for (const q of cur.slice(f.page * PAGE, f.page * PAGE + PAGE)) list.append(row(q));
    pager.innerHTML = "";
    if (pages > 1) pager.append(h("button", { class: "btn btn-sm", type: "button", disabled: f.page === 0, onclick: () => { f.page--; draw(); } }, "আগের"), h("span", {}, bn(f.page + 1) + " / " + bn(pages)), h("button", { class: "btn btn-sm", type: "button", disabled: f.page >= pages - 1, onclick: () => { f.page++; draw(); } }, "পরের"));
  }
  function row(q) {
    const e = entry(q) || { t: "", r: "", s: "draft", rv: "", f: false };
    const ta = h("textarea", { rows: 3, maxlength: LIMITS.explanation, placeholder: "ব্যাখ্যা লিখুন (শুধু লেখা)", "aria-label": "ব্যাখ্যা" }); ta.value = e.t;
    const ref = h("input", { type: "text", maxlength: LIMITS.reference, placeholder: "সূত্র (যেমন: এনসিটিবি জীববিজ্ঞান ৯ম-১০ম, পৃ. ৪২)" }); ref.value = e.r;
    const sel = h("select", {}, [["draft", "খসড়া"], ["reviewed", "যাচাইকৃত"]].map(([v, l]) => h("option", { value: v, selected: v === (e.s === "reviewed" ? "reviewed" : "draft") }, l)));
    const free = h("input", { type: "checkbox", checked: e.f });
    const pick = h("input", { type: "checkbox", checked: picked.has(q.n), "aria-label": "বাছাই", onchange: (ev) => { ev.target.checked ? picked.add(q.n) : picked.delete(q.n); } });
    return h("div", { class: "panel", style: { marginBottom: "0.7rem" } },
      h("div", { class: "row" }, e.t && !e.legacy ? pick : null, h("b", {}, q.id), reqs.has(q.id) ? h("span", { class: "chip bad" }, bn(reqs.get(q.id).length) + " জন চেয়েছে") : null, e.legacy ? h("span", { class: "chip warn" }, "পুরনো ব্যাখ্যা") : null),
      h("p", { lang: q.lang, style: { fontFamily: "var(--font-paper)", margin: "0.4rem 0" } }, q.q), h("p", { class: "small" }, "সঠিক উত্তর: " + LETTERS[q.a] + ". " + q.o[q.a]), ta, ref,
      h("div", { class: "row", style: { marginTop: "0.5rem" } }, sel, h("label", { class: "check" }, free, h("span", { class: "bubble" }, h("b", {}, "✓")), "ফ্রি নমুনা"),
        h("button", { class: "btn btn-sm btn-brand", type: "button", onclick: async (ev) => {
          const btn = ev.currentTarget; btn.disabled = true;
          try {
            await ctx.call(`/api/admin/expl/${f.subject}/${q.n}`, { method: "PUT", body: { t: ta.value, r: ref.value, s: sel.value, rv: sel.value === "reviewed" ? (reviewer.value || e.rv) : "", f: free.checked } });
            if (ta.value.trim()) X[q.n] = { t: ta.value.trim(), r: ref.value, s: sel.value, rv: sel.value === "reviewed" ? (reviewer.value || e.rv) : "", f: free.checked ? 1 : 0 }; else delete X[q.n];
            for (const r of reqs.get(q.id) || []) { try { await ctx.call("/api/admin/reports/" + r.id, { method: "PATCH", body: { status: "resolved" } }); } catch {} }
            reqs.delete(q.id);
            toast(ta.value.trim() ? "ব্যাখ্যা সংরক্ষিত" : "ব্যাখ্যা মুছে ফেলা হয়েছে"); await loadRemote(); S.xdone = new Set(); S.expl = {}; draw();
          } catch (er) { toast(ctx.errText(er), "err"); btn.disabled = false; }
        } }, "সংরক্ষণ")));
  }
  async function bulk(status) {
    const ns = [...picked];
    if (!ns.length) return toast("আগে প্রশ্ন বাছাই করুন", "err");
    if (status === "reviewed" && !reviewer.value.trim()) return toast("যাচাইকারীর নাম লিখুন", "err");
    try { for (const part of chunk(ns, 400)) await ctx.call("/api/admin/expl-bulk", { method: "POST", body: { subject: f.subject, ns: part, status, reviewer: reviewer.value.trim() } }); } catch (e) { return toast(ctx.errText(e), "err"); }
    toast(bn(ns.length) + "টির অবস্থা বদলেছে"); await loadRemote(); S.xdone = new Set(); S.expl = {}; await load();
  }
  subj.onchange = load; stat.onchange = () => { f.status = stat.value; f.page = 0; draw(); };
  let tt; search.oninput = () => { clearTimeout(tt); tt = setTimeout(() => { f.text = search.value; f.page = 0; draw(); }, 250); };
  const selAll = () => { for (const q of match().slice(f.page * PAGE, f.page * PAGE + PAGE)) if (entry(q) && !entry(q).legacy) picked.add(q.n); draw(); };
  box.append(
    h("div", { class: "panel" }, h("h3", {}, "ব্যাখ্যা কতটুকু আছে"), cover, h("p", { class: "muted small" }, "ব্যাখ্যা প্রথমে “খসড়া” থাকে। নিজে দেখে বা বিশেষজ্ঞকে দিয়ে মিলিয়ে “যাচাইকৃত” করলে ছাত্ররা সেই ব্যাজ দেখবে।")),
    h("div", { class: "row", style: { margin: "0.8rem 0" } }, subj, stat, h("div", { class: "grow" }, search)),
    h("div", { class: "row wrap", style: { gap: "0.5rem", marginBottom: "0.6rem" } }, reviewer, h("button", { class: "btn btn-sm", type: "button", onclick: selAll }, "এই পাতার সব বাছাই"), h("button", { class: "btn btn-sm btn-primary", type: "button", onclick: () => bulk("reviewed") }, "বাছাইগুলো যাচাইকৃত করুন"), h("button", { class: "btn btn-sm", type: "button", onclick: () => bulk("draft") }, "খসড়া করুন")),
    count, list, pager);
  await load();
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
