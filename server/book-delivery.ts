import {parseDocument} from 'htmlparser2';
import render from 'dom-serializer';
import {createHash} from 'node:crypto';
type ChildNode = ReturnType<typeof parseDocument>['children'][number];
type ElementNode = ChildNode & {name: string; attribs: Record<string, string>; children: ChildNode[]};
const isTag = (node: ChildNode): node is ElementNode => 'name' in node && 'attribs' in node && 'children' in node;
type BookItem = {title: string; bodyHTML?: string; vipOnly?: boolean; trialChapterCount?: number};
type FragmentBlock = {id: string; offset: number; end: number; html: string};
type Heading = {title: string; level: number; block: string; offset: number; part?: number};
type ChapterSource = {id: string; title: string; nodes: ChildNode[]};
type ChapterContent = {fragments: FragmentBlock[][]; headings: Heading[]};
type Chapter = {source: ChapterSource; requiresVip: boolean; locked: boolean};
type BookModel = {revision: string; chapters: Chapter[]};
const chapterCache=new WeakMap<BookItem, ChapterSource[]>();
const chapterContents=new WeakMap<ChapterSource, ChapterContent>();
const cache=new WeakMap<BookItem, BookModel>();
const trialCache=new WeakMap<BookItem, BookModel>();
const text=(node: ChildNode): string=>node.type==='text'?node.data:(isTag(node)?node.children:[]).map(text).join('');
const digest=(value: string)=>createHash('sha256').update(value).digest('hex').slice(0,16);
const escape=(value: unknown)=>String(value).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
const failure=()=>Object.assign(new Error('Book content not found'),{status:404});
// Slice text without losing inline marks or links. Images/tables remain atomic.
function slice(node: ChildNode,start: number,end: number,cursor={value:0}): string {
 if(node.type==='text') {const from=cursor.value;cursor.value+=node.data.length;return escape(node.data.slice(Math.max(0,start-from),Math.max(0,end-from)));}
 if(!isTag(node))return '';
 const inside=node.children.map(child=>slice(child,start,end,cursor)).join('');
 if(!inside)return node.name==='br'&&cursor.value>=start&&cursor.value<end?'<br>':'';
 const attrs=Object.entries(node.attribs||{}).filter(([k])=>!k.startsWith('data-book')||k==='data-book-role').map(([k,v])=>` ${k}="${escape(v)}"`).join('');
 return `<${node.name}${attrs}>${inside}</${node.name}>`;
}
function chapterSources(item: BookItem): ChapterSource[] {
 const cached=chapterCache.get(item);if(cached)return cached;
 const nodes=parseDocument(item.bodyHTML||'<p></p>').children;
 const explicit=nodes.filter((n): n is ElementNode=>isTag(n)&&n.name==='section'&&Boolean(n.attribs?.['data-book-chapter']));
 let chapters: ChapterSource[]=[];
 if(explicit.length) chapters=explicit.map(n=>({id:n.attribs['data-book-chapter'],title:n.attribs['data-book-title']||'未命名章节',nodes:n.children}));
 else {
  for(const node of nodes) {
   if(node.type==='comment'||(node.type==='text'&&!node.data.trim()))continue;
   const heading=isTag(node)&&node.name==='h2';
   if(heading||!chapters.length) chapters.push({id:'chapter-'+digest(heading?text(node):'body'),title:heading?text(node):item.title,nodes:[]});
   if(!heading)chapters.at(-1)!.nodes.push(node);
  }
 }
 if(!chapters.length)chapters=[{id:'chapter-body',title:item.title,nodes:[]}];
 const seenChapters=new Set<string>();
 for(const [index,chapter] of chapters.entries()) {
  if(seenChapters.has(chapter.id))chapter.id+='-'+index;
  seenChapters.add(chapter.id);
 }
 chapterCache.set(item,chapters);return chapters;
}

export function bookChapterCount(item: BookItem) {
 return chapterSources(item).length;
}

export function bookTrialChapterCount(item: BookItem) {
 const count=item.trialChapterCount ?? 0;
 return item.vipOnly === true && Number.isSafeInteger(count) && count>0 && count<bookChapterCount(item) ? count : 0;
}

export function bookTrialImageSources(item: BookItem) {
 const count=bookTrialChapterCount(item);
 const sources=new Set<string>();
 if(!count)return sources;
 function visit(node: ChildNode) {
  if(!isTag(node))return;
  if(node.name==='img'&&node.attribs.src)sources.add(node.attribs.src);
  for(const child of node.children)visit(child);
 }
 for(const {nodes} of chapterSources(item).slice(0,count))for(const node of nodes)visit(node);
 return sources;
}

function chapterContent(chapter: ChapterSource): ChapterContent {
  const cached=chapterContents.get(chapter);
  if(cached)return cached;
  const fragments: FragmentBlock[][]=[],headings: Heading[]=[];let current: FragmentBlock[]=[],length=0;const used=new Set<string>();
  for(const [i,node] of chapter.nodes.entries()) {
   if(node.type==='text'&&!node.data.trim())continue;
   let id=(isTag(node)?node.attribs?.['data-book-block']:undefined)||'block-'+digest(render(node));
   if(used.has(id))id+='-'+i;used.add(id);
   let headingOffset=0;
   function collectHeadings(element: ChildNode): void {
    if(element.type==='text'){headingOffset+=element.data.length;return;}
    if(isTag(element)&&/^h[2-4]$/.test(element.name)&&text(element).trim())headings.push({title:text(element).trim(),level:Number(element.name[1]),block:id,offset:headingOffset});
    for(const child of isTag(element)?element.children:[])collectHeadings(child);
   }
   collectHeadings(node);
   const value=text(node);const atomic=!isTag(node)||!['p','h1','h2','h3','h4','blockquote','pre'].includes(node.name)||render(node).includes('<img');
   const step=atomic?Math.max(1,value.length):1000;
   for(let offset=0;offset<Math.max(1,value.length);) {
    let end=Math.min(value.length,offset+step);
    if(!atomic&&end<value.length&&/[\uD800-\uDBFF]/.test(value[end-1]))end--;
    end=Math.max(offset+1,end);
    const content=atomic?render(node):slice(node,offset,end);
    const html=`<div class="book-block" data-book-block="${escape(id)}" data-book-offset="${offset}">${content}</div>`;
    if(current.length&&(length+html.length>12000||current.length>=12)){fragments.push(current);current=[];length=0;}
    current.push({id,offset,end,html});length+=html.length;offset=end;
   }
  }
  if(current.length||!fragments.length)fragments.push(current);
  // Expose each heading's fragment so a resumed reader can highlight a heading
  // preceding the loaded text without requesting earlier chapter fragments.
  const headingsByBlock=new Map<string, Heading[]>();
  for(const heading of headings){if(!headingsByBlock.has(heading.block))headingsByBlock.set(heading.block,[]);headingsByBlock.get(heading.block)!.push(heading);}
  fragments.forEach((fragment,part)=>{for(const block of fragment)for(const heading of headingsByBlock.get(block.id)||[])if(heading.offset>=block.offset&&heading.offset<block.end)heading.part=part;});
  const result={fragments,headings};
  chapterContents.set(chapter,result);
  return result;
}
function model(item: BookItem, trialOnly: boolean): BookModel {
 const selectedCache=trialOnly?trialCache:cache;
 const cached=selectedCache.get(item);if(cached)return cached;
 const trialCount=bookTrialChapterCount(item);
 const chapters=chapterSources(item).map((source,index)=>{
  const requiresVip=item.vipOnly===true&&index>=trialCount;
  return {source,requiresVip,locked:trialOnly&&requiresVip};
 });
 // An update to locked text does not change the trial edition or its bookmarks.
 const revision=digest(trialOnly?JSON.stringify(chapters.map(({source,locked})=>[
  source.id,source.title,locked,locked?'':render(source.nodes),
 ])):item.bodyHTML||'');
 const result={revision,chapters};selectedCache.set(item,result);return result;
}
export function bookManifest(item: BookItem, trialOnly = false, selectedChapter?: string) {
 const {revision,chapters}=model(item,trialOnly);
 return {revision,chapters:chapters.map(({source,requiresVip,locked})=>{
  const {id,title}=source;
  // Legacy readers can still request the complete table of contents. The V3
  // overview and inactive chapters need only their titles and access state.
  const content=!locked&&(selectedChapter===undefined||selectedChapter===id)?chapterContent(source):null;
  return {id,title,...(requiresVip?{requiresVip,locked}:{}),parts:content?.fragments.length??0,headings:content?.headings??[]};
 })};
}
export function bookPart(item: BookItem,{chapter:chapterId,part=0,block,offset=0}: {chapter?: string; part?: number | string; block?: string; offset?: number | string}={},trialOnly = false) {
 const {revision,chapters}=model(item,trialOnly);const chapter=chapters.find(c=>c.source.id===chapterId);
 if(!chapter)throw failure();
 if(chapter.locked)throw Object.assign(new Error('VIP membership required'),{status:403,code:'VIP_REQUIRED'});
 const {fragments}=chapterContent(chapter.source);
 const requested=Number(part);
 let index=Math.min(fragments.length-1,Math.max(0,Number.isFinite(requested)?Math.floor(requested):0));
 let relocated=false;
 if(block){
  const located=fragments.findIndex(f=>f.some(b=>b.id===block&&b.offset<=Number(offset)&&b.end>Number(offset)));
  if(located>=0)index=located;
  else {const fallback=fragments.findIndex(f=>f.some(b=>b.id===block));index=Math.max(0,fallback);relocated=true;}
 }
 return {revision,chapter:chapter.source.id,title:chapter.source.title,part:index,parts:fragments.length,relocated,html:fragments[index].map(b=>b.html).join('')};
}
