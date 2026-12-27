import { House, LayoutGrid, Bookmark, Newspaper, Coffee, Headphones, ScrollText, CalendarCheck, Store, Trophy, ShieldCheck, X, Plus, type IconNode } from "lucide";
import { vipContactURL as authorContactURL } from '../vip-book-prompt.mjs';

type FeedShellMedia = {
  readonly matches: boolean;
  addEventListener: (type: "change", listener: EventListener) => void;
  removeEventListener: (type: "change", listener: EventListener) => void;
};
export type FeedShellWindow = { matchMedia?: (query: string) => FeedShellMedia };

type NavigationMove = {
  header: HTMLElement;
  layout: HTMLElement;
  nav: HTMLElement;
  rail: HTMLElement;
  marker: Comment;
  dialog?: HTMLDialogElement;
  originalHeaderFlag: string | null;
  icons: Map<HTMLAnchorElement, { href: string; node: SVGElement }>;
  omittedBoard: { link: HTMLAnchorElement; marker: Comment } | null;
  guidelines: { link: HTMLAnchorElement; marker: Comment } | null;
};

const navigationIcons = new Map<string, IconNode>([
  ["#/community/home", House],
  ["#/community/boards", LayoutGrid],
  ["#/community/checkin", CalendarCheck],
  ["#/community/shop", Store],
  ["#/community/rank", Trophy],
  ["#/community/rules", ScrollText],
]);

/** Use the host document so this enhancement also works in isolated preview documents. */
export function navigationIcon(document: Document, drawing: IconNode): SVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const attributes = {
    class: "ui-icon community-feed-nav-icon", "aria-hidden": "true", focusable: "false",
    viewBox: "0 0 24 24", width: "24", height: "24", fill: "none", stroke: "currentColor",
    "stroke-width": "1.6", "stroke-linecap": "round", "stroke-linejoin": "round",
  };
  for (const [name, value] of Object.entries(attributes)) svg.setAttribute(name, value);
  for (const [tag, attributes] of drawing) {
    const shape = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attributes)) shape.setAttribute(name, String(value));
    svg.append(shape);
  }
  return svg;
}

function updateNavigationIcons(move: NavigationMove): void {
  for (const [link, { href, node }] of move.icons) {
    if (link.parentNode === move.nav && link.getAttribute("href") === href && node.parentNode === link) continue;
    node.remove();
    move.icons.delete(link);
  }
  for (const link of move.nav.querySelectorAll<HTMLAnchorElement>(":scope > a[href]")) {
    if (move.icons.has(link)) continue;
    const href = link.getAttribute("href")!;
    const drawing = navigationIcons.get(href);
    if (!drawing || (link.classList.contains('community-nav-guidelines') && !move.dialog)) continue;
    const node = navigationIcon(move.nav.ownerDocument, drawing);
    link.prepend(node);
    move.icons.set(link, { href, node });
  }
}

function focusedWithin(node: HTMLElement): HTMLElement | null {
  const active = node.ownerDocument.activeElement;
  return active && node.contains(active) ? active as HTMLElement : null;
}

/** The real board strip already supplies these destinations in the desktop feed. */
function omitDuplicateBoard(move: NavigationMove): void {
  if (move.omittedBoard && move.omittedBoard.marker.parentNode !== move.nav) {
    move.omittedBoard.marker.remove();
    move.omittedBoard = null;
  }
  const link = move.nav.querySelector<HTMLAnchorElement>(':scope > a[href="#/community/boards"]');
  if (!link) return;
  // If the app supplied a new link, it owns the new restore point.
  move.omittedBoard?.marker.remove();
  const active = focusedWithin(link);
  const marker = move.nav.ownerDocument.createComment("local feed boards position");
  link.replaceWith(marker);
  move.omittedBoard = { link, marker };
  if (active) move.nav.querySelector<HTMLElement>(':scope > a[aria-current="page"], :scope > a[href="#/community/home"]')?.focus({ preventScroll: true });
}

function restoreBoard(move: NavigationMove): void {
  const omitted = move.omittedBoard;
  if (!omitted) return;
  if (omitted.marker.parentNode === move.nav && !move.nav.querySelector(':scope > a[href="#/community/boards"]')) omitted.marker.replaceWith(omitted.link);
  else omitted.marker.remove();
  move.omittedBoard = null;
}

/** Restore only the original slot; a rebuilt header owns its replacement nav. */
function restore(move: NavigationMove): void {
  const { header, nav, rail, marker, originalHeaderFlag } = move;
  const active = focusedWithin(nav) || focusedWithin(rail);
  if (move.dialog) {
    if (move.dialog.open) move.dialog.close();
    move.dialog.remove();
    nav.classList.remove('open');
    nav.querySelector(':scope > .community-frame-boards')?.remove();
    delete nav.dataset.inkNav;
  }
  for (const shortcut of nav.querySelectorAll('[data-rail-shortcut]')) shortcut.remove();
  if (move.guidelines) {
    const { link, marker } = move.guidelines;
    link.querySelector('.community-feed-nav-icon')?.remove();
    if (marker.parentNode === nav && !nav.querySelector('.community-nav-guidelines')) marker.replaceWith(link);
    else marker.remove();
    move.guidelines = null;
  }
  restoreBoard(move);
  for (const { node } of move.icons.values()) node.remove();
  move.icons.clear();
  const replacement = header.querySelector<HTMLElement>(":scope > #navigation");
  const activeHref = active?.closest<HTMLAnchorElement>("a[href]")?.getAttribute("href");
  const replacementFocus = activeHref && replacement
    ? Array.from(replacement.querySelectorAll<HTMLAnchorElement>("a[href]"))
      .find(link => link.getAttribute("href") === activeHref)
    : undefined;
  if (marker.parentNode === header && !replacement) marker.replaceWith(nav);
  else marker.remove();
  rail.remove();
  if (header.getAttribute("data-feed-shell") === "true") {
    if (originalHeaderFlag === null) header.removeAttribute("data-feed-shell");
    else header.setAttribute("data-feed-shell", originalHeaderFlag);
  }
  if (active?.isConnected) active.focus({ preventScroll: true });
  else if (replacementFocus?.isConnected) replacementFocus.focus({ preventScroll: true });
}

function createMenuDialog(header: HTMLElement): HTMLDialogElement {
  const document = header.ownerDocument;
  const dialog = document.createElement('dialog');
  dialog.className = 'community-nav-dialog';
  dialog.setAttribute('aria-labelledby', 'community-nav-title');
  const top = document.createElement('div');
  const title = document.createElement('h2');
  title.id = 'community-nav-title';
  const close = document.createElement('button');
  close.type = 'button';
  close.append(navigationIcon(document, X));
  const dismiss = () => header.querySelector<HTMLButtonElement>('button[data-action="menu"][aria-expanded="true"]')?.click();
  close.addEventListener('click', dismiss);
  dialog.addEventListener('cancel', event => { event.preventDefault(); dismiss(); });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dismiss();
  });
  top.append(title, close);
  dialog.append(top);
  return dialog;
}

/** One set of links follows the reader between the left column and the compact menu. */
function syncReaderNavigation(move: NavigationMove, boards: HTMLElement, compact: boolean) {
  const { header, nav, rail, layout, marker } = move;
  const document = nav.ownerDocument;
  const dialog = move.dialog ??= createMenuDialog(header);
  const menu = header.querySelector<HTMLButtonElement>('button[data-action="menu"]');
  const active = focusedWithin(nav);
  const english = nav.querySelector('a[href="#/community/home"]')?.textContent?.trim() === 'Home';
  const title = english ? 'Navigation' : '导航';
  const heading = dialog.querySelector('h2')!;
  if (heading.textContent !== title) {
    heading.textContent = title;
    dialog.querySelector('button')!.setAttribute('aria-label', english ? 'Close menu' : '关闭菜单');
  }
  if (compact && nav.parentElement !== dialog) {
    marker.after(dialog);
    dialog.append(nav);
    rail.remove();
    header.removeAttribute('data-feed-shell');
    if (nav.classList.contains('open')) dialog.showModal();
    else if (active) menu?.focus({ preventScroll: true });
  } else if (!compact && nav.parentElement !== rail) {
    if (dialog.open) dialog.close();
    nav.classList.remove('open');
    menu?.setAttribute('aria-expanded', 'false');
    menu?.setAttribute('aria-label', english ? 'Open menu' : '打开菜单');
    dialog.remove();
    rail.append(nav);
    layout.prepend(rail);
    header.setAttribute('data-feed-shell', 'true');
  }
  // Account refreshes can replace the header button while the menu stays open.
  if (dialog.open && menu && menu.getAttribute('aria-expanded') !== 'true') {
    menu.setAttribute('aria-expanded', 'true');
    menu.setAttribute('aria-label', english ? 'Close menu' : '关闭菜单');
  }
  if (!nav.hasAttribute('data-ink-nav')) nav.dataset.inkNav = '';
  updateNavigationIcons(move);
  const saved = header.querySelector('.header-actions a[href="#/community/bookmarks"]');
  const management = header.querySelector('.header-actions a[role="menuitem"][href^="#/community/manage"]');
  const vip = boards.querySelector<HTMLAnchorElement>(':scope > a[data-vip-board]');
  const vipLabel = vip && [...vip.childNodes].find(node => node.nodeType === 3)?.textContent;
  const rules = nav.querySelector<HTMLAnchorElement>(':scope > .community-nav-guidelines');
  const selected = document.location.hash.split('?')[0].replace('#/community/new/', '#/community/boards/');
  const ordered: HTMLElement[] = [];
  const addShortcut = (key: string, href: string | null | undefined, label: string, drawing: IconNode) => {
    let link = nav.querySelector<HTMLAnchorElement>('[data-rail-shortcut="' + key + '"]');
    if (!href) { link?.remove(); return; }
    if (!link) {
      link = document.createElement('a');
      link.dataset.railShortcut = key;
      link.append(navigationIcon(document, drawing), label);
      if (key === 'contact') {
        link.className = 'community-feed-contact';
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      }
    }
    if (link.childNodes[1].textContent !== label) link.childNodes[1].textContent = label;
    if (key === 'vip') {
      let badge = link.querySelector('span');
      if (!badge) { badge = document.createElement('span'); badge.textContent = 'VIP'; link.append(badge); }
      const hint = vip?.querySelector('[aria-label]')?.getAttribute('aria-label') || 'VIP';
      if (badge.getAttribute('aria-label') !== hint) badge.setAttribute('aria-label', hint);
    }
    if (link.getAttribute('href') !== href) link.setAttribute('href', href);
    if (selected === href) {
      if (!link.hasAttribute('aria-current')) link.setAttribute('aria-current', 'page');
    } else if (link.hasAttribute('aria-current')) link.removeAttribute('aria-current');
    ordered.push(link);
  };
  const primary = [...nav.querySelectorAll<HTMLAnchorElement>(':scope > a:not([data-rail-shortcut], .community-nav-guidelines)')];
  const landing = primary.filter(link => link.hash === '#/community/home' || link.hash === '#/community/boards');
  ordered.push(...landing);
  addShortcut('news', boards.dataset.newsHref, english ? 'AI news' : 'AI 速递', Newspaper);
  addShortcut('saved', saved?.getAttribute('href'), english ? 'Bookmarks' : '我的收藏', Bookmark);
  addShortcut('vip', vipLabel && vip?.getAttribute('href'), vipLabel || '', Coffee);
  ordered.push(...primary.filter(link => !landing.includes(link)), boards);
  addShortcut('management', management?.getAttribute('href'), english ? 'Management' : '社区管理台', ShieldCheck);
  if (rules) ordered.push(rules);
  addShortcut('contact', rules && authorContactURL, english ? 'Contact staff' : '联系站务', Headphones);
  for (const [index, item] of ordered.entries()) {
    if (nav.children[index] !== item) nav.insertBefore(item, nav.children[index] ?? null);
  }
  if (selected.startsWith('#/community/boards/')) {
    nav.querySelector(':scope > a[href="#/community/boards"][aria-current]')?.removeAttribute('aria-current');
  }
  if (active?.isConnected && (!compact || dialog.open) && document.activeElement !== active) active.focus({ preventScroll: true });
}

function updateRailLinks(move: NavigationMove, main: HTMLElement): void {
  const active = focusedWithin(move.rail);
  const post = main.querySelector<HTMLAnchorElement>('a.community-post[href]');
  const english = post ? post.textContent?.trim() === "New post"
    : move.nav.querySelector("a")?.textContent?.trim() === "Home";
  let compose = move.rail.querySelector<HTMLAnchorElement>(":scope > .community-feed-rail-compose");
  if (!post) compose?.remove();
  else {
    if (!compose) {
      compose = move.rail.ownerDocument.createElement("a");
      compose.className = "community-feed-rail-compose";
      move.rail.append(compose);
    }
    const href = post.getAttribute("href")!;
    const label = english ? "Publish" : "发布讨论";
    if (compose.getAttribute("href") !== href) compose.setAttribute("href", href);
    let text = compose.querySelector<HTMLElement>('[data-compose-label]');
    if (!text) {
      const plus = navigationIcon(move.rail.ownerDocument, Plus);
      plus.classList.remove('community-feed-nav-icon');
      plus.classList.add('community-compose-icon');
      text = move.rail.ownerDocument.createElement('span');
      text.dataset.composeLabel = '';
      compose.replaceChildren(plus, text);
    }
    if (text.textContent !== label) text.textContent = label;
  }
  let back = move.rail.querySelector<HTMLAnchorElement>(":scope > .community-feed-return");
  if (!back) {
    back = move.rail.ownerDocument.createElement("a");
    back.className = "community-feed-return";
    back.setAttribute("href", "#/home");
    move.rail.append(back);
  }
  const backLabel = english ? "Back to main site" : "返回主站";
  if (back.textContent !== backLabel) back.textContent = backLabel;
  const source = move.nav.querySelector<HTMLAnchorElement>(':scope > .community-nav-guidelines');
  if (move.guidelines && (move.guidelines.marker.parentNode !== move.nav || source)) {
    move.guidelines.link.remove();
    move.guidelines.marker.remove();
    move.guidelines = null;
  }
  if (source) {
    const marker = move.rail.ownerDocument.createComment('community guidelines menu position');
    source.before(marker);
    move.guidelines = { link: source, marker };
  }
  let contact = move.rail.querySelector<HTMLAnchorElement>('.community-feed-contact');
  if (move.guidelines) {
    if (!contact) {
      contact = move.rail.ownerDocument.createElement('a');
      contact.className = 'community-feed-contact';
      contact.href = authorContactURL;
      contact.target = '_blank';
      contact.rel = 'noopener noreferrer';
      back.before(contact);
    }
    const contactLabel = english ? 'Contact staff' : '联系站务';
    if (contact.textContent !== contactLabel) contact.replaceChildren(navigationIcon(move.rail.ownerDocument, Headphones), contactLabel);
    const link = move.guidelines.link;
    if (link.nextElementSibling !== contact) contact.before(link);
    const label = english ? 'Guidelines' : '社区公约';
    if (link.textContent !== label) link.textContent = label;
    if (!link.querySelector('svg')) link.prepend(navigationIcon(move.rail.ownerDocument, ScrollText));
    const selected = Boolean(main.querySelector('[data-community="rules"]'));
    if (selected && !link.hasAttribute('aria-current')) link.setAttribute('aria-current', 'page');
    else if (!selected) link.removeAttribute('aria-current');
  } else contact?.remove();
  const footerStart = move.guidelines?.link || back;
  if (compose?.isConnected && compose.nextElementSibling !== footerStart) footerStart.before(compose);
  if (active?.isConnected && move.rail.ownerDocument.activeElement !== active) active.focus({ preventScroll: true });
}

/** The app owns the original navigation and every route. */
export function createFeedShell(host: HTMLElement, window: FeedShellWindow, { boards }: { boards?: HTMLElement } = {}): { sync: () => void; release: () => void } {
  const document = host.ownerDocument;
  const narrow = window.matchMedia?.(boards ? '(max-width: 840px)' : '(max-width: 1200px)');
  let move: NavigationMove | null = null;
  let released = false;
  const clear = () => { if (move) restore(move); move = null; };
  const sync = () => {
    if (released) return;
    const header = document.getElementById("site-header");
    const layout = host.querySelector<HTMLElement>(":scope > .community-layout");
    const main = layout?.querySelector<HTMLElement>(":scope > .community-main");
    const ready = Boolean(narrow && (boards || !narrow.matches) && host.isConnected && header && layout && main);
    if (move && (!ready || header !== move.header || layout !== move.layout
      || move.marker.parentNode !== header || !move.nav.isConnected
      || header?.querySelector(":scope > #navigation"))) clear();
    if (!ready || !header || !layout || !main) return;
    if (!move) {
      const nav = header.querySelector<HTMLElement>(":scope > #navigation.community-nav");
      if (!nav) return;
      const active = focusedWithin(nav);
      const marker = document.createComment("local feed navigation");
      const rail = document.createElement("aside");
      rail.className = "community-feed-rail";
      move = { header, layout, nav, rail, marker, originalHeaderFlag: header.getAttribute("data-feed-shell"), icons: new Map(), omittedBoard: null, guidelines: null };
      nav.before(marker);
      if (!boards) {
        rail.append(nav);
        main.before(rail);
        header.setAttribute("data-feed-shell", "true");
        if (active?.isConnected) active.focus({ preventScroll: true });
      }
    }
    if (boards) return syncReaderNavigation(move, boards, Boolean(narrow?.matches));
    omitDuplicateBoard(move);
    updateNavigationIcons(move);
    updateRailLinks(move, main);
  };
  const onBreakpoint: EventListener = () => sync();
  narrow?.addEventListener("change", onBreakpoint);
  return {
    sync,
    release: () => {
      if (released) return;
      released = true;
      narrow?.removeEventListener("change", onBreakpoint);
      clear();
    },
  };
}
