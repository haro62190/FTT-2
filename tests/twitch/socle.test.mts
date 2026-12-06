import '../setup.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import store from '../../src/store.js';
import { bus } from '../../src/bus.mts';
import * as tdb from '../../src/twitch/db.mts';
import { migrate } from '../../scripts/migrate-twitch.mts';

test('bus : un abonné qui plante ne bloque pas les autres, désabonnement', () => {
  const seen: string[] = [];
  const errors = console.error;
  console.error = () => {};
  const off1 = bus.on('twitch.follow', () => {
    throw new Error('boum');
  });
  const off2 = bus.on('twitch.follow', ({ user }) => seen.push(user.login));
  bus.emit('twitch.follow', { user: { login: 'kage', display: 'Kage' } });
  console.error = errors;
  assert.deepEqual(seen, ['kage']);
  off1();
  off2();
  assert.equal(bus.listenerCount('twitch.follow'), 0);
});

test('base Twitch : viewers, pseudos nettoyés, liens uniques, codes à usage unique, citations', () => {
  assert.equal(tdb.cleanLogin(' @Haro_62190 '), 'haro_62190');
  assert.equal(tdb.cleanLogin('a b;DROP TABLE'), 'abdroptable');
  const v = tdb.viewer('Kage', 'Kage');
  assert.equal(v.ryo, 0);
  tdb.updateViewer('kage', { ryo: 42, follower: 1 });
  assert.equal(tdb.viewer('KAGE').ryo, 42);
  tdb.saveLink('111', 'Kage');
  assert.equal(tdb.linkByLogin('kage')?.discord_id, '111');
  assert.throws(() => tdb.saveLink('222', 'kage'), /UNIQUE/, 'un compte Twitch = un seul compte Discord');
  tdb.saveCode('AB12CD', '333', 'ronin', Date.now() + 60_000);
  assert.equal(tdb.takeCode('ab12cd')?.discord_id, '333');
  assert.equal(tdb.takeCode('AB12CD'), null, 'usage unique');
  const id = tdb.addQuote('GG les ronins', 'mod');
  assert.ok(id > 0);
  assert.equal(tdb.quoteAt(tdb.quoteCount())?.text, 'GG les ronins');
  assert.equal(tdb.deleteLink('111')?.twitch_login, 'kage');
  assert.equal(tdb.linkByDiscord('111'), null);
});

test('migration de l\'ancien bot : ryo, omikuji, citations, jetons (600), pas de double import', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'old-bot-'));
  const dataFile = path.join(dir, 'data.json');
  const tokenFile = path.join(dir, 'tokens.json');
  fs.writeFileSync(dataFile, JSON.stringify({ users: { alice: { ryo: 120, last: 1 }, bob: { ryo: 7, last: 2 } }, quotes: ['Le katana ne ment pas', ''], omikuji: { alice: '2026-12-01' } }));
  fs.writeFileSync(tokenFile, JSON.stringify({ accessToken: 'a', refreshToken: 'r', from: 'x' }));
  const before = fs.readFileSync(dataFile, 'utf8');
  const r = migrate(dataFile, tokenFile);
  assert.deepEqual(r, { users: 2, ryo: 127, quotes: 1, tokens: true });
  assert.equal(tdb.viewer('alice').ryo, 120);
  assert.equal(tdb.viewer('alice').omikuji_day, '2026-12-01');
  const tok = path.join(store.DIR, 'twitch-tokens.json');
  assert.equal(fs.statSync(tok).mode & 0o777, 0o600);
  assert.throws(() => migrate(dataFile, tokenFile), /déjà été importé/);
  assert.equal(tdb.viewer('alice').ryo, 120, 'pas de ryo en double');
  assert.equal(fs.readFileSync(dataFile, 'utf8'), before, 'fichier d\'origine intact');
});
