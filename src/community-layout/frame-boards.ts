import { communityBoardDrawings } from '../community-board-drawings.ts';
import { Images, MessageCircleQuestion, type IconNode } from 'lucide';
import { defaultCommunityBoards } from '../community.ts';
import { readCategories } from './board-links.ts';
import { navigationIcon } from './feed-shell.ts';
import { sidebarCommunityBoards } from './sidebar-boards.ts';

const boardIcons = new Map<string, IconNode>(Object.entries(communityBoardDrawings));
const railTints = new Map([
  ['showcase', '#ad593f'], ['qa', '#548378'], ['tools', '#5879a4'],
  ['moments', '#967342'], ['meta', '#88689b'],
]);
const railIcons = new Map<string, IconNode>([['showcase', Images], ['qa', MessageCircleQuestion]]);

/** The same authorized board links as the homepage, with stable navigation nodes. */
export function createFrameBoards(document: Document) {
  const nav = document.createElement('div');
  nav.setAttribute('role', 'group');
  nav.dataset.frameBoards = '';
  nav.className = 'community-frame-boards';
  const title = document.createElement('h2');
  const allBoards = document.createElement('a');
  allBoards.href = '#/community/boards';
  title.append(allBoards);
  nav.append(title);
  const campusGroup = document.createElement('details');
  campusGroup.className = 'community-frame-campuses';
  campusGroup.open = true;
  const campusTitle = document.createElement('summary');
  campusGroup.append(campusTitle);
  let key = '';
  const iconNames = new WeakMap<HTMLAnchorElement, string>();
  return {
    element: nav,
    sync(source: ParentNode, hash: string, english: boolean) {
      const boards = source.querySelector<HTMLElement>('.community-boards');
      const categories = boards ? readCategories(boards) : [];
      const news = categories.find(item => item.id === boards?.dataset.newsBoard && !item.lock);
      // Partner boards are ordinary discussions, grouped only in navigation.
      const campuses = categories.filter(item => item !== news && item.id.startsWith('campus-'));
      const items = sidebarCommunityBoards(categories.filter(item => item !== news && !item.id.startsWith('campus-')));
      if (news) {
        if (nav.dataset.newsHref !== news.href) nav.dataset.newsHref = news.href;
      } else if (nav.hasAttribute('data-news-href')) delete nav.dataset.newsHref;
      const label = english ? 'Boards' : '社区版块';
      const hint = english ? 'View all boards' : '查看所有版块';
      if (allBoards.textContent !== label) allBoards.textContent = label;
      if (allBoards.title !== hint) allBoards.title = hint;
      if (nav.getAttribute('aria-label') !== label) nav.setAttribute('aria-label', label);
      const nextKey = JSON.stringify([items, campuses, english]);
      if (key !== nextKey) {
        key = nextKey;
        const focused = document.activeElement;
        const wasFocused = Boolean(focused && nav.contains(focused));
        const existing = new Map([...nav.querySelectorAll<HTMLAnchorElement>(':scope > a, :scope > details > a')].map(link => [link.getAttribute('href'), link]));
        const retained = new Set<HTMLAnchorElement>();
        const syncLinks = (parent: HTMLElement, links: typeof items) => links.forEach((item, index) => {
          const link = existing.get(item.href) || document.createElement('a');
          link.toggleAttribute('data-vip-board', item.id === 'vip');
          if (link.getAttribute('href') !== item.href) link.setAttribute('href', item.href);
          let text = [...link.childNodes].find(node => node.nodeType === 3) as Text | undefined;
          if (!text) { text = document.createTextNode(item.label); link.append(text); }
          else if (text.data !== item.label) text.data = item.label;
          const color = item.color, lightColor = item.lightColor;
          if (link.style.getPropertyValue('--board') !== color) link.style.setProperty('--board', color);
          if (link.style.getPropertyValue('--board-light') !== lightColor) link.style.setProperty('--board-light', lightColor);
          const original = defaultCommunityBoards.find(board => board.id === item.id);
          const tint = original?.color === color && original.lightColor === lightColor ? railTints.get(item.id) : undefined;
          if (tint) link.style.setProperty('--board-tint', tint);
          else link.style.removeProperty('--board-tint');
          const iconName = item.icon;
          if (iconNames.get(link) !== iconName) {
            link.querySelector('.community-frame-board-icon')?.remove();
            const drawing = (original?.icon === iconName && railIcons.get(item.id)) || boardIcons.get(iconName);
            if (drawing) {
              const icon = navigationIcon(document, drawing);
              icon.classList.add('community-frame-board-icon');
              link.prepend(icon);
            }
            iconNames.set(link, iconName);
          }
          let lock = link.querySelector<HTMLElement>(':scope > .community-feed-category-lock');
          if (item.lock) {
            if (!lock) { lock = document.createElement('span'); lock.className = 'community-feed-category-lock'; lock.textContent = 'VIP'; link.append(lock); }
            if (lock.getAttribute('aria-label') !== item.lock) lock.setAttribute('aria-label', item.lock);
          } else lock?.remove();
          retained.add(link);
          if (parent.children[index + 1] !== link) parent.insertBefore(link, parent.children[index + 1] || null);
        });
        syncLinks(nav, items);
        if (campuses.length) {
          const name = english ? 'Campuses' : '大学校区';
          if (campusTitle.textContent !== name) campusTitle.textContent = name;
          if (campusGroup.parentNode !== nav) nav.append(campusGroup);
          syncLinks(campusGroup, campuses);
        } else campusGroup.remove();
        for (const link of existing.values()) if (!retained.has(link)) link.remove();
        // Moving a focused anchor can blur it in some browsers. Restore only
        // that existing node, without scrolling or replacing its listeners.
        if (wasFocused && document.activeElement !== focused) {
          if (focused?.isConnected) (focused as HTMLElement).focus({ preventScroll: true });
          else allBoards.focus({ preventScroll: true });
        }
      }
      const selected = hash.split('?')[0].replace('#/community/new/', '#/community/boards/');
      for (const link of nav.querySelectorAll('a')) {
        if (link.getAttribute('href') === selected) {
          if (link.getAttribute('aria-current') !== 'page') link.setAttribute('aria-current', 'page');
        } else if (link.hasAttribute('aria-current')) link.removeAttribute('aria-current');
      }
    },
  };
}
