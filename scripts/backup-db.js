#!/usr/bin/env node
/**
 * 💾 Copie de la base SQLite (data/ronin.db) : XP, ryō, comptes liés, viewers Twitch, réglages…
 * Copie cohérente même bot allumé (VACUUM INTO), fichier lisible par root seulement, les N plus récentes gardées.
 * Les jetons (data/twitch-tokens.json, .env) ne sont PAS copiés : ce sont des secrets, à ne jamais mettre en sauvegarde partagée.
 *
 *   node scripts/backup-db.js [dossier] [nombre à garder]
 *   (par défaut : data/sauvegardes-base, 14)
 */
const fs = require('node:fs');
const path = require('node:path');

function backupDb({ dbFile, dir, keep = 14, now = new Date() }) {
  const { DatabaseSync } = require('node:sqlite');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stamp = now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const file = path.join(dir, `ronin-${stamp}.db`);
  const conn = new DatabaseSync(dbFile);
  try {
    conn.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`);
  } finally {
    conn.close();
  }
  fs.chmodSync(file, 0o600);
  // Vérification : la copie s'ouvre et passe le contrôle d'intégrité
  const check = new DatabaseSync(file, { readOnly: true });
  const ok = check.prepare('PRAGMA integrity_check').get();
  check.close();
  if (Object.values(ok)[0] !== 'ok') throw new Error(`Copie corrompue : ${file}`);
  const old = fs
    .readdirSync(dir)
    .filter((f) => /^ronin-\d{8}-\d{6}\.db$/.test(f))
    .sort()
    .reverse()
    .slice(keep);
  for (const f of old) fs.unlinkSync(path.join(dir, f));
  return { file, removed: old.length };
}

if (require.main === module) {
  process.removeAllListeners('warning'); // avertissement « SQLite expérimental »
  const root = path.join(__dirname, '..');
  const dataDir = process.env.RONIN_DATA_DIR || path.join(root, 'data');
  const dir = path.resolve(process.argv[2] || path.join(dataDir, 'sauvegardes-base'));
  const keep = Number.parseInt(process.argv[3] || '14', 10);
  try {
    const r = backupDb({ dbFile: path.join(dataDir, 'ronin.db'), dir, keep });
    console.log(`✅ Base sauvegardée : ${r.file}${r.removed ? ` (${r.removed} ancienne(s) supprimée(s))` : ''}`);
  } catch (e) {
    console.error(`❌ Sauvegarde de la base : ${e.message}`);
    process.exit(1);
  }
}

module.exports = { backupDb };
