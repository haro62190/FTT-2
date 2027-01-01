/**
 * 🎖️ Rôles automatiques :
 *  - rang (🌾 Paysan → 🏯 Shogun) selon le solde de ryō (Discord + Twitch réunis) : un seul rang à la fois ;
 *  - 🟣 Follower et ⭐ Abonné Twitch pour les comptes liés, retirés si le statut est perdu
 *    (vérification par l'API Twitch toutes les 6 h, et tout de suite à la liaison).
 * Le bot ne touche qu'aux rôles qu'il a le droit de gérer (sous son propre rôle) et jamais aux autres.
 */
import { bus } from '../bus.mts';
import { rankOf } from '../community.mts';
import { balance, discordOwner } from '../economy-core.mts';
import shared from '../shared.js';
import roleSafety from '../role-safety.js';
import * as tdb from './db.mts';

type Role = { id: string; name: string; editable: boolean };
type Member = { id: string; user?: { bot?: boolean }; send?: (p: unknown) => Promise<unknown>; roles: { cache: { has(id: string): boolean }; add(r: Role, reason?: string): Promise<unknown>; remove(r: Role, reason?: string): Promise<unknown> } };
export type GuildLike = { roles: { cache: { find(fn: (r: Role) => boolean): Role | undefined; get(id: string): Role | undefined } }; members: { cache: { get(id: string): Member | undefined; keys?(): IterableIterator<string> }; fetch(id: string): Promise<Member> } };
type Helix = (path: string) => Promise<Response>;

const RANK_DEFS = () => (shared.config.roles as { key: string; rank?: string }[]).filter((d) => d.rank);
const role = (guild: GuildLike, key: string): Role | null => (shared.findRole(guild, key) as Role | undefined) ?? null;

async function memberOf(guild: GuildLike, id: string): Promise<Member | null> {
  return guild.members.cache.get(id) ?? (await guild.members.fetch(id).catch(() => null));
}

/** Ajoute / retire un rôle seulement s'il le faut et si le bot en a le droit */
async function setRole(guild: GuildLike, m: Member, r: Role | null, want: boolean, reason: string): Promise<boolean> {
  if (!r || !roleSafety.safeAutomaticRole(r, guild)) return false;
  const has = m.roles.cache.has(r.id);
  if (want && !has) await m.roles.add(r, reason);
  else if (!want && has) await m.roles.remove(r, reason);
  else return false;
  return true;
}

/** Rang selon les ryō : donne le bon rôle de rang et retire les autres. Renvoie le nom du rang. */
export async function syncRank(guild: GuildLike, discordId: string): Promise<string | null> {
  const m = await memberOf(guild, discordId);
  if (!m || m.user?.bot) return null;
  const rank = rankOf(balance(discordOwner(discordId)));
  for (const def of RANK_DEFS()) await setRole(guild, m, role(guild, def.key), def.rank === rank.nom, `Rang : ${rank.nom}`).catch(() => {});
  return rank.nom;
}

/** Rôles 🟣 Follower / ⭐ Abonné Twitch d'un compte lié, d'après les statuts connus en base */
export async function syncTwitchRoles(guild: GuildLike, discordId: string): Promise<{ follower: boolean; sub: boolean } | null> {
  const link = tdb.linkByDiscord(discordId);
  const m = await memberOf(guild, discordId);
  if (!m) return null;
  const v = link ? tdb.viewer(link.twitch_login) : null;
  const follower = !!v?.follower;
  const sub = !!v?.sub_tier;
  await setRole(guild, m, role(guild, 'twitch_follower'), follower, follower ? 'Follower Twitch' : 'Plus follower Twitch').catch(() => {});
  await setRole(guild, m, role(guild, 'sub'), sub, sub ? 'Abonné Twitch' : 'Plus abonné Twitch').catch(() => {});
  return { follower, sub };
}

/**
 * Vérifie auprès de Twitch le statut follower / abonné des comptes liés (par lots), puis met les rôles à jour.
 * `helix` = appel API avec le jeton du streamer (EventSub), `broadcasterId` = l'id Twitch de la chaîne.
 */
export async function checkStatuses(guild: GuildLike, helix: Helix, broadcasterId: string, logins = tdb.allLinks().map((l) => l.twitch_login), now = Date.now()): Promise<number> {
  let changed = 0;
  for (let k = 0; k < logins.length; k += 100) {
    const batch = logins.slice(k, k + 100);
    const r = await helix(`/users?${batch.map((l) => `login=${encodeURIComponent(l)}`).join('&')}`);
    const users = ((await r.json()) as { data?: { id: string; login: string }[] }).data ?? [];
    for (const u of users) {
      const f = (await (await helix(`/channels/followers?broadcaster_id=${broadcasterId}&user_id=${u.id}`)).json()) as { data?: unknown[] };
      const s = (await (await helix(`/subscriptions?broadcaster_id=${broadcasterId}&user_id=${u.id}`)).json()) as { data?: { tier: string }[] };
      const before = tdb.viewer(u.login);
      const follower = (f.data?.length ?? 0) > 0 ? 1 : 0;
      const tier = s.data?.[0]?.tier ?? null;
      if (before.follower !== follower || before.sub_tier !== tier) changed++;
      tdb.updateViewer(u.login, { follower, sub_tier: tier, checked_at: now });
      const link = tdb.linkByLogin(u.login);
      if (link) await syncTwitchRoles(guild, link.discord_id);
    }
  }
  return changed;
}

/** Branche la synchronisation sur le bus (et la vérification régulière si l'API est disponible) */
export function start(guild: GuildLike, api: { helix: Helix; broadcasterId: () => string | null } | null = null) {
  const pending = new Map<string, ReturnType<typeof setTimeout>>();
  // Le solde bouge souvent (messages, duels…) : on regroupe, un rang recalculé au plus toutes les 5 s par membre
  const soon = (id: string) => {
    if (pending.has(id)) return;
    pending.set(id, setTimeout(() => {
      pending.delete(id);
      syncRank(guild, id).catch((e: Error) => console.error('Rang :', e.message));
    }, 5000).unref());
  };
  const offs = [
    bus.on('ryo.changed', ({ owner }) => {
      if (owner.startsWith('d:')) soon(owner.slice(2));
    }),
    bus.on('twitch.follow', ({ user }) => {
      tdb.updateViewer(user.login, { follower: 1 });
      const l = tdb.linkByLogin(user.login);
      if (l) return syncTwitchRoles(guild, l.discord_id);
    }),
    bus.on('twitch.sub', ({ user, tier }) => {
      tdb.updateViewer(user.login, { sub_tier: tier || '1000' });
      const l = tdb.linkByLogin(user.login);
      if (l) return syncTwitchRoles(guild, l.discord_id);
    }),
    bus.on('twitch.resub', ({ user, tier }) => {
      tdb.updateViewer(user.login, { sub_tier: tier || '1000' });
      const l = tdb.linkByLogin(user.login);
      if (l) return syncTwitchRoles(guild, l.discord_id);
    }),
    bus.on('link.created', async ({ discordId, login }) => {
      const id = api?.broadcasterId();
      if (api && id) await checkStatuses(guild, api.helix, id, [login]).catch((e: Error) => console.error('Statut Twitch :', e.message));
      const st = await syncTwitchRoles(guild, discordId);
      const rank = await syncRank(guild, discordId);
      const m = await memberOf(guild, discordId);
      const extra = [st?.follower && '🟣 Follower', st?.sub && '⭐ Abonné Twitch'].filter(Boolean).join(', ');
      await m?.send?.(`🔗 Ton compte Twitch **${login}** est lié !${rank ? ` Rang : **${rank}**.` : ''}${extra ? ` Rôles : ${extra}.` : ''}`).catch(() => {});
    }),
    bus.on('link.removed', async ({ discordId }) => {
      await syncTwitchRoles(guild, discordId); // plus de lien : rôles Twitch retirés
    }),
  ];
  // Premier passage : tous les membres déjà présents reçoivent leur rang, un par seconde (pas de rafale d'API)
  const queue = [...(guild.members.cache.keys?.() ?? [])];
  let initial: ReturnType<typeof setTimeout> | null = null;
  const next = () => {
    const id = queue.shift();
    if (!id) return;
    syncRank(guild, id)
      .catch((e: Error) => console.error('Rang :', e.message))
      .finally(() => (initial = setTimeout(next, 1000).unref()));
  };
  initial = setTimeout(next, 30_000).unref();
  let timer: ReturnType<typeof setInterval> | null = null;
  if (api) {
    const run = () => {
      const id = api.broadcasterId();
      if (id) checkStatuses(guild, api.helix, id).catch((e: Error) => console.error('Statuts Twitch :', e.message));
    };
    timer = setInterval(run, 6 * 3600_000);
    timer.unref();
    setTimeout(run, 60_000).unref();
  }
  return () => {
    offs.forEach((f) => f());
    if (timer) clearInterval(timer);
    if (initial) clearTimeout(initial);
    queue.length = 0;
    pending.forEach((t) => clearTimeout(t));
  };
}
