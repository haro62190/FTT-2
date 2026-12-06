/**
 * Importe les données de l'ancien bot Twitch dans la base de Kensei (data/ronin.db) :
 *   npm run migrate:twitch -- /chemin/data.json [/chemin/tokens.json]
 * - ryo, omikuji du jour et citations ; les fichiers d'origine ne sont PAS modifiés ;
 * - une seconde importation du même fichier est refusée (pas de ryo en double) ;
 * - tokens.json est copié en data/twitch-tokens.json (droits 600), seulement s'il n'existe pas déjà.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import store from '../src/store.js';
import { viewer, updateViewer, addQuote, transaction, cleanLogin } from '../src/twitch/db.mts';

type OldData = { users?: Record<string, { ryo?: number; last?: number }>; quotes?: string[]; omikuji?: Record<string, string> };

export function migrate(dataFile: string, tokenFile?: string): { users: number; ryo: number; quotes: number; tokens: boolean } {
  const raw = fs.readFileSync(dataFile, 'utf8');
  const hash = crypto.createHash('sha256').update(raw).digest('hex');
  const done = ((store.db as Record<string, unknown>).twitchMigrations ??= []) as string[];
  if (done.includes(hash)) throw new Error('Ce fichier a déjà été importé (rien n\'a été fait, pour ne pas doubler les ryo).');
  const old = JSON.parse(raw) as OldData;
  let users = 0;
  let ryo = 0;
  let quotes = 0;
  transaction(() => {
    for (const [name, u] of Object.entries(old.users ?? {})) {
      const login = cleanLogin(name);
      if (!login) continue;
      const v = viewer(login);
      const add = Math.max(0, Math.floor(Number(u?.ryo) || 0));
      updateViewer(login, { ryo: v.ryo + add });
      users++;
      ryo += add;
    }
    for (const [name, day] of Object.entries(old.omikuji ?? {})) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(String(day))) updateViewer(cleanLogin(name), { omikuji_day: day });
    }
    for (const q of old.quotes ?? []) {
      if (typeof q === 'string' && q.trim()) {
        addQuote(q.trim(), 'import');
        quotes++;
      }
    }
  });
  done.push(hash);
  store.save();
  let tokens = false;
  if (tokenFile && fs.existsSync(tokenFile)) {
    const dest = path.join(store.DIR, 'twitch-tokens.json');
    if (!fs.existsSync(dest)) {
      fs.copyFileSync(tokenFile, dest);
      fs.chmodSync(dest, 0o600);
      tokens = true;
    }
  }
  return { users, ryo, quotes, tokens };
}

// Lancé en ligne de commande
if (process.argv[1] && import.meta.filename === path.resolve(process.argv[1])) {
  const [dataFile, tokenFile] = process.argv.slice(2);
  if (!dataFile) {
    console.error('Usage : npm run migrate:twitch -- /chemin/data.json [/chemin/tokens.json]');
    process.exit(1);
  }
  try {
    const r = migrate(dataFile, tokenFile);
    store.flush();
    console.log(`✅ Importé : ${r.users} viewers (${r.ryo} ryo), ${r.quotes} citation(s)${r.tokens ? ', jetons Twitch copiés dans data/twitch-tokens.json' : ''}.`);
  } catch (e) {
    console.error(`❌ ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
}
