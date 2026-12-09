require('./setup');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'outbox-'));
process.env.LAB_OUTBOX = dir;
const ann = require('../src/lab-annonces');
const uid = process.getuid();

const put = (name, data, mode = 0o600) => {
  const f = path.join(dir, name);
  fs.writeFileSync(f, typeof data === 'string' ? data : JSON.stringify(data), { mode });
  fs.chmodSync(f, mode);
  return f;
};

test('demande valide lue, @everyone neutralisé', () => {
  const r = ann.readRequest(put('ann-7.json', { v: 1, id: 7, title: 'Tournoi @everyone', body: 'Samedi @here', ping: true }), { expectedUid: uid });
  assert.equal(r.ok, true);
  assert.equal(r.request.id, 7);
  assert.equal(r.request.ping, true);
  assert.ok(!/@everyone|@here/.test(r.request.title + r.request.body));
});

test('refus : numéro incohérent, champs manquants, JSON cassé', () => {
  assert.equal(ann.readRequest(put('ann-8.json', { v: 1, id: 9, title: 't', body: 'b', ping: false }), { expectedUid: uid }).ok, false);
  assert.equal(ann.readRequest(put('ann-10.json', { v: 1, id: 10, title: 't', ping: false }), { expectedUid: uid }).ok, false);
  assert.equal(ann.readRequest(put('ann-11.json', '{oups'), { expectedUid: uid }).ok, false);
  assert.equal(ann.readRequest(put('ann-12.json', { v: 1, id: 12, title: 't', body: 'x'.repeat(5000), ping: false }), { expectedUid: uid }).ok, false);
});

test('refus : fichier modifiable par d\'autres, autre propriétaire, lien symbolique', () => {
  assert.match(ann.readRequest(put('ann-13.json', { v: 1, id: 13, title: 't', body: 'b', ping: false }, 0o666), { expectedUid: uid }).error, /modifiable/);
  assert.match(ann.readRequest(put('ann-14.json', { v: 1, id: 14, title: 't', body: 'b', ping: false }), { expectedUid: uid + 1 }).error, /appartient/);
  const target = put('cible.json', { v: 1, id: 15, title: 't', body: 'b', ping: false });
  fs.symlinkSync(target, path.join(dir, 'ann-15.json'));
  assert.match(ann.readRequest(path.join(dir, 'ann-15.json'), { expectedUid: uid }).error, /ordinaire/);
});

test('limite de 6 annonces par heure', () => {
  const s = ann.state();
  const now = Date.now();
  s.recent = Array(ann.MAX_PER_HOUR).fill(now - 1000);
  assert.equal(ann.allowed(now), false);
  s.recent = Array(ann.MAX_PER_HOUR).fill(now - 3_700_000);
  assert.equal(ann.allowed(now), true);
});

test('tick : publie une fois, écrit le résultat, supprime la demande, refuse le doublon', async () => {
  for (const f of fs.readdirSync(dir)) fs.rmSync(path.join(dir, f));
  ann.state().recent = [];
  ann.state().published = [];
  const sent = [];
  const channel = { send: async (m) => (sent.push(m), { url: 'https://discord.com/channels/G/C/M' }) };
  const role = { id: 'R', toString: () => '<@&R>' };
  const guild = {
    channels: { cache: { find: () => null, get: () => null } },
    roles: { cache: { find: () => null, get: () => null } },
  };
  const shared = require('../src/shared');
  const orig = { findChannel: shared.findChannel, findRole: shared.findRole };
  shared.findChannel = (g, key) => (key === 'announcements' ? channel : null);
  shared.findRole = (g, key) => (key === 'notif_news' ? role : null);
  try {
    put('ann-20.json', { v: 1, id: 20, title: 'Titre', body: 'Texte', ping: true });
    await ann.tick(guild);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].content, '<@&R>');
    assert.deepEqual(sent[0].allowedMentions, { parse: [], roles: ['R'] });
    assert.equal(fs.existsSync(path.join(dir, 'ann-20.json')), false);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'ann-20.result.json'), 'utf8')).ok, true);

    put('ann-20.json', { v: 1, id: 20, title: 'Titre', body: 'Texte', ping: false });
    await ann.tick(guild);
    assert.equal(sent.length, 1);
    assert.match(JSON.parse(fs.readFileSync(path.join(dir, 'ann-20.result.json'), 'utf8')).error, /déjà/);
  } finally {
    Object.assign(shared, orig);
  }
});

test('écriture du résultat : un .tmp ou un résultat piégés par un lien n\'écrasent pas leur cible', async () => {
  for (const f of fs.readdirSync(dir)) fs.rmSync(path.join(dir, f));
  const victim = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'victime-')), 'precieux.json');
  fs.writeFileSync(victim, 'intact');
  fs.symlinkSync(victim, path.join(dir, 'ann-30.result.json.tmp'));
  fs.symlinkSync(victim, path.join(dir, 'ann-31.result.json'));
  put('ann-30.json', '{oups');
  put('ann-31.json', '{oups');
  await ann.tick({});
  assert.equal(fs.readFileSync(victim, 'utf8'), 'intact');
  for (const n of [30, 31]) {
    const f = path.join(dir, `ann-${n}.result.json`);
    assert.equal(fs.lstatSync(f).isFile(), true);
    assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).ok, false);
  }
});

test('un tube nommé (mkfifo) est refusé sans bloquer Kensei', () => {
  const fifo = path.join(dir, 'ann-40.json');
  fs.rmSync(fifo, { force: true });
  require('child_process').execFileSync('mkfifo', ['-m', '600', fifo]);
  const r = ann.readRequest(fifo, { expectedUid: uid }); // bloquerait indéfiniment sans O_NONBLOCK
  assert.equal(r.ok, false);
  assert.match(r.error, /ordinaire/);
  fs.rmSync(fifo, { force: true });
});
