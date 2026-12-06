import '../setup.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import economy from '../../src/economy.js';
import * as ryo from '../../src/ryo-discord.mts';
import { createChatCommands } from '../../src/twitch/commands.mts';
import * as tdb from '../../src/twitch/db.mts';
import { community } from '../../src/community.mts';

test('/ryo : solde, rang, prochain palier et compte Twitch lié', () => {
  economy.add('5001', 480);
  const c = ryo.card('5001');
  assert.equal(c.balance, 480);
  assert.equal(c.rank.nom, 'Ashigaru');
  assert.equal(c.next?.nom, 'Rōnin');
  assert.equal(c.missing, 20);
  assert.equal(c.twitch, null);
  assert.match(ryo.cardText(c), /Prochain rang.*Rōnin.*20/);
  assert.match(ryo.cardText(c), /\/lier/);
  tdb.saveLink('5001', 'shiro');
  assert.match(ryo.cardText(ryo.card('5001')), /Twitch lié : \*\*shiro\*\*/);
  economy.add('5002', 9000);
  const top = ryo.card('5002');
  assert.equal(top.rank.nom, 'Shogun');
  assert.equal(top.next, null);
  assert.match(ryo.cardText(top), /Rang le plus haut/);
});

test('classement ryō : trié, rangs et Twitch lié ; classement Twitch inclut les non liés', () => {
  const text = ryo.leaderboardText('ryo');
  assert.ok(text.indexOf('<@5002>') < text.indexOf('<@5001>'), 'du plus riche au moins riche');
  assert.match(text, /<@5001>.*🟣 shiro/);
  tdb.updateViewer('kuro', { ryo: 77 });
  assert.match(ryo.leaderboardText('twitch'), /kuro — \*\*77\*\*/);
});

test('duel Discord : moteur commun, accepté une seule fois, même depuis le chat Twitch', () => {
  economy.add('6001', 100);
  economy.add('6002', 100);
  assert.deepEqual(ryo.duel.propose({ id: '6001', name: 'A' }, { id: '6001', name: 'A' }, 10), { ok: false, reason: 'self' });
  assert.equal(ryo.duel.propose({ id: '6001', name: 'A' }, { id: '6002', name: 'B' }, 500).ok, false, 'pas assez de ryō');
  assert.ok(ryo.duel.propose({ id: '6001', name: 'A' }, { id: '6002', name: 'B' }, 40).ok);
  // B a lié son Twitch : il accepte depuis le chat, le bouton Discord ne peut plus régler le duel une 2e fois
  tdb.saveLink('6002', 'bebe');
  const chat = createChatCommands({ now: () => Date.now(), rand: () => 0.1 });
  const out = chat.onMessage({ user: { login: 'bebe', display: 'Bebe' }, text: '!accepter' });
  assert.ok(Array.isArray(out) ? out.length : out);
  assert.deepEqual(ryo.duel.accept('6002'), { ok: false, reason: 'none' });
  const gain = community().gains.twitchParMessage; // le message du chat rapporte aussi (au portefeuille lié)
  assert.equal(economy.wallet('6001').bal + economy.wallet('6002').bal, 200 + gain, 'la mise change de main, rien n\'est créé');
  assert.ok([60, 140].includes(economy.wallet('6001').bal), 'A gagne ou perd exactement la mise');
});

test('duel Discord : mise 0 « pour l\'honneur », refus annule', () => {
  assert.ok(ryo.duel.propose({ id: '7001', name: 'A' }, { id: '7002', name: 'B' }, 0).ok);
  assert.equal(ryo.duel.cancel('7002'), true);
  assert.deepEqual(ryo.duel.accept('7002'), { ok: false, reason: 'none' });
  assert.ok(ryo.duel.propose({ id: '7001', name: 'A' }, { id: '7002', name: 'B' }, 0).ok);
  const r = ryo.duel.accept('7002');
  assert.ok(r.ok && r.bet === 0);
  assert.equal(economy.wallet('7001').bal + economy.wallet('7002').bal, 0);
});
