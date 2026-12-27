import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import postcss from 'postcss';
import { createStableCommunityFrame } from '../../src/community-layout/stable-frame.ts';

interface TestWindow extends Window { close(): void; Event: typeof Event }
const { JSDOM } = createRequire(import.meta.url)('jsdom') as { JSDOM: new (html: string, options: { url: string }) => { window: TestWindow } };
const header = '<header id="site-header" class="community-header"><div class="community-brand-group">社区</div><nav id="navigation" class="nav community-nav"><a href="#/community/home">首页</a><a href="#/community/shop">商店</a><a href="#/community/checkin">签到</a></nav><div class="header-actions"><button class="menu-button">菜单</button></div></header>';
const summary = '<div class="community-banner-side"><dl class="community-stats"><dd>22</dd></dl><div class="community-ck-pill"><button data-action="community-checkin">签到</button></div></div>';
const content = '<section class="community-page" data-community="compose"><form><textarea>未发布的草稿</textarea></form></section>';

function viewport(window: TestWindow) {
  let width = 1600;
  const queries = new Map<string, { matches: boolean; listeners: Set<EventListenerOrEventListenerObject> }>();
  const matches = (query: string) => {
    const max = /max-width:\s*(\d+)px/.exec(query);
    return Boolean(max && width <= Number(max[1]));
  };
  window.matchMedia = (query: string) => {
    if (!queries.has(query)) queries.set(query, { matches: matches(query), listeners: new Set() });
    const entry = queries.get(query)!;
    return {
      get matches() { return entry.matches; }, media: query, onchange: null,
      addEventListener: (_type: string, listener: EventListenerOrEventListenerObject | null) => { if (listener) entry.listeners.add(listener); },
      removeEventListener: (_type: string, listener: EventListenerOrEventListenerObject | null) => { if (listener) entry.listeners.delete(listener); },
      addListener: () => {}, removeListener: () => {}, dispatchEvent: () => true,
    };
  };
  return (next: number) => {
    width = next;
    const changed = [...queries].filter(([query, entry]) => entry.matches !== matches(query));
    // Browsers update all query states before dispatching the change events.
    for (const [query, entry] of changed) entry.matches = matches(query);
    for (const [, entry] of changed) for (const listener of [...entry.listeners]) {
      const event = new Event('change');
      if (typeof listener === 'function') listener(event); else listener.handleEvent(event);
    }
  };
}

test('resizing retains the draft, navigation and a single usable check-in action', () => {
  const { window } = new JSDOM(`${header}<main></main>`, { url: 'http://localhost:4212/#/community/new/qa' });
  const resize = viewport(window), document = window.document;
  const frame = createStableCommunityFrame(document, window);
  frame.render(document.querySelector('main')!, content, summary);
  const form = document.querySelector('form'), nav = document.getElementById('navigation');
  const button = document.querySelector<HTMLButtonElement>('[data-action="community-checkin"]')!;
  let clicks = 0;
  button.addEventListener('click', () => clicks++);
  frame.center()!.scrollTop = 260;
  frame.center()!.dispatchEvent(new window.Event('scroll'));
  for (const width of [1240, 1100, 1000, 800, 701, 700, 390, 800, 1100, 1600]) {
    if (width === 700) frame.center()!.scrollTop = 0; // CSS removes the old scrolling box before the media event.
    if (width === 390) document.body.scrollTop = 160; // Main-site body overflow can leave a separate old offset.
    resize(width);
    assert.equal(document.querySelector('form'), form, `draft survives at ${width}`);
    assert.equal(document.getElementById('navigation'), nav);
    assert.equal(document.querySelectorAll('[data-action="community-checkin"]').length, 1);
    assert.equal(document.querySelector('[data-action="community-checkin"]'), button);
    assert.ok(button.closest('[data-frame-right]'), 'a draft must never acquire the check-in strip');
    assert.ok(nav?.closest(width <= 840 ? '#site-header .community-nav-dialog' : '.community-feed-rail'), `navigation location at ${width}`);
    assert.equal(width <= 700 ? document.documentElement.scrollTop : frame.center()!.scrollTop, 260, `reading position at ${width}`);
    if (width > 700) assert.equal(document.documentElement.scrollTop, 0, 'desktop does not retain the former mobile document offset');
    if (width > 700) assert.equal(document.body.scrollTop, 0, 'desktop does not retain a former body offset either');
    frame.sync(summary); // Normal data refresh cannot re-add a duplicate in the hidden rail.
    button.click();
  }
  assert.equal(clicks, 10);
  assert.equal(frame.center()!.scrollTop, 260, 'returning from mobile retains the reading position');
  resize(1000);
  frame.sync(summary.replace('<button data-action="community-checkin">签到</button>', '<a href="#/community/checkin">已签到</a>'));
  assert.match(document.querySelector('[data-frame-right]')!.textContent!, /已签到/);
  assert.equal(document.querySelector('[data-action="community-checkin"]'), null);
  resize(1600);
  assert.match(document.querySelector('[data-frame-right]')!.textContent!, /已签到/);
  frame.dispose(); resize(390); window.close();
});

test('scrolling stays available and invisible when changing scroll hosts at mobile breakpoints', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { window } = new JSDOM(`${header}<main></main>`, { url: 'http://localhost:4213/#/community/home' });
  const resize = viewport(window), document = window.document;
  const frame = createStableCommunityFrame(document, window);
  try {
    frame.render(document.querySelector('main')!, content, summary);
    const center = frame.center()!;
    const root = document.documentElement;
    center.scrollTop = 260;
    center.dispatchEvent(new window.Event('scroll'));
    assert.equal(center.dataset.frameScrolling, undefined);
    resize(390);
    assert.equal(center.dataset.frameScrolling, undefined);
    document.dispatchEvent(new window.Event('scroll'));
    assert.equal(root.dataset.frameScrolling, undefined, 'breakpoint restoration does not reveal the document scrollbar');
    root.scrollTop = 320;
    document.dispatchEvent(new window.Event('scroll'));
    assert.equal(root.dataset.frameScrolling, undefined);
    assert.equal(center.dataset.frameScrolling, undefined);
    t.mock.timers.tick(5000);
    assert.equal(root.dataset.frameScrolling, undefined);
    root.scrollTop = 360;
    document.dispatchEvent(new window.Event('scroll'));
    assert.equal(root.dataset.frameScrolling, undefined);
    resize(1600);
    assert.equal(root.dataset.frameScrolling, undefined);
    assert.equal(center.scrollTop, 360);
    center.dispatchEvent(new window.Event('scroll'));
    assert.equal(center.dataset.frameScrolling, undefined);
    center.scrollTop = 400;
    center.dispatchEvent(new window.Event('scroll'));
    assert.equal(center.dataset.frameScrolling, undefined);
    frame.dispose();
    assert.equal(center.dataset.frameScrolling, undefined);
    assert.equal(root.dataset.frameScrolling, undefined);
  } finally { frame.dispose(); window.close(); }
});

test('post information follows the visible rail and retains original controls, focus and reply draft when resizing', () => {
  const { window } = new JSDOM(`${header}<main></main>`, { url: 'http://localhost:4213/#/post/example' });
  const resize = viewport(window), document = window.document;
  const frame = createStableCommunityFrame(document, window);
  try {
    frame.render(document.querySelector('main')!, '<section data-community="post"><div class="community-post-grid"><article class="community-thread"><form><textarea>回复草稿</textarea></form></article><aside class="community-post-side"><section class="community-card"><button data-action="community-follow">关注</button></section></aside></div></section>', summary);
    const side = document.querySelector('.community-post-side')!;
    const follow = side.querySelector<HTMLButtonElement>('button')!;
    const draft = document.querySelector('textarea');
    let clicks = 0;
    follow.addEventListener('click', () => clicks++);
    follow.focus();
    for (const width of [1100, 1050, 390, 1600, 1051]) {
      resize(width);
    assert.ok(side.closest(width <= 1050 ? '[data-frame-center]' : '[data-frame-right]'), 'post information remains accessible at ' + width);
      assert.equal(document.querySelectorAll('.community-post-side').length, 1);
      assert.equal(document.activeElement, follow);
      assert.equal(document.querySelector('textarea'), draft);
      assert.equal(draft!.value, '回复草稿');
      assert.equal(document.querySelector<HTMLElement>('[data-frame-checkin]')!.hidden, true, 'post routes do not reintroduce generic activity controls');
      follow.click();
    }
    assert.equal(clicks, 5);
  } finally { frame.dispose(); window.close(); }
});

test('the formal stylesheet cascade collapses right first, narrows left next, and keeps center until mobile', async () => {
  const files = ['styles-foundation.css', 'styles-reading.css', 'styles-content.css', 'styles-blog.css', 'styles-controls.css'];
  const { composeCommunityStyles } = await import('../../scripts/compose-community-styles.mjs');
  const css = (await Promise.all(files.map(file => readFile(new URL(`../../src/${file}`, import.meta.url), 'utf8')))).join('\n') + '\n' + await composeCommunityStyles();
  for (const width of [1600, 1251, 1250, 1241, 1240, 1100, 1051, 1050, 1000, 900, 841, 840, 800, 701, 700, 390, 320]) {
    const sheet = postcss.parse(css);
    sheet.walkAtRules('media', rule => {
      const max = /max-width:\s*(\d+)px/.exec(rule.params), min = /min-width:\s*(\d+)px/.exec(rule.params);
      if ((!max && !min) || (max && width > Number(max[1])) || (min && width < Number(min[1]))) rule.remove();
      else rule.replaceWith(...rule.nodes!);
    });
    sheet.walkAtRules('container', rule => { rule.remove(); });
    const { window } = new JSDOM(`<style>${sheet}</style>${header}<main></main>`, { url: 'http://localhost:4212/#/community/home' });
    const resize = viewport(window); resize(width);
    const frame = createStableCommunityFrame(window.document, window);
    frame.render(window.document.querySelector('main')!, content, summary);
    const layout = window.getComputedStyle(window.document.querySelector('[data-community-frame] > .community-layout')!);
    const right = window.getComputedStyle(window.document.querySelector('[data-frame-right]')!);
    if (width > 1050) { assert.equal(layout.gridTemplateColumns, width >= 1500 ? '200px minmax(0, 1fr) 320px' : width > 1250 ? '184px minmax(0, 1fr) 286px' : '164px minmax(0, 1fr) 248px'); assert.notEqual(right.display, 'none'); assert.equal(right.gridColumn, '3', 'visible right rail must never overlay the feed'); }
    else {
      assert.equal(right.display, 'none', `right must not stack under center at ${width}`);
      if (width > 840) assert.equal(layout.gridTemplateColumns, '175px minmax(0, 1fr)');
      else if (width > 700) assert.equal(layout.gridTemplateColumns, 'minmax(0, 1fr)');
      else assert.equal(layout.display, 'flex');
    }
    const center = window.getComputedStyle(frame.center()!);
    assert.equal(center.overflow, width > 700 ? 'auto' : 'visible');
    if (width > 700) {
      const inset = parseFloat(center.paddingInlineStart);
      assert.ok(inset >= 12 && inset < 20, 'the largest 36px reply frame extends 12px into the column gap');
      assert.equal(parseFloat(center.marginInlineStart), -inset, 'the feed keeps its original width and text alignment');
    }
    if (width > 840) {
      assert.equal(center.gridColumn, '2');
      const nav = window.getComputedStyle(window.document.getElementById('navigation')!);
      assert.equal(nav.zIndex, 'auto', 'left navigation cannot sit behind the page as a mobile overlay');
      assert.equal(nav.display, 'grid');
      assert.equal(window.getComputedStyle(window.document.querySelector('.menu-button')!).display, 'none');
    } else if (width > 700) {
      assert.equal(center.gridColumn, '1');
      assert.ok(window.document.querySelector('#site-header .community-nav-dialog #navigation'));
    }
    const frameHost = window.document.querySelector<HTMLElement>('[data-community-frame]')!;
    assert.equal(window.getComputedStyle(frameHost).paddingTop, width > 1050 ? 'clamp(14px, 5dvh - 20px, 26px)' : width > 700 ? '18px' : '16px');
    if (width > 840) assert.equal(layout.gap, width > 1250 ? '0 clamp(20px, 2.2vw, 34px)' : width > 1050 ? '0 21px' : '0 23px');
    const navItem = (route: string) => window.getComputedStyle(window.document.querySelector(`#navigation > a[href="#/community/${route}"]`)!);
    assert.equal(navItem('home').minHeight, width > 840 ? '42px' : '45px');
    assert.equal(navItem('shop').display, width > 1050 ? 'none' : 'flex', 'hide the duplicate shop link only on wide screens');
    const dock = frameHost.querySelector<HTMLElement>('[data-frame-checkin]')!;
    assert.equal(dock.hidden, true, 'no extra strip above the feed');
    assert.equal(frameHost.dataset.frameLayout, 'columns');
    for (const path of ['checkin','shop','new/qa','rules','rank','inbox','stardust','u/10009']) {
      window.history.replaceState(null, '', '#/community/' + path);
      frame.render(window.document.querySelector('main')!, content, summary);
      assert.equal(frameHost.dataset.frameLayout, 'single', path);
      assert.equal(frameHost.querySelector<HTMLElement>('.community-frame-back')!.hidden, path === 'shop');
      assert.equal(dock.hidden, path !== 'checkin');
      if (path === 'checkin') assert.ok(dock.querySelector('[data-action="community-checkin"]'));
    }
    frame.dispose(); window.close();
  }
});

test('desktop home retains a definite reading viewport and mobile keeps natural document flow', async () => {
  const { composeCommunityStyles } = await import('../../scripts/compose-community-styles.mjs');
  const files = ['styles-foundation.css', 'styles-blog.css', 'library-home.css'];
  const css = (await Promise.all(files.map(file => readFile(new URL(`../../src/${file}`, import.meta.url), 'utf8')))).join('\n') + '\n'
    + await composeCommunityStyles();
  for (const width of [1600, 1000, 390]) {
    const sheet = postcss.parse(css);
    sheet.walkAtRules('media', rule => {
      const max = /max-width:\s*(\d+)px/.exec(rule.params), min = /min-width:\s*(\d+)px/.exec(rule.params);
      if ((!max && !min) || (max && width > Number(max[1])) || (min && width < Number(min[1]))) rule.remove();
      else rule.replaceWith(...rule.nodes!);
    });
    sheet.walkAtRules('container', rule => { rule.remove(); });
    const { window } = new JSDOM(`<style>${sheet}</style>${header}<main id="main"></main>`, { url: 'http://localhost:4242/#/community/home' });
    const resize = viewport(window); resize(width);
    const frame = createStableCommunityFrame(window.document, window);
    window.document.body.classList.add('content-open', 'community-open');
    const main = window.document.getElementById('main')!;
    try {
      const home = (long: boolean) => `<section class="page community-page" data-community="home"><div class="community-layout"><div class="community-main"><section class="community-curated">精选榜单</section>${long ? '<article class="community-topic">较长讨论列表</article>'.repeat(30) : ''}<button>查看更多</button></div></div></section>`;
      for (const long of [false, true]) {
        frame.render(main, home(long), summary);
        const root = main.querySelector<HTMLElement>('[data-community-frame]')!;
        const layout = root.querySelector<HTMLElement>(':scope > .community-layout')!;
        assert.equal(parseFloat(window.getComputedStyle(main).minHeight), 0, 'home must not inherit the main-site full-screen floor');
        const bodyStyle = window.getComputedStyle(window.document.body);
        if (width > 700) {
          assert.match(window.getComputedStyle(root).height, /100dvh/, 'the frame must provide a definite height for column scrolling');
          assert.equal(window.getComputedStyle(layout).height, '100%');
          assert.equal(bodyStyle.height, '100dvh');
          assert.equal(bodyStyle.overflowY, 'hidden', 'body must not acquire independent vertical scrolling from the main-site horizontal overflow rule');
        } else {
          assert.equal(window.getComputedStyle(root).height, 'auto');
          assert.equal(window.getComputedStyle(layout).height, 'auto');
          assert.notEqual(bodyStyle.overflowY, 'hidden');
          assert.notEqual(bodyStyle.height, '100dvh');
        }
        assert.equal(parseFloat(window.getComputedStyle(main.querySelector('[data-frame-route]')!).minHeight), 0, 'empty home content needs no separate route floor');
        assert.equal(window.getComputedStyle(frame.center()!).overflow, width > 700 ? 'auto' : 'visible');
        const outerOverflow = window.getComputedStyle(window.document.documentElement).overflowY;
        if (width > 700) assert.equal(outerOverflow, 'hidden', 'desktop forbids a second outer scrollbar');
        else assert.notEqual(outerOverflow, 'hidden', 'mobile retains document scrolling');
        if (width > 700) assert.equal(window.getComputedStyle(layout).gridTemplateRows, 'minmax(0, 1fr)', 'long content can shrink into the existing scroll columns');
        assert.equal(main.querySelectorAll('.community-topic').length, long ? 30 : 0, 'no content is removed to reduce whitespace');
        assert.ok(main.querySelector('button'));
      }
      window.history.replaceState(null, '', '#/community/u/10009');
      frame.render(main, '<section class="community-member" data-community="member">个人资料</section>', summary);
      assert.equal(window.getComputedStyle(main).minHeight, '100svh', 'other routes retain their original main-site floor');
      if (width > 700) assert.match(window.getComputedStyle(main.firstElementChild!).height, /100dvh/, 'other desktop routes retain their scrolling viewport');
      window.history.replaceState(null, '', '#/community/manage');
      frame.render(main, '', summary);
      assert.notEqual(window.getComputedStyle(window.document.body).overflowY, 'hidden', 'management restores document scrolling after frame disposal');
      assert.notEqual(window.getComputedStyle(window.document.body).height, '100dvh');
    } finally { frame.dispose(); window.close(); }
  }
});

test('store uses the full reading width without the home rails and displays the original four-column shelf', async () => {
  const { composeCommunityStyles } = await import('../../scripts/compose-community-styles.mjs');
  const css = await composeCommunityStyles();
  const { window } = new JSDOM(`<style>${css}</style><section class="page community-page" data-community-frame="stable" data-frame-view="shop" data-frame-layout="single"><div class="community-layout"><aside class="community-feed-rail"></aside><div class="community-frame-center"><div class="community-shop-grid"></div></div><aside class="community-aside"></aside></div></section>`);
  try {
    for (const rail of window.document.querySelectorAll('aside')) assert.equal(window.getComputedStyle(rail).display, 'none');
    assert.match(window.getComputedStyle(window.document.querySelector('.community-shop-grid')!).gridTemplateColumns, /repeat\(4,/);
    for (const layer of ['before', 'after']) assert.ok(css.includes(`.community-shop-grid .community-sitem-art .community-holo.is-uploaded::${layer}`), 'catalogue photos must not have holographic overlays');
    assert.match(css, /@media \(max-width: 720px\)[^{]*\{[^}]*community-shop-grid[^}]*repeat\(2,/);
  } finally { window.close(); }
});

test('standalone home keeps a compact ending without changing other community pages', async () => {
  const { composeCommunityStyles } = await import('../../scripts/compose-community-styles.mjs');
  const css = await composeCommunityStyles();
  const { window } = new JSDOM(`<style>${css}</style><section class="page community-page" data-community="home" data-home-design="feed"></section><section class="page community-page" data-community="board"></section>`, { url: 'http://localhost:4242/#/community/home' });
  try {
    const home = window.getComputedStyle(window.document.querySelector('[data-community="home"]')!);
    assert.equal(home.paddingBottom, '24px');
    assert.equal(parseFloat(home.minHeight), 0);
    assert.equal(window.getComputedStyle(window.document.querySelector('[data-community="board"]')!).paddingBottom, '80px');
  } finally { window.close(); }
});
