import {filterItems} from '../src/core.mjs';
import {createHash} from 'node:crypto';
import {bookManifest,bookPart} from './book-delivery.ts';
import {trialBookSource} from './reader-access.ts';
import {bookTaxonomy} from './book-taxonomy.ts';

type PublicItem = { id: string; title: string; category?: string; summary?: string; en?: string; summaryEn?: string; tags?: string[]; bodyHTML?: string; attachments?: unknown[]; locked?: boolean; coverSrc?: string; [key: string]: unknown };
type PublicData = {source?: string; profile?: unknown; announcements?: unknown; [key: string]: unknown};
type PageEntry = {body: string; etag: string; bytes?: number};
type PageState = {pages: Map<string, PageEntry>; bytes: number};
const kinds: string[]=['notes','works','resources','software','resource-center'];
const bootstraps=new WeakMap<PublicData, Record<string, unknown>>();
const responses=new WeakMap<PublicData, PageState>();
// Only explicit public list/detail responses use this cache. Every HTTP read
// must first acquire the current, permission-checked publication snapshot.
export function publicPageResponse(data: PublicData,params: URLSearchParams) {
 let state=responses.get(data);
 if(!state)responses.set(data,state={pages:new Map(),bytes:0});
 const normalized=new URLSearchParams(params);normalized.sort();
 const key=normalized.toString();
 let entry=state.pages.get(key);
 if(entry){state.pages.delete(key);state.pages.set(key,entry);return entry;}
 const body=JSON.stringify(publicPage(data,params));
 const bytes=Buffer.byteLength(body);
 // A rebuilt publication can have identical bytes after an unrelated account
 // write. Its validator remains valid, but the current snapshot above still
 // determines visibility before a conditional response is considered.
 entry={body,etag:'"'+createHash('sha256').update(body).digest('hex')+'"'};
 if(bytes<=2*1024*1024) {
  state.pages.set(key,{...entry,bytes});state.bytes+=bytes;
  while(state.pages.size>64||state.bytes>2*1024*1024) {
   const oldest=state.pages.keys().next().value as string;state.bytes-=state.pages.get(oldest)!.bytes!;state.pages.delete(oldest);
  }
 }
 return entry;
}
// The internal publication snapshot remains the sole source of media permissions.
// Public transport is bounded independently of that snapshot and never includes
// every article body in the homepage or a collection response.
const summary=({bodyHTML,attachments,...item}: PublicItem)=>item;
export function legacyContent(data: PublicData) {
 const books=data['resource-center'];
 return Array.isArray(books)?{...data,'resource-center':(books as PublicItem[]).map(summary)}:{...data};
}
const metadata=(items: PublicItem[])=>{
 const tags=[...new Set(items.flatMap(item=>item.tags||[]))];
 const latest=items.reduce((newest,item)=>{const date=String(item.date||'');return date>newest?date:newest;},'');
 return {totalPublished:items.length,tagCount:tags.length,tags:tags.slice(0,100),latest};
};
export function publicBootstrap(data: PublicData) {
 let bootstrap=bootstraps.get(data);
 if(!bootstrap) {
 bootstrap={
  source:data.source,delivery:'paged-v1',profile:data.profile,announcements:data.announcements,
  ...Object.fromEntries(kinds.map(kind=>[kind,[]])),
  collections:Object.fromEntries(kinds.map(kind=>[kind,metadata((data[kind] || []) as PublicItem[])])),
 };
 bootstraps.set(data,bootstrap);
 }
 // Identity/preview fields are attached by the HTTP layer per request.
 return {...bootstrap};
}
export function publicPage(data: PublicData,params: URLSearchParams) {
 const view=params.get('view');
 if(view==='bootstrap') return publicBootstrap(data);
 const kind=params.get('kind');
 if(!kind||!kinds.includes(kind)||!view||!['list','detail','book-part'].includes(view)) throw Object.assign(new Error('Invalid content query'),{status:400});
 const items=(data[kind]||[]) as PublicItem[];
 if(view==='book-part') {
  if(kind!=='resource-center')throw Object.assign(new Error('Invalid book query'),{status:400});
  const item=items.find(item=>item.id===params.get('id'));
  if(!item)throw Object.assign(new Error('Not found'),{status:404});
  if(item.locked)throw Object.assign(new Error('VIP membership required'),{status:403,code:'VIP_REQUIRED',item:summary(item)});
  const trial=trialBookSource(item);
  return bookPart(trial||item,Object.fromEntries(params),Boolean(trial));
 }
 if(view==='detail') {
  const item=items.find(item=>item.id===params.get('id'));
  if(!item) throw Object.assign(new Error('Not found'),{status:404});
  if(item.locked)throw Object.assign(new Error('VIP membership required'),{status:403,code:'VIP_REQUIRED',item:summary(item)});
  const trial=trialBookSource(item);
  return {item:kind==='resource-center'?{...summary(item),book:bookManifest(trial||item,Boolean(trial),params.get('chapter')??undefined)}:item};
 }
 const category=(params.get('category')||'all').slice(0,200);
 const query=(params.get('q')||'').slice(0,200);
 const id=params.get('id');
 const matched=filterItems(id===null?items:items.filter(item=>item.id===id),category,query);
 // The V3 catalog needs every public note summary in author order. Only
 // this unfiltered list can opt into the larger, fixed-size batch.
 const pageSize=kind==='notes' && params.get('public')==='1' && params.get('pageSize')==='96'
  && id===null && !params.has('category') && !params.has('q') && !params.has('preview') ? 96 : 12;
 const pages=Math.max(1,Math.ceil(matched.length/pageSize));
 const requested=Number(params.get('page'));
 const page=Math.min(pages,Math.max(1,Number.isFinite(requested)?Math.floor(requested):1));
 return {
  items:matched.slice((page-1)*pageSize,page*pageSize).map(summary),total:matched.length,page,pages,
  totalPublished:items.length,
  categories:[...new Set(items.map(item=>item.category).filter(Boolean))].slice(0,100),
  highlights:id===null&&['works','resources'].includes(kind)?items.filter(item=>item.coverSrc).slice(0,3).map(summary):[],
  ...(kind==='resource-center'?{bookCategories:data.bookCategories??bookTaxonomy(undefined,items)}:{}),
 };
}
