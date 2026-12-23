/* Every sentence the student sees goes through t(). The admin panel can replace any of them:
   the replacement text is stored in the Cloudflare database (setting "texts") as {"original text": "your text"}.
   Use {name} inside a text to show a value, e.g. t("{n}টি প্রশ্ন", {n: 5}). Texts are always shown as plain text. */
let map = Object.create(null);

export function setTexts(obj) {
  map = Object.create(null);
  if (obj && typeof obj === "object") for (const [k, v] of Object.entries(obj)) if (typeof v === "string" && v.trim()) map[k] = v;
}
export function parseTexts(raw) {
  try { const o = JSON.parse(raw || "{}"); return o && typeof o === "object" && !Array.isArray(o) ? o : {}; } catch { return {}; }
}
export const hasText = (s) => Object.prototype.hasOwnProperty.call(map, s);

export function t(s, vars) {
  let r = hasText(s) ? map[s] : s;
  if (vars) r = r.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m));
  return r;
}
