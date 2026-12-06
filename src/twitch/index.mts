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

type Chat = ReturnType<typeof createChat>;
let chat: Chat | null = null;
export const commands = createChatCommands();
commands.register('lier', (args, m) => link.chatCommand(m, args));

/** Identifiants du compte du bot (les anciens noms de l'ancien bot sont acceptés) */
export function botCredentials(env: NodeJS.ProcessEnv = process.env): { username: string; token: string } | null {
  const username = (env.TWITCH_BOT_USERNAME || env.BOT_USERNAME || '').trim();
  const token = (env.TWITCH_BOT_TOKEN || env.BOT_OAUTH_TOKEN || '').trim();
  return username && token ? { username, token } : null;
}

export function start(): Chat | null {
  const creds = botCredentials();
  const channel = shared.twitchLogin();
  if (!creds || !channel) {
    console.log('ℹ️  Bot du chat Twitch désactivé (TWITCH_BOT_USERNAME / TWITCH_BOT_TOKEN ou chaîne Twitch absents).');
    return null;
  }
  if (settings.on('twitchBot') === false) {
    console.log('ℹ️  Bot du chat Twitch coupé (🧩 Modules).');
    return null;
  }
  chat = createChat({ ...creds, channel, onMessage: (m) => commands.onMessage(m) });
  twitchchat.useExternal(true);
  bus.on('twitch.message', ({ text }) => twitchchat.push(text));
  chat.start();
  return chat;
}

/** Écrire dans le chat (annonces des événements, etc.) ; sans bot connecté, ne fait rien */
export const say = (text: string): void => chat?.say(text);
export const isConnected = (): boolean => !!chat?.isReady();
export const stop = (): void => {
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
    console.log('ℹ️  Événements Twitch (EventSub) désactivés : TWITCH_ACCESS_TOKEN absent (voir le guide).');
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
  bus.on('twitch.live.start', () => recheck([3_000, 15_000, 45_000]));
  bus.on('twitch.live.end', () => recheck([20_000, 90_000]));
  eventsub = createEventSub({ ...creds, tokenFile: tokenFile() });
  const es = eventsub;
  stopRoles?.();
  stopRoles = roles.start(guild as unknown as roles.GuildLike, { helix: (p) => es.helix(p), broadcasterId: () => es.me()?.user_id ?? null });
  const v = await eventsub.start(events.handle);
  console.log(`📡 Événements Twitch actifs pour ${v.login}`);
  return eventsub;
}
export const getEventSub = () => eventsub;
