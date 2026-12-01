import test from 'node:test';
import assert from 'node:assert/strict';
import { createPreviewServer } from '../server.mjs';
import { visibleBootstrap } from '../server/reader-access.ts';
import { publicPage } from '../server/content-delivery.ts';
import { validateArticle } from '../server/author-service.ts';
import { createContentService } from '../server/content-service.ts';
import { migrateVipBooks } from '../server/payload/vip-book-migration.ts';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,rm,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';

const book = {
  id: 'vip-book', title: '星空教程', summary: '一本阅读教程', category: '教程', subcategory: '天文观测', tags: ['学习'],
  vipOnly: true, bodyHTML: '<section data-book-chapter="one" data-book-title="第一章"><p>只有会员能看到的正文</p></section>',
  attachments: [{ name: '资料', url: '/api/media/private-file?download=1' }],
  downloadUrl: '/api/media/private-file?download=1', externalUrl: 'https://example.test/private',
  coverSrc: '/api/media/public-cover?w=960',
};
const data = { source: 'cms', profile: null, announcements: [], notes: [], works: [], resources: [], software: [], 'resource-center': [book] };

test('author can opt a resource-center book into VIP access without changing other collections', () => {
  assert.equal(validateArticle({ title: '书', slug: 'book', vip_only: true }, 'resource-center').vip_only, true);
  assert.equal(validateArticle({ title: '书', slug: 'book', vip_only: false }, 'resource-center').vip_only, false);
  assert.equal(validateArticle({ title: '书', slug: 'book' }, 'resource-center').vip_only, undefined);
  assert.equal(validateArticle({ title: '文章', slug: 'post', vip_only: true }, 'articles').vip_only, undefined);
});

test('non-VIP can discover a VIP book but receives no text, outline or download URL', () => {
  const visible = visibleBootstrap(data, { role: 'reader', vip: false });
  const listed = publicPage(visible, new URLSearchParams({ view: 'list', kind: 'resource-center' })).items[0];
  assert.equal(listed.title, book.title);
  assert.equal(listed.subcategory, book.subcategory);
  assert.deepEqual(listed.tags, book.tags);
  assert.equal(listed.vipOnly, true);
  assert.equal(listed.locked, true);
  for (const secret of ['只有会员能看到的正文', 'private-file', 'example.test/private']) {
    assert(!JSON.stringify(visible).includes(secret));
    assert(!JSON.stringify(listed).includes(secret));
  }
  assert.throws(() => publicPage(visible, new URLSearchParams({ view: 'detail', kind: 'resource-center', id: book.id })), { status: 403, code: 'VIP_REQUIRED' });
  assert.throws(() => publicPage(visible, new URLSearchParams({ view: 'book-part', kind: 'resource-center', id: book.id, chapter: 'one' })), { status: 403, code: 'VIP_REQUIRED' });
  assert.equal(publicPage(visibleBootstrap(data, { role: 'reader', vip: true }), new URLSearchParams({ view: 'book-part', kind: 'resource-center', id: book.id, chapter: 'one' })).html.includes('只有会员能看到的正文'), true);
  assert.equal(publicPage(visibleBootstrap(data, { role: 'owner' }), new URLSearchParams({ view: 'book-part', kind: 'resource-center', id: book.id, chapter: 'one' })).html.includes('只有会员能看到的正文'), true);
});

test('direct URLs, cache validators and legacy content cannot bypass VIP book access', async t => {
  let viewer = { role: 'reader', vip: false };
  const server = createPreviewServer({
    readerService: { registrationEnabled: true, identity: async () => viewer },
    contentService: { snapshot: async () => ({ data }) },
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const view of ['detail', 'book-part']) {
    const url = `${base}/api/content?public=1&view=${view}&kind=resource-center&id=vip-book&chapter=one`;
    const response = await fetch(url, { headers: { 'If-None-Match': '*' } });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).code, 'VIP_REQUIRED');
  }
  assert(!(await (await fetch(`${base}/api/content`)).text()).includes('只有会员能看到的正文'));
  assert(!(await (await fetch(base)).text()).includes('只有会员能看到的正文'));
  viewer = { role: 'reader', vip: true };
  const allowed = await fetch(`${base}/api/content?view=book-part&kind=resource-center&id=vip-book&chapter=one`);
  assert.equal(allowed.status, 200);
  assert.match((await allowed.json()).html, /只有会员能看到的正文/);
});

test('VIP chapter image and attachment are denied to a regular reader, including cache validators', async t => {
  const cover='11111111-1111-4111-8111-111111111111';
  const image='22222222-2222-4222-8222-222222222222';
  const file='33333333-3333-4333-8333-333333333333';
  const store={
    publicData:async()=>[[],null,[],[{id:'book',kind:'resource-center',slug:'vip-book',title:'VIP Book',status:'published',vip_only:true,cover,body:`<p><img src="/api/media/${image}"></p>`,file:{id:file,filename_download:'book.pdf'}}]],
    readMedia:async()=>new Response('bytes',{headers:{'content-type':'image/webp',etag:'"image-etag"'}}),
  };
  let viewer={role:'reader',vip:false};
  const server=createPreviewServer({contentService:createContentService({url:'https://example.test',store}),readerService:{identity:async()=>viewer}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base=`http://127.0.0.1:${server.address().port}/api/media/`;
  assert.equal((await fetch(base+cover)).status,200);
  for(const id of [image,file])assert.equal((await fetch(base+id,{headers:{'If-None-Match':'"image-etag"'}})).status,404);
  viewer={role:'reader',vip:true};
  for(const id of [image,file])assert.equal((await fetch(base+id)).status,200);
});

test('an approved trial prefix serves its chapters and images while preserving login and VIP requirements', async t => {
  const cover='11111111-1111-4111-8111-111111111111';
  const trialImage='22222222-2222-4222-8222-222222222222';
  const vipImage='33333333-3333-4333-8333-333333333333';
  const file='44444444-4444-4444-8444-444444444444';
  const attachment='55555555-5555-4555-8555-555555555555';
  const row={
    id:'book',kind:'resource-center',slug:'trial-book',title:'试读书籍',status:'published',vip_only:true,trial_chapter_count:1,cover,
    body:`<section data-book-chapter="trial" data-book-title="试读章"><p>试读正文</p><img src="/api/media/${trialImage}"><img src="/api/media/${attachment}"></section>
      <section data-book-chapter="restricted" data-book-title="会员章"><h2>会员专属小节</h2><p>会员专属正文</p><img src="/api/media/${vipImage}"></section>`,
    file:{id:file,filename_download:'complete.pdf'},external_url:'https://example.test/complete-book',
    attachments:[{directus_files_id:{id:attachment,filename_download:'supplement.pdf'}}],
    imageDimensions:{[trialImage]:{width:1280,height:720,mime:'image/webp'}},
  };
  const store={
    publicData:async()=>[[],null,[],[row]],
    readMedia:async()=>new Response('bytes',{headers:{'content-type':'image/webp',etag:'"image-etag"'}}),
  };
  let viewer=null;
  let revision=0;
  const contentService=createContentService({url:'https://example.test',store,revision:()=>revision});
  const server=createPreviewServer({contentService,readerService:{identity:async()=>viewer}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base=`http://127.0.0.1:${server.address().port}`;
  const api=(view,params={})=>base+'/api/content?'+new URLSearchParams({view,kind:'resource-center',id:row.slug,public:'1',...params});
  const media=(id,suffix='')=>base+'/api/media/'+id+suffix;
  const list=api('list');
  const detail=api('detail');
  const first=api('book-part',{chapter:'trial'});
  const next=api('book-part',{chapter:'restricted'});
  assert.equal((await fetch(list)).status,401);
  assert.equal((await fetch(first)).status,401);
  assert.equal((await fetch(media(trialImage,'?view=content'))).status,404);

  viewer={role:'reader',vip:false};
  const item=(await (await fetch(list)).json()).items[0];
  assert.equal(item.trialChapterCount,1);
  assert.equal(item.locked,false);
  const detailReply=await fetch(detail);
  assert.equal(detailReply.status,200);
  assert.match(detailReply.headers.get('Cache-Control'),/no-store/);
  const details=await detailReply.text();
  const {book:manifest}=JSON.parse(details).item;
  assert.equal(manifest.chapters[0].parts,1);
  assert.deepEqual(manifest.chapters[1],{
    id:'restricted',title:'会员章',requiresVip:true,locked:true,parts:0,headings:[],
  });
  assert.match((await (await fetch(first)).json()).html,/试读正文/);
  const restricted=await fetch(next,{headers:{'If-None-Match':'*'}});
  assert.equal(restricted.status,403);
  assert.equal((await restricted.json()).code,'VIP_REQUIRED');
  const legacy=await (await fetch(base+'/api/content')).json();
  assert.equal(legacy['resource-center'][0].locked,true);
  for (const body of [details,JSON.stringify(legacy),JSON.stringify(item)]) {
    for(const secret of ['会员专属小节','会员专属正文',vipImage,file,attachment,'complete-book']) assert(!body.includes(secret));
  }
  assert.equal((await fetch(media(cover))).status,200);
  assert.equal((await fetch(media(trialImage,'?view=content'))).status,200);
  for (const id of [vipImage,file,attachment]) {
    assert.equal((await fetch(media(id,'?download=1'),{headers:{'If-None-Match':'"image-etag"'}})).status,404);
    assert.equal((await fetch(media(id,'?view=content'),{method:'HEAD'})).status,404);
  }

  for (const access of [{role:'reader',vip:true},{role:'owner'}]) {
    viewer=access;
    const complete=(await (await fetch(detail)).json()).item;
    assert.equal(complete.book.chapters[1].requiresVip,true);
    assert.equal(complete.book.chapters[1].headings[0].title,'会员专属小节');
    const legacyBooks=await (await fetch(base+'/api/content')).json();
    assert.equal(legacyBooks['resource-center'][0].bodyHTML,undefined,'the legacy bulk endpoint never delivers full books');
    assert(!JSON.stringify(legacyBooks['resource-center']).includes('会员专属正文'));
    assert.match((await (await fetch(next)).json()).html,/会员专属正文/);
    assert.equal((await fetch(media(vipImage,'?view=content'))).status,200);
    assert.equal((await fetch(media(file,'?download=1'))).status,200);
  }
  viewer={role:'reader',vip:false};
  assert.equal((await fetch(media(vipImage),{headers:{'If-None-Match':'"image-etag"'}})).status,404);
  assert.equal((await fetch(next)).status,403);

  row.trial_chapter_count=0;
  revision++;
  assert.equal((await fetch(first)).status,403);
  assert.equal((await fetch(media(trialImage),{headers:{'If-None-Match':'"image-etag"'}})).status,404);

  row.vip_only=false;
  row.trial_chapter_count=1;
  revision++;
  const unrestricted=(await (await fetch(detail)).json()).item;
  assert.equal(unrestricted.trialChapterCount,0);
  assert(unrestricted.book.chapters.every(chapter=>!chapter.requiresVip));
  assert.match((await (await fetch(next)).json()).html,/会员专属正文/);
});

test('trial media promotes only verified raster images and preserves independent published references', async () => {
  const trialImage='10000000-0000-4000-8000-000000000000';
  const missingDimensions='20000000-0000-4000-8000-000000000000';
  const document='30000000-0000-4000-8000-000000000000';
  const otherBookFile='40000000-0000-4000-8000-000000000000';
  const otherBookAttachment='50000000-0000-4000-8000-000000000000';
  const sharedPublished='60000000-0000-4000-8000-000000000000';
  const sharedMember='70000000-0000-4000-8000-000000000000';
  const missingMime='80000000-0000-4000-8000-000000000000';
  const image=(id)=>`<img src="/api/media/${id}">`;
  const raster={width:1280,height:720,mime:'image/webp'};
  const protectedBook={
    id:'trial',slug:'trial-book',kind:'resource-center',status:'published',vip_only:true,trial_chapter_count:1,
    cover:otherBookAttachment,
    body:`<section data-book-chapter="trial" data-book-title="试读章"><p>${[trialImage,missingDimensions,document,otherBookFile,sharedPublished,sharedMember,missingMime].map(image).join('')}</p></section>
      <section data-book-chapter="vip" data-book-title="会员章"><p>会员正文</p></section>`,
    imageDimensions:{
      [trialImage]:raster, [otherBookFile]:raster, [document]:{...raster,mime:'application/pdf'},
      [sharedPublished]:raster, [sharedMember]:raster, [missingDimensions]:{mime:'image/webp'}, [missingMime]:{width:1280,height:720},
    },
  };
  const otherBook={
    id:'other',slug:'other-book',kind:'resource-center',status:'published',vip_only:true,
    file:{id:otherBookFile}, attachments:[otherBookAttachment,sharedPublished,sharedMember].map(id=>({directus_files_id:{id}})),
  };
  const article={id:'article',slug:'public-article',status:'published',body:`<p>${image(sharedPublished)}</p>`};
  const memberResource={id:'member',slug:'member-resource',kind:'software',status:'published',body:`<p>${image(sharedMember)}</p>`};
  const store={publicData:async()=>[[article],null,[],[protectedBook,otherBook,memberResource]]};

  const {publicMedia,memberMedia,vipMedia}=await createContentService({url:'https://example.test',store}).snapshot();
  assert(memberMedia.has(trialImage));
  for(const id of [missingDimensions,missingMime,document,otherBookFile,otherBookAttachment]) {
    assert(vipMedia.has(id),`VIP retains ${id}`);
    assert(!memberMedia.has(id),`ordinary readers may not read ${id}`);
  }
  assert(publicMedia.has(sharedPublished));
  assert(!publicMedia.has(sharedMember));
  assert(memberMedia.has(sharedMember));
});

test('trial counts must leave at least one chapter protected, including legacy heading-based books', () => {
  const trial={...book,bodyHTML:'<h2>试读章</h2><p>试读正文</p><h2>会员章</h2><p>会员正文</p>'};
  const detail=new URLSearchParams({view:'detail',kind:'resource-center',id:book.id});
  const project=(trialChapterCount)=>visibleBootstrap({...data,'resource-center':[{...trial,trialChapterCount}]},{role:'reader',vip:false},{bookTrials:true});
  const {chapters}=publicPage(project(1),detail).item.book;
  assert.deepEqual(chapters.map(chapter=>[chapter.title,Boolean(chapter.locked)]),[['试读章',false],['会员章',true]]);
  for(const invalid of [0,-1,1.1,'1',2,3,Number.MAX_SAFE_INTEGER]) {
    assert.throws(()=>publicPage(project(invalid),detail),{status:403,code:'VIP_REQUIRED'});
  }
});

test('VIP schema migration is backed up, preserves old books and can be repeated', async t => {
  const directory=await mkdtemp(resolve(tmpdir(),'vip-books-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const db=new DatabaseSync(resolve(directory,'content.db'));
  db.exec("CREATE TABLE library_entries (id TEXT PRIMARY KEY, kind TEXT); CREATE TABLE _library_entries_v (id INTEGER PRIMARY KEY, version_kind TEXT); INSERT INTO library_entries VALUES ('book','resource-center'); INSERT INTO _library_entries_v VALUES (1,'resource-center')");
  db.close();
  const result=await migrateVipBooks(directory);
  assert.equal(result.changed,true);
  await access(result.backup);
  const after=new DatabaseSync(resolve(directory,'content.db'));
  assert.equal(after.prepare("SELECT vip_only FROM library_entries WHERE id='book'").get().vip_only,0);
  after.close();
  assert.equal((await migrateVipBooks(directory)).changed,false);
});
