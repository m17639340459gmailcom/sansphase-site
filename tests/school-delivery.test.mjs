import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createContentService,githubGuideSlug} from '../server/content-service.ts';
import {createPreviewServer} from '../server.mjs';
import {createAuthorService} from '../server/author-service.ts';

test('school projection protects routes, articles, images and activity without changing other readers',async t=>{
  const siteOrigin='http://127.0.0.1';
  const row=(slug,kind)=>({id:randomUUID(),slug,kind,title:slug,status:'published',cover:randomUUID(),body:'<p>'+slug+'</p>',published_at:'2025-01-01'});
  const note=row('private-note'),git=row(githubGuideSlug,'resources'),vip={...row('book','resource-center'),vip_only:true};
  const scope={id:'ncwu',revision:1,pages:['software'],free:true,blocked:new Set([note.id,git.id]),allowed:new Set([vip.id]),community:[]};
  const contentService=createContentService({url:siteOrigin,revision:()=>1,store:{
    publicData:async()=>[[note],null,[],[git,vip]],readMedia:async()=>new Response('media')
  }});
  const who=async req=>req.headers.cookie?{role:'reader',id:req.headers.cookie.split('=')[1],vip:req.headers.cookie.endsWith('vip')}:null;
  const server=createPreviewServer({siteOrigin,contentService,schools:{access:id=>id.startsWith('s')?scope:null},
    readerService:{identity:who,identityStrict:who},
    requestMiddleware:(req,res,next)=>req.url.startsWith('/software')||req.url.startsWith('/resources/')?res.end(req.headers['x-sansphase-school-pages']??'guest'):next()});
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  t.after(()=>server.close());
  const read=(path,account='student')=>fetch('http://127.0.0.1:'+server.address().port+path,{headers:account?{cookie:'sansphase_reader_session='+account}:{}});
  const detail='/api/content?view=detail&public=1&kind=notes&id=private-note';
  const guide='/api/content?view=detail&kind=resources&id='+git.slug;
  assert.equal((await read(guide,'ordinary')).status,200);
  for(const path of [detail,guide,'/api/media/'+git.cover,'/api/media/'+git.cover+'?view=home-cover','/api/media/'+note.cover,
    '/software','/resources/articles/'+git.slug,'/share/blog/private-note']){
    assert.equal((await read(path,'student-vip')).status,404,path);
  }
  assert.equal((await read('/software','ordinary')).status,200);
  assert.equal((await read(detail,'')).status,200);
  assert.equal((await read('/api/media/'+vip.cover)).status,200);
  const book='/api/content?view=detail&kind=resource-center&id=book';
  assert.notEqual((await (await read(book)).json()).item.locked,true);
  assert.equal((await (await read(book,'ordinary')).json()).item.locked,true);
  const activity='/api/content?view=bootstrap&public=1&activity=resources&featured=1';
  assert.ok(!(await (await read(activity)).text()).includes(git.slug));
  assert.ok((await (await read(activity,'')).text()).includes(git.slug));
  scope.pages=[];
  assert.equal(await (await read('/resources/book')).text(),'none');
  assert.equal(await (await read('/resources/book','ordinary')).text(),'guest');
  scope.revision++; scope.allowed.clear(); scope.blocked.add(vip.id);
  assert.equal((await read(book)).status,404);
  assert.equal((await read('/api/media/'+vip.cover)).status,404);
});

test('school administration requires the existing author, same-origin changes and fresh catalog',async t=>{
  const siteOrigin='https://example.test';
  const author=createAuthorService({url:siteOrigin,siteOrigin,authorId:'owner',store:{identity:async token=>({id:token})},
    schools:{adminState:()=>({revision:1}),command:()=>({revision:2})}});
  const server=createPreviewServer({siteOrigin,authorService:author});
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  t.after(()=>server.close());
  const path='http://127.0.0.1:'+server.address().port+'/api/author/schools';
  const headers={origin:siteOrigin,cookie:'sansphase_author_session=owner','x-author-request':'1'};
  assert.equal((await fetch(path)).status,401);
  assert.equal((await fetch(path,{headers:{cookie:'sansphase_author_session=other'}})).status,403);
  assert.equal((await (await fetch(path,{headers})).json()).revision,1);
  const action={method:'POST',headers,body:JSON.stringify({action:'settings'})};
  assert.equal((await fetch(path,{...action,headers:{...headers,origin:'https://other.test'}})).status,403);
  assert.equal((await (await fetch(path,action)).json()).revision,2);
  assert.equal((await fetch(path+'/community',{headers})).status,503);
});
