/**
 * 🟣 Module « twitch » de Kensei : bot du chat (commandes, ryo, duels, minuterie) et, plus tard,
 * événements de la chaîne (EventSub). Activable sur le site (🧩 Modules → « Bot du chat Twitch »).
 * .env : TWITCH_BOT_USERNAME, TWITCH_BOT_TOKEN (compte du bot) ; la chaîne = TWITCH_CHANNEL (ou réglée sur le site).
 */
import settings from '../settings.js';
import shared from '../shared.js';
import twitchchat from '../twitchchat.js';
import { bus } from '../bus.mts';
import { createChatCommands } from './commands.mts';
import { createChat } from './chat.mts';

type Chat = ReturnType<typeof createChat>;
let chat: Chat | null = null;
export const commands = createChatCommands();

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
  chat?.stop();
  chat = null;
  twitchchat.useExternal(false);
};
