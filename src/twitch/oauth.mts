/**
 * 🔑 Connexion des comptes Twitch depuis le site de Kensei (OAuth officiel de Twitch, gratuit) :
 *  - « streamer » : TA chaîne → événements (follows, subs, bits, raids, live) et statuts Follower / Abonné ;
 *  - « bot »      : le compte du bot → écrire dans le chat.
 * Les jetons ne sont jamais affichés : ils vont directement dans data/ (fichiers en mode 600, ignorés par git)
 * et sont renouvelés automatiquement avec le refresh token.
 */
import fs from 'node:fs';
import path from 'node:path';
import redact from '../redact.js';
import store from '../store.js';

export type Who = 'streamer' | 'bot';
export const SCOPES: Record<Who, string[]> = {
  streamer: ['moderator:read:followers', 'channel:read:subscriptions', 'bits:read'],
  bot: ['chat:read', 'chat:edit'],
};
export const files = {
  streamer: () => path.join(store.DIR, 'twitch-tokens.json'),
  bot: () => path.join(store.DIR, 'twitch-bot-tokens.json'),
};
type Urls = { auth: string };
const DEFAULT: Urls = { auth: 'https://id.twitch.tv' };

export type Saved = { login: string; accessToken: string; refreshToken?: string; scopes?: string[]; at?: number; from?: string };

export function app(env: NodeJS.ProcessEnv = process.env): { clientId: string; clientSecret: string } | null {
  const clientId = (env.TWITCH_CLIENT_ID || '').trim();
  const clientSecret = (env.TWITCH_CLIENT_SECRET || '').trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/** Adresse de la page Twitch « Autoriser » (force_verify : Twitch demande toujours quel compte utiliser) */
export function authorizeUrl(who: Who, state: string, redirectUri: string, clientId: string, urls: Urls = DEFAULT): string {
  const q = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: SCOPES[who].join(' '), state, force_verify: 'true' });
  return `${urls.auth}/oauth2/authorize?${q}`;
}

function write(file: string, data: Saved): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data), { mode: 0o600 });
  fs.chmodSync(file, 0o600);
}

export function read(who: Who): Saved | null {
  try {
    const s = JSON.parse(fs.readFileSync(files[who](), 'utf8')) as Saved;
    if (!s.accessToken) return null;
    redact.addSecret(s.accessToken);
    redact.addSecret(s.refreshToken);
    return s;
  } catch {
    return null;
  }
}

export type ConnectResult = { ok: true; login: string } | { ok: false; message: string };

/**
 * Retour de Twitch : échange le code contre des jetons, vérifie le compte et les droits, enregistre.
 * `expectedLogin` (streamer) : il faut se connecter avec le compte de la chaîne, pas un autre.
 */
export async function finish(who: Who, code: string, redirectUri: string, opts: { expectedLogin?: string | null; env?: NodeJS.ProcessEnv; urls?: Urls } = {}): Promise<ConnectResult> {
  const a = app(opts.env);
  if (!a) return { ok: false, message: 'TWITCH_CLIENT_ID et TWITCH_CLIENT_SECRET manquent dans .env.' };
  const U = opts.urls ?? DEFAULT;
  const r = await fetch(`${U.auth}/oauth2/token`, {
    method: 'POST',
    body: new URLSearchParams({ client_id: a.clientId, client_secret: a.clientSecret, code, grant_type: 'authorization_code', redirect_uri: redirectUri }),
  });
  if (!r.ok) return { ok: false, message: `Twitch a refusé la connexion (${r.status}). Vérifie l'URL de redirection de ton application Twitch.` };
  const t = (await r.json()) as { access_token: string; refresh_token?: string; scope?: string[] };
  redact.addSecret(t.access_token);
  redact.addSecret(t.refresh_token);
  const v = await fetch(`${U.auth}/oauth2/validate`, { headers: { Authorization: `OAuth ${t.access_token}` } });
  if (!v.ok) return { ok: false, message: 'Jeton reçu invalide, réessaie.' };
  const info = (await v.json()) as { login: string; scopes?: string[] };
  const login = info.login.toLowerCase();
  const scopes = info.scopes ?? t.scope ?? [];
  const missing = SCOPES[who].filter((s) => !scopes.includes(s));
  if (missing.length) return { ok: false, message: `Droits non accordés : ${missing.join(', ')}. Réessaie en acceptant tout.` };
  const expected = opts.expectedLogin?.toLowerCase();
  if (who === 'streamer' && expected && login !== expected) {
    return { ok: false, message: `Tu t'es connecté avec « ${login} », mais la chaîne est « ${expected} ». Reconnecte-toi avec le compte de la chaîne.` };
  }
  write(files[who](), { login, accessToken: t.access_token, refreshToken: t.refresh_token, scopes, at: Date.now(), from: '' });
  return { ok: true, login };
}

/** Renouvelle le jeton du bot (les jetons Twitch expirent au bout de quelques heures) */
export async function refreshBot(opts: { env?: NodeJS.ProcessEnv; urls?: Urls } = {}): Promise<string | null> {
  const a = app(opts.env);
  const s = read('bot');
  if (!a || !s?.refreshToken) return null;
  const r = await fetch(`${(opts.urls ?? DEFAULT).auth}/oauth2/token`, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: s.refreshToken, client_id: a.clientId, client_secret: a.clientSecret }),
  });
  if (!r.ok) return null;
  const j = (await r.json()) as { access_token: string; refresh_token?: string };
  redact.addSecret(j.access_token);
  redact.addSecret(j.refresh_token);
  write(files.bot(), { ...s, accessToken: j.access_token, refreshToken: j.refresh_token || s.refreshToken, at: Date.now() });
  return j.access_token;
}

/** Déconnecter un compte : le fichier de jetons est supprimé */
export function forget(who: Who): boolean {
  try {
    fs.unlinkSync(files[who]());
    return true;
  } catch {
    return false;
  }
}
