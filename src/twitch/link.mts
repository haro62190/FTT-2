/**
 * 🔗 Liaison d'un compte Twitch à un compte Discord.
 * 1. Sur Discord : /lier pseudo → un code à 6 caractères, valable 10 minutes, un seul à la fois.
 * 2. Dans le chat Twitch, AVEC ce compte : !lier CODE → preuve que c'est bien lui.
 * Ensuite : un seul portefeuille (les ryo Twitch sont ajoutés au solde Discord), le rang suit les ryō,
 * et les statuts Follower / Abonné deviennent des rôles Discord.
 * Un compte Twitch ne peut être lié qu'à un seul compte Discord, et inversement.
 */
import crypto from 'node:crypto';
import economy from '../economy.js';
import { bus } from '../bus.mts';
import * as tdb from './db.mts';

export const CODE_MINUTES = 10;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sans 0/O ni 1/I, pour éviter les confusions
const newCode = () => Array.from({ length: 6 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
const VALID_LOGIN = /^[a-z0-9_]{3,25}$/;

export type RequestResult =
  | { ok: true; code: string; login: string; expiresAt: number }
  | { ok: false; reason: 'invalid' | 'already-linked' | 'login-taken' };

/** Étape 1 (Discord) : demander un code pour ce pseudo Twitch */
export function requestLink(discordId: string, rawLogin: string, now = Date.now()): RequestResult {
  // On refuse un pseudo mal tapé plutôt que de le « corriger » vers le compte de quelqu'un d'autre
  const login = String(rawLogin ?? '').trim().replace(/^@/, '').toLowerCase();
  if (!VALID_LOGIN.test(login)) return { ok: false, reason: 'invalid' };
  if (tdb.linkByDiscord(discordId)) return { ok: false, reason: 'already-linked' };
  if (tdb.linkByLogin(login)) return { ok: false, reason: 'login-taken' };
  let code = newCode();
  while (tdb.peekCode(code)) code = newCode();
  const expiresAt = now + CODE_MINUTES * 60_000;
  tdb.saveCode(code, discordId, login, expiresAt);
  return { ok: true, code, login, expiresAt };
}

export type ConfirmResult =
  | { ok: true; discordId: string; login: string; merged: number }
  | { ok: false; reason: 'unknown' | 'expired' | 'wrong-account' | 'taken' };

/** Étape 2 (chat Twitch) : la personne connectée sur `login` tape le code */
export function confirmLink(rawLogin: string, rawCode: string, now = Date.now()): ConfirmResult {
  const login = tdb.cleanLogin(rawLogin);
  const row = tdb.peekCode(String(rawCode ?? '').trim());
  if (!row) return { ok: false, reason: 'unknown' };
  if (row.expires_at < now) {
    tdb.deleteCode(row.code);
    return { ok: false, reason: 'expired' };
  }
  // Le code ne marche que depuis le compte Twitch demandé : quelqu'un d'autre ne peut pas « voler » la liaison
  if (row.twitch_login !== login) return { ok: false, reason: 'wrong-account' };
  if (tdb.linkByDiscord(row.discord_id) || tdb.linkByLogin(login)) {
    tdb.deleteCode(row.code);
    return { ok: false, reason: 'taken' };
  }
  const merged = tdb.transaction(() => {
    tdb.deleteCode(row.code);
    tdb.saveLink(row.discord_id, login, now);
    const v = tdb.viewer(login);
    tdb.updateViewer(login, { ryo: 0 });
    return v.ryo;
  });
  if (merged > 0) economy.add(row.discord_id, merged); // les ryo Twitch rejoignent le portefeuille Discord
  bus.emit('link.created', { discordId: row.discord_id, login, merged });
  return { ok: true, discordId: row.discord_id, login, merged };
}

/** Délier : les ryo restent sur le portefeuille Discord ; les rôles Twitch sont retirés */
export function unlink(discordId: string): string | null {
  const l = tdb.deleteLink(discordId);
  if (!l) return null;
  bus.emit('link.removed', { discordId, login: l.twitch_login });
  return l.twitch_login;
}

/** Commande du chat : !lier CODE */
export function chatCommand(m: { user: { login: string; display: string } }, args: string[]): string[] {
  const name = m.user.display || m.user.login;
  if (!args[0]) return [`${name}, va sur Discord, tape /lier ${m.user.login}, puis écris ici le code reçu : !lier CODE`];
  const r = confirmLink(m.user.login, args[0]);
  if (r.ok) return [`🔗 ${name}, ton compte Twitch est lié à Discord !${r.merged ? ` ${r.merged} ryo ont rejoint ton portefeuille.` : ''} Ton rang se synchronise.`];
  const why = {
    unknown: 'ce code n\'existe pas (vérifie les lettres)',
    expired: 'ce code a expiré, refais /lier sur Discord',
    'wrong-account': 'ce code a été demandé pour un autre compte Twitch',
    taken: 'ce compte est déjà lié',
  }[r.reason];
  return [`${name}, ${why}.`];
}
