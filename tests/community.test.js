require('./setup');
const test = require('node:test');
const assert = require('node:assert/strict');
const { db } = require('../src/store');
const { Collection, PermissionsBitField } = require('discord.js');
const C = (entries) => new Collection(entries);

const fakeRole = (id, extra = {}) => ({ id, name: id, editable: true, permissions: new PermissionsBitField(0n), members: new Map(), ...extra });
function fakeMember(id, roleIds = [], extra = {}) {
  const has = new Set(roleIds);
  const member = {
    id,
    premiumSince: null,
    roles: { cache: { has: (r) => has.has(r) }, add: async (r) => has.add(r.id ?? r), remove: async (r) => has.delete(r.id ?? r) },
    ...extra,
  };
  return member;
}

test('quêtes : tirage stable, progression et récompense en ryō', () => {
  const quests = require('../src/quests');
  const a = quests.userState('q1');
  const b = quests.userState('q1');
  assert.equal(a.daily.length, 3);
  assert.equal(a.weekly.length, 3);
  assert.deepEqual(a.daily.map((q) => q.id), b.daily.map((q) => q.id), 'mêmes quêtes pendant la journée');
  // Forcer une quête connue pour tester la récompense
  a.daily = [{ id: 'react5', n: 0, done: false }];
  a.weekly = [];
  const before = db.economy?.q1?.bal ?? 0;
  for (let i = 0; i < 4; i++) quests.progress('q1', 'reactions');
  assert.equal(a.daily[0].done, false);
  quests.progress('q1', 'reactions');
  assert.equal(a.daily[0].done, true);
  assert.equal(db.economy.q1.bal - before, 40);
  quests.progress('q1', 'reactions');
  assert.equal(db.economy.q1.bal - before, 40, 'pas de double récompense');
  assert.equal(a.completed, 1);
});

test('quêtes : module coupé = aucune progression', () => {
  const settings = require('../src/settings');
  const quests = require('../src/quests');
  const s = quests.userState('q2');
  s.daily = [{ id: 'daily', n: 0, done: false }];
  settings.set('modules.quests', false);
  quests.progress('q2', 'daily');
  assert.equal(s.daily[0].n, 0);
  settings.set('modules.quests', true);
  quests.progress('q2', 'daily');
  assert.equal(s.daily[0].done, true);
});

test('niveaux : messages trop courts et salon des commandes sans XP', () => {
  const levels = require('../src/levels');
  assert.equal(levels.counts({ content: 'ok' }), false);
  assert.equal(levels.counts({ content: 'ok', attachments: 1 }), true, 'une image compte');
  assert.equal(levels.counts({ content: 'salut tout le monde' }), true);
  const guild = { channels: { cache: C([['c1', { id: 'c1', name: '🤖┃commandes' }]]) } };
  require('../src/settings').set('levels.noXpChannels', ['c9']);
  assert.equal(levels.counts({ content: 'bonjour à tous', channelId: 'c9', guild }), false);
});

test('boost : multiplicateurs d\'événement et de rôle', async () => {
  const boost = require('../src/boost');
  assert.equal(boost.multiplier(null, 'xp'), 1);
  const guild = { channels: { cache: C([]) }, roles: { cache: C([['vipId', { id: 'vipId', name: '🩸 VIP' }]]) } };
  const vip = fakeMember('v1', ['vipId'], { guild });
  assert.equal(boost.multiplier(vip, 'xp'), 1.25);
  await boost.startBoost(guild, { xp: 2, ryo: 3, hours: 1 });
  assert.equal(boost.multiplier(null, 'xp'), 2);
  assert.equal(boost.multiplier(null, 'ryo'), 3);
  assert.equal(boost.multiplier(vip, 'xp'), 2.5);
  db.boost.until = Date.now() - 1;
  assert.equal(boost.multiplier(null, 'xp'), 1, 'boost expiré');
  boost.stopBoost();
});

test('rangs : bonus /daily selon le rang (rôles de rang)', async () => {
  const levels = require('../src/levels');
  const ashigaru = fakeRole('ashId', { name: '🗡️ Ashigaru' });
  const guild = { channels: { cache: C([]) }, roles: { cache: C([['ashId', ashigaru]]) } };
  const m = fakeMember('g1', [], { guild });
  assert.equal(levels.gradeDailyBonus(m), 0, 'sans rang : pas de bonus');
  await m.roles.add(ashigaru);
  assert.equal(levels.gradeDailyBonus(m), 10, 'rang Ashigaru : +10 sur /daily');
});

test('semaine : pilier, classement et remise à zéro', async () => {
  const seasons = require('../src/seasons');
  seasons.add('w1', 300);
  seasons.add('w2', 500);
  assert.equal(seasons.weekRankOf('w2'), 1);
  assert.equal(seasons.weekRankOf('w1'), 2);
  const pillar = fakeRole('pilId', { name: '🔥 Pilier de la semaine' });
  const w2 = fakeMember('w2');
  const guild = {
    channels: { cache: C([]) },
    roles: { cache: C([['pilId', pillar]]) },
    members: { fetch: async () => w2 },
  };
  const before = db.economy?.w2?.bal ?? 0;
  await seasons.closeWeek(guild);
  assert.equal(db.economy.w2.bal - before, 750);
  assert.deepEqual(db.week.xp, {});
  assert.equal(db.weeksHistory[0].top[0].userId, 'w2');
  assert.equal(require('../src/memberstats').full('w2').pillarWins, 1);
});

test('/top et statistiques individuelles', () => {
  const stats = require('../src/memberstats');
  db.levels.s1 = { xp: 5000, messages: 40, voiceMinutes: 130 };
  db.levels.s2 = { xp: 100, messages: 90, voiceMinutes: 10 };
  assert.equal(stats.board('messages')[0].userId, 's2');
  assert.equal(stats.board('vocal')[0].label, '2 h 10 min');
  stats.bump('s1', 'duels', 3);
  stats.bump('s1', 'duelsWon', 2);
  const f = stats.full('s1');
  assert.equal(f.duelsWon, 2);
  assert.equal(f.messages, 40);
  assert.ok(f.level > 0);
});

test('bannière de passage de niveau : image PNG et annonce', async () => {
  const card = require('../src/levelcard');
  assert.ok(card.available(), 'assets/levelup-bg.jpg présent');
  const png = card.renderLevelUp({ username: 'Ronin 🔥 au pseudo vraiment très long', level: 42, grade: '⚔️ Samouraï' });
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  const sent = [];
  const member = { id: 'b1', displayName: 'haro', toString: () => '<@b1>' };
  await card.announce({ send: async (p) => sent.push(p) }, member, 7, []);
  assert.match(sent[0].content, /niveau 7/);
  assert.equal(sent[0].files.length, 1);
  require('../src/settings').set('levels.banner', false);
  await card.announce({ send: async (p) => sent.push(p) }, member, 8, []);
  assert.equal(sent[1].files.length, 0, 'bannière désactivée : texte seul');
});

test('carte de rang aux couleurs Kensei et fil d\'événements', async () => {
  const { renderRankCard } = require('../src/rankcard');
  const png = await renderRankCard({ username: 'Haro62190 🔥', avatarUrl: null, level: 42, xp: 7850, needed: 12000, rank: 1, totalXp: 125430, messages: 12450, voiceMinutes: 900, ryo: 842750, grade: '⚔️ Ronin' });
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  assert.equal(png.readUInt32BE(16), 1104, 'largeur 1104 px');
  const feed = require('../src/feed');
  for (let i = 0; i < 70; i++) feed.push('🏆', `événement ${i}`);
  assert.equal(feed.recent(3)[0].text, 'événement 69');
  assert.equal(db.feed.length, 60, 'les 60 derniers seulement');
});

test('Ronins Fondateurs : 10 places, jamais deux fois, annonce unique, retour sans nouvelle place', async () => {
  const founders = require('../src/founders');
  db.founders = [];
  db.foundersAnnounced = false;
  const founderRole = fakeRole('FOUNDER', { name: '🥷 Ronin Fondateur' });
  const welcomeRole = { name: '🏮┃bienvenue' };
  const sent = [];
  const welcome = { id: 'WELCOME', ...welcomeRole, isTextBased: () => true, send: async (m) => sent.push(m) };
  const guild = {
    ownerId: 'OWNER',
    roles: { cache: C([[founderRole.id, founderRole]]) },
    channels: { cache: C([[welcome.id, welcome]]) },
  };
  const make = (id, roleIds = [], extra = {}) => {
    const m = fakeMember(id, roleIds, { guild, user: { bot: false }, permissions: { has: () => false }, toString: () => `<@${id}>`, ...extra });
    return m;
  };
  const hasFounder = (m) => m.roles.cache.has('FOUNDER');

  // Le staff ne prend pas de place
  const mod = make('mod', [], { permissions: { has: () => true } });
  assert.equal(await founders.onMemberGranted(mod), null);
  assert.equal(hasFounder(mod), false);

  // 10 premiers membres, dont un qui clique deux fois
  const members = Array.from({ length: 10 }, (_, k) => make(`m${k + 1}`));
  for (const m of members) assert.equal(await founders.onMemberGranted(m), 'new');
  assert.equal(await founders.onMemberGranted(members[0]), 'returning');
  assert.deepEqual(db.founders, members.map((m) => m.id), 'personne n\'est compté deux fois');
  assert.ok(members.every(hasFounder));

  const complete = sent.filter((t) => t.startsWith('⚔️ Les 10 Ronins Fondateurs sont au complet'));
  assert.equal(complete.length, 1);
  assert.ok(members.every((m) => complete[0].includes(`<@${m.id}>`)));
  assert.equal(db.foundersAnnounced, true);

  // Le 11e ne reçoit rien, et l'annonce ne repart pas
  const before = sent.length;
  const eleventh = make('m11');
  assert.equal(await founders.onMemberGranted(eleventh), null);
  assert.equal(hasFounder(eleventh), false);
  assert.equal(db.founders.length, 10);
  assert.equal(sent.length, before);

  // Un Fondateur parti puis revenu (sans rôle) retrouve le sien, sans nouvelle place ni annonce
  const back = make('m3');
  assert.equal(await founders.onMemberGranted(back), 'returning');
  assert.equal(hasFounder(back), true);
  assert.equal(db.founders.length, 10);
  assert.equal(sent.length, before);

  // Même si la liste se vidait d'une place, l'indicateur empêche une 2e annonce
  db.founders.pop();
  await founders.onMemberGranted(make('m12'));
  assert.equal(sent.filter((t) => t.startsWith('⚔️')).length, 1);
});
