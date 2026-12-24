import { h, icon, bn, pct, LETTERS, confetti, shuffle } from "../util.js";
import { S, loadSubject, loadAll, setsInfo, subjectName, subjectStyle, present, getQ, visible, pool, isLocked, premiumOn, featureLocked } from "../data.js";
import { premiumPrompt } from "./premium.js";
import { stats, learned, bookmarks, mistakes, lastStudy, prefs } from "../store.js";
import { adBox, practiceAd } from "../ads.js";
import { questionBlock } from "../qcard.js";
import { CONFIG } from "../config.js";
import { t } from "../texts.js";

function modeSeg(key, set, mode) {
  const modes = [["learn", t("শিখুন")], ["practice", t("অনুশীলন")], ["flash", t("ফ্ল্যাশকার্ড")]];
  return h("div", { class: "seg", role: "tablist" }, modes.map(([m, t]) => h("button", { type: "button", class: m === mode ? "on" : "", role: "tab", "aria-selected": String(m === mode), onclick: () => { location.hash = `#/study/${key}/${set}?mode=${m}`; } }, t)));
}

/* ---------------- a set: learn / practice / flashcards ---------------- */
export async function studySet(root, [key, setNo], query) {
  setNo = Number(setNo);
  const mode = ["learn", "practice", "flash"].includes(query.mode) ? query.mode : "learn";
  await loadSubject(key);
  const every = setsInfo(key, "learn");
  const sets = every.filter((s) => s.items.length);
  const cur = every.find((s) => s.n === setNo);
  if (cur && !cur.items.length) return root.append(h("div", { class: "empty" }, h("div", { class: "sb", style: { "--c": "var(--brand)" }, html: icon("lock") }), h("h2", {}, t("এই সেটের সব প্রশ্ন প্রিমিয়ামে")), h("p", {}, t("এই সেটে {n}টি প্রশ্ন আছে যা প্রিমিয়াম সদস্যরা পান।", { n: bn(cur.locked) })), premiumOn() ? h("a", { class: "btn btn-primary", href: "#/premium" }, t("প্রিমিয়াম দেখুন")) : null, h("a", { class: "btn btn-ghost", href: "#/s/" + key }, t("সেটের তালিকা"))));
  if (!cur) return root.append(h("div", { class: "empty" }, h("h2", {}, t("এই সেটে কোনো প্রশ্ন নেই")), h("a", { class: "btn", href: "#/s/" + key }, t("সেটের তালিকা"))));
  const st = subjectStyle(key);
  const idx = sets.findIndex((s) => s.n === setNo);
  lastStudy.set({ key, set: setNo, mode });
  const header = h("div", { style: { "--c": st.color } },
    h("div", { class: "row", style: { marginBottom: "0.7rem" } },
      h("a", { class: "icon-btn", href: "#/s/" + key, "aria-label": t("পিছনে"), html: icon("back") }),
      h("div", { class: "grow" }, h("h1", { style: { fontSize: "1.55rem", margin: 0 } }, t("{key}, সেট {setNo}", { key: subjectName(key), setNo: bn(setNo) })), h("span", { class: "muted small" }, t("{length}টি প্রশ্ন", { length: bn(cur.items.length) }))),
      h("div", { class: "row tools-r" },
        h("button", { class: "icon-btn", type: "button", "aria-label": t("লেখা ছোট করুন"), title: t("লেখা ছোট করুন"), onclick: () => fontStep(-0.05) }, h("b", { style: { fontSize: "0.8rem" } }, "A−")),
        h("button", { class: "icon-btn", type: "button", "aria-label": t("লেখা বড় করুন"), title: t("লেখা বড় করুন"), onclick: () => fontStep(0.05) }, h("b", { style: { fontSize: "1.05rem" } }, "A+")),
        mode === "learn" ? h("button", { class: "icon-btn", type: "button", "aria-label": t("প্রিন্ট বা পিডিএফ"), title: t("প্রিন্ট বা পিডিএফ"), onclick: () => (featureLocked("exportPdf") ? premiumPrompt(t("সেট প্রিন্ট ও পিডিএফ প্রিমিয়াম সুবিধা।")) : window.print()), html: icon("print") }) : null)),
    modeSeg(key, setNo, mode));
  root.append(header);
  const body = h("div", { style: { marginTop: "0.8rem" } });
  root.append(body);
  let cleanup = () => {};

  if (mode === "learn") {
    let hideLearned = false;
    const list = h("div", { class: "ruled" });
    const toggle = h("button", { class: "chip", type: "button", onclick: () => { hideLearned = !hideLearned; toggle.classList.toggle("on", hideLearned); draw(); } }, t("শেখা প্রশ্ন লুকান"));
    const draw = () => {
      list.innerHTML = "";
      cur.items.forEach((q, i) => {
        if (hideLearned && learned.has(q.id)) return;
        list.append(questionBlock({ item: q, number: q.n, mode: "learn", extra: q.f.length ? h("span", { class: "chip warn" }, t("যাচাই বাকি")) : null }));
      });
      if (!list.children.length) list.append(h("div", { class: "empty" }, t("সব প্রশ্ন শেখা হয়ে গেছে। চমৎকার!")));
    };
    draw();
    const jumpBox = h("div", { class: "navgrid jumpgrid hide" });
    const drawJump = () => { jumpBox.innerHTML = ""; cur.items.forEach((q) => jumpBox.append(h("button", { type: "button", class: "nb" + (learned.has(q.id) ? " ok" : ""), "aria-label": t("প্রশ্ন {i}", { i: bn(q.n) }), onclick: () => { const el = list.querySelector(`[data-id="${q.id}"]`); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); } }, bn(q.n)))); };
    const jumpBtn = h("button", { class: "chip", type: "button", onclick: () => { drawJump(); jumpBox.classList.toggle("hide"); jumpBtn.classList.toggle("on", !jumpBox.classList.contains("hide")); } }, h("span", { html: icon("grid") }), t("প্রশ্ন নম্বরে যান"));
    if (cur.locked && premiumOn()) body.append(h("a", { class: "notice premium-note", href: "#/premium", style: { display: "flex", textDecoration: "none", marginBottom: "0.6rem" } }, h("span", { html: icon("lock") }), h("span", {}, t("এই সেটের আরও {n}টি প্রশ্ন প্রিমিয়ামে আছে।", { n: bn(cur.locked) }))));
    body.append(h("div", { class: "row", style: { margin: "0.3rem 0" } }, h("span", { class: "muted small grow" }, t("সঠিক উত্তর সবুজ বৃত্তে দেখানো আছে।")), jumpBtn, toggle), jumpBox, list, adBox("study"));
  } else if (mode === "practice") {
    const items = cur.items.filter((q) => visible(q, "test"));
    cleanup = practiceRunner(body, items, { title: t("{key}, সেট {setNo}", { key: subjectName(key), setNo: bn(setNo) }) });
  } else {
    cleanup = flashcards(body, cur.items);
  }

  const next = sets[idx + 1], prev = sets[idx - 1];
  root.append(h("div", { class: "pager", style: { marginTop: "2rem" } },
    prev ? h("a", { class: "btn btn-ghost btn-sm", href: `#/study/${key}/${prev.n}?mode=${mode}` }, t("আগের সেট ({n})", { n: bn(prev.n) })) : null,
    next ? h("a", { class: "btn btn-sm", href: `#/study/${key}/${next.n}?mode=${mode}` }, t("পরের সেট ({n})", { n: bn(next.n) })) : null));
  return cleanup;
}

/* ---------------- practice runner: one question at a time, instant feedback ---------------- */
export function practiceRunner(container, qs, { title = t("অনুশীলন") } = {}) {
  let list = shuffle(qs).map((q) => present(q));
  let i = 0, right = 0, answered = 0;
  const onKey = (e) => {
    if (e.target.closest("input,textarea,select")) return;
    const k = e.key;
    if (/^[1-4]$/.test(k)) { const opts = container.querySelectorAll(".opt"); if (opts[Number(k) - 1]) opts[Number(k) - 1].click(); }
    else if (k === "b" || k === "B") { const bm = container.querySelector(".q-tool"); if (bm) bm.click(); }
    else if (k === "Enter" || k === "ArrowRight") { const n = container.querySelector("[data-next]"); if (n) n.click(); }
  };
  document.addEventListener("keydown", onKey);

  function restart() { list = shuffle(qs).map((q) => present(q)); i = 0; right = 0; answered = 0; show(); }
  function finish() {
    container.innerHTML = "";
    const wrong = list.filter((x) => x.pick != null && x.pick !== x.a);
    const p = pct(right, answered);
    if (answered && p >= 80) confetti();
    container.append(h("div", { class: "panel ink" },
      h("h2", {}, t("অনুশীলন শেষ")),
      h("div", { class: "kpis" }, kpi(bn(right), t("সঠিক")), kpi(bn(answered - right), t("ভুল")), kpi(bn(list.length - answered), t("বাদ")), kpi(bn(p) + "%", t("নির্ভুলতা"))),
      h("div", { class: "hero-cta" },
        h("button", { class: "btn btn-primary", type: "button", onclick: restart }, h("span", { html: icon("refresh") }), t("আবার করুন")),
        wrong.length ? h("button", { class: "btn", type: "button", onclick: () => reviewWrong(wrong) }, t("ভুলগুলো দেখুন ({length})", { length: bn(wrong.length) })) : null,
        h("a", { class: "btn btn-ghost", href: "#/subjects" }, t("অন্য বিষয়")))), adBox("study"));
  }
  function reviewWrong(wrong) {
    container.innerHTML = "";
    container.append(h("h2", {}, t("যে প্রশ্নগুলো ভুল হয়েছে")), h("div", { class: "ruled" }, wrong.map((x, n) => questionBlock({ item: x, number: n + 1, mode: "review" }))),
      h("button", { class: "btn", type: "button", style: { marginTop: "1rem" }, onclick: finish }, t("ফলাফলে ফিরুন")));
  }
  function show() {
    if (i >= list.length) return finish();
    const item = list[i];
    container.innerHTML = "";
    container.classList.remove("q-enter"); void container.offsetWidth; container.classList.add("q-enter");
    const next = h("button", { class: "btn btn-primary hide", type: "button", "data-next": "1", onclick: () => { i++; show(); } }, i === list.length - 1 ? t("ফলাফল দেখুন") : t("পরের প্রশ্ন"));
    const skip = h("button", { class: "btn btn-ghost", type: "button", onclick: () => { i++; show(); } }, t("বাদ দিন"));
    container.append(
      h("div", { class: "row", style: { marginBottom: "0.4rem" } }, h("b", {}, title), h("span", { class: "muted small", style: { marginLeft: "auto" } }, bn(i + 1) + " / " + bn(list.length))),
      h("div", { class: "bar", style: { maxWidth: "none", "--c": "var(--brand)" } }, h("i", { style: { width: pct(i, list.length) + "%" } })),
      questionBlock({ item, number: i + 1, mode: "practice", onPick: (p) => {
        const ok = p === item.a;
        answered++; if (ok) right++;
        stats.record(item.id, ok);
        next.classList.remove("hide"); skip.classList.add("hide");
        next.focus({ preventScroll: true });
      } }),
      h("div", { class: "exam-foot" }, skip, next), practiceAd(i));
    requestAnimationFrame(() => container.querySelector(".bar i") && (container.querySelector(".bar i").style.width = pct(i, list.length) + "%"));
  }
  if (!list.length) container.append(h("div", { class: "empty" }, h("h2", {}, t("অনুশীলনের জন্য প্রশ্ন নেই"))));
  else show();
  return () => document.removeEventListener("keydown", onKey);
}
const kpi = (v, l) => h("div", { class: "kpi" }, h("b", {}, v), h("span", {}, l));

/* ---------------- flashcards ---------------- */
function flashcards(container, qs) {
  let i = 0, shown = false;
  const items = qs.slice();
  const onKey = (e) => {
    if (e.key === "ArrowRight") go(1); else if (e.key === "ArrowLeft") go(-1); else if (e.key === " " || e.key === "Enter") { if (!e.target.closest("button,a,input")) { e.preventDefault(); flip(); } }
  };
  document.addEventListener("keydown", onKey);
  function go(d) { i = (i + d + items.length) % items.length; shown = false; draw(); }
  function flip() { shown = !shown; draw(); }
  function draw() {
    const q = items[i];
    container.innerHTML = "";
    container.append(
      h("div", { class: "row" }, h("span", { class: "muted small" }, t("{i} / {length} (সেটের প্রশ্ন নং {n})", { i: bn(i + 1), length: bn(items.length), n: bn(q.n) }))),
      h("div", { class: "try", style: { margin: "0.8rem 0 1.2rem" } },
        h("p", { class: "q-text", lang: q.lang }, q.q),
        shown ? h("div", {}, h("span", { class: "chip ok", style: { marginBottom: "0.6rem" } }, t("সঠিক উত্তর")), h("div", { class: "opt correct" }, h("span", { class: "bubble" }, h("b", {}, LETTERS[q.a])), h("span", { class: "t", lang: q.lang }, q.o[q.a])))
          : h("button", { class: "btn btn-brand", type: "button", onclick: flip }, t("উত্তর দেখুন"))),
      h("div", { class: "exam-foot" }, h("button", { class: "btn btn-ghost", type: "button", onclick: () => go(-1) }, t("আগেরটি")), h("button", { class: "btn btn-primary", type: "button", onclick: () => go(1) }, t("পরেরটি")),
        h("button", { class: "btn btn-ghost", type: "button", onclick: () => { const on = bookmarks.toggle(q.id); draw(); } }, h("span", { html: icon("bookmark") }), bookmarks.has(q.id) ? t("সংরক্ষিত") : t("সংরক্ষণ করুন"))));
  }
  draw();
  return () => document.removeEventListener("keydown", onKey);
}

/* ---------------- drill: mistakes / saved / learned lists ---------------- */
export async function drill(root, [kind]) {
  await loadAll();
  const ids = kind === "mistakes" ? mistakes.ids() : kind === "saved" ? Object.keys(bookmarks.all()) : Object.keys(learned.all());
  const qs = ids.map(getQ).filter((q) => q && !q.hidden && !isLocked(q));
  const titles = { mistakes: t("ভুল খাতা থেকে অনুশীলন"), saved: t("সংরক্ষিত প্রশ্নের অনুশীলন"), learned: t("শেখা প্রশ্নের পুনরাবৃত্তি") };
  root.append(h("div", { class: "row", style: { marginBottom: "0.8rem" } }, h("a", { class: "icon-btn", href: kind === "mistakes" ? "#/mistakes" : "#/saved", "aria-label": t("পিছনে"), html: icon("back") }), h("h1", { style: { fontSize: "1.5rem", margin: 0 } }, titles[kind])));
  const box = h("div");
  root.append(box);
  return practiceRunner(box, qs, { title: titles[kind] });
}

/** change the reading size from inside a study page (the setting is shared with the settings page) */
function fontStep(d) {
  const v = Math.min(1.3, Math.max(0.9, Math.round((prefs.get().font + d) * 100) / 100));
  prefs.set({ font: v });
  window.dispatchEvent(new Event("mpb:prefs"));
}
