import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import type { Payload } from 'payload';
import sharp from 'sharp';
import type { createReaderUidStore } from '../../server/reader-uids.ts';
import { makeReadingDemo } from './reading-demo.mjs';
import { writeBookLabels } from '../../server/book-taxonomy.ts';

export interface FrontendIntegrationFixtures {
  ownerId: string;
  readerId: string;
  vipId: string;
  expiredReaderId: string;
  memberFileId: string;
  vipFileId: string;
  vipIllustrationId: string;
  trialIllustrationId: string;
  trialLockedIllustrationId: string;
  slugs: { article: string; work: string; resource: string; resourceFollowup: string; software: string; publicBook: string; vipBook: string; trialBook: string };
}

/** Existing layout examples, synthetic accounts and test files; no persistent site data. */
export async function seedFrontendIntegration(payload: Payload, uidStore: ReturnType<typeof createReaderUidStore>): Promise<FrontendIntegrationFixtures> {
  const password = 'DemoLogin2026!';
  const owner = await payload.create({ collection: 'authors', data: { email: 'owner@example.test', password, first_name: '無相 · 本地联调', role: 'owner' } });
  const identities = [
    { email: 'reader@example.test', nickname: '本地读者', uid: '980001', vip: false, expired: false },
    { email: 'vip@example.test', nickname: '本地会员', uid: '980002', vip: true, expired: false },
    { email: 'expired@example.test', nickname: '过期会员', uid: '980003', vip: false, expired: true },
  ];
  const readerIds: string[] = [];
  for (const identity of identities) {
    const reader = await payload.create({ collection: 'readers', disableVerificationEmail: true, data: {
      email: identity.email, password, nickname: identity.nickname, phone: '', signature: '仅供本地联调的合成账号。', _verified: true, disabled: false,
      ...(identity.vip || identity.expired ? {
        vip_started_at: new Date(Date.now() - 30 * 86400000).toISOString(),
        vip_until: new Date(Date.now() + (identity.expired ? -1 : 30) * 86400000).toISOString(),
      } : {}),
    } });
    uidStore.set(String(reader.id), identity.uid);
    readerIds.push(String(reader.id));
  }
  const upload = async (name: string, data: Buffer, mimetype: string, title: string) => payload.create({ collection: 'media', data: { title, originalName: name }, file: { data, name, mimetype, size: data.byteLength } });
  // Reuse the repository's authored site mark; never invent a product screenshot.
  const siteMark = await readFile(new URL('../../public/apple-touch-icon.png', import.meta.url));
  const cover = await upload('local-site-mark.png', siteMark, 'image/png', '原站站点图标 · 本地测试封面');
  const vipIllustration = await upload('local-vip-illustration.png', siteMark, 'image/png', '本地联调 VIP 插图');
  const trialIllustration = await upload('local-trial-illustration.png', siteMark, 'image/png', '本地联调试读插图');
  const trialLockedIllustration = await upload('local-trial-locked-illustration.png', siteMark, 'image/png', '本地联调锁定篇章插图');
  const memberFile = await upload('local-integration-member.txt', Buffer.from('LOCAL INTEGRATION FIXTURE\nMember download test only.\n'), 'text/plain', '本地联调资料文件');
  const vipFile = await upload('local-integration-vip.txt', Buffer.from('LOCAL VIP INTEGRATION FIXTURE\nVIP download test only.\n'), 'text/plain', '本地联调 VIP 文件');
  const articleFile = await upload('local-journal-attachment.txt', Buffer.from('LOCAL ARTICLE ATTACHMENT\nPublished journal attachment test only.\n'), 'text/plain', '本地文章附件');
  await payload.create({ collection: 'site_profile', data: {
    name: '無相', signature: '让创作，有迹可循。', bio: '隔离的本地联调环境，验证新版界面与原站账号、内容、下载及阅读功能。',
    social_links: [{ label: 'QQ', url: 'https://wpa.qq.com/msgrd?v=3&uin=000000000&site=local-preview' }],
    music_settings: { tracks: [], autoplay: false }, appearance: {}, content_order: {},
  } });
  await payload.create({ collection: 'announcements', data: { title: '本地联调环境', status: 'published', summary: '这里的账号、文章和文件均为可识别的测试数据，不连接线上数据。', sort: 0 } });
  // The existing JS fixture attaches `notes` after construction; make that
  // actual output shape explicit at this TypeScript-only testing boundary.
  const demo = makeReadingDemo() as unknown as Record<'notes' | 'works' | 'resources' | 'software', Array<{ title: string; category: string; tags: string[]; bodyHTML: string }>>;
  const slugs = { article: 'local-journal', work: 'local-creative-work', resource: 'github-beginners-complete-guide', resourceFollowup: 'local-resource-followup', software: 'local-software-guide', publicBook: 'local-public-book', vipBook: 'local-vip-book', trialBook: 'local-trial-book' };
  const catalogFixtures = [
    ['notes', slugs.article, 0],
    ['works', slugs.work, 0],
    ['resources', slugs.resource, 0],
    ['resources', slugs.resourceFollowup, 1],
    ['software', slugs.software, 0],
  ] as const;
  for (const [kind, slug, sourceIndex] of catalogFixtures) {
    const source = demo[kind][sourceIndex];
    const date = new Date(Date.now() - sourceIndex * 86_400_000).toISOString();
    const collection = kind === 'notes' ? 'articles' : 'library_entries';
    for (const published of [true, false]) {
      await payload.create({ collection, data: {
        title: `${published ? '本地联调' : '未发布测试草稿'} · ${source.title}`, slug: published ? slug : `${slug}-draft`, status: published ? 'published' : 'draft',
        summary: '使用原站真实内容服务的本地测试条目，不会影响正式内容。', category: source.category || '本地联调', tags: ['本地联调', ...(source.tags || [])],
        body: String(source.bodyHTML || '<h2>本地联调</h2><p>仅供测试。</p>').replace(/\.\/assets\/materials\/[^"\s<>]+/g, `/api/media/${cover.id}`),
        cover: cover.id, date_created: date, published_at: published ? date : null,
        ...(kind === 'notes' ? { attachments: published ? [{ id: randomUUID(), directus_files_id: articleFile.id }] : [] } : { kind, file: memberFile.id, ...(kind === 'works' || kind === 'resources' ? { showcase_cover: cover.id } : {}) }),
      } });
    }
  }
  for (const [slug, vip, published] of [[slugs.publicBook, false, true], [slugs.vipBook, true, true], ['local-book-draft', true, false]] as const) {
    const [category, subcategory] = !published ? ['哲学', '西方哲学'] : vip ? ['古籍', '经史'] : ['AI', 'AI 智能体'];
    const body = ['one', 'two', 'three'].map((name, index) => {
      const illustration = vip && published && name === 'two' ? `<img src="/api/media/${vipIllustration.id}" data-book-block="local-illustration-two" alt="本地联调 VIP 插图" width="180" height="180">` : '';
      const continuation = !vip && name === 'three' ? Array.from({ length: 13 }, (_, index) => `<p data-book-block="local-continuation-${index}">LOCAL CHAPTER CONTINUATION ${index + 1}</p>`).join('') : '';
      const subsections = !vip && name === 'one' ? Array.from({ length: 12 }, (_, index) => `<h3 data-book-block="local-toc-${index + 1}">目录测试 · 小节 ${index + 1}</h3><p>${'本段用于验证正文滚动、目录高亮和长目录的独立滚动。'.repeat(18)}</p>`).join('') : '';
      return `<section data-book-chapter="local-${name}" data-book-title="第 ${index + 1} 章 · 本地联调"><h2 data-book-block="local-heading-${name}">第 ${index + 1} 章</h2><p data-book-block="local-paragraph-${name}">${vip ? 'LOCAL VIP' : 'LOCAL PUBLIC'} CHAPTER ${name.toUpperCase()}</p><p>仅用于验证原站章节读取、目录、续读、书签和权限的隔离测试内容。</p>${illustration}${continuation}${subsections}</section>`;
    }).join('');
    await payload.create({ collection: 'library_entries', data: {
      title: vip ? '本地联调 · VIP 阅读测试' : '本地联调 · 普通阅读测试', slug, status: published ? 'published' : 'draft',
      summary: '含三个真实章节，使用原站阅读服务。', category, tags: writeBookLabels(['本地测试'], subcategory), kind: 'resource-center', vip_only: vip,
      body, cover: cover.id, file: vip ? vipFile.id : memberFile.id, date_created: new Date().toISOString(), published_at: published ? new Date().toISOString() : null,
    } });
  }
  await payload.create({ collection: 'library_entries', data: {
    title: '本地联调 · VIP 篇章试读', slug: slugs.trialBook, status: 'published',
    summary: '第一章供登录读者试读，后续篇章需有效 VIP。', category: 'AI', tags: writeBookLabels(['本地测试'], 'AI 智能体'),
    kind: 'resource-center', vip_only: true, trial_chapter_count: 1, cover: cover.id, file: vipFile.id,
    published_at: new Date().toISOString(),
    body: [
      `<section data-book-chapter="trial-one" data-book-title="第一章 · 试读"><h2>试读正文</h2><p>LOCAL TRIAL OPEN TEXT</p><img src="/api/media/${trialIllustration.id}" alt="试读插图" width="180" height="180"></section>`,
      `<section data-book-chapter="trial-two" data-book-title="第二章 · 正式篇"><h2>正式阅读</h2><h3>LOCAL TRIAL PRIVATE HEADING</h3><p>LOCAL TRIAL PRIVATE TEXT</p><img src="/api/media/${trialLockedIllustration.id}" alt="正式篇插图" width="180" height="180"></section>`,
      '<section data-book-chapter="trial-three" data-book-title="第三章 · 正式篇"><h2>下一篇章</h2><p>LOCAL TRIAL THIRD PRIVATE TEXT</p></section>',
    ].join(''),
  } });
  if (process.env.SANSPHASE_PREVIEW_CLASSICAL_BOOK === '1') {
    const classicalCoverImage = await sharp({
      create: { width: 1600, height: 900, channels: 3, background: '#eadbc3' },
    }).webp().toBuffer();
    const classicalCover = await upload('local-classical-cover.webp', classicalCoverImage, 'image/webp', 'Classical book test cover');
    const scanFixtures = process.env.SANSPHASE_PREVIEW_CLASSICAL_SCAN_FIXTURES === '1'
      ? await Promise.all([
        upload('local-scan-page-one.png', siteMark, 'image/png', '影像交互测试 · 第一页'),
        upload('local-scan-page-two.png', siteMark, 'image/png', '影像交互测试 · 第二页'),
        upload('local-scan-book-figure.png', siteMark, 'image/png', '影像交互测试 · 独立插图'),
      ])
      : null;
    await payload.create({ collection: 'library_entries', data: {
      title: '庄子 · 逍遥游', slug: 'local-zhuangzi', status: 'published',
      summary: '《逍遥游》选段，用于本地古籍排版演示。', cover: classicalCover.id,
      category: '古籍', tags: writeBookLabels([], '道家'), kind: 'resource-center', vip_only: false,
      published_at: new Date().toISOString(),
      body: [
        '<section data-book-chapter="xiaoyaoyou" data-book-title="逍遥游">',
        '<h2>鲲鹏</h2>',
        '<p><strong>北冥有鱼，其名为鲲。鲲之大，不知其几千里也。化而为鸟，其名为鹏。</strong></p>',
        '<p><strong>解读</strong>：开篇从北海的大鱼写起。鲲化为鹏，由水而天，故事的视野随之推远。</p>',
        '<p>插图待补</p>',
        '<h2>水与舟</h2>',
        '<blockquote><p>且夫水之积也不厚，则其负大舟也无力。</p></blockquote>',
        '<p><strong>解读</strong>：大船需要深水托起。庄子用这个比方，说明大鹏远行也有赖于足够的风力。</p>',
        '</section>',
        ...(scanFixtures ? [
          '<section data-book-chapter="yingshi" data-book-title="本地影像交互测试">',
          '<p>原书影像</p>',
          `<img src="/api/media/${scanFixtures[0].id}" alt="本地测试影像第一页" width="180" height="180">`,
          '<p data-book-block="local-scan-text-one">第一页对应的正文。</p>',
          ...Array.from({ length: 16 }, () => `<p>${'这段文字用于验证阅读第一页时，右栏滚动，影像保持不动。'.repeat(5)}</p>`),
          '<p>原书影像</p>',
          `<img src="/api/media/${scanFixtures[1].id}" alt="本地测试影像第二页" width="180" height="180">`,
          '<p data-book-block="local-scan-text-two">第二页对应的正文。</p>',
          // Leave an intervening fragment without an image to exercise incremental loading.
          ...Array.from({ length: 14 }, () => `<p>${'这段文字用于验证翻到第二页以后，读者可以继续向下阅读。'.repeat(7)}</p>`),
          `<img src="/api/media/${scanFixtures[2].id}" alt="独立正文插图" width="180" height="180">`,
          '<p data-book-block="local-scan-text-figure">这段正文对应独立图版。</p>',
          ...Array.from({ length: 8 }, () => `<p>${'读者继续阅读独立图版对应的正文。'.repeat(5)}</p>`),
          '</section>',
          '<section data-book-chapter="yingshi-pair" data-book-title="本地同段影像测试">',
          `<img src="/api/media/${scanFixtures[0].id}" alt="同段第一张" width="180" height="180">`,
          `<img src="/api/media/${scanFixtures[1].id}" alt="同段第二张" width="180" height="180">`,
          '<p data-book-block="local-scan-pair-text">两张影像对应同一段正文。</p>',
          ...Array.from({ length: 8 }, () => `<p>${'滚动后的段落用于验证手动翻页仍对应同一段正文。'.repeat(9)}</p>`),
          '</section>',
        ] : []),
      ].join(''),
    } });
  }
  return { ownerId: String(owner.id), readerId: readerIds[0], vipId: readerIds[1], expiredReaderId: readerIds[2], memberFileId: String(memberFile.id), vipFileId: String(vipFile.id), vipIllustrationId: String(vipIllustration.id), trialIllustrationId: String(trialIllustration.id), trialLockedIllustrationId: String(trialLockedIllustration.id), slugs };
}
