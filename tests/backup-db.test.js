require('./setup');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { backupDb } = require('../scripts/backup-db');

test('sauvegarde de la base : copie lisible, vérifiée, privée, anciennes supprimées', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kensei-bk-'));
  const dbFile = path.join(tmp, 'ronin.db');
  const db = new DatabaseSync(dbFile);
  db.exec("CREATE TABLE t (v TEXT); INSERT INTO t VALUES ('ryo')");
  db.close();
  const dir = path.join(tmp, 'copies');
  for (let k = 0; k < 4; k++) backupDb({ dbFile, dir, keep: 2, now: new Date(Date.UTC(2026, 0, 1 + k)) });
  const files = fs.readdirSync(dir).sort();
  assert.deepEqual(files, ['ronin-20260103-000000.db', 'ronin-20260104-000000.db']);
  const copy = new DatabaseSync(path.join(dir, files[1]), { readOnly: true });
  assert.equal(copy.prepare('SELECT v FROM t').get().v, 'ryo');
  copy.close();
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, files[1])).mode & 0o777, 0o600);
});
