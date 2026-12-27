import { createFeedPublicationTime } from "./feed-publication-time.ts";

type ReversibleMove = { current: () => boolean; restore: () => void };

type BannerPlacement = { node: HTMLElement; main: HTMLElement; marker: Comment };
type OverviewPlacement = { side: HTMLElement; card: HTMLElement; title: HTMLElement; banner: HTMLElement; marker: Comment };

/** Keep the real banner and account controls, even when the controller replaces a column. */
function createFeedHeader(host: HTMLElement) {
  let banner: BannerPlacement | null = null;
  let overview: OverviewPlacement | null = null;
  const restoreOverview = () => {
    if (!overview) return;
    const { card, marker, banner: source } = overview;
    const side = card.querySelector<HTMLElement>(":scope > .community-banner-side");
    // A new summary in the source banner takes precedence over an older moved one.
    if (side && marker.parentNode === source && !source.querySelector(":scope > .community-banner-side")) marker.replaceWith(side);
    else marker.remove();
    card.remove();
    overview = null;
  };
  return {
    sync: () => {
      const layout = host.querySelector<HTMLElement>(":scope > .community-layout");
      const main = layout?.querySelector<HTMLElement>(":scope > .community-main");
      const aside = layout?.querySelector<HTMLElement>(":scope > .community-aside");
      if (!layout || !main || !aside) return;
      const outer = host.querySelector<HTMLElement>(":scope > .community-banner");
      const inner = main.querySelector<HTMLElement>(":scope > .community-banner");
      if (banner && banner.marker.parentNode !== host) {
        restoreOverview();
        banner.marker.remove();
        banner = null;
      }
      if (banner) {
        // The banner originally lived outside main: retain it when only the list
        // column changes, while always preferring a new banner supplied by the app.
        const next = outer || inner || (main !== banner.main && banner.node.parentElement === banner.main ? banner.node : null);
        if (next !== banner.node) restoreOverview();
        if (next) banner.node = next;
        else { banner.marker.remove(); banner = null; }
      }
      if (!banner) {
        const node = outer || inner;
        if (!node) return;
        const marker = host.ownerDocument.createComment("local feed banner position");
        if (node.parentElement === host) node.before(marker);
        else layout.before(marker);
        banner = { node, main, marker };
      }
      banner.main = main;
      if (main.firstElementChild !== banner.node) main.prepend(banner.node);

      const source = banner.node;
      const sideAtSource = source.querySelector<HTMLElement>(":scope > .community-banner-side");
      if (overview && (overview.banner !== source || sideAtSource || overview.marker.parentNode !== source)) restoreOverview();
      if (overview) {
        const currentSide = overview.card.querySelector<HTMLElement>(":scope > .community-banner-side");
        if (currentSide) overview.side = currentSide;
        else restoreOverview();
      }
      if (!overview) {
        const side = source.querySelector<HTMLElement>(":scope > .community-banner-side");
        if (!side) return;
        const document = host.ownerDocument;
        const marker = document.createComment("local feed summary position");
        side.before(marker);
        const card = document.createElement("section");
        card.className = "community-feed-overview community-card";
        const heading = document.createElement("header");
        heading.className = "community-card-h";
        const title = document.createElement("h2");
        heading.append(title);
        card.append(heading, side);
        overview = { side, card, title, banner: source, marker };
      }
      if (aside.firstElementChild !== overview.card) aside.prepend(overview.card);
      const title = source.querySelector("h1")?.textContent?.trim() === "Community" ? "Community activity" : "社区动态";
      if (overview.title.textContent !== title) overview.title.textContent = title;
    },
    release: () => {
      restoreOverview();
      if (!banner) return;
      const outer = host.querySelector<HTMLElement>(":scope > .community-banner");
      const main = host.querySelector<HTMLElement>(":scope > .community-layout > .community-main");
      const current = main?.querySelector<HTMLElement>(":scope > .community-banner")
        || (banner.node.parentElement === banner.main ? banner.node : null);
      if (!outer && current && banner.marker.parentNode === host) banner.marker.replaceWith(current);
      else banner.marker.remove();
      banner = null;
    },
  };
}

/** Keep the existing avatar with its author/time; markers retain their exact original positions. */
export function moveByline(topic: HTMLElement): ReversibleMove | null {
  const main = topic.querySelector<HTMLElement>(":scope > .community-topic-main");
  const meta = main?.querySelector<HTMLElement>(":scope > .community-topic-meta");
  const who = meta?.querySelector<HTMLElement>(":scope > .community-who");
  const time = meta?.querySelector<HTMLTimeElement>(":scope > time");
  if (!main || !meta || !who || !time) return null;
  const document = topic.ownerDocument;
  const avatar = topic.querySelector<HTMLElement>(":scope > .community-av");
  const board = meta.querySelector<HTMLElement>(":scope > .community-topic-board");
  const byline = document.createElement("div");
  byline.className = "community-feed-byline";
  const moved = [...(avatar ? [avatar] : []), who, ...(board ? [board] : []), time].map(node => {
    const parent = node.parentNode;
    const marker = document.createComment("local feed byline");
    node.before(marker);
    byline.append(node);
    return { node, marker, parent };
  });
  const counts = topic.querySelector<HTMLElement>(":scope > .community-topic-replies");
  const marker = document.createComment("feed counts");
  if (counts) {
    counts.before(marker);
    meta.prepend(counts);
  }
  main.prepend(byline);
  return {
    current: () => main.parentElement === topic && meta.parentElement === main
      && byline.parentElement === main && (!counts || counts.parentElement === meta)
      && moved.every(({ node, marker, parent }) => node.parentElement === byline && marker.parentNode === parent),
    restore: () => {
      for (const { node, marker } of moved) {
        // A replaced subtree can be detached; it still deserves its original DOM back.
        if (marker.parentNode) marker.replaceWith(node);
      }
      if (counts && marker.parentNode) marker.replaceWith(counts);
      byline.remove();
    },
  };
}

/** DOM reading order follows the feed's left main column and right sidebar. */
function moveMainBeforeAside(host: HTMLElement): ReversibleMove | null {
  const layout = host.querySelector<HTMLElement>(":scope > .community-layout");
  const main = layout?.querySelector<HTMLElement>(":scope > .community-main");
  const aside = layout?.querySelector<HTMLElement>(":scope > .community-aside");
  if (!layout || !main || !aside) return null;
  const children = Array.from(layout.children);
  if (children.indexOf(main) < children.indexOf(aside)) return null;
  const marker = host.ownerDocument.createComment("local feed column order");
  main.before(marker);
  aside.before(main);
  const currentMain = () => layout.querySelector<HTMLElement>(":scope > .community-main");
  return {
    current: () => layout.parentElement === host && currentMain() !== null
      && aside.parentElement === layout && marker.parentNode === layout,
    restore: () => {
      // Keep a replacement main, restoring its position without reviving old content.
      const nextMain = currentMain();
      if (nextMain && marker.parentNode === layout) marker.replaceWith(nextMain);
      else marker.remove();
    },
  };
}

/** Local to one result set. Appended rows keep the filter, a new search or sort resets it. */
function createFeedFilter(host: HTMLElement) {
  let current: HTMLElement | null = null;
  let mode = 'all';
  const apply = (list: HTMLElement, filter: string) => {
    const rows = [...list.querySelectorAll<HTMLElement>(':scope > [data-feed-index]')];
    let visible = 0;
    for (const row of rows) {
      const hide = filter !== 'all' && filter !== 'likes' && !row.hasAttribute(`data-feed-${filter}`);
      if (row.hidden !== hide) row.hidden = hide;
      if (!hide) visible++;
    }
    if (filter === 'likes' || mode === 'likes') {
      const index = (row: HTMLElement) => Number(row.dataset.feedIndex);
      rows.sort((a, b) => (filter === 'likes' ? Number(b.dataset.feedLikes) - Number(a.dataset.feedLikes) : 0)
        || index(a) - index(b));
      rows.forEach((row, i) => { if (row !== list.children[i]) list.insertBefore(row, list.children[i]); });
    }
    const empty = host.querySelector<HTMLElement>('.community-filter-empty');
    if (empty) empty.hidden = visible > 0 || !rows.length;
  };
  const choose = (filter: string) => {
    if (current) apply(current, filter);
    mode = filter;
    const button = host.querySelector<HTMLButtonElement>('.community-filter-toggle');
    if (!button) return;
    const label = button.querySelector('span')!;
    button.toggleAttribute('data-active', mode !== 'all');
    for (const choice of host.querySelectorAll<HTMLElement>('[data-feed-choice]')) {
      const active = choice.dataset.feedChoice === mode;
      choice.setAttribute('aria-pressed', String(active));
      if (active) label.textContent = mode === 'all' ? button.dataset.label! : choice.querySelector('span')!.textContent;
    }
  };
  const click = (event: Event) => {
    const target = (event.target as Element).closest('button');
    if (!target) return;
    const dialog = host.querySelector<HTMLDialogElement>('.community-filter-dialog');
    if (!dialog) return;
    if (target.matches('.community-filter-toggle')) dialog.showModal();
    else if (dialog.contains(target)) {
      if (target.dataset.feedChoice) choose(target.dataset.feedChoice);
      dialog.close();
    }
  };
  const closeOnEscape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    const dialog = host.querySelector<HTMLDialogElement>('.community-filter-dialog[open]');
    if (!dialog) return;
    event.preventDefault(); // The global Escape shortcut would otherwise navigate away.
    dialog.close();
  };
  host.addEventListener('click', click);
  host.addEventListener('keydown', closeOnEscape);
  return {
    sync() {
      const button = host.querySelector<HTMLButtonElement>('.community-filter-toggle');
      const list = button && host.querySelector<HTMLElement>('.community-results .community-topics');
      if (button && button.disabled !== !list) button.disabled = !list;
      if (current !== list) {
        if (mode !== 'all') choose('all');
        current = list;
      } else if (list && mode !== 'all') apply(list, mode);
    },
    release() {
      host.removeEventListener('click', click);
      host.removeEventListener('keydown', closeOnEscape);
      host.querySelector<HTMLDialogElement>('.community-filter-dialog[open]')?.close();
      if (mode !== 'all') choose('all');
    },
  };
}

/** Reuses the community runtime's observer; a stable sync performs no DOM mutations. */
export function createFeedLayout(host: HTMLElement): { sync: () => void; release: () => void } {
  const bylines = new Map<HTMLElement, ReversibleMove>();
  const header = createFeedHeader(host);
  const filter = createFeedFilter(host);

  const publicationTime = createFeedPublicationTime(host);
  let columns: ReversibleMove | null = null;
  return {
    sync: () => {
      if (columns && !columns.current()) {
        columns.restore();
        columns = null;
      }
      columns ??= moveMainBeforeAside(host);
      if (host.dataset.community === 'home') header.sync();
      filter.sync();
      for (const [topic, byline] of bylines) {
        if (host.contains(topic) && byline.current()) continue;
        byline.restore();
        bylines.delete(topic);
      }
      for (const topic of host.querySelectorAll<HTMLElement>(".community-topic")) {
        if (bylines.has(topic)) continue;
        const byline = moveByline(topic);
        if (byline) bylines.set(topic, byline);
      }
      publicationTime.sync();
    },
    release: () => {
      filter.release();
      publicationTime.release();
      for (const byline of bylines.values()) byline.restore();
      bylines.clear();
      header.release();
      columns?.restore();
      columns = null;
    },
  };
}
