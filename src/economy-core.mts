/**
 * 💰 Moteur commun des ryō, pour Twitch ET Discord.
 * Un « titulaire » de portefeuille est soit un compte Discord (`d:<id>`), soit un viewer Twitch non lié (`t:<login>`).
 * Un compte Twitch lié n'a plus de portefeuille à lui : tout va sur le portefeuille Discord.
 * Les duels suivent les mêmes règles partout (config/communaute.json → duel).
 */
import economy from './economy.js';
import { bus } from './bus.mts';
import { community } from './community.mts';
import { viewer, updateViewer, linkByLogin, cleanLogin, topViewers } from './twitch/db.mts';

export type Owner = `d:${string}` | `t:${string}`;

export const discordOwner = (id: string): Owner => `d:${id}`;
/** Le portefeuille d'un pseudo Twitch : celui du compte Discord lié, sinon le sien. */
export function twitchOwner(login: string): Owner {
  const l = cleanLogin(login);
  const link = linkByLogin(l);
  return link ? `d:${link.discord_id}` : `t:${l}`;
}

export function balance(owner: Owner): number {
  if (owner.startsWith('d:')) return Math.round(economy.wallet(owner.slice(2)).bal);
  return viewer(owner.slice(2)).ryo;
}

/** Ajoute (ou retire, si négatif) des ryō ; le solde ne descend jamais sous 0. Renvoie le nouveau solde. */
export function add(owner: Owner, amount: number): number {
  const n = Math.round(amount);
  if (owner.startsWith('d:')) return Math.round(economy.add(owner.slice(2), n)); // economy.add prévient déjà le bus
  const v = viewer(owner.slice(2));
  const bal = Math.max(0, v.ryo + n);
  updateViewer(v.login, { ryo: bal });
  if (n) bus.emit('ryo.changed', { owner, balance: bal });
  return bal;
}

/** Classement Twitch : viewers non liés + comptes liés (avec leur solde Discord), sous leur pseudo Twitch. */
export function twitchLeaderboard(limit = 5): { name: string; ryo: number }[] {
  const seen = new Set<string>();
  const rows: { name: string; ryo: number }[] = [];
  for (const v of topViewers(500)) {
    const owner = twitchOwner(v.login);
    if (seen.has(owner)) continue;
    seen.add(owner);
    rows.push({ name: v.login, ryo: balance(owner) });
  }
  return rows.sort((a, b) => b.ryo - a.ryo || a.name.localeCompare(b.name)).slice(0, limit);
}

// ───────── Duels (mêmes règles sur Twitch et Discord) ─────────
export type DuelSide = { owner: Owner; name: string };
type Pending = { from: DuelSide; to: DuelSide; bet: number; exp: number };
export type ProposeResult = { ok: true; seconds: number } | { ok: false; reason: 'usage' | 'self' | 'funds'; balance?: number };
export type AcceptResult = { ok: true; winner: DuelSide; loser: DuelSide; bet: number } | { ok: false; reason: 'none' | 'funds' };

export function createDuels({ now = Date.now, rand = Math.random }: { now?: () => number; rand?: () => number } = {}) {
  const pending = new Map<Owner, Pending>(); // clé : le défié
  return {
    /** `from` défie `to` pour `bet` ryō (0 = pour l'honneur si la config l'autorise) */
    propose(from: DuelSide, to: DuelSide, bet: number): ProposeResult {
      const c = community().duel;
      if (!Number.isInteger(bet) || bet < c.miseMinimum || bet < 0) return { ok: false, reason: 'usage' };
      if (from.owner === to.owner) return { ok: false, reason: 'self' };
      const bal = balance(from.owner);
      if (bet > 0 && bal < bet) return { ok: false, reason: 'funds', balance: bal };
      pending.set(to.owner, { from, to, bet, exp: now() + c.secondesPourAccepter * 1000 });
      return { ok: true, seconds: c.secondesPourAccepter };
    },
    /** Le défié accepte : soldes revérifiés, 50/50, la mise passe du perdant au gagnant */
    accept(to: Owner): AcceptResult {
      const d = pending.get(to);
      if (!d || d.exp < now()) {
        pending.delete(to);
        return { ok: false, reason: 'none' };
      }
      pending.delete(to);
      if (d.bet > 0 && (balance(d.from.owner) < d.bet || balance(d.to.owner) < d.bet)) return { ok: false, reason: 'funds' };
      const [winner, loser] = rand() < 0.5 ? [d.from, d.to] : [d.to, d.from];
      if (d.bet > 0) {
        add(winner.owner, d.bet);
        add(loser.owner, -d.bet);
      }
      return { ok: true, winner, loser, bet: d.bet };
    },
    /** Refus ou annulation */
    cancel(to: Owner): boolean {
      return pending.delete(to);
    },
    has(to: Owner): boolean {
      const d = pending.get(to);
      return !!d && d.exp >= now();
    },
  };
}

/** Le moteur de duels partagé par Twitch et Discord (un seul, pour qu'un duel ne puisse pas être accepté deux fois) */
export const duels = createDuels();
