/* The question block used everywhere: learn, practice, exam, review. Options are OMR bubbles that fill with ink. */
import { h, icon, bn, LETTERS, toast, modal, copyText } from "./util.js";
import { t } from "./texts.js";
import { bookmarks, learned, qnotes, asked } from "./store.js";
import { api, developer, S, getQ, explFor, premiumOn } from "./data.js";

/**
 * mode: "learn"    answer shown from the start
 *       "practice" tap to answer, feedback straight away (with explanation when wrong)
 *       "exam"     tap to select (tap again to clear), no feedback
 *       "review"   answer and the student's pick shown, read-only
 */
export function questionBlock({ item, number, mode, onPick, tools = true, extra }) {
  const lang = item.lang || (/[\u0980-\u09FF]/.test(item.q) ? "bn" : "en");
  const root = h("div", { class: "q" + (number == null ? " nonum" : ""), dataset: { id: item.id } });
  const head = h("div", { class: "q-head" }, number != null ? h("span", { class: "q-no" }, bn(number) + ".") : null,
    h("p", { class: "q-text", lang }, item.q));
  const optsBox = h("div", { class: "q-side", role: mode === "exam" || mode === "practice" ? "radiogroup" : "list", "aria-label": t("অপশন") });
  const rows = item.o.map((text, i) => {
    const inner = [h("span", { class: "bubble" }, h("b", {}, LETTERS[i])), h("span", { class: "t", lang }, text), h("span", { class: "tick", "aria-hidden": "true" }, "✓")];
    const interactive = mode === "practice" || mode === "exam";
    const el = interactive
      ? h("button", { class: "opt", type: "button", role: "radio", "aria-checked": "false", onclick: () => choose(i) }, ...inner)
      : h("div", { class: "opt", role: "listitem" }, ...inner);
    optsBox.append(el);
    return el;
  });
  let locked = false;
  const explBox = h("div", { class: "q-side expl-wrap" });

  function paint() {
    const revealed = mode === "learn" || mode === "review" || (mode === "practice" && item.pick != null);
    rows.forEach((el, i) => {
      el.classList.remove("picked", "correct", "wrong", "dim", "pop");
      el.setAttribute("aria-checked", item.pick === i ? "true" : "false");
      if (revealed) {
        if (i === item.a) el.classList.add("correct");
        else if (item.pick === i) el.classList.add("wrong");
        else el.classList.add("dim");
      } else if (item.pick === i) el.classList.add("picked");
    });
    if (revealed && item.pick === item.a && mode !== "learn") rows[item.a].classList.add("pop");
    drawExplanation(revealed);
  }

  /* explanation: always shown after a wrong answer in practice; a tap away otherwise */
  function drawExplanation(revealed) {
    explBox.innerHTML = "";
    if (!revealed) return;
    const wrong = item.pick != null && item.pick !== item.a;
    if (mode === "practice" && wrong) {
      explBox.append(h("div", { class: "why" },
        h("b", {}, t("ভুল হয়েছে")),
        h("p", {}, t("আপনি বেছেছেন {pick}। সঠিক উত্তর {ans}: {text}", { pick: LETTERS[item.pick], ans: LETTERS[item.a], text: item.o[item.a] })),
        explanationBody(true)));
    } else {
      const b = explanationBody(false);
      if (b) explBox.append(b);
    }
  }
  function explanationBody(open) {
    const x = explFor(item.id, item.e);
    if (x && x.locked) {
      if (!open && mode !== "learn" && mode !== "review") return null;
      return h("div", { class: "expl locked" }, h("span", { html: icon("lock") }), h("p", { class: "small" }, t("এই প্রশ্নের ব্যাখ্যা প্রিমিয়ামে দেখা যায়।")),
        premiumOn() ? h("a", { class: "btn btn-sm btn-primary", href: "#/premium" }, t("প্রিমিয়াম দেখুন")) : null);
    }
    if (x) {
      const badge = x.s === "reviewed" ? h("span", { class: "chip ok" }, t("বিশেষজ্ঞ যাচাইকৃত"), x.rv ? " · " + x.rv : "") : x.s === "draft" ? h("span", { class: "chip warn" }, t("খসড়া — যাচাই চলছে")) : null;
      return h("details", { class: "expl", open: open || mode === "review" ? "" : null }, h("summary", {}, h("span", { html: icon("bulb") }), t("ব্যাখ্যা"), badge ? h("span", { class: "expl-badge" }, badge) : null),
        h("p", { class: "expl-text", lang }, x.t),
        x.r ? h("p", { class: "expl-ref small" }, t("সূত্র: {ref}", { ref: x.r })) : null,
        h("p", { class: "expl-note small muted" }, t("এটি পড়ার সহায়ক ব্যাখ্যা। চূড়ান্ত প্রস্তুতির আগে পাঠ্যবইয়ের সঙ্গে মিলিয়ে নিন।")));
    }
    if (!open) return null;
    const done = asked.has(item.id);
    const btn = h("button", { class: "btn btn-sm" + (done ? " btn-ghost" : ""), type: "button", disabled: done, onclick: () => requestExplanation(item.id, btn) }, h("span", { html: icon("bulb") }), h("span", { class: "lbl" }, done ? t("ব্যাখ্যা চাওয়া হয়েছে") : t("ব্যাখ্যা চাই")));
    return h("div", { class: "expl none" }, h("p", { class: "muted small" }, t("এই প্রশ্নের ব্যাখ্যা এখনো যোগ করা হয়নি।")), btn);
  }

  function choose(i) {
    if (locked) return;
    if (mode === "practice") { if (item.pick != null) return; item.pick = i; locked = true; }
    else if (mode === "exam") item.pick = item.pick === i ? null : i;
    paint();
    if (onPick) onPick(i, item);
  }
  paint();
  root.append(head, optsBox, explBox);

  if (mode === "review") {
    const note = item.pick == null ? h("span", { class: "chip warn" }, t("উত্তর দেননি")) : item.pick === item.a ? h("span", { class: "chip ok" }, t("আপনার উত্তর সঠিক")) : h("span", { class: "chip bad" }, t("আপনার উত্তর: {pick}", { pick: LETTERS[item.pick] }));
    root.append(h("div", { class: "q-side", style: { marginBottom: "0.3rem" } }, note));
  }
  if (extra) root.append(h("div", { class: "q-side" }, extra));
  if (tools) root.append(...toolBlock(item, mode, explBox, () => paint()));
  root.repaint = paint;
  root.lock = () => { locked = true; };
  return root;
}

function toolBlock(item, mode, explBox) {
  const noteBox = h("div", { class: "q-side note-box hide" });
  const bm = h("button", { class: "q-tool" + (bookmarks.has(item.id) ? " on" : ""), type: "button", "aria-pressed": String(bookmarks.has(item.id)), onclick: () => {
    const on = bookmarks.toggle(item.id);
    bm.classList.toggle("on", on); bm.setAttribute("aria-pressed", String(on));
    toast(on ? t("প্রশ্নটি সংরক্ষণ করা হয়েছে") : t("সংরক্ষণ থেকে সরানো হয়েছে"));
  } }, h("span", { html: icon("bookmark") }), t("সংরক্ষণ"));
  const out = [bm];
  if (mode === "learn") {
    const ln = h("button", { class: "q-tool" + (learned.has(item.id) ? " on" : ""), type: "button", "aria-pressed": String(learned.has(item.id)), onclick: () => {
      const on = learned.toggle(item.id); ln.classList.toggle("on", on); ln.setAttribute("aria-pressed", String(on));
      ln.lastChild.textContent = on ? t("শেখা হয়েছে") : t("শেখা হয়েছে চিহ্নিত করুন");
    } }, h("span", { html: icon("check") }), learned.has(item.id) ? t("শেখা হয়েছে") : t("শেখা হয়েছে চিহ্নিত করুন"));
    out.push(ln);
  }
  const hasNote = () => !!qnotes.get(item.id);
  const nb = h("button", { class: "q-tool" + (hasNote() ? " on" : ""), type: "button", onclick: () => {
    if (!noteBox.classList.contains("hide")) { noteBox.classList.add("hide"); return; }
    noteBox.innerHTML = "";
    const ta = h("textarea", { rows: 2, maxlength: 600, placeholder: t("এই প্রশ্ন নিয়ে নিজের নোট লিখুন"), "aria-label": t("নিজের নোট") });
    ta.value = qnotes.get(item.id);
    ta.addEventListener("blur", () => { qnotes.set(item.id, ta.value); nb.classList.toggle("on", hasNote()); });
    noteBox.append(ta);
    noteBox.classList.remove("hide");
    ta.focus();
  } }, h("span", { html: icon("pencil") }), t("নোট"));
  out.push(nb);
  out.push(h("button", { class: "q-tool", type: "button", onclick: async () => { await copyText(item.q + "\n" + item.o.map((x, i) => LETTERS[i] + ". " + x).join("\n")); toast(t("প্রশ্নটি কপি হয়েছে")); } }, h("span", { html: icon("copy") }), t("কপি")));
  out.push(h("button", { class: "q-tool", type: "button", onclick: () => reportQuestion(item.id) }, h("span", { html: icon("flag") }), t("ভুল রিপোর্ট")));
  return [h("div", { class: "q-side q-tools" }, ...out), noteBox];
}

/** "Please add an explanation": sent to the admin's report list (or copied for Telegram when there is no backend). */
export async function requestExplanation(id, btn) {
  const q = getQ(id);
  if (S.apiOn) {
    try {
      await api("/api/report", { method: "POST", body: { qid: id, reason: "need_explanation", note: "" } });
      asked.toggle(id);
      if (btn) { btn.disabled = true; btn.classList.add("btn-ghost"); const l = btn.querySelector(".lbl"); if (l) l.textContent = t("ব্যাখ্যা চাওয়া হয়েছে"); }
      toast(t("ধন্যবাদ! ব্যাখ্যা যোগ করার অনুরোধ পাঠানো হয়েছে"));
    } catch (e) { toast(e.status === 429 ? t("অনেক অনুরোধ পাঠানো হয়েছে, কিছুক্ষণ পরে চেষ্টা করুন") : t("অনুরোধ পাঠানো যায়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন"), "err"); }
  } else {
    await copyText(`ব্যাখ্যা চাই [${id}]\n${q ? q.q : ""}`);
    toast(t("প্রশ্নের তথ্য কপি হয়েছে। টেলিগ্রামে পেস্ট করে পাঠান"));
    window.open(developer().telegram, "_blank", "noopener,noreferrer");
  }
}

/** Student reports a wrong question: saved to the Worker if it exists, plus a Telegram shortcut. */
export async function reportQuestion(id) {
  const q = getQ(id);
  const dev = developer();
  const reasons = [["wrong_answer", t("উত্তর ভুল")], ["broken_text", t("প্রশ্ন বা অপশন অসম্পূর্ণ")], ["typo", t("বানান বা ভাষার ভুল")], ["other", t("অন্য সমস্যা")]];
  const sel = h("select", { id: "rp-reason" }, reasons.map(([v, label]) => h("option", { value: v }, label)));
  const note = h("textarea", { id: "rp-note", maxlength: 400, placeholder: t("কী ভুল পেলেন? (ঐচ্ছিক)") });
  const hp = h("input", { type: "text", tabindex: "-1", autocomplete: "off", style: { position: "absolute", left: "-9999px" }, "aria-hidden": "true" });
  const body = h("div", {}, h("p", { class: "muted small" }, t("প্রশ্ন নম্বর: {id}", { id })), h("div", { class: "field" }, h("label", { for: "rp-reason" }, t("সমস্যার ধরন")), sel), h("div", { class: "field" }, h("label", { for: "rp-note" }, t("বিস্তারিত")), note), hp);
  const textForTelegram = () => `ভুল রিপোর্ট [${id}]\n${q ? q.q : ""}\n${q ? q.o.map((x, i) => LETTERS[i] + ". " + x).join("\n") : ""}\n— ${reasons.find((r) => r[0] === sel.value)[1]}${note.value ? ": " + note.value : ""}`;
  const res = await modal({ title: t("প্রশ্নে ভুল রিপোর্ট করুন"), body, actions: [
    { label: t("বাতিল"), value: "cancel", class: "btn-ghost" },
    { label: t("টেলিগ্রামে জানান"), value: "tg", class: "btn-ghost" },
    ...(S.apiOn ? [{ label: t("রিপোর্ট পাঠান"), value: "send", class: "btn-primary" }] : []),
  ] });
  if (res === "tg") {
    await copyText(textForTelegram());
    toast(t("প্রশ্নের তথ্য কপি হয়েছে। টেলিগ্রামে পেস্ট করে পাঠান"));
    window.open(dev.telegram, "_blank", "noopener,noreferrer");
  } else if (res === "send") {
    try { await api("/api/report", { method: "POST", body: { qid: id, reason: sel.value, note: note.value, hp: hp.value } }); toast(t("ধন্যবাদ! রিপোর্ট পাঠানো হয়েছে")); }
    catch (e) { toast(e.status === 429 ? t("অনেক রিপোর্ট পাঠানো হয়েছে, কিছুক্ষণ পরে চেষ্টা করুন") : t("রিপোর্ট পাঠানো যায়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন"), "err"); }
  }
}
