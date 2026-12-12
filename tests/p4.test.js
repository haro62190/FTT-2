require('./setup');
const test = require('node:test');
const assert = require('node:assert/strict');
const { Collection } = require('discord.js');
const { db } = require('../src/store');

test('notifications : MP refusés, heures calmes (attente ou abandon), maximum par jour', async () => {
  const nf = require('../src/notify');
  const sent = [];
  const client = { users: { send: async (id, p) => sent.push([id, p]) } };
  db.notifyQueue = [];
  // Par défaut : envoyé
  assert.equal(await nf.dm(client, 'a', 'Salut', 'suggestion'), 'sent');
  // MP coupés pour un type
  nf.setPrefs('b', { off: ['lfg'] });
  assert.equal(await nf.dm(client, 'b', 'x', 'lfg'), 'skipped');
  assert.equal(await nf.dm(client, 'b', 'x', 'suggestion'), 'sent');
  // Maximum par jour
  nf.setPrefs('c', { cap: 3 });
  for (let k = 0; k < 3; k++) await nf.dm(client, 'c', `m${k}`, 'suggestion');
  assert.equal(await nf.dm(client, 'c', 'de trop', 'suggestion'), 'skipped');
  // Heures calmes : à 3 h du matin (Paris), un rappel est abandonné, une suggestion attend
  nf.setPrefs('d', { quiet: '22-8' });
  const night = new Date('2026-11-26T02:00:00Z').getTime(); // 3 h à Paris
  assert.equal(nf.inQuiet(nf.prefs('d'), night), true);
  assert.equal(nf.decide('d', 'reminder', night), 'skip');
  assert.equal(nf.decide('d', 'suggestion', night), 'queue');
  const noon = new Date('2026-11-26T11:00:00Z').getTime();
  assert.equal(nf.decide('d', 'suggestion', noon), 'send');
  // MP désactivés complètement
  nf.setPrefs('e', { dm: false });
  assert.equal(nf.decide('e', 'report'), 'skip');
});

test('notifications : les MP mis en attente partent après les heures calmes', async () => {
  const nf = require('../src/notify');
  const sent = [];
  const client = { users: { send: async (id, p) => sent.push(id) } };
  db.notifyQueue = [{ userId: 'q1', payload: { content: 'plus tard' }, kind: 'suggestion', at: Date.now() }, { userId: 'q2', payload: { content: 'trop vieux' }, kind: 'suggestion', at: Date.now() - 2 * 86_400_000 }];
  nf.setPrefs('q1', { quiet: 'none' });
  await nf.flush(client);
  assert.deepEqual(sent, ['q1']);
  assert.equal(db.notifyQueue.length, 0);
});

test('salons inactifs : archivage réversible (place et permissions rendues), garder, relancer', async () => {
  const ins = require('../src/insights');
  const overwrites = new Collection([['everyone', { id: 'G', type: 0, allow: { bitfield: 1024n }, deny: { bitfield: 0n } }]]);
  const calls = [];
  const ch = {
    id: 'c1',
    name: 'vieux-salon',
    parentId: 'cat-dojo',
    rawPosition: 3,
    isTextBased: () => true,
    isVoiceBased: () => false,
    permissionOverwrites: { cache: overwrites, edit: async (who, perms) => calls.push(['edit', perms]), set: async (list) => calls.push(['set', list]) },
    setParent: async (id) => calls.push(['parent', id]),
    send: async (m) => calls.push(['send', m.content]),
  };
  const channels = new Collection([['c1', ch]]);
  const guild = { roles: { everyone: { id: 'G' } }, channels: { cache: channels, create: async (o) => ({ id: 'arch', name: o.name }) } };
  db.archivedChannels = {};
  await ins.channelAction(guild, 'c1', 'archive', 'Haro');
  assert.ok(db.archivedChannels.c1);
  assert.deepEqual(calls[0], ['parent', 'arch']);
  assert.equal(calls[1][1].SendMessages, false);
  await assert.rejects(ins.channelAction(guild, 'c1', 'archive', 'Haro'), /déjà archivé/);
  await ins.channelAction(guild, 'c1', 'restore', 'Haro');
  assert.deepEqual(calls[2], ['parent', 'cat-dojo']);
  assert.equal(calls[3][0], 'set');
  assert.equal(calls[3][1][0].allow, 1024n);
  assert.equal(db.archivedChannels.c1, undefined);
  await ins.channelAction(guild, 'c1', 'keep', 'Haro');
  assert.ok(db.channelKeep.c1 > Date.now());
  await ins.channelAction(guild, 'c1', 'nudge', 'Haro');
  assert.equal(calls.at(-1)[0], 'send');
  assert.equal(ins.actionMenu([{ id: 'c1', name: 'vieux-salon', voice: false }])[0].components[0].options.length, 3);
});

test('idées de contenu : clips les plus vus d\'abord, moments du chat sans doublon, liens horodatés', () => {
  const { ideas } = require('../src/contentideas');
  const startedAt = Date.now() - 3600_000;
  const list = ideas({
    startedAt,
    vodUrl: 'https://www.twitch.tv/videos/1',
    clips: [
      { title: 'Petit clip', url: 'https://clips.twitch.tv/a', creator: 'x', views: 3, createdAt: startedAt + 600_000 },
      { title: 'Gros clip', url: 'https://clips.twitch.tv/b', creator: 'y', views: 40, createdAt: startedAt + 1200_000 },
    ],
    highlights: [
      { offset: 610, rate: 50, words: ['GG'] }, // même moment que « Petit clip » : ignoré
      { offset: 2400, rate: 30, words: ['incroyable'] },
    ],
  });
  assert.deepEqual(list.map((x) => x.title), ['Gros clip', 'Petit clip', '« incroyable »']);
  assert.match(list[2].url, /videos\/1\?t=/);
});

test('erreurs : « Effacer » masque les anciennes, garde le fichier, affiche les nouvelles', () => {
  const fs = require('fs');
  const logger = require('../src/logger');
  logger.install();
  const realError = console.error;
  console.error = () => {}; // pas de bruit dans la sortie des tests (le journal est quand même écrit)
  logger.install();
  console.error('Ancienne erreur', new Error('avec une pile\nsur plusieurs lignes'));
  assert.ok(logger.tail(50).some((l) => l.includes('Ancienne erreur')));
  logger.clear();
  assert.equal(logger.tail(50).length, 0, 'toute l\'erreur est masquée, pile d\'appels comprise');
  const file = require('path').join(require('../src/store').DIR, 'logs', 'erreurs.log');
  assert.ok(fs.readFileSync(file, 'utf8').includes('Ancienne erreur'), 'toujours dans le fichier');
  // Une erreur qui arrive après l'effacement s'affiche
  const later = Date.now() + 5;
  while (Date.now() < later);
  console.error('Nouvelle erreur');
  assert.ok(logger.tail(50).some((l) => l.includes('Nouvelle erreur')));
  console.error = realError;
});

test('yt-dlp : trouvé dans les dossiers d\'installation même si le PATH de pm2 est incomplet', () => {
  if (process.platform === 'win32') return;
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bin-'));
  const bin = path.join(dir, 'outil-test');
  fs.writeFileSync(bin, '#!/bin/sh\necho ok\n', { mode: 0o755 });
  const { findBinary } = require('../src/ytdlp');
  const before = process.env.PATH;
  process.env.PATH = `${before}:${dir}`;
  assert.equal(findBinary('outil-test'), bin);
  assert.equal(findBinary('outil-test', '/chemin/force'), '/chemin/force', 'YTDLP_PATH reste prioritaire');
  assert.equal(findBinary('introuvable-xyz'), 'introuvable-xyz');
  process.env.PATH = before;
  assert.ok(process.env.PATH.split(':').includes('/usr/local/bin'), '/usr/local/bin toujours dans le PATH du bot');
});

test('musique : blocage YouTube reconnu, titre nettoyé, bascule SoundCloud tentée avec un message clair', async () => {
  const music = require('../src/music');
  assert.ok(music.isBotBlock("ERROR: [youtube] 5EpyN: Sign in to confirm you're not a bot. Use --cookies-from-browser"));
  assert.ok(!music.isBotBlock('ERROR: Video unavailable'));
  // nouvelles formes du blocage (VPS refusé par YouTube)
  assert.ok(music.isBotBlock('ERROR: query "lofi" page 1: Unable to download API page: HTTP Error 403: Forbidden'));
  assert.ok(music.isBotBlock('ERROR: [youtube] dQw4w9WgXcQ: Requested format is not available. Use --list-formats'));
  assert.ok(music.isYouTube('https://www.youtube.com/watch?v=x') && music.isYouTube('https://youtu.be/x'));
  assert.ok(!music.isYouTube('https://soundcloud.com/a/b'));
  assert.equal(music.cleanTitle('The Weeknd, Playboi Carti - Timeless (Official Video) [4K]'), 'The Weeknd, Playboi Carti - Timeless');
  // File factice, recherche SoundCloud simulée : le test ne dépend pas de la machine (yt-dlp installé ou non)
  const q = Object.create(music.GuildQueue.prototype);
  const said = [];
  Object.assign(q, { tracks: [], current: null, destroyed: false, send: (m) => said.push(m), next: () => said.push('next'), resolve: async () => [] });
  const track = { title: 'Timeless (Official Video)', url: 'https://www.youtube.com/watch?v=5EpyN', requestedBy: 'u1' };
  q.current = track;
  await q.onFail(track, "ERROR: [youtube] 5EpyN: Sign in to confirm you're not a bot");
  assert.match(said[0], /SoundCloud/);
  assert.match(said.at(-1), /Introuvable sur SoundCloud/);
  assert.ok(!said.join(' ').includes('github.com'), 'pas de lien vers la FAQ yt-dlp');
  // Trouvé sur SoundCloud : mis en tête de file et joué tout de suite, sans rejouer le morceau raté
  said.length = 0;
  let searched = null;
  q.resolve = async (title, source) => ((searched = [title, source]), [{ title: 'Timeless', url: 'https://soundcloud.com/x/timeless' }]);
  q.current = track;
  await q.onFail(track, "ERROR: [youtube] 5EpyN: Sign in to confirm you're not a bot");
  assert.deepEqual(searched, ['Timeless', 'soundcloud']);
  assert.equal(q.tracks[0].url, 'https://soundcloud.com/x/timeless');
  assert.equal(q.tracks[0].fallback, true);
  assert.equal(said.at(-1), 'next');
  // Le morceau de secours échoue aussi : pas de boucle infinie
  said.length = 0;
  q.tracks = [];
  await q.onFail({ ...track, fallback: true }, 'ERROR: Sign in to confirm you are not a bot');
  assert.equal(said.length, 0);
  // Autre erreur : message normal
  said.length = 0;
  await q.onFail({ title: 'X', url: 'https://soundcloud.com/a/b' }, 'ERROR: 404');
  assert.match(said[0], /Impossible de lire \*\*X\*\*/);
});

test('musique : égalisation, volume et limiteur anti-saturation dans les filtres audio', () => {
  const music = require('../src/music');
  const settings = require('../src/settings');
  assert.equal(music.audioFilters(100, true), 'loudnorm=I=-16:TP=-2:LRA=11,alimiter=limit=0.89:level=disabled');
  assert.equal(music.audioFilters(150, false), 'volume=1.50,alimiter=limit=0.89:level=disabled');
  settings.set('music.volume', 999);
  assert.equal(music.volumePct(), 150, 'volume plafonné');
  settings.set('music.volume', 3);
  assert.equal(music.volumePct(), 10, 'volume plancher');
  settings.set('music.volume', 100);
  assert.ok(music.commands.some((c) => c.data.name === 'volume'));
});

test('vocal temporaire : créé aussi depuis un « ➕ Créer ton vocal » en double', async () => {
  const { ChannelType, PermissionsBitField } = require('discord.js');
  const tv = require('../src/tempvoice');
  const { db } = require('../src/store');
  db.tempVoice = {};
  const created = [];
  const mk = (id, name, type = ChannelType.GuildVoice) => ({ id, name, type, parentId: 'cat', members: new Collection() });
  const triggerA = mk('t1', '➕ Créer ton vocal');
  const triggerB = mk('t2', '➕ Créer ton vocal'); // doublon
  const channels = new Collection([['t1', triggerA], ['t2', triggerB]]);
  const guild = {
    id: 'G',
    client: { user: { id: 'bot' } },
    roles: { everyone: { id: 'G' }, cache: new Collection() },
    channels: { cache: channels, create: async (o) => (created.push(o), { ...mk('new', o.name), send: async () => ({ id: 'p' }) }) },
    members: { me: { permissions: new PermissionsBitField(PermissionsBitField.All) } },
  };
  const member = { id: 'u1', displayName: 'Haro', user: { bot: false, tag: 'haro' }, guild, voice: { setChannel: async () => {} } };
  await tv.onVoiceStateUpdate({ channelId: null }, { guild, channelId: 't2', channel: triggerB, member });
  assert.equal(created.length, 1, 'salon créé depuis le doublon');
  assert.match(created[0].name, /Haro/);
  await tv.onVoiceStateUpdate({ channelId: null }, { guild, channelId: 'x', channel: mk('x', '🌃 Shibuya'), member });
  assert.equal(created.length, 1, 'un autre vocal ne crée rien');
});

test('vocal temporaire : n\'accorde que les permissions que le bot possède (sinon « Missing Permissions »)', () => {
  const { PermissionsBitField, PermissionFlagsBits: P } = require('discord.js');
  const tv = require('../src/tempvoice');
  const mine = new PermissionsBitField([P.ViewChannel, P.Connect, P.Speak, P.ManageChannels, P.ManageRoles, P.MoveMembers]);
  const guild = { members: { me: { permissions: mine } } };
  const out = tv.grantableOnly(guild, [
    { id: 'everyone', deny: [P.ViewChannel, P.Connect] },
    { id: 'bot', allow: [P.ViewChannel, P.Connect, P.ManageRoles, P.PrioritySpeaker] },
  ]);
  assert.deepEqual(out[0].deny, [P.ViewChannel, P.Connect]);
  assert.deepEqual(out[1].allow, [P.ViewChannel, P.Connect], '« Gérer les permissions » et ce que le bot n\'a pas sont retirés');
  // Avec Administrateur : rien n'est retiré
  const admin = { members: { me: { permissions: new PermissionsBitField(P.Administrator) } } };
  assert.equal(tv.grantableOnly(admin, [{ id: 'bot', allow: [P.ManageRoles] }])[0].allow.length, 1);
});

test('vocal temporaire : permissions manquantes nommées clairement', () => {
  const { PermissionsBitField, PermissionFlagsBits: P } = require('discord.js');
  const tv = require('../src/tempvoice');
  const me = {};
  const guild = { members: { me } };
  const parent = { name: '🎧 VOCAUX', permissionsFor: () => new PermissionsBitField([P.ViewChannel, P.Connect]) };
  assert.deepEqual(tv.missingIn(guild, parent), ['Gérer les salons', 'Déplacer des membres']);
  const ok = { permissionsFor: () => new PermissionsBitField([P.ViewChannel, P.Connect, P.ManageChannels, P.MoveMembers]) };
  assert.deepEqual(tv.missingIn(guild, ok), []);
});

test('salons par jeu : créés une seule fois, cachés aux non-joueurs, rôles synchronisés', async () => {
  const { ChannelType, PermissionsBitField, PermissionFlagsBits: P } = require('discord.js');
  const gc = require('../src/gamechannels');
  const settings = require('../src/settings');
  const { db } = require('../src/store');
  settings.set('onboarding.games', ['Fortnite', 'Call of Duty / Warzone']);
  db.gameChannels = {};
  const roles = new Collection();
  const channels = new Collection();
  let n = 0;
  const me = { permissions: new PermissionsBitField([P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.ManageChannels, P.ManageRoles]) };
  const guild = {
    client: { user: { id: 'bot' } },
    members: { me },
    roles: {
      everyone: { id: 'G' },
      cache: roles,
      create: async (o) => {
        const r = { id: `r${++n}`, name: o.name, editable: true, members: new Collection() };
        roles.set(r.id, r);
        return r;
      },
    },
    channels: {
      cache: channels,
      create: async (o) => {
        const c = { id: `c${++n}`, name: o.name, type: o.type, parentId: o.parent, overwrites: o.permissionOverwrites };
        channels.set(c.id, c);
        return c;
      },
    },
  };
  const r1 = await gc.ensure(guild);
  assert.equal(r1.errors.length, 0);
  const texts = [...channels.values()].filter((c) => c.type === ChannelType.GuildText);
  assert.deepEqual(texts.map((c) => c.name).sort(), ['🕹️┃call-of-duty-warzone', '🕹️┃fortnite']);
  assert.ok([...channels.values()].some((c) => c.type === ChannelType.GuildCategory && c.name === gc.CATEGORY));
  const ow = texts[0].overwrites;
  assert.deepEqual(ow[0].deny, [P.ViewChannel], 'caché à @everyone');
  assert.ok(!ow[1].allow.includes(P.ManageMessages), 'pas de permission que le bot n\'a pas');
  const r2 = await gc.ensure(guild);
  assert.equal(r2.created.length, 0, 'deuxième passage : rien en double');
  // Rôles d'un membre
  const given = new Set();
  const member = { guild, roles: { cache: { has: (id) => given.has(id) }, add: async (r) => given.add(r.id), remove: async (r) => given.delete(r.id) } };
  let s = await gc.syncMember(member, ['Fortnite']);
  assert.deepEqual(s.added, ['Fortnite']);
  s = await gc.syncMember(member, ['Call of Duty / Warzone']);
  assert.deepEqual(s.added, ['Call of Duty / Warzone']);
  assert.deepEqual(s.removed, ['Fortnite']);
  settings.set('onboarding.games', null);
});

test('organisation : 48 salons (45 + atelier + activité Twitch), aucun en double, JEUX placée après GAMING et ARCHIVES en bas', async () => {
  const { ChannelType } = require('discord.js');
  const config = require('../config/server');
  const keys = config.categories.flatMap((c) => c.channels.map((x) => x.key));
  assert.equal(keys.length, 48);
  assert.equal(new Set(keys).size, 48, 'chaque salon dans une seule catégorie');
  assert.ok(config.categories.find((c) => c.name.includes('LIVE & CLIPS')).formerNames.includes('📡 配信 ・ STREAM'), 'ancienne catégorie renommée, pas recréée');
  // Ordre des catégories
  const { orderCategories } = require('../src/builder');
  const cats = [...config.categories.map((c) => c.name), '🕹️ 遊戯 ・ JEUX', '🗄️ ARCHIVES'].reverse();
  const channels = new Collection(cats.map((name, k) => [`k${k}`, { id: `k${k}`, name, type: ChannelType.GuildCategory }]));
  let positions = null;
  await orderCategories({ channels: { cache: channels, setPositions: async (p) => (positions = p) } });
  const names = positions.map((p) => channels.get(p.channel).name);
  assert.equal(names[names.indexOf('🎮 遊 ・ GAMING') + 1], '🕹️ 遊戯 ・ JEUX');
  assert.equal(names.at(-1), '🗄️ ARCHIVES');
  assert.equal(names[0], '📊 統計 ・ STATS');
});

test('guides : les Ronins ne voient pas les commandes du staff, le staff commence par la modération', () => {
  const guide = require('../src/guide');
  const member = guide.sections('member').flatMap(([, l]) => l.map((x) => x.text));
  const staff = guide.sections('staff');
  const staffLines = staff.flatMap(([, l]) => l.map((x) => x.text));
  for (const t of ['/ban', '/kick', '/warn', '/stats rafraichir', '/stats tiktok', '/setup', '/guardian']) {
    assert.ok(!member.some((m) => m.startsWith(t)), `${t} absent du guide des Ronins`);
    assert.ok(staffLines.some((m) => m.startsWith(t)), `${t} présent dans le guide du staff`);
  }
  assert.ok(member.some((m) => m.startsWith('/stats voir')), '/stats voir reste pour tous');
  assert.ok(!member.some((m) => m.includes('[staff:]')), 'option staff masquée aux membres');
  assert.equal(staff[0][0], '🛡️ Modération');
  assert.ok(!guide.markdown('member').includes('/ban'));
  assert.ok(guide.markdown('staff').includes('/ban'));
});
