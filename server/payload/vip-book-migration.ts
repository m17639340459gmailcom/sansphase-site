import {DatabaseSync,backup} from 'node:sqlite';
import {mkdir,stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';

function missingVipBookColumns(db: DatabaseSync) {
  const missing: { table: string; column: string; type: string }[] = [];
  for (const [table, prefix] of [
    ['library_entries', ''],
    ['_library_entries_v', 'version_'],
  ]) {
    const fields = db.prepare(`PRAGMA table_info("${table}")`).all();
    if (!fields.some(field => field.name === `${prefix}kind`)) throw Error(`Unexpected schema: ${table}`);
    for (const [name, type] of [['vip_only', 'INTEGER'], ['trial_chapter_count', 'NUMERIC']]) {
      const column = `${prefix}${name}`;
      const present = fields.find(field => field.name === column);
      if (present && String(present.type).toUpperCase() !== type) throw Error(`Unexpected column type: ${table}.${column}`);
      if (!present) missing.push({ table, column, type });
    }
  }
  return missing;
}

export function assertVipBookSchemaReady(directory: string) {
  const db = new DatabaseSync(resolve(directory, 'content.db'), { readOnly: true });
  try {
    const missing = missingVipBookColumns(db).map(({ table, column }) => table + '.' + column);
    if (missing.length) throw Error(`Apply the explicit VIP book migration (scripts/migrate-vip-books.mjs) before startup: ${missing.join(", ")}`);
  } finally { db.close(); }
}

// Payload uses push:false in production. This explicit, backed-up migration
// adds book access fields without changing any existing publication.
export async function migrateVipBooks(directory:string) {
  const database=resolve(directory,'content.db');
  await stat(database);
  const db=new DatabaseSync(database);
  try {
    const additions = missingVipBookColumns(db);
    if(!additions.length)return {changed:false};
    const root=resolve(directory,'schema-backups');await mkdir(root,{recursive:true});
    const snapshot=resolve(root,`before-vip-books-${Date.now()}-${randomUUID()}.db`);
    await backup(db,snapshot);
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const { table, column, type } of additions) db.exec(`ALTER TABLE "${table}" ADD COLUMN "${column}" ${type} DEFAULT 0`);
      db.exec('COMMIT');
    }
    catch(error){db.exec('ROLLBACK');throw error;}
    return {changed:true,backup:snapshot};
  } finally {db.close();}
}
