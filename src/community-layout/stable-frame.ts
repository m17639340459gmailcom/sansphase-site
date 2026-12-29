import { communityRoute, defaultCommunityBoards, inCommunityArea } from '../community.ts';
import { composeHref, teahouseHref } from '../community-routing.mjs';
import { createFeedShell, navigationIcon } from './feed-shell.ts';
import { createFrameBoards } from './frame-boards.ts';
import { ArrowLeft, Flame, RefreshCw } from 'lucide';
import { enhanceTrending } from './trending.ts';
import { createSharedFeedShowcase } from './feed-showcase.ts';
import { createFrameThreadSidebar } from './frame-thread-sidebar.ts';
import { readCategories } from './board-links.ts';
import { createCommunityLevelMotion, levelMotionMarkup } from './level-motion.ts';

type FrameWindow = Pick<Window, 'location' | 'matchMedia'> & Partial<Pick<Window, 'requestAnimationFrame' | 'cancelAnimationFrame' | 'history'>>;
// Only post details fit the entire sidebar. Activity lists have their own scroll area.
function fitPostSidebar(rail: HTMLElement) {
  const view = rail.ownerDocument.defaultView;
  const layout = rail.parentElement;
  if (!view?.ResizeObserver || !layout) return null;
  let pending: number | undefined;
  const measure = () => {
    pending = undefined;
    const available = layout.clientHeight;
    if (!available || !rail.offsetHeight) return;
    // Always measure at full size so the rail can grow again after resizing.
    rail.style.removeProperty('--rail-fit');
    const natural = rail.offsetHeight;
    if (natural > available) {
      const scale = Math.max(0.01, Math.floor((available - 2) * 100 / natural) / 100);
      rail.style.setProperty('--rail-fit', String(scale));
    }
  };
  const observer = new view.ResizeObserver(() => {
    // Applying zoom synchronously can notify this observer again during layout.
    pending ??= view.requestAnimationFrame(measure);
  });
  observer.observe(layout);
  observer.observe(rail);
  return () => {
    observer.disconnect();
    if (pending !== undefined) view.cancelAnimationFrame(pending);
    rail.style.removeProperty('--rail-fit');
  };
}

/** Persistent community shell; the controller owns routes, identity and writes. */
export function createStableCommunityFrame(document: Document, window: FrameWindow, request?: typeof fetch) {
  let root: HTMLElement | null = null;
  let center: HTMLElement | null = null;
  let routeSlot: HTMLElement | null = null;
  let showcaseSlot: HTMLElement | null = null;
  let showcase: ReturnType<typeof createSharedFeedShowcase> | null = null;
  const boards = createFrameBoards(document);
  let right: HTMLElement | null = null;
  let releaseRailFit: (() => void) | null = null;
  let checkinDock: HTMLElement | null = null;
  let navigation: ReturnType<typeof createFeedShell> | null = null;
  let releaseTrending: (() => void) | null = null;
  let threadSidebar: ReturnType<typeof createFrameThreadSidebar> | null = null;
  let room: { host: HTMLElement; controller: AbortController } | null = null;
  const syncRoom = (host: HTMLElement | null) => {
    if (room?.host === host) return;
    room?.controller.abort();
    room = null;
    if (!host) return;
    const controller = new AbortController();
    room = { host, controller };
    const { signal } = controller;
    void import('../teahouse/embedded.ts').then(({ mountCommunityTeahouse }) => {
      if (!signal.aborted && host.isConnected) return mountCommunityTeahouse(host, signal);
    }).catch(() => {
      if (signal.aborted || !host.isConnected) return;
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'community-button';
      retry.textContent = document.documentElement.lang.startsWith('en') ? 'Retry loading chat' : '重新加载茶室';
      retry.addEventListener('click', () => { syncRoom(null); syncRoom(host); }, { once: true });
      host.replaceChildren(retry);
    });
  };
  let currentHash = '';
  let navigationHash: string | null = null;
  let pendingHandoff: { hash: string; reset: boolean; top: number } | null = null;
  let sideKey = '';
  let composeKey = '';
  let hotKey = '';
  let restoreTop: number | null = null;
  let scrollFrame: number | null = null;
  let scrollRevision = 0;
  let historyRestoration: ScrollRestoration | null = null;
  let readingFloor: { slot: HTMLElement; minHeight: string; height: number } | null = null;
  // Match the stable-frame.css breakpoints so controls follow visible columns.
  const compact = window.matchMedia?.('(max-width: 1050px)');
  const mobile = window.matchMedia?.('(max-width: 700px)');
  let mobileLayout = Boolean(mobile?.matches);
  let lastScrollTop = 0;
  let decorationTimer: ReturnType<typeof setTimeout> | null = null;
  let levelMotion: ReturnType<typeof createCommunityLevelMotion> | null = null;
  const resumeDecoration = () => {
    if (decorationTimer !== null) clearTimeout(decorationTimer);
    decorationTimer = null;
    document.body.style.removeProperty('--community-decoration-play-state');
    levelMotion?.resume();
  };
  const pauseDecoration = () => {
    // The header and reading frame inherit one decorative pause. Preserve all
    // content and never rewrite styles on every scroll event or promote icons.
    if (decorationTimer === null) document.body.style.setProperty('--community-decoration-play-state', 'paused');
    else clearTimeout(decorationTimer);
    levelMotion?.pause();
    decorationTimer = setTimeout(resumeDecoration, 600);
  };
  // Desktop scrolls the center column; narrow layouts use the document viewport.
  const scrollHost = () => mobileLayout
    ? document.scrollingElement || document.documentElement : center;
  const readTop = () => scrollHost()?.scrollTop || 0;
  // The inactive document host must not carry an earlier page/mobile offset
  // and push the entire desktop frame behind the fixed header.
  const clearInactiveDocumentScroll = () => {
    if (!mobileLayout) {
      const outer = document.scrollingElement || document.documentElement;
      if (outer.scrollTop !== 0) outer.scrollTop = 0;
      // The main-site overflow-x rule can make body a separate scroll host
      // once html owns its overflow. Neither outer host belongs to this frame.
      if (document.body.scrollTop !== 0) document.body.scrollTop = 0;
    }
  };
  const writeTop = (top: number) => {
    clearInactiveDocumentScroll();
    const host = scrollHost();
    if (host) { host.scrollTop = top; lastScrollTop = host.scrollTop; }
  };
  const rememberScroll = (event: Event) => {
    // A resize can clamp the old scroll container before matchMedia dispatches.
    // Keep its last user position until the new scroll host takes over.
    if (mobileLayout !== Boolean(mobile?.matches)) return;
    if (!mobileLayout && (event.target === document || event.target === document.documentElement
      || event.target === document.body)) {
      clearInactiveDocumentScroll();
      return;
    }
    if (event.target === scrollHost() || (mobileLayout && event.target === document)) {
      const top = readTop();
      // writeTop records programmatic restoration before its scroll event fires.
      if (top !== lastScrollTop) pauseDecoration();
      lastScrollTop = top;
    } else if (event.target instanceof document.defaultView!.Element && root?.contains(event.target)) {
      // Independent reading sidebars share the same motion pause, while the
      // main reading position still belongs to the center column.
      pauseDecoration();
    }
  };
  const scrollInputs = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
  const enabled = () => { const view = communityRoute(window.location.hash).view; return view !== 'manage' && inCommunityArea(view); };
  const fragment = (html: string) => {
    const template = document.createElement('template'); template.innerHTML = html;
    return template.content;
  };
  const cancelScrollRestore = () => {
    scrollRevision++;
    if (scrollFrame !== null) window.cancelAnimationFrame?.(scrollFrame);
    scrollFrame = null;
    restoreTop = null;
  };
  const loading = () => Boolean(routeSlot?.querySelector('[aria-busy="true"]'));
  const releaseReadingHeight = () => {
    if (readingFloor) readingFloor.slot.style.minHeight = readingFloor.minHeight;
    readingFloor = null;
  };
  const memberReading = () => communityRoute(currentHash).view === 'member'
    && Boolean(routeSlot?.querySelector('.community-member[data-community="member"]'));
  const retainMemberViewport = (top: number) => {
    if (!readingFloor || !routeSlot || !center || !memberReading()) return false;
    const viewport = mobileLayout
      ? document.documentElement.clientHeight || document.defaultView?.innerHeight || 0 : center.clientHeight;
    if (viewport <= 0) return false;
    const offset = routeSlot.getBoundingClientRect().top + readTop()
      - (mobileLayout ? 0 : center.getBoundingClientRect().top);
    // Empty owned-frame content still needs enough space below the visible
    // tabs. Retain this viewport only, never the old full achievement list.
    readingFloor.height = Math.max(0, Math.ceil(top + viewport - offset));
    routeSlot.style.minHeight = `${readingFloor.height}px`;
    return true;
  };
  const preserveReadingHeight = () => {
    if (!routeSlot || (!readingFloor && readTop() <= 0)) return;
    const height = routeSlot.getBoundingClientRect().height;
    if (height <= 0) return;
    readingFloor ??= { slot: routeSlot, minHeight: routeSlot.style.minHeight, height };
    readingFloor.height = Math.max(readingFloor.height, height);
    routeSlot.style.minHeight = `${Math.ceil(readingFloor.height)}px`;
  };
  const onScrollInput = () => {
    clearInactiveDocumentScroll();
    cancelScrollRestore();
    if (!loading() && !memberReading()) releaseReadingHeight();
  };
  const restoreAfterLayout = (top: number) => {
    cancelScrollRestore();
    const revision = scrollRevision;
    restoreTop = top;
    writeTop(top);
    const finish = () => {
      if (revision !== scrollRevision) return;
      scrollFrame = null;
      writeTop(top);
      // Keep enough space throughout loading, then allow final short content
      // to settle at its valid limit without leaving empty page padding.
      if (!loading()) {
        if (!retainMemberViewport(top)) releaseReadingHeight();
        writeTop(top); restoreTop = null;
      }
    };
    if (window.requestAnimationFrame) scrollFrame = window.requestAnimationFrame(finish);
    else finish();
  };
  const preserveReadingPosition = () => {
    const hash = currentHash, revision = scrollRevision, top = restoreTop ?? readTop();
    if (pendingHandoff) pendingHandoff.top = top;
    preserveReadingHeight();
    const restoreFocus = threadSidebar?.preserveFocus();
    return () => { if (center && currentHash === hash && revision === scrollRevision) { restoreAfterLayout(top); restoreFocus?.(); } };
  };
  const resetToTop = () => {
    if (!center) return;
    resumeDecoration();
    releaseReadingHeight();
    restoreAfterLayout(0);
  };
  const onSearchShortcut = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.altKey || event.shiftKey || event.isComposing ||
        !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
    if (document.activeElement?.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]') ||
        document.querySelector('dialog[open], [aria-modal="true"]:not([hidden])')) return;
    const input = document.querySelector<HTMLInputElement>('#site-header [data-mast-search] #community-search');
    if (!input || input.disabled || input.closest('[inert]')) return;
    event.preventDefault();
    input.focus({ preventScroll: true });
  };
  const onCurrentRouteClick = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = (event.target as Element).closest?.<HTMLAnchorElement>('a[href^="#/"]');
    if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
    if (!link.closest('#navigation.community-nav, #site-header .community-brand-group')) return;
    const href = link.getAttribute('href');
    if (href !== currentHash) { navigationHash = href; return; }
    // A repeated route click has no hashchange. Do not remount or refetch it.
    event.preventDefault();
    if (pendingHandoff) { pendingHandoff.reset = true; return; }
    resetToTop();
  };
  const placeCheckin = () => {
    if (!right || !checkinDock) return;
    if (root?.dataset.frameView === 'post') { checkinDock.hidden = true; return; }
    const side = right.querySelector('.community-banner-side');
    const pill = checkinDock.querySelector('.community-ck-pill') || side?.querySelector('.community-ck-pill');
    const inCalendar = root?.dataset.frameView === 'checkin';
    const target = inCalendar ? checkinDock : side;
    if (pill && target && pill.parentElement !== target) {
      const active = document.activeElement;
      const restoreFocus = active && pill.contains(active);
      target.append(pill);
      checkinDock.hidden = !inCalendar;
      if (restoreFocus) (active as HTMLElement).focus({ preventScroll: true });
    }
    checkinDock.hidden = !inCalendar || !pill;
  };
  const onBreakpoint = () => {
    if (!root) return;
    const changed = mobileLayout !== Boolean(mobile?.matches);
    const top = restoreTop ?? (changed ? lastScrollTop : readTop());
    mobileLayout = Boolean(mobile?.matches);
    placeCheckin();
    threadSidebar?.sync(root.dataset.frameView === 'post', Boolean(compact?.matches));
    // Crossing into document scrolling must not reset the page or remount a draft.
    if (changed) restoreAfterLayout(top);
  };
  const dispose = () => {
    syncRoom(null);
    levelMotion?.release(); levelMotion = null;
    resumeDecoration();
    cancelScrollRestore();
    releaseReadingHeight();
    compact?.removeEventListener('change', onBreakpoint);
    mobile?.removeEventListener('change', onBreakpoint);
    document.removeEventListener('scroll', rememberScroll, true);
    document.removeEventListener('click', onCurrentRouteClick);
    document.removeEventListener('keydown', onSearchShortcut);
    for (const event of scrollInputs) document.removeEventListener(event, onScrollInput, true);
    if (historyRestoration !== null && window.history) window.history.scrollRestoration = historyRestoration;
    historyRestoration = null;
    releaseRailFit?.(); releaseRailFit = null;
    threadSidebar?.release(); threadSidebar = null;
    showcase?.release(); showcase = null; showcaseSlot = routeSlot = null;
    navigation?.release(); navigation = null;
    releaseTrending?.(); releaseTrending = null;
    root?.remove(); root = center = right = checkinDock = null;
    currentHash = sideKey = hotKey = '';
    composeKey = '';
    document.querySelector('#site-header [data-mast-search]')?.replaceChildren();
    document.querySelector('#site-header [data-mast-boards]')?.replaceChildren();
    navigationHash = null;
    pendingHandoff = null;
    lastScrollTop = 0;
    document.body.classList.remove('community-frame-open');
    document.documentElement.classList.remove('community-frame-document');
  };
  const sync = (homeHTML: string) => {
    if (!root || !right) return;
    // The controller owns the authority/core gate. Keep the actual old route
    // and its supporting DOM together while waiting, without disabling rail
    // navigation. New scope data is installed only at the real handoff.
    if (routeSlot?.querySelector('[data-community-pending-route="true"]')) { navigation?.sync(); return; }
    if (pendingHandoff?.hash === currentHash) {
      const handoff = pendingHandoff; pendingHandoff = null;
      if (handoff.reset) resetToTop(); else restoreAfterLayout(handoff.top);
    }
    const data = fragment(homeHTML);
    const english = document.documentElement.lang.startsWith('en');
    const current = communityRoute(window.location.hash), view = current.view;
    syncRoom(view === 'teahouse' ? routeSlot?.querySelector<HTMLElement>('[data-teahouse-room]') ?? null : null);
    const activityBoard = data.querySelector<HTMLElement>('[data-frame-board]')?.dataset.frameBoard || '';
    const boardNavigation = data.querySelector<HTMLElement>('.community-boards');
    const categories = boardNavigation ? readCategories(boardNavigation) : [];
    const searchSlot = document.querySelector('#site-header [data-mast-search]');
    const isFeed = view === 'home' || view === 'board' || view === 'tag';
    const editing = view === 'new' || view === 'edit';
    const search = isFeed ? routeSlot?.querySelector('form.community-search')
      : !editing ? data.querySelector('form.community-search') : null;
    if (search && searchSlot) {
      // Background refreshes must not replace a half-entered site search.
      if (isFeed || !searchSlot.querySelector('form[data-home-search]')) {
        if (!isFeed) search.setAttribute('data-home-search', '');
        const shortcut = document.createElement('kbd');
        shortcut.setAttribute('aria-hidden', 'true');
        shortcut.textContent = 'Ctrl K';
        search.querySelector('input')?.setAttribute('aria-keyshortcuts', 'Control+k Meta+k');
        search.append(shortcut);
        searchSlot.replaceChildren(search);
      }
    } else if (!isFeed || !routeSlot?.querySelector('.community-sort')) searchSlot?.replaceChildren();
    // The simple editor requires a real board. Offer only unlocked discussion
    // boards provided by the same verified frame, never a guessed default.
    const picker = document.querySelector<HTMLElement>('#site-header [data-mast-boards]');
    if (picker) {
      const choices = !editing && boardNavigation && data.querySelector('a.community-post')
        ? categories.filter(item => !item.lock && item.href !== teahouseHref) : [];
      const nextKey = JSON.stringify(choices.map(item => [item.id, item.label]));
      if (nextKey !== composeKey || choices.length !== picker.childElementCount) {
        composeKey = nextKey;
        if (!choices.length) picker.hidePopover?.();
        picker.replaceChildren(...choices.map(item => {
          const link = document.createElement('a');
          link.href = composeHref(item.id);
          link.textContent = item.label;
          return link;
        }));
      }
    }
    const board = defaultCommunityBoards.find(item => item.id === activityBoard);
    const boardLabel = categories.find(item => item.id === activityBoard)?.label
      || (board ? english ? board.en : board.zh : '');
    const single = ['shop', 'rank', 'checkin', 'member', 'profile', 'stardust', 'inbox', 'new', 'edit', 'rules'].includes(view);
    root.dataset.frameView = view;
    root.dataset.frameLayout = single ? 'single' : 'columns';
    if (view === 'post') releaseRailFit ??= fitPostSidebar(right);
    else if (releaseRailFit) { releaseRailFit(); releaseRailFit = null; }
    const back = center!.querySelector<HTMLAnchorElement>('.community-frame-back')!;
    back.hidden = !single || view === 'shop';
    const backLabel = english ? 'Community home' : '社区首页';
    if (!back.hidden && back.textContent !== backLabel) back.replaceChildren(navigationIcon(document, ArrowLeft), backLabel);
    root.dataset.frameBoard = activityBoard;
    boards.sync(data, window.location.hash, english);
    if (view === 'home' && !routeSlot?.querySelector('.community-search-summary')) {
      showcase?.sync(data, english);
    } else if (showcaseSlot) {
      if (showcaseSlot.childElementCount) showcase?.release();
      showcaseSlot.hidden = true;
    }
    const side = data.querySelector<HTMLElement>('.community-banner-side');
    const overview = right.querySelector<HTMLElement>('[data-frame-overview]');
    if (overview) overview.hidden = view === 'post';
    if (side && overview && side.innerHTML !== sideKey) {
      sideKey = side.innerHTML;
      const existing = overview.querySelector<HTMLElement>('.community-banner-side');
      if (!existing) overview.append(side);
      else {
        // Counters update without replacing the card or an unchanged check-in button.
        for (const selector of ['.community-stats', '.community-ck-pill']) {
          const old = existing.querySelector(selector) || (selector === '.community-ck-pill' ? checkinDock?.querySelector(selector) : null);
          const next = side.querySelector(selector);
          if (old?.outerHTML === next?.outerHTML) continue;
          if (old && next) old.replaceWith(next);
          else if (next) existing.append(next);
          else old?.remove();
        }
      }
    }
    const title = overview?.querySelector('h2');
    const label = boardLabel ? english ? `${boardLabel} activity` : `${boardLabel}动态` : english ? 'Community activity' : '社区动态';
    if (title && title.textContent !== label) title.textContent = label;
    const hot = data.querySelector<HTMLElement>('.community-aside > .community-card');
    const hotSlot = right.querySelector<HTMLElement>('[data-frame-hot]');
    if (hotSlot) hotSlot.hidden = view === 'post';
    const nextHotKey = `${activityBoard}|${hot?.innerHTML || ''}`;
    if (hot && hotSlot && nextHotKey !== hotKey) {
      hotKey = nextHotKey;
      releaseTrending?.(); releaseTrending = null;
      hotSlot.replaceChildren(...hot.childNodes);
      const list = hotSlot.querySelector<HTMLOListElement>('.community-hot');
      const heading = hotSlot.querySelector('.community-card-h');
      if (list && heading) {
        const swap = document.createElement('button');
        swap.type = 'button';
        swap.dataset.trendingNext = '';
        swap.append(navigationIcon(document, RefreshCw), english ? 'More' : '换一换');
        swap.addEventListener('click', () => {
          const first = list.querySelector('li');
          const next = list.querySelector<HTMLLIElement>('li:nth-child(6)');
          if (!first || !next) return;
          const offset = Math.min(next.offsetTop - first.offsetTop, list.scrollHeight - list.clientHeight);
          list.scrollTop = list.scrollTop >= offset - 1 ? 0 : offset;
        });
        heading.querySelector('h2')?.replaceChildren(navigationIcon(document, Flame), english ? 'Trending' : '热门话题');
        heading.append(swap);
      }
      if (list && request && !list.hasAttribute('data-trending-tags')) releaseTrending = enhanceTrending(list, request, activityBoard);
      const empty = hotSlot.querySelector('.community-muted');
      if (empty?.textContent?.includes('最热的五个') || empty?.textContent?.includes('five most active')) {
        empty.textContent = english ? 'No posts yet. Up to 10 trending discussions will appear here.' : '还没有帖子。有了讨论以后，这里最多显示 10 条热门讨论。';
      }
    }
    navigation?.sync();
    placeCheckin();
    threadSidebar?.sync(view === 'post', Boolean(compact?.matches));
  };
  const render = (main: HTMLElement, html: string, homeHTML: string) => {
    if (!enabled()) { if (root) dispose(); return false; }
    const top = restoreTop ?? readTop();
    if (!root || root.parentElement !== main) {
      dispose();
      root = document.createElement('section');
      root.className = 'page community-page';
      root.dataset.communityFrame = 'stable';
      root.innerHTML = '<div class="community-layout"><div class="community-main community-frame-center" data-frame-center tabindex="-1" role="region"><a class="community-frame-back" href="#/community/home" hidden></a><div class="community-frame-checkin" data-frame-checkin hidden></div><div data-frame-showcase></div><div class="community-frame-route" data-frame-route></div></div><aside class="community-aside" data-frame-right><section class="community-card community-feed-overview" data-frame-overview><header class="community-card-h"><h2>社区动态</h2></header></section><section class="community-card" data-frame-hot></section></aside></div>';
      center = root.querySelector('[data-frame-center]');
      routeSlot = root.querySelector('[data-frame-route]');
      showcaseSlot = root.querySelector('[data-frame-showcase]');
      showcase = createSharedFeedShowcase(showcaseSlot!);
      right = root.querySelector('[data-frame-right]');
      threadSidebar = createFrameThreadSidebar(routeSlot!, right!);
      checkinDock = root.querySelector('[data-frame-checkin]');
      // An intentional user scroll takes precedence over pending restoration.
      for (const event of scrollInputs) document.addEventListener(event, onScrollInput, { passive: true, capture: true });
      main.replaceChildren(root);
      navigation = createFeedShell(root, window, { boards: boards.element });
      mobileLayout = Boolean(mobile?.matches);
      compact?.addEventListener('change', onBreakpoint);
      mobile?.addEventListener('change', onBreakpoint);
      document.addEventListener('scroll', rememberScroll, { passive: true, capture: true });
      document.addEventListener('click', onCurrentRouteClick);
      document.addEventListener('keydown', onSearchShortcut);
      // The frame owns both scroll hosts, including back/forward on mobile.
      if (window.history && 'scrollRestoration' in window.history) {
        historyRestoration = window.history.scrollRestoration;
        window.history.scrollRestoration = 'manual';
      }
      document.body.classList.add('community-frame-open');
      document.documentElement.classList.add('community-frame-document');
      levelMotion = createCommunityLevelMotion(document, request);
    }
    const nextHash = window.location.hash;
    const previous = communityRoute(currentHash), next = communityRoute(nextHash);
    // Tabs/categories change their address but still belong to the same content
    // page. Only a different page or an explicit sidebar or masthead entry starts at zero.
    const samePage = Boolean(currentHash) && previous.view === next.view
      && previous.board === next.board && previous.id === next.id;
    const changed = currentHash !== nextHash;
    const navigationEntry = navigationHash === nextHash;
    const incoming = fragment(html);
    const holding = incoming.querySelector('[data-community-pending-route="true"]');
    const existing = routeSlot!.querySelector<HTMLElement>('[data-community]');
    if (holding && existing) {
      document.querySelector('#site-header [data-mast-search]')?.replaceChildren();
      const picker = document.querySelector<HTMLElement>('#site-header [data-mast-boards]');
      picker?.hidePopover?.();
      picker?.replaceChildren();
      existing.setAttribute('data-community-pending-route', 'true');
      existing.setAttribute('aria-busy', 'true'); existing.setAttribute('inert', '');
      const active = document.activeElement;
      if (active && existing.contains(active)) (active as HTMLElement).blur();
      pendingHandoff = { hash: nextHash, reset: changed && (!samePage || navigationEntry), top };
      navigationHash = null; currentHash = nextHash;
      navigation?.sync();
      return true;
    }
    if (changed && (!samePage || navigationEntry)) releaseReadingHeight(); else preserveReadingHeight();
    navigationHash = null;
    currentHash = nextHash;
    center!.setAttribute('aria-label', document.documentElement.lang.startsWith('en') ? 'Community content' : '社区内容');
    pendingHandoff = null;
    routeSlot!.replaceChildren(incoming);
    if (changed && (!samePage || navigationEntry)) resetToTop(); else restoreAfterLayout(top);
    sync(homeHTML);
    return true;
  };
  const header = (html: string) => {
    if (!enabled()) return false;
    const bar = document.getElementById('site-header');
    const nav = document.getElementById('navigation');
    if (!bar?.querySelector('.community-brand-group') || !nav?.classList.contains('community-nav')) return false;
    const source = fragment(html);
    for (const selector of ['.community-brand-group', '.header-actions']) {
      const old = bar.querySelector(selector), next = source.querySelector(selector);
      if (old && next && levelMotionMarkup(old) !== next.outerHTML) old.replaceWith(next);
    }
    const links = source.querySelectorAll<HTMLAnchorElement>('#navigation a');
    // The live navigation is moved between the rail and compact dialog.
    // Reconcile its shop entry without replacing focus or the board section.
    const shopSelector = 'a[href="#/community/shop"]';
    const previousShop = nav.querySelector(':scope > ' + shopSelector);
    const nextShop = source.querySelector('#navigation > ' + shopSelector);
    if (previousShop && !nextShop) previousShop.remove();
    if (!previousShop && nextShop) nav.insertBefore(nextShop, nav.querySelector(':scope > a[href="#/community/rank"]'));
    const label = source.querySelector('#navigation')?.getAttribute('aria-label');
    if (label) nav.setAttribute('aria-label', label);
    for (const link of nav.querySelectorAll<HTMLAnchorElement>(':scope > a:not([data-rail-shortcut])')) {
      const next = [...links].find(next => next.getAttribute('href') === link.getAttribute('href'));
      if (!next) continue;
      const selected = next.hasAttribute('aria-current');
      if (selected) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
      // Added SVG icons have no text. Labels and unread dots can change without
      // replacing links or their navigation handlers, including the first load.
      if (link.textContent !== next.textContent) link.innerHTML = next.innerHTML;
    }
    navigation?.sync();
    return true;
  };
  return { enabled, render, sync, header, resetToTop, preserveReadingPosition, dispose, center: () => center };
}
