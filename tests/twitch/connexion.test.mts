import '../setup.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import * as oauth from '../../src/twitch/oauth.mts';
import { createChat } from '../../src/twitch/chat.mts';
import { botCredentials } from '../../src/twitch/index.mts';

const ENV = { TWITCH_CLIENT_ID: 'cid', TWITCH_CLIENT_SECRET: 'csecret' } as NodeJS.ProcessEnv;

/** Faux id.twitch.tv : /oauth2/token et /oauth2/validate */
async function fakeTwitch(t: test.TestContext, who: { login: string; scopes: string[] }) {
  const seen: URLSearchParams[] = [];
  let n = 0;
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/oauth2/token') {
        const p = new URLSearchParams(body);
        seen.push(p);
        if (p.get('code') === 'mauvais') return res.writeHead(400).end('{}');
        n++;
        return res.end(JSON.stringify({ access_token: `acces-secret-${n}`, refresh_token: `refresh-secret-${n}`, scope: who.scopes }));
      }
      if (req.url === '/oauth2/validate') return res.end(JSON.stringify({ login: who.login, scopes: who.scopes }));
      res.writeHead(404).end();
    });
  });
  await new Promise<void>((r) => server.listen(0, r));
  t.after(() => server.close());
  return { urls: { auth: `http://127.0.0.1:${(server.address() as { port: number }).port}` }, seen };
}

test('lien « Autoriser » : bons droits, state, choix du compte forcé', () => {
  const u = new URL(oauth.authorizeUrl('streamer', 'etat123', 'https://site.fr/twitch/callback', 'cid'));
  assert.equal(u.searchParams.get('scope'), 'moderator:read:followers channel:read:subscriptions bits:read');
  assert.equal(u.searchParams.get('state'), 'etat123');
  assert.equal(u.searchParams.get('force_verify'), 'true');
  assert.equal(u.searchParams.get('redirect_uri'), 'https://site.fr/twitch/callback');
  assert.equal(new URL(oauth.authorizeUrl('bot', 's', 'x', 'cid')).searchParams.get('scope'), 'chat:read chat:edit');
});

test('connexion de la chaîne : mauvais compte refusé, droits manquants refusés, puis succès (fichier 600)', async (t) => {
  const wrong = await fakeTwitch(t, { login: 'autre_compte', scopes: oauth.SCOPES.streamer });
  let r = await oauth.finish('streamer', 'ok', 'https://x/cb', { expectedLogin: 'haro62190', env: ENV, urls: wrong.urls });
  assert.equal(r.ok, false);
  assert.match(!r.ok ? r.message : '', /autre_compte.*haro62190/);
  assert.equal(oauth.read('streamer'), null, 'rien n\'est enregistré');

  const partial = await fakeTwitch(t, { login: 'haro62190', scopes: ['bits:read'] });
  r = await oauth.finish('streamer', 'ok', 'https://x/cb', { expectedLogin: 'haro62190', env: ENV, urls: partial.urls });
  assert.match(!r.ok ? r.message : '', /moderator:read:followers/);

  const good = await fakeTwitch(t, { login: 'Haro62190', scopes: oauth.SCOPES.streamer });
  r = await oauth.finish('streamer', 'ok', 'https://x/cb', { expectedLogin: 'haro62190', env: ENV, urls: good.urls });
  assert.deepEqual(r, { ok: true, login: 'haro62190' });
  assert.equal(good.seen[0].get('client_secret'), 'csecret');
  assert.equal(good.seen[0].get('grant_type'), 'authorization_code');
  const saved = oauth.read('streamer');
  assert.equal(saved?.accessToken, 'acces-secret-1');
  if (process.platform !== 'win32') assert.equal(fs.statSync(oauth.files.streamer()).mode & 0o777, 0o600);

  assert.equal((await oauth.finish('streamer', 'mauvais', 'https://x/cb', { env: ENV, urls: good.urls })).ok, false);
  assert.equal(oauth.forget('streamer'), true);
  assert.equal(oauth.read('streamer'), null);
});

test('compte du bot : connecté depuis le site, utilisé par le chat, jeton renouvelé', async (t) => {
  const tw = await fakeTwitch(t, { login: 'kensei_bot', scopes: oauth.SCOPES.bot });
  assert.equal(botCredentials({} as NodeJS.ProcessEnv), null);
  assert.equal((await oauth.finish('bot', 'ok', 'https://x/cb', { env: ENV, urls: tw.urls })).ok, true);
  assert.deepEqual(botCredentials({} as NodeJS.ProcessEnv), { username: 'kensei_bot', token: 'acces-secret-1', fromSite: true });
  assert.equal(botCredentials({ TWITCH_BOT_USERNAME: 'b', TWITCH_BOT_TOKEN: 'x' } as NodeJS.ProcessEnv)?.fromSite, false, '.env reste prioritaire');
  assert.equal(await oauth.refreshBot({ env: ENV, urls: tw.urls }), 'acces-secret-2');
  assert.equal(tw.seen[1].get('refresh_token'), 'refresh-secret-1');
  assert.equal(oauth.read('bot')?.refreshToken, 'refresh-secret-2');
  oauth.forget('bot');
});

test('chat : jeton expiré → renouvelé puis reconnecté, aucun jeton dans les journaux', async (t) => {
  const server = http.createServer();
  const wss = new WebSocketServer({ server });
  const sockets: WebSocket[] = [];
  const passes: string[] = [];
  wss.on('connection', (ws) => {
    sockets.push(ws);
    ws.on('message', (raw) => {
      for (const line of String(raw).split('\r\n').filter(Boolean)) {
        if (line.startsWith('PASS')) passes.push(line.slice(5));
        if (line.startsWith('NICK')) {
          if (passes.at(-1) === 'oauth:vieux-jeton') ws.send(':tmi.twitch.tv NOTICE * :Login authentication failed');
          else ws.send(':tmi.twitch.tv 001 kensei_bot :Welcome');
        }
        if (line.startsWith('JOIN') && passes.at(-1) !== 'oauth:vieux-jeton') ws.send(':kensei_bot!kensei_bot@kensei_bot.tmi.twitch.tv JOIN #haro62190');
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, r));
  const logs: string[] = [];
  const log = { log: (m: string) => logs.push(m), warn: (m: string) => logs.push(m), error: (m: string) => logs.push(m) };
  let refreshes = 0;
  const chat = createChat({
    username: 'kensei_bot',
    token: 'vieux-jeton',
    channel: 'haro62190',
    onMessage: async () => [],
    url: `ws://127.0.0.1:${(server.address() as { port: number }).port}`,
    retryMs: 30,
    log,
    refresh: async () => {
      refreshes++;
      return 'nouveau-jeton';
    },
  });
  t.after(() => {
    chat.stop();
    for (const s of sockets) s.terminate();
    wss.close();
    server.close();
  });
  chat.start();
  for (let k = 0; k < 100 && !chat.isReady(); k++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(chat.isReady(), true);
  assert.equal(refreshes, 1);
  assert.deepEqual(passes, ['oauth:vieux-jeton', 'oauth:nouveau-jeton']);
  assert.ok(logs.some((l) => /renouvelé/.test(l)));
  assert.doesNotMatch(logs.join('\n'), /nouveau-jeton|vieux-jeton/);
});
