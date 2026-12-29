import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { promisify } from 'node:util';
import { migrateReaderAccounts } from '../server/payload/reader-migration.ts';
import { prepareSchools } from '../server/school-service.ts';
import { migrateVipBooks } from '../server/payload/vip-book-migration.ts';

test('VIP trial migration adds numeric fields to current and version tables without changing legacy books', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'chapter-trial-migration-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'content.db');
  const initial = new DatabaseSync(path);
  try {
    initial.exec(`CREATE TABLE library_entries (id TEXT PRIMARY KEY, kind TEXT, vip_only INTEGER DEFAULT 0);
      CREATE TABLE _library_entries_v (id TEXT PRIMARY KEY, version_kind TEXT, version_vip_only INTEGER DEFAULT 0);
      INSERT INTO library_entries VALUES ('vip-book', 'resource-center', 1);
      INSERT INTO _library_entries_v VALUES ('vip-book-version', 'resource-center', 1);`);
  } finally { initial.close(); }

  const result = await migrateVipBooks(directory);
  assert.equal(result.changed, true);
  const backup = new DatabaseSync(result.backup, { readOnly: true });
  try {
    assert.equal(backup.prepare("SELECT vip_only FROM library_entries WHERE id='vip-book'").get().vip_only, 1);
    assert(!backup.prepare('PRAGMA table_info(library_entries)').all().some(({ name }) => name === 'trial_chapter_count'));
  } finally { backup.close(); }

  const migrated = new DatabaseSync(path);
  try {
    assert.equal(migrated.prepare('SELECT trial_chapter_count FROM library_entries').get().trial_chapter_count, 0);
    assert.equal(migrated.prepare('SELECT version_trial_chapter_count FROM _library_entries_v').get().version_trial_chapter_count, 0);
    migrated.exec('UPDATE library_entries SET trial_chapter_count = 2');
  } finally { migrated.close(); }
  assert.deepEqual(await migrateVipBooks(directory), { changed: false });
  const repeated = new DatabaseSync(path, { readOnly: true });
  try {
    assert.equal(repeated.prepare('SELECT trial_chapter_count FROM library_entries').get().trial_chapter_count, 2);
  } finally { repeated.close(); }
});

test('production startup requires VIP trial columns in both current and version tables', { timeout: 30000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'chapter-trial-readiness-'));
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }));
  const configPath = join(directory, 'local-config.json');
  const databasePath = join(directory, 'content.db');
  const siteOrigin = 'https://book-trial.example.test';
  const settings = { directory, siteOrigin, sourceURL: siteOrigin, secret: randomBytes(48).toString('hex'), authorId: randomUUID(), push: false };
  await writeFile(configPath, JSON.stringify(settings));
  // Use separate processes so Payload releases the SQLite files on Windows.
  const exec = promisify(execFile);
  const runScript = (script, environment) => exec(process.execPath, ['--input-type=module', '-e', script, configPath], {
    env: { ...process.env, NODE_ENV: environment, SITE_ORIGIN: siteOrigin }, windowsHide: true, timeout: 10000,
  });
  await runScript(`import { readFile } from "node:fs/promises";
    import { getPayload } from "payload";
    import { makePayloadConfig } from "./server/payload/config.ts";
    const settings = JSON.parse(await readFile(process.argv[1], "utf8"));
    const seeded = await getPayload({ config: makePayloadConfig({ ...settings, push: true }) });
    try { await seeded.create({ collection: "site_profile", data: { name: "VIP Chapter Trial" } }); }
    finally {
      await seeded.destroy();
      seeded.db.client.close();
    }`, 'test');
  await writeFile(join(directory, 'migration-complete.json'), JSON.stringify({ provider: 'payload' }));
  await migrateReaderAccounts(directory);
  prepareSchools(directory);

  const checkRuntime = `import assert from "node:assert/strict";
    import { createPayloadRuntime } from "./server/payload/runtime.ts";
    const runtime = await createPayloadRuntime(process.argv[1]);
    try {
      await runtime.healthCheck();
      assert.equal((await runtime.payload.find({ collection: "library_entries", limit: 1, select: { trial_chapter_count: true } })).totalDocs, 0);
    } finally { await runtime.close(); }`;
  const start = () => runScript(checkRuntime, 'production');

  for (const [table, column] of [
    ['library_entries', 'trial_chapter_count'],
    ['_library_entries_v', 'version_trial_chapter_count'],
  ]) {
    const old = new DatabaseSync(databasePath);
    try {
      old.exec('ALTER TABLE "' + table + '" DROP COLUMN "' + column + '"; PRAGMA wal_checkpoint(TRUNCATE)');
    } finally { old.close(); }
    const before = await readFile(databasePath);
    await assert.rejects(start(), error =>
      error.code === 1 && error.stderr.includes('migrate-vip-books.mjs') && error.stderr.includes(table + '.' + column));
    assert.deepEqual(await readFile(databasePath), before, 'readiness must leave the old schema untouched');
    assert.equal((await migrateVipBooks(directory)).changed, true);
  }

  await start();
});
