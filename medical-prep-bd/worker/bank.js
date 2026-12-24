/* The question bank kept in the database: questions the admin added (public) and explanations (Premium-gated).
   Everything is stored in chunks of 500 serial numbers per row, never one row per question. */
import { CHUNK } from "../js/flags.js";
import { checkPayloadRow } from "../js/importer.js";
import { HttpError, json, now, safeParse, sha1, allSettings, bumpVersion, audit, userFromRequest, tokenHas, benefitOn } from "./lib.js";

export const chunkOf = (n) => Math.floor((n - 1) / CHUNK);
const okSubject = (s) => /^[a-z0-9_]{2,20}$/i.test(String(s || ""));
const okKind = (k) => k === "q" || k === "x";

/* ---------- reading and writing chunks ---------- */
async function loadChunks(env, subject, kind, idxs) {
  const out = new Map();
  const list = [...new Set(idxs)];
  for (const idx of list) out.set(idx, { data: {}, exists: false });
  if (!list.length) return out;
  const { results } = await env.DB.prepare(`SELECT idx, data FROM bank WHERE subject=? AND kind=? AND idx IN (${list.map(() => "?").join(",")})`).bind(subject, kind, ...list).all();
  for (const r of results) out.set(r.idx, { data: safeParse(r.data, {}), exists: true });
  return out;
}
function metaOf(kind, data) {
  const vals = Object.values(data);
  if (kind === "x") return { n: vals.length, free: vals.filter((v) => v.f).length, reviewed: vals.filter((v) => v.s === "reviewed").length };
  return { n: vals.length, free: vals.filter((v) => v.free).length };
}
async function saveChunkStmt(env, subject, kind, idx, data) {
  if (!Object.keys(data).length) return env.DB.prepare("DELETE FROM bank WHERE subject=? AND kind=? AND idx=?").bind(subject, kind, idx);
  const text = JSON.stringify(data);
  if (text.length > 1_500_000) throw new HttpError(413, "chunk_too_large");
  return env.DB.prepare(
    "INSERT INTO bank(subject,kind,idx,data,meta,hash,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(subject,kind,idx) DO UPDATE SET data=excluded.data, meta=excluded.meta, hash=excluded.hash, updated_at=excluded.updated_at"
  ).bind(subject, kind, idx, text, JSON.stringify(metaOf(kind, data)), await sha1(text), now());
}

/** counts and hashes only (no text): used by /api/bootstrap for lock icons and "X explanations ready" */
export async function bankManifest(env) {
  const { results } = await env.DB.prepare("SELECT subject, kind, idx, meta, hash FROM bank ORDER BY subject, kind, idx").all();
  const out = { q: {}, x: {} };
  for (const r of results) {
    const m = safeParse(r.meta, {});
    const s = (out[r.kind][r.subject] = out[r.kind][r.subject] || { n: 0, free: 0, reviewed: 0, chunks: {} });
    s.n += m.n || 0; s.free += m.free || 0; s.reviewed += m.reviewed || 0; s.chunks[r.idx] = r.hash;
  }
  return out;
}

/* ---------- public delivery ---------- */
export async function serveChunk(request, env, kind, subject, idxRaw, url) {
  if (!okKind(kind) || !okSubject(subject) || !/^\d{1,4}$/.test(idxRaw)) throw new HttpError(404, "not_found");
  const idx = Number(idxRaw);
  const row = await env.DB.prepare("SELECT data, hash FROM bank WHERE subject=? AND kind=? AND idx=?").bind(subject, kind, idx).first();
  if (!row) return json({ items: {} }, 200, { "Cache-Control": "public, max-age=60" });
  const items = safeParse(row.data, {});
  const fresh = url.searchParams.get("h") === row.hash;
  const cacheYear = fresh ? "max-age=31536000, immutable" : "max-age=60";
  if (kind === "q") return json({ items, hash: row.hash }, 200, { "Cache-Control": "public, " + cacheYear, ETag: `"${row.hash}"` });
  // explanations: free items for everybody, everything only with a valid Premium token that has the "explanations" flag
  const cfg = await allSettings(env);
  const claims = await userFromRequest(request, env); // zero database reads
  const open = cfg.premiumOn !== "true" || !benefitOn(cfg, "explanations") || tokenHas(claims, "explanations");
  if (open) {
    const priv = cfg.premiumOn === "true" && benefitOn(cfg, "explanations");
    return json({ items, hash: row.hash, full: true }, 200, { "Cache-Control": priv ? "private, no-store" : "public, " + cacheYear, ETag: `"${row.hash}${priv ? "p" : "a"}"` });
  }
  const free = {}, locked = [];
  for (const [n, v] of Object.entries(items)) { if (v.f) free[n] = v; else locked.push(Number(n)); }
  return json({ items: free, locked, hash: row.hash, full: false }, 200, { "Cache-Control": "public, " + cacheYear, ETag: `"${row.hash}f"` });
}

/* ---------- import (one file = questions + explanations) ---------- */
const MODES = new Set(["new", "update", "replace"]);
export async function importRows(env, body, actor) {
  if (!body || body.rights !== true) throw new HttpError(400, "rights_required");
  const subject = String(body.subject || "");
  if (!okSubject(subject)) throw new HttpError(400, "bad_subject");
  const mode = MODES.has(body.mode) ? body.mode : "new";
  const rows = Array.isArray(body.rows) ? body.rows : null;
  if (!rows || rows.length > 250) throw new HttpError(400, "bad_rows");
  const seq = Number.isInteger(body.seq) && body.seq >= 0 ? body.seq : 0;
  const opts = body.opts && typeof body.opts === "object" ? body.opts : {};
  const reviewer = String(opts.reviewer || "").slice(0, 60);
  const batchStatus = opts.status === "reviewed" ? "reviewed" : "";

  // the batch (one history row per upload)
  let batch;
  if (body.batchId) {
    batch = await env.DB.prepare("SELECT id, summary, undo, undone, subject FROM import_batches WHERE id=?").bind(Number(body.batchId)).first();
    if (!batch || batch.subject !== subject) throw new HttpError(404, "batch_not_found");
    if (batch.undone) throw new HttpError(409, "batch_undone");
  } else {
    const key = String(body.key || "").slice(0, 40);
    if (key) batch = await env.DB.prepare("SELECT id, summary, undo, undone, subject FROM import_batches WHERE json_extract(summary,'$.key')=?").bind(key).first();
    if (!batch) {
      const total = Math.min(1000, Math.max(0, Number(body.total) || 0));
      const sum = { key, total, done: [], counts: { new: 0, update: 0, expl: 0, bad: 0, skipped: 0 } };
      const r = await env.DB.prepare("INSERT INTO import_batches(subject,mode,name,summary,undo,created) VALUES(?,?,?,?,'[]',?)").bind(subject, mode, String(body.name || "").slice(0, 120), JSON.stringify(sum), now()).run();
      batch = { id: r.meta.last_row_id, summary: JSON.stringify(sum), undo: "[]", undone: 0 };
    }
  }
  const sum = safeParse(batch.summary, { done: [], counts: {} });
  if (sum.done.includes(seq)) return { batchId: batch.id, seq, repeated: true, counts: sum.counts, errors: [] }; // a retry after a network error
  if ((sum.done.length + 1) * 250 > 5000) throw new HttpError(413, "batch_too_big");

  const errors = [], good = [];
  const counts = { new: 0, update: 0, expl: 0, bad: 0, skipped: 0 };
  const seen = new Set();
  rows.forEach((p, i) => {
    const c = checkPayloadRow(p);
    if (c.error) { counts.bad++; errors.push({ i, n: p && p.n, error: c.error }); return; }
    const key = c.row.act === "expl" ? "x" + c.row.n : "q" + c.row.n;
    if (seen.has(key)) { counts.skipped++; return; }
    seen.add(key); good.push(c.row);
  });

  const undo = safeParse(batch.undo, []);
  const qIdx = good.filter((r) => r.act !== "expl").map((r) => chunkOf(r.n));
  const xIdx = good.map((r) => chunkOf(r.n));
  const qCh = await loadChunks(env, subject, "q", qIdx);
  const xCh = await loadChunks(env, subject, "x", xIdx);
  const ovIds = good.filter((r) => r.act === "update").map((r) => `${subject}-${r.n}`);
  const ovPrev = new Map();
  for (let i = 0; i < ovIds.length; i += 80) {
    const part = ovIds.slice(i, i + 80);
    const { results } = await env.DB.prepare(`SELECT id, data, note FROM overrides WHERE id IN (${part.map(() => "?").join(",")})`).bind(...part).all();
    for (const r of results) ovPrev.set(r.id, r);
  }
  const dirtyQ = new Set(), dirtyX = new Set(), ovWrites = [];
  const t = now();

  for (const r of good) {
    const id = `${subject}-${r.n}`;
    let wroteQuestion = false;
    if (r.act === "new") {
      const ch = qCh.get(chunkOf(r.n));
      if (ch.data[r.n]) { counts.skipped++; continue; } // serial already used by an added question
      const entry = { q: r.q, o: r.o, a: r.a };
      if (r.f && r.f.length) entry.f = r.f;
      if (r.free === true) entry.free = 1;
      ch.data[r.n] = entry; dirtyQ.add(chunkOf(r.n));
      undo.push({ t: "q", n: r.n, prev: null });
      counts.new++; wroteQuestion = true;
    } else if (r.act === "update") {
      const ch = qCh.get(chunkOf(r.n));
      if (ch.data[r.n]) { // an added question: replace it in the bank
        undo.push({ t: "q", n: r.n, prev: ch.data[r.n] });
        const entry = { q: r.q, o: r.o, a: r.a };
        if (r.f && r.f.length) entry.f = r.f;
        if (r.free === true || (r.free == null && ch.data[r.n].free)) entry.free = 1;
        ch.data[r.n] = entry; dirtyQ.add(chunkOf(r.n));
      } else { // a GitHub question: store the fix as an override (same mechanism as the question fixer)
        const old = ovPrev.get(id);
        const prev = old ? safeParse(old.data, {}) : null;
        undo.push({ t: "o", id, prev, note: old ? old.note : "" });
        const data = { ...(prev || {}), q: r.q, o: r.o, a: r.a };
        if (r.f && r.f.length) data.hidden = true; else delete data.hidden;
        if (r.free === true) data.free = true; else if (r.free === false) delete data.free;
        data.verified = r.f && r.f.length ? undefined : true;
        if (!data.verified) delete data.verified;
        ovWrites.push(env.DB.prepare("INSERT INTO overrides(id,data,note,updated_at) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data, note=excluded.note, updated_at=excluded.updated_at").bind(id, JSON.stringify(data), old ? old.note : "", t));
      }
      counts.update++; wroteQuestion = true;
    }
    // explanation / reference / free-sample flag
    const wantsX = r.e != null || r.ref != null || (r.act === "expl" && r.free != null) || (r.st && r.act === "expl");
    if (wantsX) {
      const xc = xCh.get(chunkOf(r.n));
      const cur = xc.data[r.n] || null;
      let next = cur ? { ...cur } : null;
      if (r.e != null && r.e !== "") { next = next || { t: "", r: "", s: "draft", rv: "", f: 0 }; next.t = r.e; }
      else if (r.e === "" && mode === "replace" && cur) next = null; // only "replace" can remove an explanation
      if (next && r.ref != null && r.ref !== "") next.r = r.ref;
      if (next && r.ref === "" && mode === "replace") next.r = "";
      if (next && next.t) {
        const st = r.st || batchStatus || next.s || "draft";
        if (st !== next.s || r.e) { next.s = st; next.rv = st === "reviewed" ? (reviewer || next.rv || "") : ""; }
        if (r.free != null) next.f = r.free ? 1 : 0;
        next.u = t;
      } else if (next) next = null;
      const changed = JSON.stringify(cur) !== JSON.stringify(next);
      if (changed) {
        undo.push({ t: "x", n: r.n, prev: cur });
        if (next) xc.data[r.n] = next; else delete xc.data[r.n];
        dirtyX.add(chunkOf(r.n));
        if (!wroteQuestion) counts.expl++;
      } else if (!wroteQuestion) counts.skipped++;
    } else if (!wroteQuestion) counts.skipped++;
  }

  const stmts = [];
  for (const idx of dirtyQ) stmts.push(await saveChunkStmt(env, subject, "q", idx, qCh.get(idx).data));
  for (const idx of dirtyX) stmts.push(await saveChunkStmt(env, subject, "x", idx, xCh.get(idx).data));
  stmts.push(...ovWrites);
  sum.done.push(seq);
  for (const k of Object.keys(counts)) sum.counts[k] = (sum.counts[k] || 0) + counts[k];
  const undoText = JSON.stringify(undo);
  if (undoText.length > 1_800_000) throw new HttpError(413, "batch_too_big");
  stmts.push(env.DB.prepare("UPDATE import_batches SET summary=?, undo=?, mode=? WHERE id=?").bind(JSON.stringify(sum), undoText, mode, batch.id));
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
  await bumpVersion(env);
  if (seq === 0 || stmts.length > 1) await audit(env, actor, "import", `${subject}#${batch.id}`, counts);
  return { batchId: batch.id, seq, counts, errors: errors.slice(0, 50) };
}

export async function undoBatch(env, id, actor) {
  const batch = await env.DB.prepare("SELECT id, subject, undo, undone FROM import_batches WHERE id=?").bind(id).first();
  if (!batch) throw new HttpError(404, "batch_not_found");
  if (batch.undone) throw new HttpError(409, "already_undone");
  const last = await env.DB.prepare("SELECT MAX(id) m FROM import_batches WHERE undone=0").first();
  if (last.m !== batch.id) throw new HttpError(409, "only_last_batch");
  const ops = safeParse(batch.undo, []);
  const subject = batch.subject;
  const qCh = await loadChunks(env, subject, "q", ops.filter((o) => o.t === "q").map((o) => chunkOf(o.n)));
  const xCh = await loadChunks(env, subject, "x", ops.filter((o) => o.t === "x").map((o) => chunkOf(o.n)));
  const dirtyQ = new Set(), dirtyX = new Set(), stmts = [];
  for (const op of ops.slice().reverse()) {
    if (op.t === "q") { const c = qCh.get(chunkOf(op.n)); if (op.prev) c.data[op.n] = op.prev; else delete c.data[op.n]; dirtyQ.add(chunkOf(op.n)); }
    else if (op.t === "x") { const c = xCh.get(chunkOf(op.n)); if (op.prev) c.data[op.n] = op.prev; else delete c.data[op.n]; dirtyX.add(chunkOf(op.n)); }
    else if (op.t === "o") {
      if (op.prev) stmts.push(env.DB.prepare("INSERT INTO overrides(id,data,note,updated_at) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data, note=excluded.note, updated_at=excluded.updated_at").bind(op.id, JSON.stringify(op.prev), op.note || "", now()));
      else stmts.push(env.DB.prepare("DELETE FROM overrides WHERE id=?").bind(op.id));
    }
  }
  for (const idx of dirtyQ) stmts.push(await saveChunkStmt(env, subject, "q", idx, qCh.get(idx).data));
  for (const idx of dirtyX) stmts.push(await saveChunkStmt(env, subject, "x", idx, xCh.get(idx).data));
  stmts.push(env.DB.prepare("UPDATE import_batches SET undone=1 WHERE id=?").bind(id));
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
  await bumpVersion(env);
  await audit(env, actor, "import_undo", `${subject}#${id}`, `${ops.length} পরিবর্তন ফেরানো হয়েছে`);
  return { undone: ops.length };
}

/* ---------- admin: explanations ---------- */
export async function adminBankAll(env, kind, subject) {
  if (!okKind(kind) || !okSubject(subject)) throw new HttpError(404, "not_found");
  const { results } = await env.DB.prepare("SELECT data FROM bank WHERE subject=? AND kind=? ORDER BY idx").bind(subject, kind).all();
  const items = {};
  for (const r of results) Object.assign(items, safeParse(r.data, {}));
  return { items };
}
export async function saveExplanation(env, subject, n, body, actor) {
  if (!okSubject(subject) || !Number.isInteger(n) || n < 1) throw new HttpError(400, "bad_id");
  const idx = chunkOf(n);
  const ch = (await loadChunks(env, subject, "x", [idx])).get(idx);
  const text = String(body.t == null ? "" : body.t).replace(/<[^>]*>/g, "").trim();
  if (text.length > 1500) throw new HttpError(400, "explanation_too_long");
  if (!text) delete ch.data[n];
  else {
    const old = ch.data[n] || {};
    const s = body.s === "reviewed" ? "reviewed" : "draft";
    ch.data[n] = { t: text, r: String(body.r || "").slice(0, 200), s, rv: s === "reviewed" ? String(body.rv || old.rv || "").slice(0, 60) : "", f: body.f ? 1 : 0, u: now() };
  }
  await (await saveChunkStmt(env, subject, "x", idx, ch.data)).run();
  await bumpVersion(env);
  await audit(env, actor, "expl_save", `${subject}-${n}`, text ? "সংরক্ষণ" : "মুছে ফেলা");
  return { ok: true };
}
export async function bulkExplanationStatus(env, subject, ns, status, reviewer, actor) {
  if (!okSubject(subject) || !Array.isArray(ns) || ns.length > 500) throw new HttpError(400, "bad_ids");
  const st = status === "reviewed" ? "reviewed" : "draft";
  const idxs = ns.map((n) => chunkOf(Number(n)));
  const chs = await loadChunks(env, subject, "x", idxs);
  const dirty = new Set(); let changed = 0;
  for (const n of ns) {
    const c = chs.get(chunkOf(Number(n))); const e = c && c.data[n];
    if (!e) continue;
    e.s = st; e.rv = st === "reviewed" ? String(reviewer || "").slice(0, 60) : ""; e.u = now(); dirty.add(chunkOf(Number(n))); changed++;
  }
  const stmts = [];
  for (const idx of dirty) stmts.push(await saveChunkStmt(env, subject, "x", idx, chs.get(idx).data));
  if (stmts.length) { await env.DB.batch(stmts); await bumpVersion(env); }
  await audit(env, actor, "expl_bulk_" + st, subject, `${changed}টি`);
  return { changed };
}
export async function importHistory(env) {
  const { results } = await env.DB.prepare("SELECT id, subject, mode, name, summary, created, undone FROM import_batches ORDER BY id DESC LIMIT 20").all();
  return { items: results.map((r) => ({ id: r.id, subject: r.subject, mode: r.mode, name: r.name, created: r.created, undone: !!r.undone, summary: safeParse(r.summary, {}) })) };
}
