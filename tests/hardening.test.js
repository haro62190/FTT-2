require('./setup');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { EventEmitter } = require('node:events');
const { Collection, PermissionsBitField, PermissionFlagsBits: P } = require('discord.js');
const { safeAutomaticRole } = require('../src/role-safety');

const guild = { id: 'g', roles: { everyone: { id: 'g' }, cache: new Collection() }, channels: { cache: new Collection() } };
const role = (id, bits = 0n, extra = {}) => ({ id, name: id, guild, editable: true, managed: false, permissions: new PermissionsBitField(bits), ...extra });

test('rôles automatiques : défaut fermé et privilèges Discord ou staff refusés', () => {
  assert.equal(safeAutomaticRole(role('safe')), true);
  for (const bit of [P.Administrator, P.ManageRoles, P.ManageWebhooks, P.ViewAuditLog, P.ModerateMembers, P.ManageMessages, P.MentionEveryone]) assert.equal(safeAutomaticRole(role('unsafe', bit)), false);
  assert.equal(safeAutomaticRole(role('staff', 0n, { name: '🔰 Sentinelle' })), false);
  assert.equal(safeAutomaticRole(role('g')), false);
  assert.equal(safeAutomaticRole(role('r', 0n, { managed: true })), false);
  assert.equal(safeAutomaticRole(role('r', 0n, { permissions: undefined })), false);
  guild.channels.cache.set('restricted', { permissionOverwrites: { cache: new Collection([['override', { allow: new PermissionsBitField(P.ManageMessages) }]]) } });
  assert.equal(safeAutomaticRole(role('override')), false);
  guild.channels.cache.clear();
});

test('récompense : un droit ajouté après configuration empêche l’attribution', async () => {
  const settings = require('../src/settings');
  const levels = require('../src/levels');
  const r = role('changed', P.ManageRoles);
  guild.roles.cache.set(r.id, r);
  settings.set('levels.rewards', { 1: r.id });
  const added = [];
  const member = { id: 'u', guild, roles: { cache: new Collection(), add: async (r) => added.push(r.id) } };
  assert.deepEqual(await levels.applyRewards(member, 5), []);
  assert.deepEqual(added, []);
  r.permissions = new PermissionsBitField(0n);
  assert.equal((await levels.applyRewards(member, 5)).length, 1);
  assert.deepEqual(added, [r.id]);
  settings.set('levels.rewards', {});
});

test('média : domaines contrôlés et aucun secret du bot transmis à un sous-processus', () => {
  const { mediaUrl, isYouTube } = require('../src/music');
  const { mediaEnvironment } = require('../src/ytdlp');
  assert.equal(mediaUrl('http://youtu.be/abcd'), 'https://youtu.be/abcd');
  assert.ok(mediaUrl('https://artist.bandcamp.com/track/test'));
  for (const url of ['https://youtube.com.example.invalid/test', 'https://localhost/a', 'http://127.0.0.1/a', 'https://user:pass@youtube.com/test', 'https://youtube.com:8443/test', 'file:///tmp/test']) assert.equal(mediaUrl(url), null);
  assert.equal(isYouTube('https://youtube.com.example.invalid'), false);
  process.env.DISCORD_TOKEN = 'synthetic-only-secret-value';
  try { assert.equal(mediaEnvironment().DISCORD_TOKEN, undefined); }
  finally { delete process.env.DISCORD_TOKEN; }
});

test('journal : les objets et les détails d’audit ne divulguent pas les secrets', () => {
  const { redact } = require('../src/redact');
  const audit = require('../src/audit');
  const logger = require('../src/logger');
  const { db } = require('../src/store');
  const secret = 'synthetic-example-secret';
  process.env.DISCORD_TOKEN = secret;
  const original = Object.fromEntries(['error', 'warn', 'log', 'info', 'debug'].map((k) => [k, console[k]]));
  const consoleOutput = [];
  console.error = (...args) => consoleOutput.push(args.join(' '));
  try {
    logger.install();
    console.error('Erreur réseau: %o', { error: new Error(secret), headers: { authorization: 'Bearer other-example-token' } });
    assert.doesNotMatch(consoleOutput.join('\n'), /synthetic-example-secret|other-example-token/);
    assert.doesNotMatch(logger.tail().join('\n'), /synthetic-example-secret|other-example-token/);
    audit.record({ action: 'test', details: `token ${secret}` });
    assert.doesNotMatch(db.adminLog[0].details, /synthetic-example-secret/);
    assert.doesNotMatch(redact('refresh_token="fake-refresh-example"'), /fake-refresh-example/);
    assert.doesNotMatch(audit.describeOptions({ options: { data: [{ name: 'password', value: 'fake-pass-example' }] } }), /fake-pass-example/);
  } finally { Object.assign(console, original); delete process.env.DISCORD_TOKEN; }
});

const file = path.join(__dirname, '..', 'src', 'dashboard.js');
const internal = new Module(file, module);
internal.filename = file;
internal.paths = Module._nodeModulePaths(path.dirname(file));
internal._compile(fs.readFileSync(file, 'utf8') + '\nmodule.exports.__test = {readBody, validPostHeaders, limited, BASE};', file);
const { readBody, validPostHeaders, limited, BASE } = internal.exports.__test;

test('formulaires : origine, type et taille mémoire sont contrôlés', async () => {
  const header = (origin, contentType = 'application/x-www-form-urlencoded') => ({ headers: { origin, 'content-type': contentType } });
  assert.ok(validPostHeaders(header(new URL(BASE).origin)));
  assert.ok(validPostHeaders(header(undefined)));
  assert.equal(validPostHeaders(header('https://example.invalid')), false);
  assert.equal(validPostHeaders(header(new URL(BASE).origin, 'text/plain')), false);
  const req = new EventEmitter(); req.headers = {};
  const parsed = readBody(req, 30);
  req.emit('data', Buffer.from('csrf=abc&action=save')); req.emit('end');
  assert.equal((await parsed).get('action'), 'save');
  const big = new EventEmitter(); big.headers = {};
  const refused = readBody(big, 4);
  big.emit('data', Buffer.from('ééé')); big.emit('end');
  await assert.rejects(refused, { status: 413 });
  const abort = new EventEmitter(); abort.headers = {};
  const aborted = readBody(abort); abort.emit('aborted');
  await assert.rejects(aborted, { status: 400 });
});

test('anti-abus HTTP : mémoire plafonnée, un client connu reste utilisable', () => {
  assert.equal(limited('known', 'get'), false);
  for (let k = 0; k < 8191; k++) assert.equal(limited(`test-${k}`, 'get'), false);
  assert.equal(limited('overflow', 'get'), true);
  assert.equal(limited('known', 'get'), false);
});

test('images : seul le CDN Discord, pas de redirection et limite de flux avant allocation', async () => {
  const { discordImageUrl, downloadImage } = require('../src/image-download');
  const url = 'https://cdn.discordapp.com/attachments/1/2/test.png';
  assert.equal(discordImageUrl(url), url);
  assert.equal(discordImageUrl('https://cdn.discordapp.com.example.invalid/img'), null);
  assert.equal(discordImageUrl('https://127.0.0.1/img'), null);
  const data = Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]);
  const ok = await downloadImage(url, 20, async (_, options) => {
    assert.equal(options.redirect, 'error');
    return new Response(data, { headers: { 'content-type': 'image/png' } });
  });
  assert.deepEqual(ok, data);
  await assert.rejects(downloadImage(url, 8, async () => new Response(data, { headers: { 'content-type': 'image/png' } })), /volumineuse/);
  await assert.rejects(downloadImage('https://example.invalid/x.png', 100, async () => { throw new Error('ne doit pas être appelée'); }), /Discord/);
});
