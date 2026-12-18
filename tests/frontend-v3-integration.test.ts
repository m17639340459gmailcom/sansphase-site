import assert from 'node:assert/strict';
import test from 'node:test';
import { DomUtils, parseDocument } from 'htmlparser2';
import { createFrontendIntegrationPreview } from '../scripts/preview-frontend-integration.ts';
import { evaluateInWebGLBrowser } from './helpers/webgl-browser.mjs';

const builtV3 = process.env.SANSPHASE_TEST_V3_BUILD;
const browser = process.env.SANSPHASE_UI_TEST_BROWSER;

test('V3 includes the GitHub guide card in the resource shelf and preserves article access', { skip: !builtV3, timeout: 240000 }, async () => {
  const site = await createFrontendIntegrationPreview({ frontend: 'v3', port: 0, buildAssets: false, v3AppDirectory: builtV3 });
  try {
    const { resource: slug, resourceFollowup, publicBook } = site.fixtures.slugs;
    const path = '/resources/articles/' + slug;
    const nextArticlePath = '/resources/articles/' + resourceFollowup;
    const guestShelf = await fetch(site.origin + '/resources');
    assert.equal(guestShelf.status, 200, site.diagnostics());
    const guestShelfHTML = await guestShelf.text();
    const guestShelfContent = parseDocument(guestShelfHTML).children;
    const guestGuides = DomUtils.findAll(node => node.name === 'a' && node.attribs.href === path, guestShelfContent);
    assert.equal(guestGuides.length, 1, 'visitors see exactly one guide card in the resource center');
    const guestGuideTitle = DomUtils.findOne(node => node.name === 'h3', guestGuides[0].children);
    const guestGuideSummary = DomUtils.findOne(node => node.name === 'p', guestGuides[0].children);
    const guestGuideCover = DomUtils.findOne(node => node.name === 'img', guestGuides[0].children);
    assert.match(guestGuideTitle ? DomUtils.textContent(guestGuideTitle) : '', /GitHub 小白入门指南/);
    assert.match(guestGuideSummary ? DomUtils.textContent(guestGuideSummary) : '', /Skill/);
    assert.equal(guestGuideCover?.attribs.src, '/share/cover.jpg');
    const guideListPath = `/api/content?view=list&kind=resources&id=${slug}`;
    assert.equal((await fetch(site.origin + guideListPath)).status, 401);
    const translatedShelf = await fetch(site.origin + '/en/resources');
    assert.equal(translatedShelf.status, 200, site.diagnostics());
    const translatedGuide = DomUtils.findOne(node => node.name === 'a' && node.attribs.href === '/en' + path,
      parseDocument(await translatedShelf.text()).children);
    assert.ok(translatedGuide, 'the guide link preserves the selected language');
    assert.match(DomUtils.textContent(translatedGuide), /GitHub for beginners/);
    const bookGate = await fetch(site.origin + '/resources/' + publicBook);
    assert.equal(bookGate.status, 200, site.diagnostics());
    const defaultShareImage = DomUtils.findOne(node => node.name === 'meta' && node.attribs.property === 'og:image', parseDocument(await bookGate.text()).children);
    assert.equal(defaultShareImage?.attribs.content, site.origin + '/share/cover.jpg');
    for (const [old, next] of [
      ['/learning', '/resources'],
      ['/learning/' + slug + '?ref=bookmark', path + '?ref=bookmark'],
      ['/learning/' + resourceFollowup + '?ref=bookmark', nextArticlePath + '?ref=bookmark'],
      ['/en/learning/' + resourceFollowup, '/en' + nextArticlePath],
      ['/zh/learning/' + resourceFollowup, nextArticlePath],
    ]) {
      const redirect = await fetch(site.origin + old, { redirect: 'manual' });
      assert.equal(redirect.status, 308);
      const location = redirect.headers.get('location');
      assert.ok(location);
      assert.equal(new URL(location, site.origin).href, site.origin + next);
    }
    const signed = await fetch(site.origin + '/api/reader/login', {
      method: 'POST',
      headers: { Origin: site.origin, 'Content-Type': 'application/json', 'X-Reader-Request': '1' },
      body: JSON.stringify({ email: 'reader@example.test', password: 'DemoLogin2026!' }),
    });
    assert.equal(signed.status, 200);
    const cookie = signed.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    const headers = { Cookie: cookie };
    const list = await fetch(site.origin + guideListPath, { headers });
    assert.equal(list.status, 200);
    const { items } = await list.json();
    assert.equal(items.length, 1, 'the list lookup limits results to the guide slug');
    const [guideItem] = items;
    assert.equal(guideItem.id, slug);
    assert.ok(guideItem.title && guideItem.summary && guideItem.coverSrc);
    assert.equal(Object.hasOwn(guideItem, 'bodyHTML'), false, 'the shelf lookup returns only metadata');
    assert.equal(Object.hasOwn(guideItem, 'attachments'), false);
    const shelfPage = await fetch(site.origin + '/resources', { headers });
    assert.equal(shelfPage.status, 200, site.diagnostics());
    const shelf = parseDocument(await shelfPage.text()).children;
    assert.match(DomUtils.innerText(shelf), /浏览已发布的书籍，按目录逐章阅读。/);
    const bookshelves = DomUtils.findAll(node => node.attribs.id === 'resource-shelf', shelf);
    assert.equal(bookshelves.length, 1);
    const searches = DomUtils.findAll(node => node.name === 'input' && node.attribs.type === 'search', bookshelves[0].children);
    assert.equal(searches.length, 1);
    const bookResults = DomUtils.findOne(node => node.attribs.id === searches[0].attribs['aria-controls'], bookshelves[0].children);
    assert.ok(bookResults);
    const shelfOrder = DomUtils.findOne(node => node.name === 'option' && node.attribs.value === 'shelf', bookshelves[0].children);
    assert.ok(shelfOrder && Object.hasOwn(shelfOrder.attribs, 'selected'));
    assert.equal(DomUtils.findAll(node => node.attribs.role === 'group', bookshelves[0].children).length, 1);
    assert.ok(DomUtils.findOne(node => node.name === 'a' && node.attribs.href === '/resources/' + publicBook, bookshelves[0].children));
    assert.equal(DomUtils.findOne(node => node.attribs.id === 'resource-articles', shelf), null);
    const guideLinks = DomUtils.findAll(node => node.name === 'a' && node.attribs.href === path, bookResults.children);
    assert.equal(guideLinks.length, 1, 'signed-in readers see the guide in the shared results grid');
    assert.equal(DomUtils.findAll(node => node.name === 'a' && node.attribs.href === path, bookshelves[0].children).length, 1);
    const guideTitle = DomUtils.findOne(node => node.name === 'h3', guideLinks[0].children);
    const guideSummary = DomUtils.findOne(node => node.name === 'p', guideLinks[0].children);
    const guideCover = DomUtils.findOne(node => node.name === 'img', guideLinks[0].children);
    assert.equal(guideTitle ? DomUtils.textContent(guideTitle) : '', guideItem.title);
    assert.equal(guideSummary ? DomUtils.textContent(guideSummary) : '', guideItem.summary);
    assert.equal(guideCover?.attribs.src, guideItem.coverSrc);
    const followupDetail = await fetch(`${site.origin}/api/content?view=detail&kind=resources&id=${resourceFollowup}`, { headers });
    assert.equal(followupDetail.status, 200);
    const { item: followup } = await followupDetail.json();
    assert.ok(!guestShelfHTML.includes(followup.title), 'guest sees no protected list metadata');
    assert.ok(!guestShelfHTML.includes(guideItem.coverSrc), 'the guest card does not use the protected cover');
    assert.ok(!DomUtils.innerText(shelf).includes(followup.title), 'does not insert other articles into the resource shelf');
    const followupGuest = await fetch(site.origin + nextArticlePath);
    assert.equal(followupGuest.status, 200, site.diagnostics());
    const followupGuestHTML = await followupGuest.text();
    assert.ok(followupGuestHTML.includes(`returnTo=${encodeURIComponent(nextArticlePath)}`));
    assert.ok(!followupGuestHTML.includes(followup.title));
    const followupPage = await fetch(site.origin + nextArticlePath, { headers });
    assert.equal(followupPage.status, 200, site.diagnostics());
    assert.ok((await followupPage.text()).includes(followup.title));
    assert.equal((await fetch(site.origin + nextArticlePath + '-draft', { headers })).status, 404);
    assert.equal((await fetch(site.origin + '/resources/articles/retired-item', { headers })).status, 404);
    const detail = await fetch(`${site.origin}/api/content?view=detail&kind=resources&id=${slug}`, { headers });
    assert.equal(detail.status, 200);
    const { item } = await detail.json();
    const guest = await fetch(site.origin + path);
    const guestHTML = await guest.text();
    assert.equal(guest.status, 200);
    assert.ok(guestHTML.includes(`returnTo=${encodeURIComponent(path)}`));
    assert.ok(!guestHTML.includes(item.title));
    assert.ok(!guestHTML.includes(item.coverSrc));
    const authorized = await fetch(site.origin + path, { headers });
    assert.equal(authorized.status, 200, site.diagnostics());
    const article = parseDocument(await authorized.text()).children;
    const heading = DomUtils.findOne(node => Object.hasOwn(node.attribs, 'data-article-heading'), article);
    assert.ok(heading);
    const cover = DomUtils.findOne(node => node.name === 'img' && node.attribs.src === item.coverSrc, heading.children);
    assert.ok(cover, 'keeps the original authorized cover');
    assert.ok(DomUtils.findOne(node => node.name === 'time', heading.children));
    assert.match(DomUtils.textContent(heading), /無相.*阅读约\s*\d+\s*分钟/s);
    const body = DomUtils.findOne(node => node.name === 'div' && /\bprose-tdx\b/.test(node.attribs.class ?? ''), article);
    assert.ok(body);
    assert.match(DomUtils.textContent(article), /本地联调/);
    assert.ok(DomUtils.findOne(node => node.name === 'a' && node.attribs.href === '/resources', article));
  } finally {
    await site.close();
  }
});

test('V3 software cards render authorized catalog covers with concise summaries', { skip: !builtV3, timeout: 240000 }, async () => {
  const site = await createFrontendIntegrationPreview({ frontend: 'v3', port: 0, buildAssets: false, v3AppDirectory: builtV3 });
  try {
    const signed = await fetch(`${site.origin}/api/reader/login`, {
      method: 'POST',
      headers: { Origin: site.origin, 'Content-Type': 'application/json', 'X-Reader-Request': '1' },
      body: JSON.stringify({ email: 'reader@example.test', password: 'DemoLogin2026!' }),
    });
    assert.equal(signed.status, 200);
    const cookie = signed.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    const headers = { Cookie: cookie };
    for (const [path, kind, slug] of [
      ['/software', 'software', site.fixtures.slugs.software],
    ]) {
      const content = await fetch(`${site.origin}/api/content?view=list&kind=${kind}`, { headers });
      assert.equal(content.status, 200);
      const { items } = await content.json();
      const item = items.find((entry: { id: string }) => entry.id === slug);
      assert.ok(item?.coverSrc);
      const page = await fetch(site.origin + path, { headers });
      assert.equal(page.status, 200, site.diagnostics());
      const elements = parseDocument(await page.text()).children;
      const card = DomUtils.findOne(node => node.name === 'a' && node.attribs.href === `${path}/${slug}`, elements);
      assert.ok(card, `${path} renders a link to the published detail`);
      const cover = DomUtils.findOne(node => node.name === 'img', card.children);
      assert.ok(cover, `${path} renders the cover inside the card`);
      assert.equal(cover.attribs.src, item.coverSrc, 'the browser requests the protected cover on the same origin');
      assert.match(cover.attribs.class ?? '', /\bobject-contain\b/, `${path} leaves the cover uncropped`);
      assert.ok(cover.parent && 'attribs' in cover.parent);
      assert.ok(cover.parent.attribs.class.split(/\s+/).includes('aspect-video'), `${path} uses the shared compact cover frame`);
      const summary = DomUtils.findOne(node => node.name === 'p', card.children);
      assert.match(summary?.attribs.class ?? '', /\bline-clamp-1\b/, `${path} allows one visible summary line when a cover exists`);
      const media = await fetch(site.origin + cover.attribs.src, { headers });
      assert.equal(media.status, 200);
      assert.match(media.headers.get('content-type') ?? '', /^image\//);
    }
  } finally {
    await site.close();
  }
});

test('V3 reads a real local publication and the existing share card returns to that article', { skip: !builtV3, timeout: 240000 }, async t => {
  const site = await createFrontendIntegrationPreview({ frontend: 'v3', port: 0, buildAssets: false, v3AppDirectory: builtV3 });
  try {
    const slug = site.fixtures.slugs.article;
    const content = await fetch(site.origin + '/api/content?view=detail&kind=notes&public=1&id=' + slug);
    assert.equal(content.status, 200);
    const { item } = await content.json();
    assert.equal(item.id, slug);
    const article = await fetch(site.origin + '/blog/' + slug);
    assert.equal(article.status, 200, site.diagnostics());
    assert.match(article.headers.get('cache-control') ?? '', /no-store|no-cache/);
    const document = await article.text();
    assert.ok(document.includes(item.title), 'renders original title');
    assert.ok(document.includes('data-reading-root'), 'uses the V3 reader');
    assert.ok(document.includes(item.attachments[0].name), 'renders the existing attachment');
    const elements = parseDocument(document).children;
    const visible = DomUtils.innerText(elements);
    assert.ok(visible.includes('無相'));
    assert.ok(!visible.includes('演示作者'));
    const canonicalUrl = site.origin + '/blog/' + slug;
    const translated = await fetch(site.origin + '/en/blog/' + slug);
    assert.equal(translated.status, 200, site.diagnostics());
    for (const page of [elements, parseDocument(await translated.text()).children]) {
      const canonicalLink = DomUtils.findOne(node => node.name === 'link' && node.attribs.rel === 'canonical', page);
      assert.equal(canonicalLink?.attribs.href, canonicalUrl);
      assert.equal(DomUtils.findAll(node => node.name === 'link' && node.attribs.rel === 'alternate' && Boolean(node.attribs.hreflang), page).length, 0);
      const schema = DomUtils.findOne(node => node.name === 'script' && node.attribs.type === 'application/ld+json', page);
      assert.ok(schema);
      assert.equal(JSON.parse(DomUtils.textContent(schema)).url, canonicalUrl);
    }
    const heading = DomUtils.findOne(node => Object.hasOwn(node.attribs, 'data-article-heading'), elements);
    assert.ok(heading);
    assert.ok(DomUtils.findOne(node => node.name === 'img' && node.attribs.src === item.coverSrc, heading.children));
    assert.match(DomUtils.textContent(heading), /無相.*阅读约\s*\d+\s*分钟/s);
    await t.test('published body images use the existing original through the zoom viewer', { skip: !browser }, async () => {
      assert.ok(browser);
      const viewer = await evaluateInWebGLBrowser(browser, `(async () => {
        const pause = () => new Promise(resolve => requestAnimationFrame(resolve));
        // Hydration resets the article scroll position. Wait for the viewer to bind
        // before bringing the lazy illustration into view, without a smooth scroll.
        const firstImage = () => document.querySelector('[data-reading-root] img');
        const deadline = performance.now() + 10000;
        while (firstImage()?.getAttribute('aria-haspopup') !== 'dialog') {
          if (performance.now() >= deadline) return { state: 'missing image trigger' };
          await pause();
        }
        const image = firstImage();
        image.scrollIntoView({ behavior: 'instant', block: 'center' });
        await image.decode();
        image.focus();
        image.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        const dialog = document.querySelector('dialog[open]');
        if (!dialog) return { state: 'did not open' };
        const enlarged = dialog.querySelector('img');
        await enlarged.decode();
        await pause();
        const before = enlarged.getBoundingClientRect().width;
        dialog.querySelector('[data-image-action="more"]').click();
        const after = enlarged.getBoundingClientRect().width;
        dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        return { state: 'open', grew: after > before, closed: !dialog.open, focused: document.activeElement === image,
          source: new URL(enlarged.src).pathname + new URL(enlarged.src).search,
          sizedSource: image.getAttribute('src') };
      })()`, site.origin + '/blog/' + slug);
      assert.equal(viewer.state, 'open');
      assert.ok(viewer.grew && viewer.closed && viewer.focused);
      assert.equal(viewer.source, viewer.sizedSource.replace('w=1280&', ''));
    });
    const share = await fetch(site.origin + '/share/blog/' + slug);
    assert.equal(share.status, 200);
    assert.ok((await share.text()).includes(site.origin + '/blog/' + slug));
    assert.equal((await fetch(site.origin + '/share/blog/' + slug + '-draft')).status, 404);
    assert.equal((await fetch(site.origin + '/blog/' + slug + '-draft')).status, 404);
    assert.equal((await fetch(site.origin + '/blog/personal-knowledge-base-completed')).status, 404, 'never substitute a demo article for a missing publication');
  } finally {
    await site.close();
  }
});

test('V3 About archive uses published notes and retains filters and localized detail links', { skip: !builtV3, timeout: 240000 }, async () => {
  const site = await createFrontendIntegrationPreview({ frontend: 'v3', port: 0, buildAssets: false, v3AppDirectory: builtV3 });
  try {
    const slug = site.fixtures.slugs.article;
    const content = await fetch(`${site.origin}/api/content?view=detail&kind=notes&public=1&id=${slug}`);
    assert.equal(content.status, 200);
    const { item } = await content.json();
    const readArchive = async (path: string) => {
      const response = await fetch(site.origin + path);
      assert.equal(response.status, 200, site.diagnostics());
      const document = await response.text();
      const archive = document.match(/<section\b[^>]*\bid="blog"[^>]*>[\s\S]*?<\/section>/)?.[0];
      assert.ok(archive, `missing #blog on ${path}`);
      const nodes = parseDocument(document).children;
      const robots = DomUtils.findOne(node => node.name === 'meta' && node.attribs.name === 'robots', nodes);
      assert.match(robots?.attribs.content ?? '', /noindex/, 'local About previews stay excluded');
      return { document, archive };
    };

    const query = new URLSearchParams({ q: '本地联调', category: item.category, tag: '本地联调' });
    const zh = await readArchive(`/about?${query}`);
    assert.ok(zh.archive.includes(item.title));
    assert.ok(zh.archive.includes(`href="/blog/${slug}"`));
    assert.ok(zh.archive.includes('action="/about#blog"'));
    assert.ok(zh.document.includes(`src="${String(item.coverSrc).replaceAll('&', '&amp;')}"`));
    assert.ok(!zh.document.includes(`/blog/${slug}-draft`));
    assert.ok(!zh.document.includes('/blog/personal-knowledge-base-completed'));

    const noMatches = await readArchive('/about?q=no-local-article-matches-this-string');
    assert.ok(noMatches.archive.includes('没有找到匹配的文章'));
    assert.ok(!noMatches.archive.includes(`href="/blog/${slug}"`));

    const en = await readArchive('/en/about');
    assert.ok(en.archive.includes(`href="/en/blog/${slug}"`));
    assert.ok(en.archive.includes('action="/en/about#blog"'));
  } finally {
    await site.close();
  }
});

test('V3 Home shows one recent entry and the publication count for each catalog without exposing protected records', { skip: !builtV3, timeout: 240000 }, async t => {
  const site = await createFrontendIntegrationPreview({ frontend: 'v3', port: 0, buildAssets: false, v3AppDirectory: builtV3 });
  try {
    const { article, work, resource, software, publicBook, vipBook } = site.fixtures.slugs;
    const catalogs = [
      ['works', work, '/projects'],
      ['resources', resource, '/resources/articles'],
      ['resource-center', publicBook, '/resources'],
      ['software', software, '/software'],
    ] as const;
    const response = await fetch(site.origin);
    assert.equal(response.status, 200, site.diagnostics());
    const document = await response.text();
    assert.ok(document.includes('data-home-preloader'), 'the document includes the homepage opening');
    const signed = await fetch(`${site.origin}/api/reader/login`, {
      method: 'POST',
      headers: { Origin: site.origin, 'Content-Type': 'application/json', 'X-Reader-Request': '1' },
      body: JSON.stringify({ email: 'reader@example.test', password: 'DemoLogin2026!' }),
    });
    assert.equal(signed.status, 200);
    const cookie = signed.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    const entries = [];
    for (const [kind, slug, path] of catalogs) {
      const detailUrl = `${site.origin}/api/content?view=detail&kind=${kind}&id=${slug}`;
      const detail = await fetch(detailUrl, { headers: { Cookie: cookie } });
      assert.equal(detail.status, 200, `${kind} fixture detail is readable by a member`);
      const { item } = await detail.json() as { item: { title: string; summary: string; coverSrc: string; bodyHTML?: string } };
      const cover = item.coverSrc.split('?')[0] + '?view=home-cover';
      const href = `${path}/${slug}`;
      assert.ok(document.includes(`href="${href}"`), `${kind} detail link is streamed`);
      const thumbnail = await fetch(`${site.origin}${cover}`, { method: 'HEAD' });
      assert.equal(thumbnail.status, 200);
      assert.equal(thumbnail.headers.get('content-type'), 'image/webp');
      entries.push({ kind, title: item.title, summary: item.summary, cover, href });
      assert.equal((await fetch(`${site.origin}/api/content?view=list&kind=${kind}&public=1`)).status, 401);
      assert.equal((await fetch(`${detailUrl}&public=1`)).status, 401);
      if (item.bodyHTML) {
        const body = parseDocument(item.bodyHTML).children;
        const subsection = DomUtils.findOne(node => node.name === 'h2', body);
        assert.ok(subsection, `${kind} fixture has a protected body marker`);
        assert.ok(!document.includes(DomUtils.textContent(subsection)), `${kind} body is absent from the homepage payload`);
      }
    }
    assert.ok(document.includes('按北京时间统计作品、资源文章、书籍和软件推荐的首次发布。'));
    const responseActivity = await fetch(`${site.origin}/api/content?view=bootstrap&public=1&activity=resources&featured=1`);
    assert.equal(responseActivity.status, 200);
    const { featured, resourceActivity: { days } } = await responseActivity.json() as {
      featured: unknown;
      resourceActivity: { days: Array<{ date: string; works: number; materials: number; resourceCenter: number; software: number }> };
    };
    assert.ok(featured, 'the existing activity request includes the home showcase projection');
    const publicProjection = JSON.stringify(featured);
    for (const privateValue of [vipBook, '本地联调 · VIP 阅读测试', 'LOCAL VIP CHAPTER', 'LOCAL PUBLIC CHAPTER', 'bodyHTML', 'downloadUrl', 'attachments']) {
      assert.ok(!publicProjection.includes(privateValue), `protected data missing from public activity: ${privateValue}`);
    }
    for (const key of ['works', 'materials', 'resourceCenter', 'software'] as const) {
      assert.equal(days.reduce((total, day) => total + day[key], 0), key === 'materials' ? 2 : 1, `${key} counts every published, non-VIP fixture`);
    }
    assert.match(document, /<meta name="robots" content="noindex, nofollow"/);
    assert.ok(document.includes(`<meta property="og:image" content="${site.origin}/share/cover.jpg"`));
    for (const path of [`/blog/${article}-draft`, '/blog/personal-knowledge-base-completed', `/resources/${vipBook}`]) {
      assert.ok(!document.includes(`href="${path}"`), `unexpected home detail link ${path}`);
    }
    for (const privateValue of ['本地联调 · VIP 阅读测试', 'LOCAL VIP CHAPTER', 'LOCAL PUBLIC CHAPTER', '未发布测试草稿']) {
      assert.ok(!document.includes(privateValue), `private content must not reach the homepage: ${privateValue}`);
    }
    await t.test('homepage sections after the browser places streamed fragments', { skip: !browser }, async () => {
      assert.ok(browser);
      const { rendered, requests } = await evaluateInWebGLBrowser(browser, `({
        rendered: document.documentElement.outerHTML,
        requests: performance.getEntriesByType('resource').map(entry => entry.name),
      })`, site.origin, async () => { await new Promise(resolve => setTimeout(resolve, 1200)); });
      const bookRequests = requests.map((name: string) => new URL(name)).filter((url: URL) =>
        url.origin === site.origin && (/^\/(?:en\/)?resources(?:\/|$)/.test(url.pathname)
          || url.pathname === '/api/content' && url.searchParams.get('kind') === 'resource-center'));
      assert.deepEqual(bookRequests, [], 'the homepage does not prefetch the resource shelf, book pages, or fragments');
      const elements = parseDocument(rendered).children;
      const development = DomUtils.findOne(node => node.name === 'section' && node.attribs.id === 'development', elements);
      assert.ok(development, 'the home showcase section is rendered');
      const cards = DomUtils.findAll(node => node.name === 'article', development.children);
      assert.equal(cards.length, entries.length, 'the existing four-card layout is retained');
      for (const [index, { kind, title, summary, cover, href }] of entries.entries()) {
        const card = cards[index];
        const heading = DomUtils.findOne(node => node.name === 'h3', card.children);
        assert.ok(heading && DomUtils.textContent(heading).includes(title), `${kind} card renders the fixture's actual title`);
        assert.ok(DomUtils.textContent(card).includes(summary), `${kind} card renders the fixture's actual summary`);
        const image = DomUtils.findOne(node => node.name === 'img', card.children)?.attribs.src;
        assert.ok(image, `${kind} has a cover`);
        assert.equal(new URL(image, site.origin).href, new URL(cover, site.origin).href, `${kind} uses the published cover variant`);
        const links = DomUtils.findAll(node => node.name === 'a', card.children);
        assert.ok(links.length > 0, `${kind} card is clickable`);
        for (const link of links) assert.equal(link.attribs.href, href, `${kind} card links to its own detail page`);
      }
      for (const id of ['featured-projects', 'site-publishing']) {
        const section = rendered.match(new RegExp(`<section\\b[^>]*\\bid="${id}"[^>]*>[\\s\\S]*?<\\/section>`))?.[0];
        assert.ok(section?.includes(`href="/blog/${article}"`), `actual note missing from ${id}`);
      }
      const topics = rendered.match(/<section\b[^>]*\bid="reading-topics"[^>]*>[\s\S]*?<\/section>/)?.[0];
      assert.match(topics ?? '', /href="\/about\?category=[^"#]+#blog"/);
      const topicSection = DomUtils.findOne(node => node.name === 'section' && node.attribs.id === 'reading-topics', elements);
      assert.ok(topicSection, 'the homepage displays reading topics');
      const topicMeters = DomUtils.findAll(node => node.attribs.role === 'meter', topicSection.children);
      assert.equal(topicMeters.length, 2, 'blog topics and the resource center are both represented');
      assert.ok(topicMeters.every(node => node.attribs['aria-valuemax'] === '3'));
      const resourceMeter = topicMeters.find(node => node.attribs['aria-label'] === '资源中心');
      assert.equal(resourceMeter?.attribs['aria-valuenow'], '2', 'count one book and the guide without including legacy material or VIP books');
      assert.match(topics ?? '', /href="\/resources"/);
      const dailyTotals = days.map(day => [day.date, day.works + day.materials + day.resourceCenter + day.software] as const);
      const total = dailyTotals.reduce((sum, [, count]) => sum + count, 0);
      const grid = DomUtils.findOne(node => node.attribs['aria-label'] === `近一年，共发布 ${total} 项`, elements);
      assert.ok(grid, 'the calendar displays the combined total');
      const positiveCells = DomUtils.findAll(node => node.name === 'button' && Number(node.attribs['data-count']) > 0, grid.children);
      assert.deepEqual(positiveCells.map(cell => [cell.attribs['data-date'], Number(cell.attribs['data-count'])]), dailyTotals);
    });
  } finally {
    await site.close();
  }
});
