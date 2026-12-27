import { createFeedLayout } from './feed.ts';
import { createFeedThread } from './feed-thread.ts';
import { communityRoute } from '../community.ts';

type LayoutWindow = Pick<Window, 'location' | 'addEventListener' | 'removeEventListener'> & { MutationObserver: typeof MutationObserver };

/** Enhance the controller's real rows without replacing forms or their event handlers. */
export function startCommunityLayout(document: Document, window: LayoutWindow): () => void {
  let host: HTMLElement | null = null;
  let feed: ReturnType<typeof createFeedLayout> | null = null;
  let threadHost: HTMLElement | null = null;
  let thread: ReturnType<typeof createFeedThread> | null = null;
  let suspended = false;
  let selectedTab: HTMLElement | null = null;
  // Move only the horizontal strip. A page scroll would lose the reader's position.
  const revealTab = () => {
    const strip = selectedTab?.parentElement;
    if (!strip || !selectedTab?.isConnected) return;
    const bounds = strip.getBoundingClientRect();
    const tab = selectedTab.getBoundingClientRect();
    if (tab.right > bounds.right) strip.scrollLeft += Math.ceil(tab.right - bounds.right);
    else if (tab.left < bounds.left) strip.scrollLeft -= Math.ceil(bounds.left - tab.left);
  };
  const clearFeed = () => { feed?.release(); feed = null; host?.removeAttribute('data-home-design'); host = null; };
  const clearThread = () => { thread?.release(); thread = null; threadHost?.removeAttribute('data-thread-design'); threadHost = null; };
  const sync = () => {
    if (suspended) return;
    // A pending handoff still displays the real previous route. Releasing its
    // reversible image/layout enhancement on hashchange would visibly undo it
    // before the controller has installed the confirmed replacement page.
    if (document.querySelector('#main [data-community-pending-route="true"]')) return;
    const { view } = communityRoute(window.location.hash);
    const tab = ['member', 'profile', 'inbox', 'stardust', 'shop'].includes(view)
      ? document.querySelector<HTMLElement>('#main :is(.community-tabs, .community-shop-cats) > a[aria-current="page"]') : null;
    if (tab !== selectedTab) {
      selectedTab = tab;
      revealTab();
    }
    const nextThread = view === 'post' ? document.querySelector<HTMLElement>('#main [data-community="post"]') : null;
    if (nextThread !== threadHost) clearThread();
    threadHost = nextThread;
    if (threadHost) { threadHost.dataset.threadDesign = 'feed'; thread ??= createFeedThread(threadHost); thread.sync(); }
    const next = ['home', 'board', 'tag', 'bookmarks'].includes(view) ? document.querySelector<HTMLElement>(`#main [data-community="${view}"]`) : null;
    if (next !== host) clearFeed();
    host = next;
    if (host) { host.dataset.homeDesign = 'feed'; feed ??= createFeedLayout(host); feed.sync(); }
  };
  const observer = new window.MutationObserver(sync);
  const observe = () => observer.observe(document.getElementById('main') || document.body, { childList: true, subtree: true });
  const hide = () => { suspended = true; observer.disconnect(); selectedTab = null; clearFeed(); clearThread(); };
  const show = (event: PageTransitionEvent) => { if (event.persisted) { suspended = false; observe(); sync(); } };
  // app.mjs registers its hash renderer after this enhancer. Let that
  // synchronous renderer establish its pending handoff before checking routes.
  const onRouteChange = () => queueMicrotask(sync);
  observe(); sync();
  window.addEventListener('hashchange', onRouteChange);
  window.addEventListener('resize', revealTab);
  window.addEventListener('pagehide', hide);
  window.addEventListener('pageshow', show);
  return () => { hide(); window.removeEventListener('hashchange', onRouteChange); window.removeEventListener('resize', revealTab); window.removeEventListener('pagehide', hide); window.removeEventListener('pageshow', show); };
}
