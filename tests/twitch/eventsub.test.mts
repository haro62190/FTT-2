// Reprise de test-events.js : faux serveur Twitch (jeton, API, EventSub WebSocket) + faux Discord (envoi direct)
import '../setup.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { createEventSub } from '../../src/twitch/eventsub.mts';
import { createEvents, type Embed } from '../../src/twitch/events.mts';
import { bus } from '../../src/bus.mts';
import { setCommunity, community } from '../../src/community.mts';
import { balance, twitchOwner, discordOwner } from '../../src/economy-core.mts';
import * as tdb from '../../src/twitch/db.mts';

const until = async (fn: () => boolean, ms = 4000) => {
  const t = Date.now();
  while (!fn()) {
    if (Date.now() - t > ms) throw new Error(`délai dépassé : ${fn}`);
    await new Promise((r) => setTimeout(r, 15));
  }
};

test('EventSub de bout en bout : jeton renouvelé, abonnements, événements → chat + Discord + bus, doublons, limites, reconnexions', async (t) => {
  const subs: { auth: string; type: string; condition: Record<string, string>; transport: { method: string; session_id: string } }[] = [];
  let refreshed = 0;
  const wsList: WebSocket[] = [];
  let n = 0;
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const send = (code: number, obj?: unknown) => {
        res.writeHead(code, { 'Content-Type': 'application/json' });
        res.end(obj ? JSON.stringify(obj) : '');
      };
      if (req.url === '/oauth2/validate') return req.headers.authorization === 'OAuth old' ? send(401, {}) : send(200, { user_id: '123', login: 'haro62190', scopes: ['moderator:read:followers', 'channel:read:subscriptions', 'bits:read'] });
      if (req.url === '/oauth2/token') {
        refreshed++;
        return send(200, { access_token: 'newaccesstoken', refresh_token: 'r2refreshtoken' });
      }
      if (req.url === '/helix/eventsub/subscriptions') {
        subs.push({ auth: String(req.headers.authorization), ...JSON.parse(body) });
        return send(202, {});
      }
      if (req.url?.startsWith('/helix/streams')) return send(200, { data: [{ title: 'Super live MW4', game_name: 'Call of Duty', user_login: 'haro62190' }] });
      send(404, {});
    });
  });
  const wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', (ws) => {
    wsList.push(ws);
    ws.send(JSON.stringify({ metadata: { message_type: 'session_welcome' }, payload: { session: { id: `S${wsList.length}`, keepalive_timeout_seconds: 10 } } }));
  });
  await new Promise<void>((r) => server.listen(0, r));
  const base = `127.0.0.1:${(server.address() as { port: number }).port}`;
  const push = (type: string, event: Record<string, unknown>, id?: string) =>
    wsList.at(-1)!.send(JSON.stringify({ metadata: { message_id: id || `m${++n}`, message_type: 'notification' }, payload: { subscription: { type }, event } }));

  const said: string[] = [];
  const discord: Embed[] = [];
  const lives: string[] = [];
  const offBus = [bus.on('twitch.live.start', ({ login }) => lives.push(`start:${login}`)), bus.on('twitch.live.end', ({ login }) => lives.push(`end:${login}`))];
  const tokenFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tok-')), 'twitch-tokens.json');
  const logs: string[] = [];
  const events = createEvents({ say: (m) => said.push(m), sendActivity: (e) => discord.push(e) });
  const es = createEventSub({ clientId: 'cid', clientSecret: 'clientsecretvalue', accessToken: 'old', refreshToken: 'r1', tokenFile, retryMs: 50, urls: { auth: `http://${base}`, helix: `http://${base}/helix`, eventsub: `ws://${base}/ws` }, log: { log() {}, warn: (m: string) => logs.push(m), error: (m: string) => logs.push(m) } });
  t.after(() => {
    es.stop();
    for (const w of wsList) w.terminate();
    wss.close();
    server.close();
    offBus.forEach((f) => f());
    setCommunity(null);
  });
  await es.start(events.handle);

  // 1. jeton expiré → renouvelé (gardé en 600), 8 abonnements avec le bon jeton
  await until(() => subs.length === 8);
  assert.equal(refreshed, 1);
  assert.deepEqual(subs.map((s) => s.type).sort(), ['channel.cheer', 'channel.follow', 'channel.raid', 'channel.subscribe', 'channel.subscription.gift', 'channel.subscription.message', 'stream.offline', 'stream.online']);
  assert.ok(subs.every((s) => s.auth === 'Bearer newaccesstoken' && s.transport.method === 'websocket' && s.transport.session_id === 'S1'));
  assert.equal(subs.find((s) => s.type === 'channel.follow')!.condition.moderator_user_id, '123');
  assert.equal(JSON.parse(fs.readFileSync(tokenFile, 'utf8')).refreshToken, 'r2refreshtoken');
  assert.equal(fs.statSync(tokenFile).mode & 0o777, 0o600);

  // 2. follow : chat + Discord + ryo offerts
  push('channel.follow', { user_name: 'Kage', user_login: 'kage' });
  await until(() => said.length === 1);
  assert.match(said[0], /Kage.*\+50 ryo/);
  assert.equal(balance(twitchOwner('kage')), 50);
  assert.match(discord[0].title, /follow/i);

  // 2 bis. follower dont le compte est lié : les ryo arrivent sur son portefeuille Discord
  tdb.saveLink('4242', 'liee');
  push('channel.follow', { user_name: 'Liee', user_login: 'liee' });
  await until(() => said.length === 2);
  assert.equal(balance(discordOwner('4242')), 50);

  // 3. sub, cadeau (pas d'annonce mais événement), resub, gift, raid, cheer
  const subsSeen: boolean[] = [];
  const offSub = bus.on('twitch.sub', ({ gift }) => subsSeen.push(gift));
  push('channel.subscribe', { user_name: 'Ronin1', user_login: 'ronin1', tier: '1000', is_gift: false });
  push('channel.subscribe', { user_name: 'Receveur', user_login: 'receveur', tier: '1000', is_gift: true });
  push('channel.subscription.message', { user_name: 'Vieux', user_login: 'vieux', cumulative_months: 7, message: { text: 'GG' } });
  push('channel.subscription.gift', { user_name: 'Genereux', user_login: 'genereux', total: 3, is_anonymous: false });
  push('channel.raid', { from_broadcaster_user_name: 'Autre', from_broadcaster_user_login: 'autre', viewers: 42 });
  push('channel.cheer', { user_name: 'Riche', user_login: 'riche', bits: 500, is_anonymous: false, message: 'bravo' });
  await until(() => said.length === 7);
  offSub();
  assert.match(said[2], /Ronin1.*Tier 1/);
  assert.match(said[3], /7 mois/);
  assert.match(said[4], /3 abonnement/);
  assert.match(said[5], /42 guerriers/);
  assert.match(said[6], /500 bits/);
  assert.equal(balance(twitchOwner('genereux')), 300);
  assert.ok(!said.join().includes('Receveur'));
  assert.deepEqual(subsSeen, [false, true], 'le cadeau reçu compte quand même comme abonnement (rôle)');

  // 4. début et fin de live → bus (l'annonce Discord existante est déclenchée par le module)
  push('stream.online', { type: 'live', broadcaster_user_name: 'Haro62190', broadcaster_user_login: 'haro62190' });
  push('stream.offline', { broadcaster_user_login: 'haro62190' });
  await until(() => lives.length === 2);
  assert.deepEqual(lives, ['start:haro62190', 'end:haro62190']);
  assert.equal((await es.getStream())?.title, 'Super live MW4');

  // 5. doublon ignoré
  push('channel.raid', { from_broadcaster_user_name: 'Dup', viewers: 1 }, 'same');
  push('channel.raid', { from_broadcaster_user_name: 'Dup', viewers: 1 }, 'same');
  await until(() => said.length === 8);
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(said.length, 8);

  // 6. limite d'annonces par minute : le chat se tait au-delà, Discord continue
  const before = discord.length;
  for (let k = 0; k < 5; k++) push('channel.follow', { user_name: `Spam${k}`, user_login: `spam${k}` });
  await until(() => discord.length - before === 5);
  assert.equal(said.length, community().annonces.maxParMinute);

  // 7. reconnexion demandée par Twitch : pas de nouveaux abonnements, les événements continuent
  setCommunity({ ...structuredClone(community()), annonces: { ...community().annonces, maxParMinute: 99 } });
  const old = wsList[0];
  old.send(JSON.stringify({ metadata: { message_type: 'session_reconnect' }, payload: { session: { reconnect_url: `ws://${base}/ws` } } }));
  await until(() => wsList.length === 2);
  await until(() => old.readyState === 3);
  assert.equal(subs.length, 8);
  push('channel.raid', { from_broadcaster_user_name: 'Apres', from_broadcaster_user_login: 'apres', viewers: 5 });
  await until(() => said.some((m) => m.includes('Apres')));

  // 8. coupure brutale : reconnexion automatique + nouveaux abonnements
  wsList[1].terminate();
  await until(() => wsList.length === 3);
  await until(() => subs.length === 16);

  // Aucun secret dans les journaux
  for (const secret of ['newaccesstoken', 'r2refreshtoken', 'clientsecretvalue']) assert.ok(!logs.join('\n').includes(secret));
});
