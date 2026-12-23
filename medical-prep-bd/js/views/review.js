/* Spaced review ("আজকের রিভিশন") and the student's own notes. */
import { h, icon, bn, fmtDate } from "../util.js";
import { t } from "../texts.js";
import { S, loadSubject, getQ, visible, subjectName } from "../data.js";
import { srs, qnotes } from "../store.js";
import { questionBlock } from "../qcard.js";
import { practiceRunner } from "./study.js";

const head = (title, sub) => h("div", { style: { marginBottom: "0.8rem" } }, h("h1", { style: { fontSize: "2rem", marginBottom: "0.1em" } }, title), sub ? h("p", { class: "muted" }, sub) : null);
const emptyBox = (title, text, href, cta) => h("div", { class: "empty" }, h("div", { class: "sb", style: { "--c": "var(--brand)" }, html: icon("repeat") }), h("h2", {}, title), h("p", {}, text), href ? h("a", { class: "btn btn-primary", href }, cta) : null);
async function loadFor(ids) { await Promise.all([...new Set(ids.map((i) => i.split("-")[0]))].filter((k) => S.subjects[k]).map(loadSubject)); }

const BATCH = 20;

export async function review(root) {
  root.append(head(t("আজকের রিভিশন"), t("যে প্রশ্ন একবার করেছেন, সেটি ১, ৩, ৭, ১৬ ও ৩৫ দিন পরে আবার আসে। ভুল হলে আবার প্রথম থেকে। এভাবে মনে থাকে অনেক বেশি।")));
  const all = srs.all();
  const tracked = Object.keys(all).length;
  if (!tracked) return root.append(emptyBox(t("এখনও কিছু জমা হয়নি"), t("কয়েকটি প্রশ্নের উত্তর দিলেই সেগুলো এখানে রিভিশনের জন্য জমা হবে।"), "#/subjects", t("অনুশীলন শুরু করুন")));
  const ids = srs.due();
  const strong = Object.values(all).filter((v) => v.b >= 4).length;
  root.append(h("div", { class: "kpis" },
    kpi(bn(ids.length), t("এখন রিভিশনের সময়")), kpi(bn(tracked), t("মোট ট্র্যাক করা প্রশ্ন")), kpi(bn(strong), t("পাকা হয়ে গেছে"))));
  if (!ids.length) {
    const next = Math.min(...Object.values(all).map((v) => v.due));
    return root.append(h("div", { style: { marginTop: "1rem" } }, emptyBox(t("আজকের রিভিশন শেষ"), t("পরের প্রশ্ন আসবে {when}", { when: fmtDate(next) }), "#/subjects", t("নতুন প্রশ্ন করুন"))));
  }
  const slice = ids.slice(0, BATCH * 3);
  await loadFor(slice);
  const qs = slice.map(getQ).filter((q) => q && visible(q, "test")).slice(0, BATCH);
  if (!qs.length) return root.append(emptyBox(t("রিভিশনের প্রশ্ন পাওয়া যায়নি"), t("প্রশ্নগুলো সম্ভবত সরানো হয়েছে।"), "#/subjects", t("বিষয়সমূহ")));
  const box = h("div");
  let stop = () => {};
  const start = h("button", { class: "btn btn-primary", type: "button", onclick: () => { intro.remove(); stop = practiceRunner(box, qs, { title: t("আজকের রিভিশন") }); } }, h("span", { html: icon("play") }), t("রিভিশন শুরু করুন ({n}টি)", { n: bn(qs.length) }));
  const intro = h("div", { class: "hero-cta", style: { margin: "1rem 0" } }, start);
  root.append(intro, box);
  return () => stop();
}
const kpi = (v, l) => h("div", { class: "kpi" }, h("b", {}, v), h("span", {}, l));

export async function myNotes(root) {
  const notes = qnotes.all();
  const ids = Object.keys(notes);
  root.append(head(t("নিজের নোট"), t("প্রশ্নের নিচে “নোট” চেপে যা লিখেছেন, সব এখানে জমা থাকে।")));
  if (!ids.length) return root.append(emptyBox(t("এখনও কোনো নোট নেই"), t("কোনো প্রশ্নের নিচের “নোট” বোতাম চেপে নিজের মতো করে লিখে রাখুন।"), "#/subjects", t("প্রশ্ন দেখুন")));
  await loadFor(ids);
  const list = h("div", { class: "ruled" });
  ids.map(getQ).filter(Boolean).forEach((q) => list.append(questionBlock({ item: q, number: q.n, mode: "learn", extra: h("div", { class: "mynote" }, h("span", { class: "chip" }, subjectName(q.key)), h("p", {}, notes[q.id])) })));
  root.append(list);
}
