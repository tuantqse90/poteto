// What this server keeps: a session's free asks, the day's ask counts, shared chats and thumbs up / down. One SQLite file.
import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { config } from "./config";

let db: Database | null = null;
function store(): Database {
  if (db) return db;
  const path = config.dbPath();
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  db = new Database(path, { create: true });
  db.run("PRAGMA journal_mode = WAL");
  db.run("CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, free_used INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL)");
  db.run("CREATE TABLE IF NOT EXISTS shares (id TEXT PRIMARY KEY, session TEXT NOT NULL, body TEXT NOT NULL, at INTEGER NOT NULL)");
  db.run("CREATE TABLE IF NOT EXISTS daily (day TEXT NOT NULL, who TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, who))");
  db.run("CREATE TABLE IF NOT EXISTS feedback (session TEXT NOT NULL, question TEXT NOT NULL, rating TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (session, question))");
  return db;
}
/** Tests use a fresh in-memory store. */
export function resetStore(): void {
  db?.close();
  db = null;
}

/** A shared chat: stored as given (already cleaned by the caller), read back by id. At most 50 per session per day. */
export function saveShare(sessionId: string, body: string): string | null {
  const s = store();
  const n = (s.query("SELECT COUNT(*) AS n FROM shares WHERE session = ? AND at > ?").get(sessionId, Date.now() - 86_400_000) as { n: number }).n;
  if (n >= 50) return null;
  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  s.run("INSERT INTO shares (id, session, body, at) VALUES (?, ?, ?, ?)", [id, sessionId, body, Date.now()]);
  return id;
}
export function readShare(id: string): string | null {
  const row = store().query("SELECT body FROM shares WHERE id = ?").get(id) as { body: string } | null;
  return row?.body ?? null;
}

/** A thumbs up / down on an answer: one row per session and question, the last click wins. */
export function saveFeedback(sessionId: string, question: string, rating: "up" | "down"): void {
  store().run("INSERT OR REPLACE INTO feedback (session, question, rating, at) VALUES (?, ?, ?, ?)", [sessionId, question.slice(0, 500), rating, Date.now()]);
}

export function session(id: string) {
  const s = store();
  s.run("INSERT OR IGNORE INTO sessions (id, created) VALUES (?, ?)", [id, Date.now()]);
  const row = s.query("SELECT free_used FROM sessions WHERE id = ?").get(id) as { free_used: number };
  return { id, freeLeft: Math.max(0, config.freeAsks() - row.free_used), unlimited: config.unlimitedAsks() };
}

/** Spend one ask. false = this session has none left. */
export function spendAsk(id: string): { ok: boolean; source?: "free" | "unlimited" } {
  const s = store();
  session(id);
  if (config.unlimitedAsks()) return { ok: true, source: "unlimited" };
  const free = s.run("UPDATE sessions SET free_used = free_used + 1 WHERE id = ? AND free_used < ?", [id, config.freeAsks()]);
  return free.changes ? { ok: true, source: "free" } : { ok: false };
}

/** Give an ask back when the answer failed before it was delivered. */
export function refundAsk(id: string, source: "free" | "unlimited"): void {
  if (source === "unlimited") return;
  store().run("UPDATE sessions SET free_used = MAX(0, free_used - 1) WHERE id = ?", [id]);
}

/** Counts one ask against a daily cap (UTC day): a network address, or the whole site. false = the cap is reached.
 *  A session id is chosen by the browser, so the session allowance alone does not stop a script; this does. */
export function allowToday(who: string, cap: number, now = Date.now()): boolean {
  const s = store(), day = new Date(now).toISOString().slice(0, 10);
  s.run("INSERT OR IGNORE INTO daily (day, who) VALUES (?, ?)", [day, who]);
  return s.run("UPDATE daily SET n = n + 1 WHERE day = ? AND who = ? AND n < ?", [day, who, cap]).changes > 0;
}
