import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { githubGuideSlug } from './content-service.ts';
import { membershipState } from './reader-membership.ts';

type Command = Record<string, unknown>;
const pages = ['works','software','resources','about','contact'];
const fail = (message:string,status=400) => Object.assign(Error(message),{status});
const conflict = () => fail('学校或内容已变化，请刷新后重试。',409);
type SchoolRow = { id:string; name:string; code:string; enabled:number; free:number; pages:string; community:string };
type EntryRow = { id:string; title:string; kind:string; vip:number; blocked:string|null };
export type SchoolAccess = { id:string; revision:number; free:boolean; pages:string[]; community:string[]; blocked:Set<string>; allowed:Set<string> };
export type SchoolCatalog = {
  boards:{id:string;zh:string}[]; shopTypes:{id:string;name:string}[];
  groups:{id:string;name:string}[]; items:{id:string;name:string;cat:string;category?:string}[];
};
const parse = (value:string):string[] => JSON.parse(value);
const labels = new Map([['works','work'],['resources','guide'],['resource-center','book'],['software','software'],['articles','article']]);
const checkList = (values:unknown,allowed:Set<string>):string[] => {
  if (!Array.isArray(values) || values.length>allowed.size || !values.every(x=>typeof x==='string' && allowed.has(x))
      || new Set(values).size!==values.length) throw fail('请检查选择的范围。');
  return values;
};
function open(directory:string) {
  const db = new DatabaseSync(resolve(directory,'content.db'));
  db.exec('PRAGMA busy_timeout = 5000');
  return db;
}
function atomic<T>(db:DatabaseSync,fn:()=>T){
  db.exec('BEGIN IMMEDIATE');
  try {const value=fn();db.exec('COMMIT');return value;}
  catch(error){db.exec('ROLLBACK');throw error;}
}

// Explicit, additive migration. No existing account, content or VIP row is rewritten.
export function prepareSchools(directory:string){
  const db=open(directory);
  try { atomic(db,()=>{
    db.exec(`
      CREATE TABLE IF NOT EXISTS school_state(singleton INTEGER PRIMARY KEY CHECK(singleton=1),revision INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS schools(id TEXT PRIMARY KEY,name TEXT UNIQUE NOT NULL,code TEXT UNIQUE NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,free INTEGER NOT NULL DEFAULT 0,pages TEXT NOT NULL DEFAULT '[]',community TEXT NOT NULL DEFAULT '[]');
      CREATE TABLE IF NOT EXISTS school_registrations(reader_id TEXT PRIMARY KEY,school_id TEXT NOT NULL,code TEXT NOT NULL,expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS school_members(reader_id TEXT PRIMARY KEY,school_id TEXT NOT NULL REFERENCES schools(id),joined TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS school_moves(id TEXT PRIMARY KEY,reader_id TEXT NOT NULL,origin TEXT NOT NULL,destination TEXT,
        date TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending');
      CREATE UNIQUE INDEX IF NOT EXISTS school_move_pending ON school_moves(reader_id) WHERE status='pending';
      CREATE TABLE IF NOT EXISTS school_publications(id TEXT PRIMARY KEY,blocked TEXT);
      CREATE TRIGGER IF NOT EXISTS school_signup AFTER INSERT ON readers
        WHEN EXISTS(SELECT 1 FROM school_registrations WHERE reader_id=NEW.id)
        BEGIN
          INSERT INTO school_members SELECT NEW.id,s.id,strftime('%Y-%m-%dT%H:%M:%fZ','now')
            FROM schools s JOIN school_registrations r ON r.school_id=s.id AND s.code=r.code
            WHERE r.reader_id=NEW.id AND s.enabled=1 AND r.expires>unixepoch();
          SELECT CASE WHEN changes()!=1 THEN RAISE(ABORT,'school registration expired') END;
          DELETE FROM school_registrations WHERE reader_id=NEW.id;
        END;
      CREATE TRIGGER IF NOT EXISTS school_cleanup AFTER DELETE ON readers BEGIN
        DELETE FROM school_members WHERE reader_id=OLD.id;
        DELETE FROM school_moves WHERE reader_id=OLD.id;
      END;
    `);
    if (!db.prepare('SELECT 1 FROM school_state').get()) {
      db.prepare("INSERT INTO schools(id,name,code) VALUES('ncwu',?,?)").run('华北水利水电大学',randomUUID());
      db.exec("INSERT INTO school_state VALUES(1,1); INSERT INTO school_publications SELECT id,'[]' FROM articles WHERE status='published'");
      db.prepare(`INSERT INTO school_publications SELECT id,CASE WHEN slug=? AND kind IN ('resources','resource-center') THEN '["ncwu"]' ELSE '[]' END
        FROM library_entries WHERE status='published'`).run(githubGuideSlug);
    }
    for (const table of ['articles','library_entries']) {
      // Draft saves update only pending_content. Newly published or replaced text
      // stays unavailable to schools until an explicit decision is attached.
      db.exec(`
        CREATE TRIGGER IF NOT EXISTS school_${table}_delete AFTER DELETE ON ${table} BEGIN
          DELETE FROM school_publications WHERE id=OLD.id;
          UPDATE school_state SET revision=revision+1;
        END;
        CREATE TRIGGER IF NOT EXISTS school_${table}_publish AFTER INSERT ON ${table} WHEN NEW.status='published' BEGIN
          DELETE FROM school_publications WHERE id=NEW.id;
          UPDATE school_state SET revision=revision+1;
        END;
        CREATE TRIGGER IF NOT EXISTS school_${table}_replace AFTER UPDATE ON ${table}
          WHEN NEW.status IS NOT OLD.status OR (NEW.status='published' AND
            (NEW.title IS NOT OLD.title OR NEW.body IS NOT OLD.body OR NEW.slug IS NOT OLD.slug)) BEGIN
          DELETE FROM school_publications WHERE id=NEW.id;
          UPDATE school_state SET revision=revision+1;
        END;
      `);
    }
  }); } finally {db.close();}
}

export function createSchoolService(directory:string){
  const db=open(directory);
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='school_signup'").get()){
    db.close();throw Error('School migration is required before startup.');
  }
  const revision=()=>Number(db.prepare('SELECT revision FROM school_state').get()!.revision);
  const bump=()=>db.exec('UPDATE school_state SET revision=revision+1');
  const school=(row:SchoolRow)=>({...row,enabled:!!row.enabled,free:!!row.free,pages:parse(row.pages),community:parse(row.community)});
  const listSchools=()=> (db.prepare('SELECT * FROM schools ORDER BY rowid').all() as SchoolRow[]).map(school);
  const lookup=(id:unknown)=>{
    const row=typeof id==='string' && db.prepare('SELECT * FROM schools WHERE id=?').get(id);
    if(!row)throw fail('学校不存在。');
    return school(row as SchoolRow);
  };
  const registrationSchool=(code:unknown)=>{
    const row=typeof code==='string' && db.prepare('SELECT id,name FROM schools WHERE enabled=1 AND code=?').get(code);
    if(!row)throw fail('学校链接已失效。');
    return row as {id:string;name:string};
  };
  const studentInfo=(id:string)=>{
    const current=db.prepare('SELECT s.id,s.name FROM school_members m JOIN schools s ON m.school_id=s.id WHERE m.reader_id=?').get(id);
    if(!current)return null;
    return {school:current as {id:string;name:string},
      choices:db.prepare('SELECT id,name FROM schools WHERE id<>? ORDER BY rowid').all(current.id) as {id:string;name:string}[],
      pending:(db.prepare("SELECT id,destination AS [to] FROM school_moves WHERE reader_id=? AND status='pending'").get(id) as {id:string;to:string|null}|undefined)??null};
  };
  const entries=()=> (db.prepare(`SELECT c.*,p.blocked FROM (
      SELECT id,title,'articles' AS kind,0 AS vip FROM articles WHERE status='published'
      UNION ALL SELECT id,title,kind,vip_only FROM library_entries WHERE status='published'
    ) c LEFT JOIN school_publications p ON c.id=p.id`).all() as EntryRow[]).map(x=>({
      id:x.id,title:x.title,kind:labels.get(x.kind),vip:!!x.vip,blocked:x.blocked===null?null:parse(x.blocked)
    }));
  const adminState=()=>({
    revision:revision(),schools:listSchools(),items:entries(),
    students:db.prepare(`SELECT printf('%04d',u.uid) uid,r.nickname name,m.school_id schoolId,m.joined,r.vip_until
      FROM school_members m JOIN readers r ON m.reader_id=r.id JOIN reader_uids u ON u.reader_id=r.id ORDER BY m.joined DESC`).all()
      .map(({vip_until,...x})=>({...x,vip:membershipState({vip_until:typeof vip_until==='string'?vip_until:null}).vip})),
    requests:db.prepare(`SELECT m.id,printf('%04d',u.uid) uid,m.origin [from],m.destination [to],m.date,m.status
      FROM school_moves m JOIN reader_uids u ON u.reader_id=m.reader_id ORDER BY m.date DESC`).all()
  });
  const setScope=(id:string,blocked:string[]|null)=>db.prepare('INSERT OR REPLACE INTO school_publications(id,blocked) VALUES(?,?)')
    .run(id,blocked===null?null:JSON.stringify(blocked));
  function command(input:Command,catalog?:SchoolCatalog){
    atomic(db,()=>{
      if(input.revision!==revision())throw conflict();
      if(input.action==='create'){
        const name=typeof input.name==='string'?input.name.trim():'';
        if(!name || name.length>60 || db.prepare('SELECT 1 FROM schools WHERE name=?').get(name))throw fail('请检查学校名，不能重复或超过 60 字。');
        db.prepare('INSERT INTO schools(id,name,code) VALUES(?,?,?)').run(randomUUID(),name,randomUUID());
      } else if(input.action==='review'){
        const row=typeof input.requestId==='string' && db.prepare(`SELECT r.* FROM school_moves r JOIN school_members m
          ON m.reader_id=r.reader_id AND m.school_id=r.origin WHERE r.id=? AND r.status='pending'`).get(input.requestId);
        if(!row || typeof input.approve!=='boolean')throw conflict();
        if(input.approve){
          if(row.destination===null)db.prepare('DELETE FROM school_members WHERE reader_id=?').run(row.reader_id);
          else db.prepare('UPDATE school_members SET school_id=?,joined=? WHERE reader_id=?').run(lookup(row.destination).id,new Date().toISOString(),row.reader_id);
        }
        db.prepare('UPDATE school_moves SET status=? WHERE id=?').run(input.approve?'approved':'rejected',row.id);
      } else {
        const current=lookup(input.schoolId);
        if(input.action==='settings'){
          for(const key of ['enabled','free','rotate'])if(key in input&&typeof input[key]!=='boolean')throw fail('请检查学校设置。');
          db.prepare('UPDATE schools SET enabled=?,free=?,code=? WHERE id=?').run(Number(input.enabled??current.enabled),
            Number(input.free??current.free),input.rotate?randomUUID():current.code,current.id);
        } else if(input.action==='policy'){
          const items=entries();
          const blocked=new Set(checkList(input.blocked,new Set(items.map(x=>x.id))));
          db.prepare('UPDATE schools SET pages=? WHERE id=?').run(JSON.stringify(checkList(input.pages,new Set(pages))),current.id);
          const ids=listSchools().map(x=>x.id);
          for(const x of items){
            if((x.blocked===null||x.blocked.includes(current.id))===blocked.has(x.id))continue;
            const set=new Set(x.blocked??ids);
            if(blocked.has(x.id))set.add(current.id);else set.delete(current.id);
            setScope(x.id,[...set]);
          }
        } else if(input.action==='community' && catalog){
          const allowed=new Set(['shop',...current.community,...catalog.boards.map(x=>'board:'+x.id),
            ...[...catalog.shopTypes,...catalog.groups].map(x=>'category:'+x.id),...catalog.items.map(x=>'product:'+x.id)]);
          const blocks=checkList(input.blocks,allowed);
          db.prepare('UPDATE schools SET community=? WHERE id=?').run(JSON.stringify(blocks),current.id);
        } else throw fail('请检查学校操作。');
      }
      bump();
    });
    return adminState();
  }
  return {
    listSchools,adminState,registrationSchool,studentInfo,command,
    createSchool:(name:string)=>command({action:'create',name,revision:revision()}),
    updateSchool:(schoolId:string,patch:{enabled?:boolean;free?:boolean;rotate?:boolean})=>command({...patch,action:'settings',schoolId,revision:revision()}),
    reserveRegistration(readerId:string,code:string,schoolId:string){
      atomic(db,()=>{
        if(registrationSchool(code).id!==schoolId||db.prepare('SELECT 1 FROM readers WHERE id=?').get(readerId))throw conflict();
        db.exec('DELETE FROM school_registrations WHERE expires<unixepoch()-86400');
        db.prepare('INSERT INTO school_registrations VALUES(?,?,?,unixepoch()+300)').run(readerId,schoolId,code);
      });
    },
    cancelRegistration(readerId:string){db.prepare('DELETE FROM school_registrations WHERE reader_id=?').run(readerId);},
    requestMove(id:string,to:unknown){
      atomic(db,()=>{
        const current=studentInfo(id);
        if(!current || current.pending || to===current.school.id)throw fail('请检查当前学校或待处理申请。');
        db.prepare('INSERT INTO school_moves(id,reader_id,origin,destination,date) VALUES(?,?,?,?,?)')
          .run(randomUUID(),id,current.school.id,to===null?null:lookup(to).id,new Date().toISOString());
      });
    },
    cancelMove(id:string){
      if(!db.prepare("DELETE FROM school_moves WHERE reader_id=? AND status='pending'").run(id).changes)throw conflict();
    },
    communityBlocks(id:string){
      const row=db.prepare('SELECT s.community FROM school_members m JOIN schools s ON s.id=m.school_id WHERE m.reader_id=?').get(id);
      return row?parse(String(row.community)):[];
    },
    access(id:string):SchoolAccess|null{
      const row=db.prepare('SELECT s.* FROM school_members m JOIN schools s ON s.id=m.school_id WHERE m.reader_id=?').get(id);
      if(!row)return null;
      const {id:schoolId,free,pages,community}=school(row as SchoolRow);
      const blocked=new Set<string>(),allowed=new Set<string>();
      for(const x of entries()) (x.blocked===null||x.blocked.includes(schoolId)?blocked:allowed).add(x.id);
      return {id:schoolId,revision:revision(),free,pages,community,blocked,allowed};
    },
    publication(input:Command){
      if(!('schoolBlocks' in input)&&!('schoolRevision' in input))return null;
      if(input.schoolRevision!==revision())throw conflict();
      return checkList(input.schoolBlocks,new Set(listSchools().map(x=>x.id)));
    },
    assignPublication(id:string,collection:string,updated:string,blocks:string[]|null){
      if(collection!=='articles'&&collection!=='library_entries')throw fail('不支持的内容。');
      atomic(db,()=>{
        if(!db.prepare(`SELECT 1 FROM ${collection} WHERE id=? AND updated_at=? AND status='published'`).get(id,updated))throw conflict();
        setScope(id,blocks);bump();
      });
    },
    close:()=>db.close()
  };
}
export type SchoolService = ReturnType<typeof createSchoolService>;
