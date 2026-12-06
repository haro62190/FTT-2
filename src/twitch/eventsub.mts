/**
 * 📡 EventSub par WebSocket (reprise de twitch.js de l'ancien bot, en TypeScript) :
 * jeton du streamer renouvelé automatiquement (gardé dans data/twitch-tokens.json, droits 600),
 * abonnements aux événements de la chaîne, reconnexion, doublons ignorés.
 * .env : TWITCH_CLIENT_ID, TWITCH_CLIENT_SECRET, TWITCH_ACCESS_TOKEN, TWITCH_REFRESH_TOKEN
 * (jeton de TON compte avec moderator:read:followers channel:read:subscriptions bits:read).
 */
import fs from 'node:fs';
import WebSocket from 'ws';
import redact from '../redact.js';

export type EventHandler = (type: string, event: Record<string, unknown>) => unknown;
type Log = Pick<Console, 'log' | 'warn' | 'error'>;
type Validation = { user_id: string; login: string; scopes?: string[] };

export const NEEDED_SCOPES = ['moderator:read:followers', 'channel:read:subscriptions', 'bits:read'];

export function createEventSub({
  clientId,
  clientSecret,
  accessToken,
  refreshToken,
  tokenFile,
  urls = {},
  retryMs = 5000,
  log = console,
}: {
  clientId: string;
  clientSecret?: string;
  accessToken: string;
  refreshToken?: string;
  tokenFile: string;
  urls?: Partial<{ auth: string; helix: string; eventsub: string }>;
  retryMs?: number;
  log?: Log;
}) {
  const U = { auth: 'https://id.twitch.tv', helix: 'https://api.twitch.tv/helix', eventsub: 'wss://eventsub.wss.twitch.tv/ws', ...urls };
  let st = { accessToken, refreshToken };
  try {
    const f = JSON.parse(fs.readFileSync(tokenFile, 'utf8')) as { from?: string; accessToken: string; refreshToken?: string };
    // Jetons renouvelés gardés de la dernière fois (si le .env n'a pas changé depuis)
    if (!accessToken || f.from === accessToken) st = { accessToken: f.accessToken, refreshToken: f.refreshToken };
  } catch {}
  for (const v of [st.accessToken, st.refreshToken, clientSecret]) redact.addSecret(v);
  const persist = () => {
    let prev = {};
    try {
      prev = JSON.parse(fs.readFileSync(tokenFile, 'utf8')) as object; // garde le pseudo / les droits enregistrés
    } catch {}
    fs.writeFileSync(tokenFile, JSON.stringify({ ...prev, ...st, from: accessToken }), { mode: 0o600 });
    fs.chmodSync(tokenFile, 0o600);
  };
  let me: Validation | null = null;
  let current: WebSocket | null = null;
  let stopped = false;
  const timers: ReturnType<typeof setTimeout>[] = [];
  const seen = new Set<string>();

  async function refresh(): Promise<void> {
    if (!st.refreshToken || !clientSecret) throw new Error('Jeton expiré et impossible à renouveler : renseigne TWITCH_REFRESH_TOKEN et TWITCH_CLIENT_SECRET.');
    const r = await fetch(`${U.auth}/oauth2/token`, {
      method: 'POST',
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: st.refreshToken, client_id: clientId, client_secret: clientSecret }),
    });
    if (!r.ok) throw new Error(`Renouvellement du jeton refusé (${r.status})`);
    const j = (await r.json()) as { access_token: string; refresh_token?: string };
    st = { accessToken: j.access_token, refreshToken: j.refresh_token || st.refreshToken };
    redact.addSecret(st.accessToken);
    redact.addSecret(st.refreshToken);
    persist();
  }

  async function validate(): Promise<Validation> {
    for (let i = 0; i < 2; i++) {
      const r = await fetch(`${U.auth}/oauth2/validate`, { headers: { Authorization: `OAuth ${st.accessToken}` } });
      if (r.ok) return (me = (await r.json()) as Validation);
      if (r.status === 401 && i === 0) {
        await refresh();
        continue;
      }
      throw new Error(`Jeton invalide (${r.status})`);
    }
    throw new Error('Jeton invalide');
  }

  /** Appel à l'API Helix avec le jeton du streamer (renouvelé si besoin) */
  async function helix(path: string, { method = 'GET', body }: { method?: string; body?: unknown } = {}): Promise<Response> {
    let r: Response | null = null;
    for (let i = 0; i < 2; i++) {
      r = await fetch(U.helix + path, {
        method,
        headers: { 'Client-Id': clientId, Authorization: `Bearer ${st.accessToken}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (r.status === 401 && i === 0) {
        await refresh();
        continue;
      }
      return r;
    }
    return r!;
  }

  async function getStream(): Promise<Record<string, string> | null> {
    if (!me) return null;
    const r = await helix(`/streams?user_id=${me.user_id}`);
    const j = (await r.json()) as { data?: Record<string, string>[] };
    return j.data?.[0] ?? null;
  }

  const SUBS = (id: string) => [
    { type: 'channel.follow', version: '2', condition: { broadcaster_user_id: id, moderator_user_id: id } },
    { type: 'channel.subscribe', version: '1', condition: { broadcaster_user_id: id } },
    { type: 'channel.subscription.message', version: '1', condition: { broadcaster_user_id: id } },
    { type: 'channel.subscription.gift', version: '1', condition: { broadcaster_user_id: id } },
    { type: 'channel.cheer', version: '1', condition: { broadcaster_user_id: id } },
    { type: 'channel.raid', version: '1', condition: { to_broadcaster_user_id: id } },
    { type: 'stream.online', version: '1', condition: { broadcaster_user_id: id } },
    { type: 'stream.offline', version: '1', condition: { broadcaster_user_id: id } },
  ];

  async function subscribeAll(sessionId: string): Promise<void> {
    for (const s of SUBS(me!.user_id)) {
      const r = await helix('/eventsub/subscriptions', { method: 'POST', body: { ...s, transport: { method: 'websocket', session_id: sessionId } } });
      if (r.status === 202 || r.status === 409) continue;
      const j = (await r.json().catch(() => ({}))) as { message?: string };
      log.warn(`EventSub : abonnement ${s.type} refusé (${r.status}) ${j.message ?? ''}`);
    }
  }

  function connect(url: string, isReconnect: boolean, onEvent: EventHandler): void {
    const ws = new WebSocket(url);
    let ka = 10;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        log.warn('EventSub silencieux : reconnexion');
        ws.terminate();
      }, (ka + 5) * 1000);
    };
    ws.on('message', async (raw) => {
      let m: { metadata?: { message_type?: string; message_id?: string }; payload?: Record<string, any> };
      try {
        m = JSON.parse(String(raw));
      } catch {
        return;
      }
      const t = m.metadata?.message_type;
      if (t === 'session_welcome') {
        ka = m.payload?.session?.keepalive_timeout_seconds || 10;
        arm();
        const old = current;
        current = ws;
        if (old && old !== ws) old.close();
        if (!isReconnect) await subscribeAll(m.payload?.session.id).catch((e: Error) => log.error(redact.redact(e.message)));
      } else if (t === 'session_keepalive') arm();
      else if (t === 'notification') {
        arm();
        const id = m.metadata?.message_id ?? '';
        if (seen.has(id)) return;
        seen.add(id);
        if (seen.size > 500) seen.delete(seen.values().next().value!);
        try {
          await onEvent(m.payload?.subscription.type, m.payload?.event ?? {});
        } catch (e) {
          log.error(`EventSub, événement : ${redact.redact(e instanceof Error ? e.message : String(e))}`);
        }
      } else if (t === 'session_reconnect') connect(m.payload?.session.reconnect_url, true, onEvent);
      else if (t === 'revocation') log.warn(`EventSub : abonnement révoqué (${m.payload?.subscription.type})`);
    });
    ws.on('error', (e) => log.error(`EventSub : ${redact.redact(e.message)}`));
    ws.on('close', () => {
      clearTimeout(timer);
      if (!stopped && (ws === current || (!current && !isReconnect))) {
        current = null;
        timers.push(setTimeout(() => connect(U.eventsub, false, onEvent), retryMs));
      }
    });
  }

  async function start(onEvent: EventHandler): Promise<Validation> {
    const v = await validate();
    const miss = NEEDED_SCOPES.filter((s) => !(v.scopes ?? []).includes(s));
    if (miss.length) log.warn(`EventSub : droits manquants sur le jeton : ${miss.join(', ')} (les événements liés ne marcheront pas)`);
    const iv = setInterval(() => validate().catch((e: Error) => log.error(redact.redact(e.message))), 55 * 60_000);
    iv.unref();
    timers.push(iv);
    connect(U.eventsub, false, onEvent);
    return v;
  }

  function stop(): void {
    stopped = true;
    for (const t of timers) {
      clearTimeout(t);
      clearInterval(t);
    }
    current?.terminate();
  }

  return { start, stop, getStream, helix, me: () => me };
}
