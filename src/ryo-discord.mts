/**
 * 💰 Ryō côté Discord avec le moteur commun (mêmes règles que le chat Twitch) :
 * /ryo (solde, rang, prochain rang, compte Twitch lié), classements ryō / Twitch, duels.
 */
import store from './store.js';
import { community, rankOf, type Rank } from './community.mts';
import { balance, discordOwner, duels, twitchLeaderboard, type AcceptResult, type ProposeResult } from './economy-core.mts';
import { linkByDiscord } from './twitch/db.mts';

const num = (n: number) => Math.round(n).toLocaleString('fr-FR');

export type RyoCard = { balance: number; rank: Rank; next: Rank | null; missing: number; position: number | null; twitch: string | null };

/** Tout ce qu'il faut pour la carte /ryo d'un membre */
export function card(discordId: string): RyoCard {
  const bal = balance(discordOwner(discordId));
  const rank = rankOf(bal);
  const next = community().rangs.find((r) => r.min > bal) ?? null;
  const k = wallets().findIndex(([id]) => id === discordId);
  return { balance: bal, rank, next, missing: next ? next.min - bal : 0, position: k === -1 ? null : k + 1, twitch: linkByDiscord(discordId)?.twitch_login ?? null };
}

export function cardText(c: RyoCard): string {
  const lines = [`💰 **${num(c.balance)}** 両${c.position ? ` · #${c.position}` : ''}`, `${c.rank.emoji} Rang : **${c.rank.nom}**`];
  if (c.next) lines.push(`⬆️ Prochain rang : ${c.next.emoji} ${c.next.nom} dans **${num(c.missing)}** 両`);
  else lines.push('👑 Rang le plus haut atteint');
  lines.push(c.twitch ? `🟣 Twitch lié : **${c.twitch}**` : '🟣 Twitch non lié — `/lier` pour réunir tes ryō Twitch et Discord');
  return lines.join('\n');
}

/** Classement des portefeuilles Discord (les comptes Twitch liés y sont déjà inclus) */
const wallets = () =>
  Object.entries((store.db as { economy?: Record<string, { bal: number }> }).economy ?? {})
    .filter(([, w]) => w.bal > 0)
    .sort((a, b) => b[1].bal - a[1].bal || a[0].localeCompare(b[0]));

export function ryoLeaderboard(limit = 10): { id: string; ryo: number; rank: Rank; twitch: string | null }[] {
  return wallets()
    .slice(0, limit)
    .map(([id, w]) => ({ id, ryo: Math.round(w.bal), rank: rankOf(w.bal), twitch: linkByDiscord(id)?.twitch_login ?? null }));
}

const MEDALS = ['🥇', '🥈', '🥉'];
const pos = (n: number) => MEDALS[n] ?? `**${n + 1}.**`;

export function leaderboardText(type: 'ryo' | 'twitch'): string {
  if (type === 'twitch') {
    const rows = twitchLeaderboard(10);
    return rows.map((r, n) => `${pos(n)} ${r.name} — **${num(r.ryo)}** 両 · ${rankOf(r.ryo).emoji}`).join('\n') || '_Personne n\'a encore de ryō sur Twitch._';
  }
  return (
    ryoLeaderboard(10)
      .map((r, n) => `${pos(n)} <@${r.id}> — **${num(r.ryo)}** 両 · ${r.rank.emoji} ${r.rank.nom}${r.twitch ? ` · 🟣 ${r.twitch}` : ''}`)
      .join('\n') || '_Personne n\'a encore de ryō._'
  );
}

/** Duels Discord : même moteur que Twitch (un duel ne peut être accepté qu'une fois, d'où qu'il vienne) */
export const duel = {
  propose: (from: { id: string; name: string }, to: { id: string; name: string }, bet: number): ProposeResult =>
    duels.propose({ owner: discordOwner(from.id), name: from.name }, { owner: discordOwner(to.id), name: to.name }, bet),
  accept: (toId: string): AcceptResult => duels.accept(discordOwner(toId)),
  cancel: (toId: string): boolean => duels.cancel(discordOwner(toId)),
  seconds: () => community().duel.secondesPourAccepter,
  minimum: () => community().duel.miseMinimum,
};
