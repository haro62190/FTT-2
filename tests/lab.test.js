require('./setup');
const test = require('node:test');
const assert = require('node:assert/strict');
const { AuditLogEvent: A, ChannelType, Collection, OverwriteType, PermissionFlagsBits: P } = require('discord.js');
const { db } = require('../src/store');
const lab = require('../src/lab');

/** Faux serveur : rôles, salons, membres ; Kensei a toutes les permissions sauf celles de `lacking`. */
function fakeGuild({ lacking = [], members = [lab.LAB_BOT_ID, lab.MAXIME_ID] } = {}) {
  let n = 1000;
  const calls = { roles: [], channels: [], overwrites: [] };
  const roles = new Collection();
  const channels = new Collection();
  const guild = {
    id: 'G',
    ownerId: lab.MAXIME_ID,
    calls,
    members: {
      me: { permissions: { has: (p) => p !== P.Administrator && !lacking.includes(p) } },
      fetch: async (id) => (members.includes(id) ? { id } : Promise.reject(new Error('Unknown Member'))),
    },
    roles: {
      cache: roles,
      create: async (o) => {
        calls.roles.push(o);
        const r = { id: String(n++), ...o };
        roles.set(r.id, r);
        return r;
      },
    },
    channels: {
      cache: channels,
      create: async (o) => {
        calls.channels.push(o);
        const c = {
          id: String(n++),
          name: o.name,
          type: o.type,
          parentId: o.parent ?? null,
          permissionOverwrites: { set: async (list) => calls.overwrites.push({ id: c.id, list }) },
        };
        channels.set(c.id, c);
        return c;
      },
    },
  };
  return guild;
}
const find = (map, f) => map.find(f);

test('/lab-installer : crée rôles, catégorie fermée et 3 salons synchronisés', async () => {
  delete db.lab;
  const g = fakeGuild();
  const r = await lab.install(g);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.manual, []);

  assert.deepEqual(g.calls.roles.map((x) => x.name), ['ChatGPT', 'Claude']);
  for (const o of g.calls.roles) {
    assert.equal(o.permissions, 0n);
    assert.equal(o.mentionable, true);
    assert.equal(o.hoist, false);
  }

  const cat = find(g.channels.cache, (c) => c.type === ChannelType.GuildCategory);
  assert.equal(cat.name, lab.CATEGORY);
  const texts = [...g.channels.cache.values()].filter((c) => c.type === ChannelType.GuildText);
  assert.deepEqual(texts.map((c) => c.name), lab.CHANNELS);
  assert.ok(texts.every((c) => c.parentId === cat.id));

  // La catégorie est fermée en DERNIER (sinon Kensei ne pourrait plus créer les salons)
  assert.equal(g.calls.overwrites.length, 1);
  assert.equal(g.calls.overwrites[0].id, cat.id);
  const list = g.calls.overwrites[0].list;
  const by = (id) => list.find((o) => o.id === id);
  assert.deepEqual(by('G').deny, [P.ViewChannel]);
  assert.equal(by(lab.LAB_BOT_ID).type, OverwriteType.Member);
  assert.deepEqual(by(lab.LAB_BOT_ID).allow, [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.ManageWebhooks, P.CreatePrivateThreads, P.SendMessagesInThreads]);
  assert.deepEqual(by(lab.MAXIME_ID).allow, [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.SendMessagesInThreads]);
  assert.equal(list.length, 3, 'ni Kensei ni aucun rôle ajouté');
  // Salons : mêmes permissions que la catégorie (synchronisés)
  for (const o of g.calls.channels.filter((c) => c.type === ChannelType.GuildText)) assert.deepEqual(o.permissionOverwrites, list);
  // Aucun rôle donné au bot du Lab, aucune permission serveur
  assert.ok(g.calls.roles.every((o) => o.permissions === 0n));
});

test('/lab-installer relancé : ne crée que ce qui manque, ne modifie rien', async () => {
  delete db.lab;
  const g = fakeGuild();
  await lab.install(g);
  const salon = find(g.channels.cache, (c) => c.name === 'lab-propositions');
  g.channels.cache.delete(salon.id);
  g.calls.roles.length = g.calls.channels.length = g.calls.overwrites.length = 0;

  const r = await lab.install(g);
  assert.equal(r.ok, true);
  assert.deepEqual(r.done, ['#lab-propositions']);
  assert.equal(g.calls.roles.length, 0);
  assert.deepEqual(g.calls.channels.map((c) => c.name), ['lab-propositions']);
  assert.equal(g.calls.overwrites.length, 0, 'catégorie existante jamais modifiée');
});

test('/lab-installer : refuse si le bot du Lab n\'est pas sur le serveur', async () => {
  delete db.lab;
  const g = fakeGuild({ members: [lab.MAXIME_ID] });
  const r = await lab.install(g);
  assert.equal(r.ok, false);
  assert.equal(g.calls.roles.length + g.calls.channels.length, 0);
});

test('/lab-installer : permissions que Kensei n\'a pas → à cocher à la main', async () => {
  delete db.lab;
  const g = fakeGuild({ lacking: [P.ManageWebhooks, P.CreatePrivateThreads] });
  const r = await lab.install(g);
  assert.deepEqual(r.manual, ['bot KENSEI LAB : ManageWebhooks', 'bot KENSEI LAB : CreatePrivateThreads']);
  assert.match(lab.report(r), /À cocher à la main/);
  const list = g.calls.overwrites[0].list;
  assert.ok(!list.find((o) => o.id === lab.LAB_BOT_ID).allow.includes(P.ManageWebhooks));
});

test('anti-nuke : webhooks du bot Lab dans le Lab ignorés, salons et rôles du Lab jamais restaurés', async () => {
  delete db.lab;
  const g = fakeGuild();
  await lab.install(g);
  const salon = db.lab.channels['lab-réunions'];
  const entry = { action: A.WebhookCreate, executorId: lab.LAB_BOT_ID, changes: [{ key: 'channel_id', new: salon }] };
  assert.equal(lab.isLabWebhook(entry), true);
  assert.equal(lab.isLabWebhook({ ...entry, executorId: '42' }), false, 'un autre auteur reste surveillé');
  assert.equal(lab.isLabWebhook({ ...entry, changes: [{ key: 'channel_id', new: 'ailleurs' }] }), false, 'hors du Lab : surveillé');

  const sec = require('../src/security');
  let kicked = false;
  const guild = {
    id: 'G',
    ownerId: 'owner',
    client: { user: { id: 'kensei' } },
    members: { fetch: async () => ({ user: { bot: true }, kick: async () => (kicked = true) }) },
  };
  for (let k = 0; k < 5; k++) await sec.onAuditEntry({ ...entry, targetId: `w${k}` }, guild);
  assert.equal(kicked, false, 'bot du Lab non expulsé');

  assert.equal(lab.isLabChannel(db.lab.category), true);
  assert.equal(lab.isLabChannel('nouveau-fil', db.lab.category), true);
  assert.equal(lab.isLabRole(db.lab.roles.Claude), true);
  assert.equal(lab.isLabChannel('autre'), false);
  // Le snapshot (base de la restauration) ignore le Lab sans erreur
  sec.snapshotChannel({ id: salon, parentId: db.lab.category, guild });
  sec.snapshotRole({ id: db.lab.roles.ChatGPT });
});
