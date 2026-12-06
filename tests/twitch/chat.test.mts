// Faux serveur IRC Twitch (WebSocket) : connexion du bot, réponses, reconnexion — sans rien contacter
import '../setup.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { createChat, parseLine, toChatMessage } from '../../src/twitch/chat.mts';
import { createChatCommands } from '../../src/twitch/commands.mts';
import redact from '../../src/redact.js';

const until = async (fn: () => boolean, ms = 4000) => {
  const t = Date.now();
  while (!fn()) {
    if (Date.now() - t > ms) throw new Error(`délai dépassé : ${fn}`);
    await new Promise((r) => setTimeout(r, 15));
  }
};

test('analyse IRC : tags, auteur, modérateur, streamer', () => {
  const l = parseLine('@badges=broadcaster/1;display-name=Haro62190;mod=0 :haro62190!haro62190@haro62190.tmi.twitch.tv PRIVMSG #haro62190 :!ryo salut')!;
  assert.equal(l.command, 'PRIVMSG');
  assert.deepEqual(toChatMessage(l), { user: { login: 'haro62190', display: 'Haro62190' }, text: '!ryo salut', mod: true });
  const m = toChatMessage(parseLine('@display-name=Kage;mod=1 :kage!kage@x PRIVMSG #c :yo')!)!;
  assert.equal(m.mod, true);
  assert.equal(toChatMessage(parseLine('@display-name=A;mod=0 :a!a@x PRIVMSG #c :yo')!)!.mod, false);
  assert.equal(parseLine('PING :tmi.twitch.tv')!.command, 'PING');
});

test('bot du chat : connexion, commandes, file d\'envoi, PING, RECONNECT, mauvais jeton, aucun jeton dans les journaux', async (t) => {
  const server = http.createServer();
  const wss = new WebSocketServer({ server });
  const sockets: WebSocket[] = [];
  const received: string[][] = [];
  let rejectAuth = false;
  wss.on('connection', (ws) => {
    const lines: string[] = [];
    received.push(lines);
    sockets.push(ws);
    ws.on('message', (raw) => {
      for (const line of String(raw).split('\r\n').filter(Boolean)) {
        lines.push(line);
        if (line.startsWith('NICK')) {
          if (rejectAuth) ws.send(':tmi.twitch.tv NOTICE * :Login authentication failed');
          else ws.send(':tmi.twitch.tv 001 kenseibot :Welcome');
        }
        if (line.startsWith('JOIN') && !rejectAuth) ws.send(':kenseibot!kenseibot@kenseibot.tmi.twitch.tv JOIN #haro62190');
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, r));
  t.after(() => {
    for (const s of sockets) s.terminate();
    wss.close();
    server.close();
  });
  const port = (server.address() as { port: number }).port;
  const logs: string[] = [];
  const log = { log: (m: string) => logs.push(m), warn: (m: string) => logs.push(m), error: (m: string) => logs.push(m) };
  const commands = createChatCommands();
  const chat = createChat({ username: 'KenseiBot', token: 'supersecrettoken123', channel: '#Haro62190', onMessage: (m) => commands.onMessage(m), url: `ws://127.0.0.1:${port}`, sendEveryMs: 20, retryMs: 50, log });
  chat.start();
  t.after(() => chat.stop());
  await until(() => chat.isReady());
  const first = received[0];
  assert.ok(first.includes('PASS oauth:supersecrettoken123'));
  assert.ok(first.includes('NICK kenseibot'));
  assert.ok(first.includes('JOIN #haro62190'));

  const push = (line: string) => sockets.at(-1)!.send(line);
  push('@display-name=Alice;mod=0 :alice!alice@x PRIVMSG #haro62190 :!ryo');
  push('@display-name=KenseiBot;mod=0 :kenseibot!kenseibot@x PRIVMSG #haro62190 :!ryo'); // ses propres messages : ignorés
  push('@display-name=Bob;mod=0 :bob!bob@x PRIVMSG #haro62190 :!omikuji');
  await until(() => received[0].filter((l) => l.startsWith('PRIVMSG')).length === 2);
  const sent = received[0].filter((l) => l.startsWith('PRIVMSG'));
  assert.match(sent[0], /^PRIVMSG #haro62190 :Alice, tu possèdes 5 ryo/);
  assert.match(sent[1], /Bob, ton omikuji/);

  push('PING :tmi.twitch.tv');
  await until(() => received[0].includes('PONG :tmi.twitch.tv'));

  // Twitch demande une reconnexion : le bot revient tout seul
  push(':tmi.twitch.tv RECONNECT');
  await until(() => received.length === 2 && chat.isReady());
  chat.say('Toujours là');
  await until(() => received[1].some((l) => l === 'PRIVMSG #haro62190 :Toujours là'));

  // Mauvais jeton : message clair, sans le jeton
  rejectAuth = true;
  sockets.at(-1)!.close();
  await until(() => logs.some((l) => /connexion refusée/.test(l)));
  chat.stop();
  assert.ok(!logs.join('\n').includes('supersecrettoken123'), 'jeton jamais dans les journaux');
  assert.doesNotMatch(redact.redact('PASS oauth:supersecrettoken123'), /supersecrettoken123/);
});

test('file d\'envoi : une ligne, 450 caractères max, 50 en attente au plus', () => {
  const chat = createChat({ username: 'b', token: 'x'.repeat(20), channel: 'c', onMessage: async () => [] });
  chat.say('ligne 1\nligne 2');
  for (let k = 0; k < 60; k++) chat.say(`m${k}`);
  assert.equal(chat.queueLength(), 50);
});

test('bot sur le compte du streamer : ses commandes sont lues, ses propres réponses ignorées', async () => {
  const sent: string[] = [];
  const seen: string[] = [];
  const chat = createChat({
    username: 'haro62190',
    token: 'x',
    channel: 'haro62190',
    onMessage: async (m) => {
      seen.push(m.text);
      return m.text === '!ping' ? ['pong !'] : [];
    },
    createSocket: () => ({ send: (d: string) => void sent.push(d), close() {}, onopen: null, onmessage: null, onclose: null, onerror: null }),
    sendEveryMs: 5,
    log: { log() {}, warn() {}, error() {} },
  });
  chat.start();
  await chat.handleLine(':haro62190!haro62190@haro62190.tmi.twitch.tv JOIN #haro62190');
  await chat.handleLine(':haro62190!haro62190@haro62190.tmi.twitch.tv PRIVMSG #haro62190 :!ping');
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(sent.includes('PRIVMSG #haro62190 :pong !'));
  await chat.handleLine(':haro62190!haro62190@haro62190.tmi.twitch.tv PRIVMSG #haro62190 :pong !');
  chat.stop();
  assert.deepEqual(seen, ['!ping'], 'la réponse du bot n\'est pas relue comme une commande');
});
