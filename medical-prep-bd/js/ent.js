/* Who is the student and what did they buy. The token the Worker signs carries the benefit flags and the expiry (claim "pe"),
   so this works offline and never waits for the network: no flash of ads for a Premium student. */
const KEY = "mpb-session";
let session = null, loaded = false;
const nowSec = () => Math.floor(Date.now() / 1000);

function decode(token) {
  try {
    const p = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(decodeURIComponent(escape(atob(p + "=".repeat((4 - (p.length % 4)) % 4)))));
  } catch { return null; }
}
function load() {
  if (loaded) return;
  loaded = true;
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null");
    if (s && s.token) { const c = decode(s.token); if (c && c.exp > nowSec()) session = { ...s, claims: c }; }
  } catch { /* private mode: no saved session */ }
}
export const ent = {
  /** {token, claims, user, at}  or null */
  get() { load(); return session; },
  set(token, user) {
    loaded = true;
    const claims = decode(token);
    session = claims ? { token, claims, user: user || (session && session.user) || {}, at: nowSec() } : null;
    try { if (session) localStorage.setItem(KEY, JSON.stringify({ token, user: session.user, at: session.at })); else localStorage.removeItem(KEY); } catch {}
    window.dispatchEvent(new Event("mpb:ent"));
  },
  clear() { loaded = true; session = null; try { localStorage.removeItem(KEY); } catch {} window.dispatchEvent(new Event("mpb:ent")); },
  loggedIn() { load(); return !!session; },
  token() { load(); return session ? session.token : ""; },
  user() { load(); return session ? session.user || {} : null; },
  /** premium period still running? */
  active() { load(); return !!(session && session.claims.pe > nowSec()); },
  expires() { load(); return session && session.claims.pe > nowSec() ? session.claims.pe : 0; },
  /** does the student have this benefit right now (checked against the clock every time, so expiry takes effect at once) */
  can(flag) { load(); return !!(session && session.claims.pe > nowSec() && (session.claims.fl || []).includes(flag)); },
  /** a day or more since the last refresh from the Worker? */
  stale() { load(); return !!session && nowSec() - (session.at || 0) > 86400; },
};
