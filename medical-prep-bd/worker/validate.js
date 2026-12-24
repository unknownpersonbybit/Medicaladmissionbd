/* Checks the JSON the admin saves for plans, payment methods, benefits and so on. Returns the cleaned JSON text. */
import { FLAG_KEYS } from "../js/flags.js";
import { HttpError, safeParse } from "./lib.js";

const str = (v, max) => String(v == null ? "" : v).trim().slice(0, max);
const int = (v, lo, hi, d = 0) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const bad = (key) => new HttpError(400, key + "_invalid");
const urlOk = (u) => u === "" || /^(https:\/\/|\/api\/asset\/|assets\/)/.test(u);

export const JSON_KEYS = {
  plans(v) {
    if (!Array.isArray(v) || v.length > 20) throw bad("plans");
    const ids = new Set();
    return v.map((p, i) => {
      const id = str(p.id, 20);
      if (!/^[a-z0-9_-]{2,20}$/i.test(id) || ids.has(id)) throw bad("plans");
      ids.add(id);
      const price = int(p.price, 1, 1000000), sale = p.sale == null || p.sale === "" ? null : int(p.sale, 1, 1000000);
      const kind = ["months", "exam", "life"].includes(p.dur && p.dur.kind) ? p.dur.kind : "months";
      if (!str(p.name, 60)) throw bad("plans");
      return { id, name: str(p.name, 60), price, sale: sale && sale < price ? sale : null, dur: { kind, months: int(p.dur && p.dur.months, 1, 120, 1) },
        flags: [...new Set((Array.isArray(p.flags) ? p.flags : []).filter((f) => FLAG_KEYS.includes(f)))], badge: str(p.badge, 20), desc: str(p.desc, 200), order: int(p.order, 0, 999, i), active: p.active !== false };
    });
  },
  methods(v) {
    if (!Array.isArray(v) || v.length > 12) throw bad("methods");
    const ids = new Set();
    return v.map((m, i) => {
      const id = str(m.id, 20);
      if (!/^[a-z0-9_-]{2,20}$/i.test(id) || ids.has(id)) throw bad("methods");
      ids.add(id);
      const regex = str(m.regex, 100);
      if (regex) { try { new RegExp(regex); } catch { throw bad("methods"); } }
      const logo = str(m.logo, 200), qr = str(m.qr, 200);
      if (!urlOk(logo) || !urlOk(qr)) throw bad("methods");
      return { id, name: str(m.name, 40), number: str(m.number, 30), type: ["personal", "agent", "merchant"].includes(m.type) ? m.type : "personal", logo, qr, steps: str(m.steps, 1000), regex, on: m.on !== false, order: int(m.order, 0, 999, i) };
    });
  },
  benefits(v) {
    if (!Array.isArray(v) || v.length > 20) throw bad("benefits");
    return v.map((b, i) => {
      if (!FLAG_KEYS.includes(b.flag)) throw bad("benefits"); // a row can only exist for a benefit the code really enforces
      return { flag: b.flag, label: str(b.label, 80), free: str(b.free, 40), premium: str(b.premium, 40), on: b.on !== false, order: int(b.order, 0, 999, i) };
    });
  },
  faq(v) {
    if (!Array.isArray(v) || v.length > 15) throw bad("faq");
    return v.map((x) => ({ q: str(x.q, 200), a: str(x.a, 800) })).filter((x) => x.q && x.a);
  },
  free(v) {
    if (!v || typeof v !== "object") throw bad("free");
    const per = {};
    for (const [k, n] of Object.entries(v.per || {})) if (/^[a-z0-9_]{2,20}$/i.test(k) && n !== "" && n != null) per[k] = int(n, 0, 1000000);
    return { on: !!v.on, all: !!v.all, mode: ["first", "marked", "mixed"].includes(v.mode) ? v.mode : "first", per, total: v.total === "" || v.total == null ? null : int(v.total, 0, 1000000) };
  },
  pages(v) {
    if (!v || typeof v !== "object") throw bad("pages");
    const out = {};
    for (const k of ["refund", "terms", "privacy", "advertise", "sample"]) out[k] = str(v[k], 8000);
    out.rates = (Array.isArray(v.rates) ? v.rates : []).slice(0, 10).map((r) => ({ name: str(r.name, 60), price: str(r.price, 40), desc: str(r.desc, 200) })).filter((r) => r.name);
    return out;
  },
  payMessages(v) {
    if (!v || typeof v !== "object") throw bad("payMessages");
    return { pending: str(v.pending, 240), approved: str(v.approved, 240), rejected: str(v.rejected, 240), help: str(v.help, 240) };
  },
};
const LIMIT = { plans: 20000, methods: 30000, benefits: 8000, faq: 12000, free: 4000, pages: 60000, payMessages: 1500 };
export const JSON_SETTING_KEYS = Object.keys(JSON_KEYS);

export function cleanJsonSetting(key, raw) {
  if (raw === "" || raw == null) return "";
  const v = safeParse(String(raw), undefined);
  if (v === undefined) throw bad(key);
  const out = JSON.stringify(JSON_KEYS[key](v));
  if (out.length > LIMIT[key]) throw new HttpError(413, key + "_too_large");
  return out;
}
