/**
 * 🗄️ Données Twitch dans la base SQLite de Kensei (le même fichier que tout le reste : data/ronin.db).
 * Tables : viewers Twitch (ryo des comptes non liés, omikuji, statut follow/abo), liens Twitch ↔ Discord,
 * codes de liaison (10 min, usage unique) et citations.
 */
import store from '../store.js';

const { sql } = store;

sql.exec(`
  CREATE TABLE IF NOT EXISTS twitch_users (
    login TEXT PRIMARY KEY,
    display TEXT NOT NULL,
    ryo INTEGER NOT NULL DEFAULT 0,
    last_earn INTEGER NOT NULL DEFAULT 0,
    omikuji_day TEXT,
    follower INTEGER NOT NULL DEFAULT 0,
    sub_tier TEXT,
    checked_at INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS links (
    discord_id TEXT PRIMARY KEY,
    twitch_login TEXT NOT NULL UNIQUE,
    linked_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS link_codes (
    code TEXT PRIMARY KEY,
    discord_id TEXT NOT NULL,
    twitch_login TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS quotes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL,
    added_by TEXT,
    added_at INTEGER NOT NULL
  );
`);

export type ViewerRow = {
  login: string;
  display: string;
  ryo: number;
  last_earn: number;
  omikuji_day: string | null;
  follower: number;
  sub_tier: string | null;
  checked_at: number;
};

/** Pseudo Twitch normalisé : minuscules, sans @, caractères autorisés par Twitch uniquement */
export const cleanLogin = (s: unknown): string =>
  String(s ?? '')
    .trim()
    .replace(/^@/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 25);

const getViewerStmt = sql.prepare('SELECT * FROM twitch_users WHERE login = ?');
const insertViewerStmt = sql.prepare('INSERT OR IGNORE INTO twitch_users (login, display) VALUES (?, ?)');

/** Viewer Twitch (créé au premier passage) */
export function viewer(login: string, display = login): ViewerRow {
  const l = cleanLogin(login);
  insertViewerStmt.run(l, String(display).slice(0, 40) || l);
  return getViewerStmt.get(l) as ViewerRow;
}

export function updateViewer(login: string, patch: Partial<Omit<ViewerRow, 'login'>>): void {
  const keys = Object.keys(patch).filter((k) => ['display', 'ryo', 'last_earn', 'omikuji_day', 'follower', 'sub_tier', 'checked_at'].includes(k));
  if (!keys.length) return;
  viewer(login); // un viewer jamais vu (ex. follow avant son premier message) est créé
  const values = keys.map((k) => (patch as Record<string, string | number | null>)[k] ?? null);
  sql.prepare(`UPDATE twitch_users SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE login = ?`).run(...values, cleanLogin(login));
}

export function topViewers(limit = 5): ViewerRow[] {
  return sql.prepare('SELECT * FROM twitch_users ORDER BY ryo DESC, login ASC LIMIT ?').all(limit) as ViewerRow[];
}

// ───────── Liens Twitch ↔ Discord ─────────
export type LinkRow = { discord_id: string; twitch_login: string; linked_at: number };
export const linkByDiscord = (id: string) => (sql.prepare('SELECT * FROM links WHERE discord_id = ?').get(id) as LinkRow | undefined) ?? null;
export const linkByLogin = (login: string) => (sql.prepare('SELECT * FROM links WHERE twitch_login = ?').get(cleanLogin(login)) as LinkRow | undefined) ?? null;
export const allLinks = () => sql.prepare('SELECT * FROM links ORDER BY linked_at').all() as LinkRow[];
export function saveLink(discordId: string, login: string, now = Date.now()): void {
  sql.prepare('INSERT INTO links (discord_id, twitch_login, linked_at) VALUES (?, ?, ?)').run(discordId, cleanLogin(login), now);
}
export function deleteLink(discordId: string): LinkRow | null {
  const l = linkByDiscord(discordId);
  if (l) sql.prepare('DELETE FROM links WHERE discord_id = ?').run(discordId);
  return l;
}

// ───────── Codes de liaison ─────────
export type CodeRow = { code: string; discord_id: string; twitch_login: string; expires_at: number };
export function saveCode(code: string, discordId: string, login: string, expiresAt: number): void {
  sql.prepare('DELETE FROM link_codes WHERE discord_id = ? OR expires_at < ?').run(discordId, Date.now());
  sql.prepare('INSERT INTO link_codes (code, discord_id, twitch_login, expires_at) VALUES (?, ?, ?, ?)').run(code, discordId, cleanLogin(login), expiresAt);
}
/** Lit un code sans le consommer (pour vérifier qui le tape) */
export const peekCode = (code: string) => (sql.prepare('SELECT * FROM link_codes WHERE code = ?').get(String(code).toUpperCase()) as CodeRow | undefined) ?? null;
export const deleteCode = (code: string) => void sql.prepare('DELETE FROM link_codes WHERE code = ?').run(String(code).toUpperCase());
export const codeFor = (discordId: string) => (sql.prepare('SELECT * FROM link_codes WHERE discord_id = ?').get(discordId) as CodeRow | undefined) ?? null;
export function takeCode(code: string): CodeRow | null {
  const row = (sql.prepare('SELECT * FROM link_codes WHERE code = ?').get(String(code).toUpperCase()) as CodeRow | undefined) ?? null;
  if (row) sql.prepare('DELETE FROM link_codes WHERE code = ?').run(row.code); // usage unique
  return row;
}

// ───────── Citations ─────────
export type QuoteRow = { id: number; text: string; added_by: string | null; added_at: number };
export function addQuote(text: string, by: string | null, now = Date.now()): number {
  const r = sql.prepare('INSERT INTO quotes (text, added_by, added_at) VALUES (?, ?, ?)').run(String(text).slice(0, 400), by, now);
  return Number(r.lastInsertRowid);
}
export const quoteCount = () => (sql.prepare('SELECT count(*) AS n FROM quotes').get() as { n: number }).n;
/** n-ième citation (1 = la première), dans l'ordre d'ajout */
export const quoteAt = (n: number) => (sql.prepare('SELECT * FROM quotes ORDER BY id LIMIT 1 OFFSET ?').get(n - 1) as QuoteRow | undefined) ?? null;

/** Transaction : tout ou rien */
export function transaction<T>(fn: () => T): T {
  sql.exec('BEGIN');
  try {
    const r = fn();
    sql.exec('COMMIT');
    return r;
  } catch (e) {
    sql.exec('ROLLBACK');
    throw e;
  }
}
