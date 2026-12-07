import '../setup.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import settings from '../../src/settings.js';
import page from '../../src/dashboard-twitchchat.js';
import { community, baseCommunity } from '../../src/community.mts';
import { createChatCommands } from '../../src/twitch/commands.mts';

const form = (o: Record<string, string>) => new URLSearchParams(o);
const base = {
  commandes: 'discord = Rejoins-nous : https://discord.gg/ronins\n!Insta: https://instagram.com/haro\n\n',
  m_follow: 'Merci du follow {user} !{bonus}',
  m_sub: '',
  m_resub: 'Merci {user} pour {mois} mois',
  m_gift: 'GG {user}',
  m_raid: 'Raid de {user}',
  m_cheer: 'Merci {user}',
  r_follow: '30',
  r_sub: '99999',
  r_resub: 'abc',
  r_gift: '10',
  minutes: '15',
  minimum: '3',
  auto: 'Pense au follow !\n\nTape !discord',
};

test('page Chat Twitch : formulaire vérifié (noms, réservés, limites)', () => {
  const v = page.parseForm(form(base));
  assert.deepEqual(v.commandesFixes, { discord: 'Rejoins-nous : https://discord.gg/ronins', insta: 'https://instagram.com/haro' });
  assert.equal(v.recompenses.sub, 10000, 'plafonné');
  assert.equal(v.recompenses.resub, 0, 'valeur invalide → 0');
  assert.deepEqual(v.minuterie, { minutes: 15, messagesMinimum: 3, messages: ['Pense au follow !', 'Tape !discord'] });
  assert.throws(() => page.parseForm(form({ ...base, commandes: 'ryo = triche' })), /déjà une commande/);
  assert.throws(() => page.parseForm(form({ ...base, commandes: 'pas de egal' })), /non comprise/);
});

test('réglages du site appliqués au chat, remise à zéro = fichier', async () => {
  settings.set('twitchChat', page.parseForm(form(base)));
  assert.equal(community().messages.follow, 'Merci du follow {user} !{bonus}');
  assert.equal(community().messages.sub, '', 'vide = pas de message');
  assert.equal(community().messages.ryo, baseCommunity().messages.ryo, 'les autres textes restent ceux du fichier');
  assert.equal(community().rangs, baseCommunity().rangs);
  const chat = createChatCommands();
  assert.deepEqual(await chat.onMessage({ user: { login: 'kage', display: 'Kage' }, text: '!discord' }), ['Rejoins-nous : https://discord.gg/ronins']);
  assert.deepEqual(await chat.onMessage({ user: { login: 'kage2', display: 'Kage2' }, text: '!planning' }), [], 'commande retirée sur le site');
  settings.set('twitchChat', {});
  assert.deepEqual(community().commandesFixes, baseCommunity().commandesFixes);
});
