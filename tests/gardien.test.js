require('./setup');
const test = require('node:test');
const assert = require('node:assert/strict');
const { db } = require('../src/store');
const gardien = require('../src/gardien');

const PUBLIC = { name: '🍜┃discussion', isThread: () => false };
const STAFF = { name: '🛡️┃staff', isThread: () => false };
const LAB = { name: 'lab-réunions', isThread: () => false };
const THREAD = { name: '🍜┃discussion', isThread: () => true };
let n = 0;
const msg = (author, content, { channel = PUBLIC, channelId = 'C1', reply = null, mentions = [], bot = false } = {}) => ({
  id: `m${++n}`,
  author: { id: author, bot, username: `user_${author}` },
  member: { displayName: `Pseudo*${author}` },
  content,
  channel,
  channelId,
  reference: reply ? { messageId: reply } : null,
  mentions: { users: new Set(mentions) },
});
const reset = () => (db.gardien = { days: {}, questions: [], lastReport: null });
const H = 3600_000;

test('Gardien : seuls les salons publics des membres sont suivis', () => {
  reset();
  const t = Date.parse('2026-12-10T10:00:00Z');
  const CMDS = { name: '🤖┃commandes', isThread: () => false };
  for (const ch of [STAFF, LAB, THREAD, CMDS]) gardien.onMessage(msg('a', 'Quelqu\'un sait comment faire ?', { channel: ch }), t);
  gardien.onMessage(msg('bot', 'Question du bot, vraiment ?', { bot: true }), t);
  assert.deepEqual(db.gardien.days, {});
  assert.equal(db.gardien.questions.length, 0);
  gardien.onMessage(msg('a', 'salut tout le monde'), t);
  gardien.onMessage(msg('b', 'salut !'), t);
  gardien.onMessage(msg('a', 'ça va ?'), t); // trop court pour une question
  const day = db.gardien.days[gardien.parisDay(t)];
  assert.equal(day.counts.C1, 3);
  assert.deepEqual(day.authors, ['a', 'b']);
  assert.equal(db.gardien.questions.length, 0);
});

test('Gardien : question répondue (Répondre ou mention), supprimée, ou signalée après 24 h', () => {
  reset();
  const t = Date.parse('2026-12-10T10:00:00Z');
  const q1 = msg('a', 'Comment on gagne des ryō ?');
  const q2 = msg('b', 'Le tournoi est à quelle heure ?');
  const q3 = msg('c', 'Où on poste ses impressions 3D ?');
  const q4 = msg('d', 'Il y a un salon pour Valorant ?');
  for (const q of [q1, q2, q3, q4]) gardien.onMessage(q, t);
  gardien.onMessage(msg('a', 'je me réponds à moi-même', { reply: q1.id }), t + 1); // pas une réponse
  gardien.onMessage(msg('x', 'avec /daily', { reply: q1.id }), t + 2);
  gardien.onMessage(msg('y', '<@b> à 20 h', { mentions: ['b'] }), t + 3);
  gardien.onMessage(msg('z', 'réponse dans un autre salon', { reply: q4.id, channelId: 'C2' }), t + 4); // autre salon : ignoré
  gardien.onDelete(q3.id);
  assert.deepEqual(gardien.unanswered(t + 23 * H), []);
  assert.deepEqual(gardien.unanswered(t + 25 * H).map((q) => q.id), [q4.id]);
});

test('Gardien : un seul résumé par jour, à partir de 9 h, questions signalées une fois', async () => {
  reset();
  const sent = [];
  const guild = { id: 'G', channels: { cache: { find: () => null, get: () => null } }, roles: { cache: { find: () => null } } };
  const shared = require('../src/shared');
  const orig = shared.findChannel;
  shared.findChannel = (g, key) => (key === 'mod_chat' ? { send: async (m) => sent.push(m) } : null);
  try {
    const day1 = Date.parse('2026-12-09T10:00:00Z');
    gardien.onMessage(msg('a', 'Qui joue ce soir avec moi ?'), day1);
    gardien.onMessage(msg('b', 'bonjour'), day1);
    const morning = Date.parse('2026-12-10T07:00:00Z'); // 8 h à Paris
    assert.equal(await gardien.check(guild, morning), false);
    const nine = Date.parse('2026-12-10T10:30:00Z'); // 11 h 30 à Paris, question vieille de 24 h 30
    assert.equal(await gardien.check(guild, nine), true);
    assert.equal(await gardien.check(guild, nine + H), false, 'pas deux résumés le même jour');
    assert.equal(sent.length, 1);
    const embed = sent[0].embeds[0].data;
    assert.match(embed.description, /\*\*2\*\* messages de \*\*2\*\* membres actifs/);
    assert.match(embed.description, /Qui joue ce soir avec moi/);
    assert.match(embed.description, /discord\.com\/channels\/G\/C1\//);
    assert.deepEqual(sent[0].allowedMentions, { parse: [] });
    assert.match(embed.description, /— Pseudoa dans/, 'pseudo en texte simple, markdown retiré');
    assert.doesNotMatch(embed.description, /<@/, 'aucune mention de membre');
    assert.deepEqual(gardien.unanswered(nine + 48 * H), [], 'déjà signalée : pas répétée');
  } finally {
    shared.findChannel = orig;
  }
});
