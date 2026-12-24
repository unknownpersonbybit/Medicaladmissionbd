// Importer: templates, aliases, serials, explanation-only rows, limits, duplicates, modes, error CSV, export round trip.
import * as L from "./lib_min.mjs";
import * as I from "../js/importer.js";
const { ok, eq } = L;
const ctx = (over = {}) => ({ existing: new Map([[1, "প্রথম প্রশ্ন?"], [2, "দ্বিতীয় প্রশ্ন?"]]), maxSerial: 2, byText: new Map([[I.normText("প্রথম প্রশ্ন?"), 1], [I.normText("দ্বিতীয় প্রশ্ন?"), 2]]), ...over });
const run = (text, mode = "new", c = ctx()) => { const rd = I.readFile(text); return rd.fatal ? { fatal: rd.fatal } : I.analyse(rd.rows, c, mode); };
const H = "serial,question,option_ক,option_খ,option_গ,option_ঘ,correct,explanation,reference,free,status\n";

console.log("— templates");
let a = run(I.TEMPLATE_CSV); ok(a.sum.bad === 1 && /উদাহরণ সারিটি মুছে ফেলুন/.test(a.items[0].errors[0]), "CSV template sample row is rejected until deleted");
a = run(I.TEMPLATE_JSON); ok(a.sum.bad === 1, "JSON template sample row is rejected until deleted");

console.log("— rows");
a = run(H + '"","নতুন প্রশ্ন?","এক","দুই","তিন","চার","খ","ব্যাখ্যা","সূত্র","হ্যাঁ","যাচাইকৃত"\n');
ok(a.sum.new === 1 && a.sum.withExpl === 1 && a.items[0].n === 3 && a.items[0].auto, "serial auto-assigned after the highest existing one");
eq(I.toPayload(a.items)[0].free, true, "free flag carried into the payload");
a = run(H + '"1","","","","","","","শুধু ব্যাখ্যা","সূত্র","",""\n');
ok(a.sum.expl === 1 && I.toPayload(a.items)[0].act === "expl", "explanation-only row touches no question");
a = run(H + '"99","","","","","","","ব্যাখ্যা","","",""\n'); ok(a.sum.bad === 1, "explanation for a missing serial is an error");
a = run(H + '"","প্রশ্ন","","দুই","তিন","চার","ক","","","",""\n'); ok(a.sum.bad === 1, "an empty option is an error");
a = run(H + '"","প্রশ্ন?","এক","দুই","তিন","চার","ঙ","","","",""\n'); ok(a.sum.bad === 1, "answer outside ক-ঘ is an error");
a = run(H + '"","প্রথম প্রশ্ন?","এক","দুই","তিন","চার","ক","","","",""\n'); ok(a.sum.dup === 1, "same text as an existing question is a duplicate");
a = run(H + '"","একই?","এক","দুই","তিন","চার","ক","","","",""\n"","একই?","এক","দুই","তিন","চার","ক","","","",""\n'); ok(a.sum.new === 1 && a.sum.dup === 1, "duplicate inside the file");
a = run(H + '"","প্রশ্ন? আরেকটি প্রশ্ন?","এক","দুই","তিন","চার","ক","","","",""\n'); ok(a.sum.new === 1 && a.sum.flagged === 1, "two question marks: imported but flagged (stays hidden)");
a = run(H + '"","প্রশ্ন?","এক","এক","তিন","চার","ক","","","",""\n'); ok(a.items[0].flags.includes("dupopt"), "equal options flagged");
a = run(H + '"","প্রশ্ন?","এক","দুই","তিন","চার","ক","<b>বোল্ড</b> <script>x</script>","","",""\n'); ok(!/[<>]/.test(a.items[0].e), "HTML is stripped from explanations");
a = run(H + '"","প্রশ্ন?","এক","দুই","তিন","চার","ক","' + "ক".repeat(1501) + '","","",""\n'); ok(a.sum.bad === 1, "explanation over 1500 characters is an error");
a = run(H + '"","প্রশ্ন?","এক","দুই","তিন","চার","ক","ব্যাখ্যা","","",""\n'); ok(a.items[0].warnings.length === 1, "missing reference is a warning, not an error");
a = run(H + '"","প্রশ্ন?","এক","দুই","তিন","চার","ক","ব্যাখ্যা","সূত্র","","চূড়ান্ত"\n'); ok(a.sum.bad === 1, "unknown status is an error");

console.log("— aliases, order, digits");
a = run("প্রশ্ন,সঠিক,ক,খ,গ,ঘ,ব্যাখ্যা\nপ্রশ্ন একটি?,গ,১,২,৩,৪,ব্যাখ্যা\n"); ok(a.sum.new === 1 && a.items[0].a === 2, "Bangla headers, other column order");
a = run(JSON.stringify([{ question: "জেসন প্রশ্ন?", options: { ক: "১", খ: "২", গ: "৩", ঘ: "৪" }, correctOption: "ঘ", explanation: "ই" }])); ok(a.sum.new === 1 && a.items[0].a === 3, "JSON rows");
a = run(H + '"৩","নতুন?","এক","দুই","তিন","চার","ক","","","",""\n'); ok(a.items[0].n === 3, "Bangla digits in serial");

console.log("— modes");
const dupRow = H + '"1","সংশোধিত প্রথম প্রশ্ন?","এক","দুই","তিন","চার","ক","নতুন ব্যাখ্যা","সূত্র","",""\n';
a = run(dupRow, "new"); ok(a.sum.expl === 1 && a.sum.update === 0, "mode new: existing question kept, explanation attached");
a = run(dupRow, "update"); ok(a.sum.update === 1, "mode update: existing question changed");
a = run(H + '"1","সংশোধিত প্রথম প্রশ্ন?","এক","দুই","তিন","চার","ক","","","",""\n', "replace"); eq(I.toPayload(a.items, { replace: true })[0].e, "", "mode replace: empty explanation clears");
a = run(H + '"1","সংশোধিত প্রথম প্রশ্ন?","এক","দুই","তিন","চার","ক","","","",""\n', "update"); ok(!("e" in I.toPayload(a.items)[0]), "mode update: empty explanation never deletes");

console.log("— worker re-check, error CSV, export");
eq(I.checkPayloadRow({ act: "new", n: 5, q: "প্রশ্ন?", o: ["ক১", "খ২", "গ৩", "ঘ৪"], a: 1, e: "<i>x</i>" }).row.e, "x", "Worker re-checks rows with the same rules");
ok(I.checkPayloadRow({ act: "new", n: 5, q: "", o: [], a: 9 }).error === "bad_question", "bad payload row refused");
a = run(H + '"","","","","","","","","","",""\n"","প্রশ্ন?","এক","দুই","তিন","চার","ক","","","",""\n'); const ec = I.errorCsv(a.items); ok(ec.includes("সমস্যা") && ec.split("\n").length >= 2, "error CSV has the Bangla problem column");
const out = I.toTemplateCsv([{ n: 7, q: "এক \"উদ্ধৃতি\", কমা?", o: ["ক১", "খ২", "গ৩", "ঘ৪"], a: 2, e: "ব্যাখ্যা", ref: "সূত্র", st: "reviewed" }]);
const back = run(out, "new", ctx({ existing: new Map(), maxSerial: 0, byText: new Map() }));
ok(back.sum.new === 1 && back.items[0].q === 'এক "উদ্ধৃতি", কমা?' && back.items[0].a === 2 && back.items[0].status === "reviewed", "export then import loses nothing (quotes, commas, status)");
ok(I.readFile("").fatal && I.readFile("{bad").fatal, "empty / broken files give a Bangla message");
L.summary();
