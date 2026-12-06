/**
 * 🟣 Module « twitch » de Kensei : bot du chat (commandes, ryo, duels, minuterie) et, plus tard,
 * événements de la chaîne (EventSub). Activable sur le site (🧩 Modules → « Bot du chat Twitch »).
 * .env : TWITCH_BOT_USERNAME, TWITCH_BOT_TOKEN (compte du bot) ; la chaîne = TWITCH_CHANNEL (ou réglée sur le site).
 */
import fs from 'node:fs';
import path from 'node:path';
import settings from '../settings.js';
import shared from '../shared.js';
import store from '../store.js';
import twitchchat from '../twitchchat.js';
import twitchlive from '../twitchlive.js';
import { bus } from '../bus.mts';
import { createChatCommands } from './commands.mts';
import { createChat } from './chat.mts';
import { createEventSub } from './eventsub.mts';
import { createEvents, type Embed } from './events.mts';
import * as link from './link.mts';
import * as roles from './roles.mts';
import * as oauth from './oauth.mts';

type Chat = ReturnType<typeof createChat>;
let chat: Chat | null = null;
export const commands = createChatCommands();
commands.register('lier', (args, m) => link.chatCommand(m, args));

/** Identifiants du compte du bot : .env (anciens noms acceptés), sinon le compte connecté sur le site */
export function botCredentials(env: NodeJS.ProcessEnv = process.env): { username: string; token: string; fromSite: boolean } | null {
  const username = (env.TWITCH_BOT_USERNAME || env.BOT_USERNAME || '').trim();
  const token = (env.TWITCH_BOT_TOKEN || env.BOT_OAUTH_TOKEN || '').trim();
  if (username && token) return { username, token, fromSite: false };
  const saved = oauth.read('bot');
  return saved ? { username: saved.login, token: saved.accessToken, fromSite: true } : null;
}

// Abonnements au bus de ce module (retirés à l'arrêt : pas de doublon après un redémarrage)
const offs: (() => void)[] = [];

export function start(): Chat | null {
  const creds = botCredentials();
  const channel = shared.twitchLogin();
  if (!creds || !channel) {
    console.log('ℹ️  Bot du chat Twitch désactivé : compte du bot non connecté (site → 🔑 Connexion Twitch) ou chaîne Twitch absente.');
    return null;
  }
  if (settings.on('twitchBot') === false) {
    console.log('ℹ️  Bot du chat Twitch coupé (🧩 Modules).');
    return null;
  }
  chat = createChat({
    username: creds.username,
    token: creds.token,
    channel,
    onMessage: (m) => commands.onMessage(m),
    refresh: creds.fromSite ? () => oauth.refreshBot() : undefined,
  });
  twitchchat.useExternal(true);
  offs.push(bus.on('twitch.message', ({ text }) => twitchchat.push(text)));
  chat.start();
  return chat;
}

/** Écrire dans le chat (annonces des événements, etc.) ; sans bot connecté, ne fait rien */
export const say = (text: string): void => chat?.say(text);
export const isConnected = (): boolean => !!chat?.isReady();
export const stop = (): void => {
  offs.splice(0).forEach((f) => f());
  stopRoles?.();
  stopRoles = null;
  eventsub?.stop();
  eventsub = null;
  chat?.stop();
  chat = null;
  twitchchat.useExternal(false);
};

// ───────── Événements de la chaîne (EventSub) ─────────
type EventSub = ReturnType<typeof createEventSub>;
let eventsub: EventSub | null = null;
export const tokenFile = () => path.join(store.DIR, 'twitch-tokens.json');

/** Identifiants EventSub : application + jeton du streamer (.env, ou jetons importés/renouvelés dans data/) */
export function eventSubCredentials(env: NodeJS.ProcessEnv = process.env) {
  const clientId = (env.TWITCH_CLIENT_ID || '').trim();
  const accessToken = (env.TWITCH_ACCESS_TOKEN || '').trim();
  if (!clientId || (!accessToken && !fs.existsSync(tokenFile()))) return null;
  return { clientId, clientSecret: (env.TWITCH_CLIENT_SECRET || '').trim() || undefined, accessToken, refreshToken: (env.TWITCH_REFRESH_TOKEN || '').trim() || undefined };
}

type Guild = { channels: { cache: Map<string, unknown> } };
let stopRoles: (() => void) | null = null;
/** Rangs et rôles Twitch sans EventSub (rang selon les ryō, rôles retirés au déliement) */
export function startRoles(guild: Guild) {
  if (!stopRoles) stopRoles = roles.start(guild as unknown as roles.GuildLike);
}
/** Démarre EventSub : follows, abonnements, raids, bits, live → chat + Discord + bus */
export async function startEvents(guild: Guild): Promise<EventSub | null> {
  const creds = eventSubCredentials();
  if (!creds) {
    console.log('ℹ️  Événements Twitch désactivés : chaîne non connectée (site → 🔑 Connexion Twitch).');
    return null;
  }
  const sendActivity = (e: Embed) => {
    const ch = shared.channelFor(guild, 'twitch_activity') as { send(p: unknown): Promise<unknown> } | null;
    return ch?.send({ embeds: [e], allowedMentions: { parse: [] } }).catch((err: Error) => console.error('Activité Twitch :', err.message));
  };
  const events = createEvents({ say, sendActivity });
  // Début / fin de live : l'annonce Discord existante (titre, jeu, image, rôle 🔴 Notif Live) est déclenchée
  // tout de suite, puis revérifiée (l'API met parfois quelques secondes à voir le live) ; jamais en double.
  const recheck = (delays: number[]) => {
    for (const d of delays) setTimeout(() => twitchlive.checkLive(guild).catch(() => {}), d).unref();
  };
  offs.push(bus.on('twitch.live.start', () => recheck([3_000, 15_000, 45_000])));
  offs.push(bus.on('twitch.live.end', () => recheck([20_000, 90_000])));
  eventsub = createEventSub({ ...creds, tokenFile: tokenFile() });
  const es = eventsub;
  stopRoles?.();
  stopRoles = roles.start(guild as unknown as roles.GuildLike, { helix: (p) => es.helix(p), broadcasterId: () => es.me()?.user_id ?? null });
  const v = await eventsub.start(events.handle);
  console.log(`📡 Événements Twitch actifs pour ${v.login}`);
  return eventsub;
}
export const getEventSub = () => eventsub;

/** Après une connexion depuis le site : tout le module Twitch repart avec les nouveaux jetons */
export async function restart(guild: Guild): Promise<void> {
  stop();
  start();
  startRoles(guild);
  await startEvents(guild).catch((e: Error) => console.error('Événements Twitch :', e.message));
}

/** État pour le site (aucun jeton, seulement les pseudos) */
export function status() {
  const bot = botCredentials();
  return {
    app: !!oauth.app(),
    channel: shared.twitchLogin() || null,
    bot: bot ? { login: bot.username, fromSite: bot.fromSite } : null,
    streamer: eventsub?.me()?.login ?? oauth.read('streamer')?.login ?? (eventSubCredentials() ? '(jeton présent)' : null),
    chatConnected: isConnected(),
    eventsActive: !!eventsub?.me(),
  };
}
