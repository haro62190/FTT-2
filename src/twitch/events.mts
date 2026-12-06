/**
 * 🎉 Événements de la chaîne (reprise de events.js) → chat Twitch + Discord (envoi direct, plus de webhook) + bus.
 * Follow / abonnement / réabonnement / abonnements offerts / raid / bits / début et fin de live.
 * Les follows et abonnements rapportent des ryō (config/communaute.json → recompenses).
 * Le chat ne reçoit pas plus de N annonces par minute ; Discord reçoit tout.
 */
import { bus, type TwitchUser } from '../bus.mts';
import { community, fmt } from '../community.mts';
import { add, twitchOwner } from '../economy-core.mts';
import { cleanLogin, viewer } from './db.mts';

const TIERS: Record<string, string> = { '1000': 'Tier 1', '2000': 'Tier 2', '3000': 'Tier 3' };
export type Embed = { color: number; title: string; description: string; timestamp: string; footer: { text: string }; url?: string; fields?: { name: string; value: string; inline?: boolean }[]; image?: { url: string } };

type Ev = Record<string, unknown>;
const str = (v: unknown): string => (v === undefined || v === null ? '' : String(v));

export function createEvents({
  say,
  sendActivity,
  now = Date.now,
}: {
  say: (m: string) => void;
  sendActivity: (e: Embed) => unknown;
  now?: () => number;
}) {
  const sent: number[] = [];
  const chatOk = (): boolean => {
    const t = now();
    while (sent.length && t - sent[0] > 60_000) sent.shift();
    if (sent.length >= community().annonces.maxParMinute) return false;
    sent.push(t);
    return true;
  };
  const chat = (k: string, v: Record<string, string | number>) => {
    const C = community();
    if (C.annonces.chat && chatOk()) say(fmt(C.messages[k], v));
  };
  /** Ryō offerts (sur le portefeuille Discord si le compte est lié) ; renvoie le texte « (+X ryo offerts) » */
  const reward = (login: string, k: 'follow' | 'sub' | 'resub' | 'gift', times = 1): string => {
    const r = (community().recompenses[k] || 0) * times;
    if (!r || !login) return '';
    add(twitchOwner(login), r);
    return fmt(community().messages.bonus, { ryo: r });
  };
  const embed = (title: string, description: string, extra: Partial<Embed> = {}): Embed => ({
    color: 0xe10600,
    title,
    description,
    timestamp: new Date(now()).toISOString(),
    footer: { text: 'Les Ronins de haro62190 · Twitch' },
    ...extra,
  });
  const userOf = (e: Ev, prefix = 'user'): TwitchUser => {
    const login = cleanLogin(e[`${prefix}_login`] ?? e[`${prefix}_name`]);
    const display = str(e[`${prefix}_name`]) || login;
    if (login) viewer(login, display);
    return { login, display };
  };

  async function handle(type: string, e: Ev): Promise<void> {
    switch (type) {
      case 'channel.follow': {
        const u = userOf(e);
        chat('follow', { user: u.display, bonus: reward(u.login, 'follow') });
        sendActivity(embed('🌸 Nouveau follow', `**${u.display}** a rejoint les ronins !`));
        bus.emit('twitch.follow', { user: u });
        break;
      }
      case 'channel.subscribe': {
        const u = userOf(e);
        const tier = TIERS[str(e.tier)] || 'Prime';
        if (!e.is_gift) {
          chat('sub', { user: u.display, tier, bonus: reward(u.login, 'sub') });
          sendActivity(embed('⛩️ Nouvel abonné', `**${u.display}** devient un samouraï (${tier}) !`));
        }
        // Un abonnement offert est annoncé par channel.subscription.gift, mais le receveur reste un abonné (rôle)
        bus.emit('twitch.sub', { user: u, tier: str(e.tier), gift: !!e.is_gift });
        break;
      }
      case 'channel.subscription.message': {
        const u = userOf(e);
        const months = Number(e.cumulative_months) || 1;
        const text = str((e.message as Ev | undefined)?.text) || null;
        chat('resub', { user: u.display, mois: months, bonus: reward(u.login, 'resub') });
        sendActivity(embed('⛩️ Réabonnement', `**${u.display}** renouvelle son serment pour **${months} mois** !${text ? `\n> ${text.slice(0, 300)}` : ''}`));
        bus.emit('twitch.resub', { user: u, tier: str(e.tier), months, message: text });
        break;
      }
      case 'channel.subscription.gift': {
        const anon = !!e.is_anonymous;
        const u = anon ? null : userOf(e);
        const total = Number(e.total) || 1;
        const name = u?.display ?? 'Un ronin anonyme';
        chat('gift', { user: name, nb: total, bonus: u ? reward(u.login, 'gift', total) : '' });
        sendActivity(embed('🎁 Abonnements offerts', `**${name}** offre **${total}** abonnement(s) à la communauté !`));
        bus.emit('twitch.gift', { user: u, total, tier: str(e.tier) });
        break;
      }
      case 'channel.raid': {
        const from = userOf(e, 'from_broadcaster_user');
        const viewers = Number(e.viewers) || 0;
        chat('raid', { user: from.display, viewers });
        sendActivity(embed('⚔️ Raid', `**${from.display}** débarque avec **${viewers}** guerriers !`, { url: `https://twitch.tv/${from.login}` }));
        bus.emit('twitch.raid', { from, viewers });
        break;
      }
      case 'channel.cheer': {
        const anon = !!e.is_anonymous;
        const u = anon ? null : userOf(e);
        const bits = Number(e.bits) || 0;
        const msg = str(e.message) || null;
        chat('cheer', { user: u?.display ?? 'Un ronin anonyme', bits });
        sendActivity(embed('💎 Bits', `**${u?.display ?? 'Un ronin anonyme'}** lance **${bits}** bits !${msg ? `\n> ${msg.slice(0, 300)}` : ''}`));
        bus.emit('twitch.cheer', { user: u, bits, message: msg });
        break;
      }
      case 'stream.online': {
        if (e.type && e.type !== 'live') break;
        bus.emit('twitch.live.start', { login: cleanLogin(e.broadcaster_user_login), title: null, game: null, thumbnail: null });
        break;
      }
      case 'stream.offline':
        bus.emit('twitch.live.end', { login: cleanLogin(e.broadcaster_user_login) });
        break;
    }
  }
  return { handle };
}
