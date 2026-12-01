// The homepage and the complete blog are the only anonymous content surfaces.
// Keep this policy independent of the browser route and the `public=1` cache hint.
import {bookTrialChapterCount} from './book-delivery.ts';
export { publicRoute, publicKind } from '../src/access-policy.mjs';

const restrictedKinds = ['works', 'resources', 'software', 'resource-center'];
type BookPreview = {
  id: string; recordId?: string; title: string; summary?: string; category?: string; subcategory?: string;
  tags?: string[]; date?: string; coverSrc?: string; coverWidth?: number;
  coverHeight?: number; bodyHTML?: string; vipOnly?: boolean; locked?: boolean; trialChapterCount?: number;
};
type PublicData = Record<string, unknown> & { 'resource-center'?: BookPreview[] };
type ReaderAccess = boolean | { role?: string; vip?: boolean };
// Keep the complete source out of the reader projection and its JSON. The
// paged chapter reader can use it only through the trial-aware chapter model.
const trialBookSources = new WeakMap<BookPreview, BookPreview>();
export const trialBookSource = (item: BookPreview) => trialBookSources.get(item);

function bookPreview(item: BookPreview, bookTrials: boolean): BookPreview {
  if (!item.vipOnly) return item;
  const {id,recordId,title,summary,category,subcategory,tags,date,coverSrc,coverWidth,coverHeight}=item;
  const trialChapterCount=bookTrialChapterCount(item);
  const preview={
    id,recordId,title,summary,category,...(subcategory ? {subcategory} : {}),
    tags,date,coverSrc,coverWidth,coverHeight,vipOnly:true,
    ...(trialChapterCount ? {trialChapterCount} : {}),
    locked:!bookTrials||!trialChapterCount,
  };
  if (!preview.locked) trialBookSources.set(preview,item);
  return preview;
}

export function visibleBootstrap(data: PublicData, authenticated: ReaderAccess, {bookTrials=false} = {}) {
  if (authenticated) {
    if (authenticated === true || authenticated.role === 'owner' || authenticated.vip === true) return data;
    return {
      ...data,
      'resource-center': (data['resource-center'] || []).map(item => bookPreview(item,bookTrials)),
    };
  }
  const visible: Record<string, unknown> = { ...data };
  for (const kind of restrictedKinds) visible[kind] = [];
  delete visible.bookCategories;
  return visible;
}
