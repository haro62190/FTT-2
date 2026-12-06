/**
 * 💬 Connexion au chat Twitch AVEC le compte du bot (IRC sur WebSocket, sans dépendance) :
 *  - lit les messages → commandes (!ryo, !duel…) + bus « twitch.message » + détecteur de moments forts ;
 *  - envoie les réponses une par une (1,5 s d'écart, limites de Twitch), 50 en attente au plus ;
 *  - messages automatiques (minuterie) seulement si le chat est actif ;
 *  - se reconnecte tout seul (PING/PONG, RECONNECT, coupure), avec une attente qui grandit en cas d'échec.
 * Le jeton n'apparaît jamais dans les journaux.
 */
import { bus, type TwitchUser } from '../bus.mts';
import { community } from '../community.mts';
import redact from '../redact.js';
import type { ChatMessage } from './commands.mts';

export const IRC_URL = 'wss://irc-ws.chat.twitch.tv:443';

/** Message IRC Twitch décodé */
export type IrcLine = { tags: Record<string, string>; prefix: string; command: string; params: string[]; trailing: string };

/** « @a=1;b=2 :nick!nick@nick.tmi.twitch.tv PRIVMSG #chan :bonjour » → objet */
export function parseLine(raw: string): IrcLine | null {
  let s = raw.trim();
  if (!s) return null;
  const tags: Record<string, string> = {};
  if (s.startsWith('@')) {
    const sp = s.indexOf(' ');
    for (const kv of s.slice(1, sp).split(';')) {
      const eq = kv.indexOf('=');
      const k = eq === -1 ? kv : kv.slice(0, eq);
      const v = eq === -1 ? '' : kv.slice(eq + 1);
      tags[k] = v.replace(/\\s/g, ' ').replace(/\\:/g, ';').replace(/\\\\/g, '\\');
    }
    s = s.slice(sp + 1);
  }
  let prefix = '';
  if (s.startsWith(':')) {
    const sp = s.indexOf(' ');
    prefix = s.slice(1, sp);
    s = s.slice(sp + 1);
  }
  let trailing = '';
  const ti = s.indexOf(' :');
  if (ti !== -1) {
    trailing = s.slice(ti + 2);
    s = s.slice(0, ti);
  }
  const [command, ...params] = s.split(' ').filter(Boolean);
  return { tags, prefix, command, params, trailing };
}

/** Message du chat : auteur, texte, modérateur (ou streamer) */
export function toChatMessage(l: IrcLine): ChatMessage | null {
  if (l.command !== 'PRIVMSG') return null;
  const login = l.prefix.split('!')[0].toLowerCase();
  const user: TwitchUser = { login, display: l.tags['display-name'] || login };
  const badges = l.tags.badges ?? '';
  const mod = l.tags.mod === '1' || /(^|,)broadcaster\//.test(badges);
  return { user, text: l.trailing, mod };
}

type WsLike = { send(d: string): void; close(): void; onopen: (() => void) | null; onmessage: ((ev: { data: unknown }) => void) | null; onclose: (() => void) | null; onerror: (() => void) | null };

export type ChatOptions = {
  username: string;
  token: string;
  channel: string;
  onMessage: (m: ChatMessage) => Promise<string[]>;
  url?: string;
  sendEveryMs?: number;
  createSocket?: (url: string) => WsLike;
  log?: Pick<Console, 'log' | 'warn' | 'error'>;
  /** Pour les tests : délai de reconnexion (ms) */
  retryMs?: number;
  /** Jeton refusé (expiré) : en obtenir un nouveau (jetons connectés depuis le site) */
  refresh?: () => Promise<string | null>;
};

export function createChat(o: ChatOptions) {
  const user = o.username.toLowerCase().replace(/^@/, '');
  const channel = o.channel.toLowerCase().replace(/^#/, '');
  const asIrc = (t: string) => (t.startsWith('oauth:') ? t : `oauth:${t}`);
  let token = asIrc(o.token);
  redact.addSecret(token);
  let lastRefresh = 0;
  const log = o.log ?? console;
  const createSocket = o.createSocket ?? ((url: string) => new WebSocket(url) as unknown as WsLike);
  const queue: string[] = [];
  let ws: WsLike | null = null;
  let ready = false;
  let stopped = false;
  let failures = 0;
  let activity = 0;
  let timerIndex = 0;
  const timers: ReturnType<typeof setInterval>[] = [];
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  /** Ajoute un message à envoyer (une ligne, 450 caractères max) */
  function say(text: string): void {
    const clean = String(text).replace(/[\r\n]+/g, ' ').trim().slice(0, 450);
    if (!clean) return;
    if (queue.length >= 50) queue.shift();
    queue.push(clean);
  }

  // Réponses envoyées récemment : si le bot utilise le compte du streamer, on ne lit pas ses propres réponses
  const sent: string[] = [];
  function flush(): void {
    if (!ready || !ws || !queue.length) return;
    const text = queue.shift() as string;
    sent.push(text);
    if (sent.length > 30) sent.shift();
    ws.send(`PRIVMSG #${channel} :${text}`);
  }

  async function handleLine(raw: string): Promise<void> {
    const l = parseLine(raw);
    if (!l) return;
    if (l.command === 'PING') return ws?.send(`PONG :${l.trailing || 'tmi.twitch.tv'}`);
    if (l.command === 'RECONNECT') return ws?.close();
    if (l.command === 'NOTICE' && /authentication failed|improperly formatted auth|invalid nick/i.test(l.trailing)) {
      // Jeton expiré : on le renouvelle une fois (au plus toutes les 10 min) puis on se reconnecte
      if (o.refresh && Date.now() - lastRefresh > 600_000) {
        lastRefresh = Date.now();
        const fresh = await o.refresh().catch(() => null);
        if (fresh) {
          token = asIrc(fresh);
          redact.addSecret(token);
          failures = 0;
          log.log('💬 Chat Twitch : jeton du bot renouvelé');
          return ws?.close();
        }
      }
      failures = 6; // attente longue : inutile d'insister avec un mauvais jeton
      log.error(`Chat Twitch : connexion refusée (${l.trailing}). Reconnecte le compte du bot sur le site (🔑 Connexion Twitch) ou vérifie TWITCH_BOT_TOKEN dans .env.`);
      return ws?.close();
    }
    if (l.command === '001') {
      failures = 0;
      return;
    }
    if (l.command === 'JOIN' && l.prefix.startsWith(`${user}!`)) {
      ready = true;
      log.log(`💬 Chat Twitch : connecté sur #${channel} en tant que ${user}`);
      return;
    }
    const msg = toChatMessage(l);
    if (!msg) return;
    if (msg.user.login === user) {
      // Compte du bot séparé : on ignore tout ce qu'il écrit. Même compte que la chaîne : seulement ses réponses.
      if (user !== channel) return;
      const k = sent.indexOf(msg.text);
      if (k !== -1) return void sent.splice(k, 1);
    }
    activity++;
    bus.emit('twitch.message', { user: msg.user, text: msg.text, mod: !!msg.mod });
    try {
      for (const reply of await o.onMessage(msg)) say(reply);
    } catch (e) {
      log.error(`Chat Twitch : ${redact.redact(e instanceof Error ? e.message : String(e))}`);
    }
  }

  function connect(): void {
    if (stopped) return;
    ready = false;
    const sock = createSocket(o.url ?? IRC_URL);
    ws = sock;
    sock.onopen = () => {
      sock.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
      sock.send(`PASS ${token}`);
      sock.send(`NICK ${user}`);
      sock.send(`JOIN #${channel}`);
    };
    sock.onmessage = (ev) => {
      for (const line of String(ev.data).split('\r\n')) if (line) handleLine(line).catch(() => {});
    };
    sock.onerror = () => {};
    sock.onclose = () => {
      if (ws !== sock) return;
      ws = null;
      ready = false;
      if (stopped) return;
      failures++;
      const wait = o.retryMs ?? Math.min(5 * 60_000, 2_000 * 2 ** Math.min(failures, 8));
      reconnectTimer = setTimeout(connect, wait);
    };
  }

  function start(): void {
    stopped = false;
    connect();
    timers.push(setInterval(flush, o.sendEveryMs ?? 1500));
    const m = community().minuterie;
    if (m.messages.length && m.minutes > 0) {
      timers.push(
        setInterval(() => {
          if (activity < m.messagesMinimum) return;
          activity = 0;
          say(m.messages[timerIndex++ % m.messages.length]);
        }, m.minutes * 60_000),
      );
    }
    for (const t of timers) t.unref?.();
  }

  function stop(): void {
    stopped = true;
    for (const t of timers) clearInterval(t);
    timers.length = 0;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    const old = ws;
    ws = null;
    ready = false;
    try {
      old?.close();
    } catch {}
  }

  return { start, stop, say, isReady: () => ready, queueLength: () => queue.length, handleLine };
}
