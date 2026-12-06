// Reprise de test.js de l'ancien bot Twitch (mêmes vérifications), + moteur commun et config
import '../setup.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createChatCommands } from '../../src/twitch/commands.mts';
import { createDuels, balance, twitchOwner, discordOwner, add } from '../../src/economy-core.mts';
import { community, setCommunity, validate, rankOf } from '../../src/community.mts';
import * as tdb from '../../src/twitch/db.mts';

let t = 1_700_000_000_000;
let r = 0.9;
const duels = createDuels({ now: () => t, rand: () => r });
const bot = createChatCommands({ now: () => t, rand: () => r, duels });
const say = async (user: string, text: string, mod = false) => {
  t += 4000;
  return bot.onMessage({ user: { login: user.toLowerCase(), display: user }, text, mod });
};

test('commandes du chat : mêmes résultats que l\'ancien bot (test.js)', async () => {
  await say('Alice', 'salut');
  await say('Bob', 'salut');
  assert.match((await say('Alice', '!ryo'))[0], /5 ryo/);
  t += 61000; await say('Alice', 'yo'); t += 61000; await say('Alice', 'yo'); // +10 ryo -> 20
  t += 61000; await say('Bob', 'yo'); t += 61000; await say('Bob', 'yo');
  assert.match((await say('Alice', '!duel @bob 10'))[0], /défie bob/);
  r = 0.1;
  assert.match((await say('Bob', '!accepter'))[0], /Alice terrasse bob/);
  assert.ok(tdb.viewer('alice').ryo > tdb.viewer('bob').ryo);
  assert.match((await say('Bob', '!accepter'))[0], /aucun duel/);
  assert.match((await say('Alice', '!duel @bob 99999'))[0], /pas assez/);
  r = 0;
  assert.match((await say('Alice', '!omikuji'))[0], /Dai-kichi/);
  assert.match((await say('Alice', '!omikuji'))[0], /déjà/);
  assert.match((await say('Alice', '!classement'))[0], /1\./);
  assert.deepEqual(await say('Alice', '!addquote nul'), []);
  assert.match((await say('Mod', '!addquote GG les ronins', true))[0], /#1/);
  assert.match((await say('Alice', '!quote'))[0], /GG les ronins/);
  assert.match((await say('Mod', '!so Kage', true))[0], /twitch\.tv\/kage/);
  assert.match((await say('Alice', '!defi'))[0], /Défi/);
  assert.match((await say('Alice', '!setup'))[0], /RTX 4080/);
  assert.match((await say('Alice', '!commandes'))[0], /!duel/);
  await say('Alice', '!ryo');
  assert.deepEqual(await bot.onMessage({ user: { login: 'alice', display: 'Alice' }, text: '!ryo' }), [], 'anti-spam 3 s (même instant)');
});

test('duel : pour l\'honneur (mise 0), expiré après 60 s, soi-même refusé, usage', async () => {
  assert.match((await say('Carl', '!duel @dana 0'))[0], /pour l'honneur/);
  const before = balance(twitchOwner('carl'));
  assert.match((await say('Dana', '!accepter'))[0], /L'honneur est sauf/);
  assert.equal(balance(twitchOwner('carl')), before, 'aucun ryo ne bouge');
  await say('Carl', '!duel @dana 0');
  t += 61_000;
  assert.match((await say('Dana', '!accepter'))[0], /aucun duel/, 'expiré');
  assert.match((await say('Carl', '!duel @carl 0'))[0], /usage/);
  assert.match((await say('Carl', '!duel @dana'))[0], /usage/);
  assert.match((await say('Carl', '!duel @dana -5'))[0], /usage/);
});

test('portefeuille commun : un pseudo Twitch lié gagne et dépense sur le portefeuille Discord', async () => {
  tdb.saveLink('999', 'ellie');
  const d = discordOwner('999');
  add(d, 100);
  assert.equal(twitchOwner('Ellie'), d);
  t += 61_000;
  await say('Ellie', 'coucou');
  assert.equal(balance(d), 105, 'le gain Twitch arrive sur Discord');
  assert.equal(tdb.viewer('ellie').ryo, 0, 'rien sur le portefeuille Twitch');
  assert.match((await say('Ellie', '!ryo'))[0], /105 ryo/);
  // Duel entre le même humain sur ses deux comptes : refusé
  const r1 = duels.propose({ owner: d, name: 'Ellie' }, { owner: twitchOwner('ellie'), name: 'ellie' }, 5);
  assert.equal(r1.ok, false);
});

test('config communauté : rangs, validation, messages', () => {
  assert.equal(rankOf(0).nom, 'Paysan');
  assert.equal(rankOf(499).nom, 'Ashigaru');
  assert.equal(rankOf(500).nom, 'Rōnin');
  assert.equal(rankOf(1_000_000).nom, 'Shogun');
  const c = structuredClone(community());
  assert.throws(() => validate({ ...c, rangs: [{ min: 10, nom: 'X', emoji: '' }] }), /commencer à 0/);
  assert.throws(() => validate({ ...c, messages: { ...c.messages, ryo: undefined as unknown as string } }), /ryo/);
  setCommunity({ ...c, commandesFixes: { ...c.commandesFixes, tiktok: 'Mon TikTok : @haro621900' } });
  return say('Fan', '!tiktok').then((out) => {
    assert.match(out[0], /haro621900/);
    setCommunity(null);
  });
});
