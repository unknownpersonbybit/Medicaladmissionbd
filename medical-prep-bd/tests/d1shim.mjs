/* A tiny stand-in for Cloudflare D1 built on Node's own SQLite (node:sqlite), so the Worker can be tested without a network.
   It counts every query, so tests can prove that a request needs no database read. */
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";

export function makeDB(schemaPath) {
  const db = new DatabaseSync(":memory:");
  db.exec(fs.readFileSync(schemaPath, "utf8"));
  const log = [];
  const norm = (a) => a.map((x) => (x === undefined ? null : typeof x === "boolean" ? Number(x) : x));
  class Stmt {
    constructor(sql) { this.sql = sql; this.args = []; }
    bind(...a) { this.args = norm(a); return this; }
    _s() { log.push(this.sql.replace(/\s+/g, " ").slice(0, 90)); return db.prepare(this.sql); }
    async first() { return this._s().get(...this.args) || null; }
    async all() { const results = this._s().all(...this.args); return { results, meta: {} }; }
    async run() { const r = this._s().run(...this.args); return { success: true, meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } }; }
    _runSync() { const r = this._s().run(...this.args); return { success: true, meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } }; }
  }
  return {
    prepare: (sql) => new Stmt(sql),
    async batch(stmts) { db.exec("BEGIN"); try { const out = stmts.map((s) => s._runSync()); db.exec("COMMIT"); return out; } catch (e) { db.exec("ROLLBACK"); throw e; } },
    raw: db, log, reset() { log.length = 0; },
  };
}
