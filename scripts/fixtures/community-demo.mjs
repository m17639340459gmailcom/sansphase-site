// Local preview only: a throwaway community database in the system temp
// directory, seeded with sample members, posts, 星尘, notifications, shop items
// and moderation cases, and removed when the preview stops. There is no real
// sign-in here: every visitor is 预览读者 unless the `preview_as` cookie picks
// another sample member (owner, steward or newbie), for trying each role.
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
import { migrateCommunity } from '../../server/payload/community-migration.ts';
import { createCommunityStore } from '../../server/community-store.ts';
import { createCommunityService } from '../../server/community-service.ts';
import { createCommunityPreviewProfile } from './community-preview-profile.ts';
import { createCommunityFrameAuthority } from '../../server/community-frame-authority.ts';
import { communityBoards } from '../../src/community.mjs';
import { communityStaffCapabilities, communityStaffDefaultPermissions } from '../../src/community-staff.ts';

// Sample members: nickname, public UID, VIP, days since joining, signature and level (null: computed).
const basePeople = {
  demo: { name: '预览读者', uid: '10001', vip: false, days: 90, bio: '在学 ComfyUI，也在做自己的作品集。', level: 2 },
  linjian: { name: '林间', uid: '10002', vip: false, days: 200, bio: '喜欢画画，也喜欢折腾工作流。', level: 3 },
  yuanshan: { name: '远山', uid: '10003', vip: false, days: 60, bio: '', level: 1 },
  mobai: { name: '墨白', uid: '10004', vip: true, days: 150, bio: '插画师，用 AI 做底图。', level: 2 },
  newbie: { name: '新人小周', uid: '10005', vip: false, days: 2, bio: '', level: 0 },
  steward: { name: '守望', uid: '10006', vip: false, days: 300, bio: '负责学习问答和工具资源的版主。', level: 3 },
  spam: { name: '广告号', uid: '10007', vip: false, days: 1, bio: '', level: 0 },
  general: { name: '统筹', uid: '10009', vip: false, days: 400, bio: '本地总版主样例，可任命版主。', level: 3 },
  assistant: { name: '协助', uid: '10010', vip: false, days: 120, bio: '本地协管样例，协助审核，不继续任命。', level: 2 },
};
const ownerName = '無相';
export const previewOwnerReaderId = 'ffffffff-ffff-4fff-8fff-fffffffffff8';
const member = (id) => id === 'owner' ? { kind: 'owner', id: 'owner' } : { kind: 'reader', id };
const palettes = [['#1c2a4a', '#d9c49c'], ['#3b1f3a', '#e7a9c6'], ['#12343a', '#8fd0c8'], ['#2a2440', '#c9b6f2']];

// Only the visual preview uses the original ink prototype's sample people.
const inkPeople = {
  demo: ['见山', '收集一路上的好风景。', 'a7'],
  linjian: ['知秋', '想把海风画在纸上。', 'a5'],
  mobai: ['南风有信', '画画，读书，偶尔写几行提示词。', 'a1'],
  yuanshan: ['陆远', '独立开发者，喜欢好用的小工具。', 'a4'],
  steward: ['白砚', '读旧书的人。', 'a2'],
  newbie: ['一只橘子', '正在学动画，常常画猫。', 'a3'],
  assistant: ['小满', '爱山，也爱拍照。', 'a6'],
  general: ['月球来信', '关注开源模型和数字艺术。', 'a8'],
};
const inkFile = key => fileURLToPath(new URL(key === 'hero' ? '../../public/assets/community/ink-landscape.webp' : `ink-${key}.webp`, import.meta.url));

// A soft gradient poster, re-encoded like a real upload (full size and thumbnail).
async function demoImage(directory, uploader, index, store, sourceFile = null, purpose = 'content', frameReady = false) {
  const [from, to] = palettes[index % palettes.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1500"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="1200" height="1500" fill="url(#g)"/><circle cx="${300 + (index % 4) * 220}" cy="520" r="260" fill="#fff6e0" fill-opacity="0.18"/></svg>`;
  const source = sourceFile ? sharp(sourceFile) : sharp(Buffer.from(svg));
  const id = randomUUID();
  mkdirSync(resolve(directory, 'uploads'), { recursive: true });
  const file = resolve(directory, 'uploads', `community-image-${id}.webp`);
  // The original WebP fixtures already contain the final artwork.
  const { width, height } = sourceFile ? await source.metadata() : await source.clone().webp({ quality: 82 }).toFile(file);
  if (sourceFile) copyFileSync(sourceFile, file);
  writeFileSync(resolve(directory, 'uploads', `community-thumb-${id}.webp`), await source.clone().resize(480, 480, { fit: 'cover' }).webp({ quality: 76 }).toBuffer());
  store.addImage({ id, uploader, width, height, purpose, frameReady });
  return id;
}

async function seedInkShop(store, directory) {
  // The card variants use ordinary stock, limits and inventory. Keep the
  // separate built-in products available for exercising the original flows.
  const goods = [
    ['frame1', '松间明月', 'look', 88, 35, '头像框。兑换后立即佩戴，也可以在个人主页随时取下。', 'frame'],
    ['hero', '山海行旅 · 壁纸集', 'digital', 36, 200, '一幅山海长卷，适合做电脑桌面。'],
    ['badge', '补签卡（示例）', 'card', 30, 86, '补回最近七天错过的一天。每月限兑两张。', 'makeup'],
    ['desk', '拾页 · 灵感笔记本', 'goods', 160, 8, '裸脊线装，内页用米白色书写纸。本地模拟发货。'],
    ['frame2', '星轨', 'look', 120, 28, '星轨系列头像框。兑换后自动佩戴。', 'frame'],
    ['art', '蓝调时刻 · 插画', 'digital', 24, 50, '个人收藏用的蓝调插画。'],
    ['frame3', '浮光', 'look', 100, 11, '浮光系列头像框。兑换后可以在个人主页里更换。', 'frame'],
    ['photo', '远行 · 风景明信片', 'goods', 68, 6, '一张来自旅途的明信片。本地模拟发货。'],
    ['fox', '推荐卡（示例）', 'card', 200, 12, '在作品展廊或工具资源推荐自己的帖子 24 小时。每月限兑两张。', 'pin'],
    ['night', '高亮卡（示例）', 'card', 60, 28, '让自己发布的一篇帖子在列表中高亮标题，持续三天。', 'highlight'],
  ];
  const ids = await Promise.all(goods.map(async ([key, name, cat, price, stock, description, kind], index) => {
    const image = await demoImage(directory, member('owner'), index, store, inkFile(key), 'shop', kind === 'frame');
    const limited = kind === 'makeup' || kind === 'pin';
    return store.economy.saveItem(null, { name, cat, kind, price, stock, description, image, active: true,
      limitPer: limited ? 'month' : null, limitN: limited ? 2 : null, minLevel: kind === 'pin' ? 1 : 0, minDays: 0,
      delivery: cat === 'digital' ? `本地演示原图：/api/community/images/${image}.webp` : '', note: '' });
  }));
  // The preview only changes presentation order. Re-read the actual catalogue
  // on each request so stock, availability and permissions remain live.
  const positions = new Map(ids.map((id, index) => [id, index]));
  const catalogue = store.economy.catalogue;
  store.economy.catalogue = (...args) => {
    const result = catalogue(...args);
    result.items.sort((a, b) => (positions.get(a.id) ?? ids.length) - (positions.get(b.id) ?? ids.length));
    return result;
  };
}

export async function createCommunityDemo({ simplePosting = true, visualDemo = false, newsDemo = false, invitationsDemo = false, teahouseDemo = false, managementDemo = false, campusDemo = false } = {}) {
  const people = { ...basePeople, ...(teahouseDemo ? {
    assistantvip: { name: '协助会员', uid: '10011', vip: true, days: 120, bio: '本地有效 VIP 协管，只以普通会员身份进入茶室。', level: 2 },
  } : {}) };
  if (visualDemo) {
    for (const [id, [name, bio]] of Object.entries(inkPeople)) people[id] = { ...people[id], name, bio };
    people.demo.vip = true;
  }
  const directory = mkdtempSync(resolve(tmpdir(), 'sansphase-community-preview-'));
  new DatabaseSync(resolve(directory, 'content.db')).close();
  await migrateCommunity(directory);
  // The local demonstration uses the same durable queue as profile edits;
  // replaced backgrounds are removed before the next response, not after a day.
  const profilePeople = { ...people, [previewOwnerReaderId]: { name: '無相·个人', uid: '10008', vip: true, days: 0, bio: '这是我的个人资料。', ownerReader: true } };
  const profiles = createCommunityPreviewProfile(directory, profilePeople, { ownerReaderId: previewOwnerReaderId });
  const store = createCommunityStore(directory, { previewCatalog: true, queueFile: profiles.queueFile });
  if (visualDemo) {
    mkdirSync(resolve(directory, 'uploads'), { recursive: true });
    for (const [id, [, , key]] of Object.entries(inkPeople)) {
      const avatar = randomUUID();
      copyFileSync(inkFile(key), resolve(directory, 'uploads', `reader-avatar-${avatar}.webp`));
      profiles.publicRow(id).avatar = avatar;
    }
    const boards = store.boards.catalog();
    store.boards.reorder(['showcase', ...boards.items.map(board => board.id).filter(id => id !== 'showcase')], member('owner'), boards.version);
    await seedInkShop(store, directory);
  }
  const now = Date.now();
  const at = (minutesAgo) => new Date(now - minutesAgo * 60000).toISOString();
  if (newsDemo) {
    const catalog = store.boards.create({ name: 'AI资讯', description: '本地演示资讯，仅用于检查榜单布局和发布时间。', icon: 'bot' }, member('owner'));
    const board = catalog.items.find(item => item.zh === 'AI资讯');
    if (!board) throw Error('Local news fixture board was not created.');
    const titles = ['Agent 工具更新记录', '模型能力与使用场景整理', '开源项目发布记录', 'AI 产品功能变化', '行业信息与来源汇总', '本周智能体动态整理'];
    titles.forEach((title, index) => store.createTopic({ board: board.id, author: member('owner'), title: `[本地演示] ${title}`,
      body: '这是本地演示资讯，仅用于检查标题、卡片密度和发布时间，不会发布到线上。', now: at([5, 90, 420, 1500, 3000, 5000][index]) }));
  }
  const joinedDays = id => id === previewOwnerReaderId ? 0 : visualDemo && id === 'demo' ? 180 : visualDemo && id === 'linjian' ? 500 : people[id].days;
  const posters = ['fox', 'art', 'photo', 'desk'];
  const images = async (author, count, offset) => {
    const ids = [];
    for (let i = 0; i < count; i++) {
      const source = visualDemo ? inkFile(posters[(offset + i) % posters.length]) : null;
      ids.push(await demoImage(directory, member(author), offset + i, store, source));
    }
    return ids;
  };
  const reply = (topicId, author, body, minutesAgo, quoteId = null) => store.addReply({ topicId, author: member(author), body, quoteId, now: at(minutesAgo) }).id;
  if (campusDemo) {
    const board = 'campus-ncwu';
    store.boards.create({ id: board, name: '华水校园', description: '聊聊华北水利水电大学的学习、实践与校园生活。', icon: 'book-open' }, member('owner'));
    const question = store.createTopic({ board, author: member('yuanshan'), title: '水文课的降雨数据，怎么画成一张好读的图？',
      body: '想把一周的降雨量和河道水位放在一起看。两条曲线叠在一起有点乱，大家做课程报告时是怎么处理的？', images: await images('yuanshan', 1, 3), now: at(95) });
    reply(question.id, 'linjian', '可以上面画降雨柱状图，下面画水位折线图。把时间刻度对齐，就能看出涨水比降雨晚了多久。', 47);
    store.createTopic({ board, author: member('mobai'), title: '想画一张华水校园手绘地图，大家会标出哪些地方？',
      body: '我先画了从校门到图书馆的路，还想把适合安静看书的小角落也标上。欢迎补充你最喜欢的校园一角。', images: await images('mobai', 1, 1), now: at(210) });
  }
  // By default, sample accounts have no convention consent: preview exercises
  // the first-visit reading flow. Explicit managementDemo later seeds consent
  // for synthetic managers only, so the console's review workflow is testable.
  // Give most members some 星尘 to spend first. The preview reader's opening
  // balance is explicitly initial credit, so the ledger does not pretend it
  // came from a check-in.
  for (const [id, amount] of [['demo', 800], ['linjian', 900], ['mobai', 400], ['yuanshan', 60], ['steward', 120]]) store.ledger.credit(member(id), amount, 'initial', null, at(60 * 24 * 20));

  const question = store.createTopic({ board: 'qa', author: member('linjian'), title: 'ComfyUI 里 IPAdapter 和 ControlNet 一起用，人脸就崩',
    body: 'IPAdapter 单独用没问题，ControlNet 单独用也没问题。\n\n两个一起接上以后，人脸五官就开始错位。权重都是 **0.8**，模型是 `SDXL`。有人遇到过吗？@远山', tags: ['ComfyUI', '工作流'], bounty: 50, now: at(180) }).id;
  const answer = reply(question, 'yuanshan', '把 IPAdapter 的权重降到 0.5 左右试试，两个都 0.8 的话会互相抢。', 160);
  reply(question, 'mobai', '另外检查一下 ControlNet 的起止步数，人脸细节主要在后半段。\n\n> 起始 0.3，结束 0.9 就够了', 150);
  reply(question, 'demo', '同问，我也遇到过，降权重确实有用。', 140, answer);
  store.accept(answer, at(120));
  const open = store.createTopic({ board: 'qa', author: member('demo'), title: 'Flux 的 LoRA 训练，显存 12G 够吗？',
    body: '手上是一张 4070 Ti，12G 显存。想训一个自己画风的 LoRA，大概 30 张图。\n\n- 需要开哪些省显存的选项？\n- batch size 设多少合适？', tags: ['本地模型', '新手'], bounty: 20, now: at(40) }).id;
  const linjianOpenReply = reply(open, 'linjian', '12G 可以，打开梯度检查点，batch size 1，分辨率先用 768。', 25);
  const work = store.createTopic({ board: 'showcase', author: member('mobai'), title: visualDemo ? '我用 AI 画了《山海经》里的九尾狐' : '用 AI 做了一套节气海报',
    body: visualDemo ? '试着把传统水墨和现代插画融合在一起，记录这次从草图到成稿的过程。\n\n起初，我让九条尾巴均匀散开。画了几版，狐狸总像一朵过分规整的花。后来把尾巴分成三组，一组压在身体下方，两组顺着山势向上生长，画面终于有了风。' : '二十四节气做了前六张，底图是生成的，排版和字体是手调的。欢迎提意见。', tags: ['Midjourney', '提示词'],
    images: await images('mobai', visualDemo ? 1 : 3, 0), meta: { tools: 'Midjourney · Figma', model: 'Midjourney v7', usage: '个人创作，不可商用', prompt: visualDemo ? '青丘山，九尾白狐，青绿山水，朱砂点染。' : 'solar terms poster, ink wash texture, gold foil accents, minimal layout --ar 4:5 --style raw', promptMode: 'paid', price: 20 }, now: at(visualDemo ? 12 : 600) }).id;
  const linjianWorkReply = reply(work, 'linjian', visualDemo ? '青绿色里的一点朱红恰到好处。' : '立春那张的配色很好看。', visualDemo ? 11 : 580);
  const tool = store.createTopic({ board: 'tools', author: member('yuanshan'), title: '推荐一个本地跑的语音转文字工具',
    body: '最近在用 whisper.cpp，M 系列芯片上速度很快，中文识别也够用。开源免费，适合整理录音和课程。', tags: ['本地模型', '效率'],
    resource: { url: 'https://github.com/ggerganov/whisper.cpp', kind: '软件', price: '免费', platform: 'macOS · Windows · Linux' }, now: at(1500) }).id;
  const moment = store.createTopic({ board: 'moments', author: member('linjian'), title: '', body: '今天终于把第一个 Agent 跑通了。从读文档到跑通用了三个晚上，最大的收获是：先把任务拆小。',
    tags: ['Claude'], images: await images('linjian', 1, 3), now: at(60) }).id;
  const demoWork = store.createTopic({ board: 'showcase', author: member('demo'), title: '我的第一套星空工作流', body: '用本地模型做了一组星空练习，记录参数和失败的尝试。', tags: ['工作流'], images: visualDemo ? [await demoImage(directory, member('demo'), 0, store, inkFile('night'))] : await images('demo', 1, 1),
    meta: { tools: 'ComfyUI', model: 'SDXL', usage: '个人创作，不可商用', prompt: '', promptMode: 'public', price: 0 }, now: at(80) }).id;
  store.economy.redeem(member('demo'), 'card-pin', { level: 2, owner: false, joinedAt: at(people.demo.days * 24 * 60), now });
  store.economy.paidPin(demoWork, member('demo'), now - 15 * 60000);
  store.createTopic({ board: 'meta', author: member('owner'), title: '社区开放测试：先读一下社区公约',
    body: '这是本地预览里的示例帖子。发帖、回复、点赞、收藏、签到、兑换都可以试，数据会在预览停止后清除。\n\n觉得处理错了，可以在站务反馈里申诉。', tags: ['新手'], pin: true, now: at(2400) }).id;
  store.createTopic({ board: 'vip', author: member('mobai'), title: '会员茶室：这个月想一起做一个小项目吗', body: '比如每人做一张同主题的海报，月底一起发到作品展廊。', now: at(300) });
  const mountain = store.createTopic({ board: 'showcase', author: member('linjian'), title: visualDemo ? '走过雪山的阴影，光就在对面' : '水墨风格的猫', body: visualDemo ? '清晨六点出发，沿着山脊走了三个小时，等到了这一刻。' : '', tags: ['Stable Diffusion'], images: await images('linjian', visualDemo ? 1 : 2, visualDemo ? 2 : 1),
    meta: { tools: 'Stable Diffusion · Krita', model: 'SDXL', usage: '可商用', prompt: visualDemo ? 'snow mountains at sunrise' : 'a cat, ink wash painting, negative space', promptMode: 'public', price: 0 }, now: at(900) }).id;
  // Keep the preview levels honest with a real public catalogue and ordinary
  // interactions, rather than direct level writes or numbered filler replies.
  const progressSpecs = [
    ['qa', '本地模型的显存预算怎么估', '先看分辨率、批量和量化方式，再决定显卡。', 'linjian'],
    ['qa', 'ControlNet 线稿总是跟不住', '把预处理器和模型版本先对齐，权重从 0.6 开始。', 'linjian'],
    ['showcase', '一组低饱和城市海报', '用简单几何和留白做了一次版式练习。', 'linjian'],
    ['showcase', '给旧照片做了光线重建', '保留原构图，只让光影和颗粒更自然。', 'linjian'],
    ['meta', '社区搜索的两个小建议', '希望能按标签和版块一起筛选。', 'linjian'],
    ['tools', '批量整理提示词的本地脚本', '把常用参数归档后，找起来省了很多时间。', 'mobai'],
    ['tools', '一款轻量的图片压缩工具', '适合发帖前处理大图，保留原图比例。', 'mobai'],
    ['showcase', '用纸张纹理做了一张封面', '纹理只作为背景，主体仍然保持清晰。', 'mobai'],
    ['moments', '', '今天把一段很久没整理的素材重新归档了。', 'mobai'],
    ['qa', 'LoRA 数据集怎样保持风格统一', '我会先固定构图，再逐步增加姿态变化。', 'mobai'],
    ['tools', '开源字幕工具的使用记录', '中文断句效果不错，导出前再手动检查一次。', 'yuanshan'],
    ['tools', '桌面端图片标注的小技巧', '先统一命名，再用批处理补齐元数据。', 'yuanshan'],
    ['moments', '', '把失败的参数也记下来，后来复盘时很有用。', 'yuanshan'],
    ['showcase', '第一次做完整的星空练习', '从构图到后期都留下了过程记录。', 'demo'],
  ];
  const progressTopics = await Promise.all(progressSpecs.map(async ([board, title, body, author], i) => store.createTopic({ board, author: member(author), title, body, tags: ['预览'], images: visualDemo && board === 'showcase' ? await images(author, 1, i) : [], now: at(2300 + i) }).id));
  const publicTopics = [question, open, work, tool, moment, demoWork, ...progressTopics];
  const linjianReplyTopics = new Set([open, tool, demoWork, ...progressTopics.slice(5, 10), progressTopics[10]]);
  for (const topicId of publicTopics) {
    if (visualDemo && topicId === work) reply(work, 'demo', '像是从书页里走出来的一样。', 10);
    else reply(topicId, linjianReplyTopics.has(topicId) ? 'linjian' : 'demo', '我也遇到过类似情况，先记录下来，之后按这个方向试试。', 2100);
  }
  // Visits are recorded on separate Beijing days; views cover twenty public
  // topics for the members whose preview levels should be visible.
  for (const [id, days] of [['demo', 15], ['linjian', 40], ['mobai', 15], ['yuanshan', 3]]) {
    for (let d = 1; d <= days; d++) store.members.visit(member(id), now - d * 86400e3);
    for (const topicId of publicTopics) store.view(topicId, member(id), now - 1000 * 60000);
  }
  const otherLikers = ['linjian', 'mobai', 'yuanshan', 'newbie', 'steward', 'spam', 'owner'];
  for (const replyId of [linjianOpenReply, linjianWorkReply])
    for (const liker of otherLikers) if (liker !== 'linjian') store.like({ kind: 'reply', id: replyId }, member(liker), true, { rewarding: false, now: at(880) });
  const demoTopics = [demoWork, progressTopics.at(-1)];
  for (const topicId of demoTopics) for (const liker of otherLikers) store.like({ kind: 'topic', id: topicId }, member(liker), true, { rewarding: false, now: at(1000) });
  const linjianTopics = [question, moment, ...progressTopics.slice(0, 5)];
  for (const topicId of linjianTopics) for (const liker of otherLikers) if (liker !== 'linjian') store.like({ kind: 'topic', id: topicId }, member(liker), true, { rewarding: false, now: at(950) });
  const mobaiTopics = [work, ...progressTopics.slice(5, 9)];
  for (const topicId of mobaiTopics) for (const liker of otherLikers) if (liker !== 'mobai') store.like({ kind: 'topic', id: topicId }, member(liker), true, { rewarding: false, now: at(900) });
  for (const topicId of progressTopics.slice(0, 10)) reply(topicId, 'mobai', '这个方向很实用，我会按你的步骤再试一遍。', 800);
  store.setFeatured(question, true, { actor: member('owner'), now: at(700) });
  // A new member's post with a link waits for review; a reported reply is hidden.
  store.createTopic({ board: 'tools', author: member('newbie'), title: '这个网站可以免费抠图', body: '', resource: { url: 'https://example.com/cutout', kind: '网站', price: '免费', platform: '网页' }, pending: '初光等级，帖子带外链', now: at(30) });
  const spam = reply(tool, 'spam', '加我领取全套教程资料，限时免费', 50);
  store.report({ target: { kind: 'reply', id: spam }, reporter: member('linjian'), reporterLevel: 3, reason: '垃圾广告 / 引流', note: '明显是广告' });
  store.hide({ kind: 'reply', id: spam }, '举报：垃圾广告 / 引流');

  // Likes, views, votes, thanks, an unlock and a featured post.
  for (const [topicId, likers] of [[question, ['yuanshan', 'mobai', 'demo']], [work, ['linjian', 'yuanshan', 'demo', 'steward']], [tool, ['mobai', 'linjian']], [moment, ['demo', 'mobai']]])
    for (const liker of likers) { store.like({ kind: 'topic', id: topicId }, member(liker), true, { rewarding: true, now: at(100) }); store.view(topicId, member(liker)); }
  store.like({ kind: 'reply', id: answer }, member('demo'), true, { rewarding: true, now: at(110) });
  for (const [voter, value] of [['linjian', 'alive'], ['mobai', 'alive'], ['demo', 'dead']]) store.vote(tool, member(voter), value, at(200));
  store.thank({ kind: 'reply', id: answer }, member('linjian'), member('yuanshan'), at(115));
  store.economy.unlock(work, member('linjian'), 20, member('mobai'), now - 400 * 60000);
  store.setFeatured(work, true, { actor: member('owner'), now: at(500) });
  store.members.follow(member('linjian'), member('demo'), true, at(70));
  store.members.follow(member('demo'), member('mobai'), true, at(800));

  // 预览读者 checked in for the last six days (today earns +1), wears the gold frame and has a make-up card.
  for (let d = visualDemo ? 5 : 6; d >= 1; d--) store.economy.checkin(member('demo'), { now: now - d * 86400e3 });
  for (const [id, minutes] of [['linjian', 3], ['mobai', 7], ['steward', 12]]) store.economy.checkin(member(id), { vip: people[id].vip, now: now - minutes * 60000 });
  if (visualDemo) {
    // Simulated attendance is passed through the real policy and the existing
    // check-in operation. No fixture writes pretend an unearned tier is earned.
    for (const [id, days, end] of [['demo', 101, 7], ['linjian', 364, 1]]) {
      const author = member(id);
      store.members.badgeState(author, { now, joinedAt: at(joinedDays(id) * 24 * 60) });
      for (let d = days; d >= end; d--) {
        const time = now - d * 86400e3;
        if (!store.economy.checked(author, time)) store.economy.checkin(author, { now: time });
      }
      store.members.badgeState(author, { now, joinedAt: at(joinedDays(id) * 24 * 60) });
    }
  }
  const context = (id) => ({ level: people[id].level ?? 1, owner: false, joinedAt: at(people[id].days * 24 * 60), now });
  store.economy.redeem(member('demo'), 'frame-gold', context('demo'));
  if (visualDemo) store.economy.equip(member('demo'), 'frame', null);
  store.economy.redeem(member('demo'), 'card-makeup', context('demo'));
  store.economy.redeem(member('linjian'), 'color-aurora', context('linjian'));
  store.economy.redeem(member('linjian'), 'cover-aurora', context('linjian'));
  // Items the owner put up: a prompt handbook and a limited tote bag, one waiting to ship.
  const book = store.economy.saveItem(null, { cat: 'digital', name: '無相提示词手册', description: '站长整理的 120 条常用提示词和参数说明，PDF。', price: 40, stock: null, limitPer: null, limitN: null, minLevel: 0, minDays: 0, delivery: '下载链接：https://example.com/prompt-book.pdf\n提取码：wx24（本地预览示例）', note: '', active: true });
  const bag = store.economy.saveItem(null, { cat: 'goods', name: '無相帆布袋', description: '黑色帆布袋，烫金字标。限量 20 个。', price: 300, stock: 20, limitPer: 'year', limitN: 1, minLevel: 1, minDays: 30, delivery: '', note: '包邮', active: true });
  const demoOrder = store.economy.redeem(member('demo'), bag, { ...context('demo'), shipping: { name: '预览读者', phone: '13800138000', address: '浙江省杭州市西湖区示例路 1 号（本地预览示例）' } }).order;
  store.economy.ship(demoOrder, now - 12 * 60000, { company: '顺丰', number: 'SF-PREVIEW-10001' });
  store.economy.redeem(member('linjian'), bag, { ...context('linjian'), shipping: { name: '林间', phone: '13900139000', address: '浙江省杭州市西湖区示例路 2 号（本地预览示例）' } });
  store.economy.redeem(member('mobai'), book, context('mobai'));
  store.members.mute(member('spam'), 7, '垃圾广告 / 引流', member('owner'), now - 3600e3);
  // Explicit fixture grants exercise the same appointment chain as production.
  // These are demo accounts, not defaults for ordinary appointed moderators.
  for (const id of ['general', 'steward', 'assistant']) store.members.ensure(member(id));
  const capabilities = communityStaffCapabilities.map(capability => capability.id);
  store.staff.appoint(member('owner'), member('general'), { role: 'general', boards: communityBoards.map(board => board.id), permissions: capabilities, delegable: capabilities });
  store.staff.appoint(member('general'), member('steward'), { role: 'moderator', boards: ['qa', 'tools'], permissions: capabilities, delegable: capabilities });
  store.staff.appoint(member('steward'), member('assistant'), { role: 'assistant', boards: ['qa'], permissions: [...communityStaffDefaultPermissions.assistant], delegable: [] });
  if (managementDemo) {
    // Only the separate console demonstration opts in. These synthetic staff
    // accounts completed the ordinary reading interval; no real user consents
    // and no defaults in the other previews are changed.
    const version = store.convention.current().version;
    for (const id of ['owner', 'general', 'steward', 'assistant']) {
      store.convention.read(member(id), version, now - 10000);
      store.convention.agree(member(id), version, now);
    }
    store.createTopic({ board: 'qa', author: member('newbie'), title: '本地审核示例：模型安装后无法启动',
      body: '这是社区后台的合成待审样例。安装模型后启动失败，想请教如何定位问题。', pending: '本地管理审核示例', now: at(8) });
  }
  if (teahouseDemo) {
    store.members.ensure(member('assistantvip'));
    store.staff.appoint(member('steward'), member('assistantvip'), { role: 'assistant', boards: ['qa'], permissions: [...communityStaffDefaultPermissions.assistant], delegable: [] });
  }
  // A few notifications for 预览读者 beyond the actual shipped order above.
  store.members.notify(member('demo'), { type: 'system', text: '你兑换的物品已经发货', data: { order: 'shipped', item: '無相帆布袋', company: '顺丰', tracking: 'SF-PREVIEW-10001' } }, at(12));
  store.members.notify(member('demo'), { type: 'mention', actor: member('linjian'), topicId: open, text: '在回复里提到了你', data: { where: 'reply' } }, at(24));

  // Show the complete review loop: the owner rejects a demo-authored pending
  // post, leaving the reason and Meta appeal link in the author's inbox.
  const rejected = store.createTopic({ board: 'tools', author: member('demo'), title: '待审核的预览资源', body: '这是会被站长拒绝的本地示例。', pending: '初光等级，帖子带外链', now: at(18) }).id;
  store.rejectTopic(rejected, '与版块无关', '预览中的审核示例', at(10));

  // Trigger the normal level calculation after the evidence is seeded.
  for (const id of Object.keys(people)) store.members.level(member(id), now);

  // Seed the accepted showcase once. Moderator pinning later changes the feed,
  // while homepage and board banners remain independently managed selections.
  const bannerAccess = { actor: member('owner'), browsingAsReader: false, canSeeBoard: () => true };
  for (const scope of ['home', ...communityBoards.map(board => board.id)]) {
    if (scope === 'home' && visualDemo) {
      const paper = store.createTopic({ board: 'meta', author: member('owner'), title: '以 AI 为笔，重绘《山海经》中的异兽',
        body: '这周一起读《山海经》。一只兽、一棵树，或者一段没有人走过的山路，都可以成为创作的起点。欢迎在作品展廊分享你的成稿，也留一句让你停下来的原文。', now: at(1430) }).id;
      const notes = store.createTopic({ board: 'tools', author: member('yuanshan'), title: '我的 Obsidian + Claude 知识库工作流',
        body: '用一周时间整理了散落在各处的笔记，分享一套可以每天坚持的轻量流程。\n\n我把每天新收到的东西先放进收件箱，每一条只记三件事，出处、想保留的原句，以及自己为什么想留下它。', tags: ['Claude', '工作流', '效率'], images: await images('yuanshan', 1, 3),
        resource: { url: 'https://obsidian.md/', kind: '软件', price: '免费', platform: 'macOS · Windows · Linux' }, now: at(38) }).id;
      const sea = store.createTopic({ board: 'showcase', author: member('linjian'), title: '风从海上来，一组夏日感的插画练习',
        body: '想画出被阳光晒透的浪花，试了试用木刻的线条去表现海水。\n\n这次从一小块浪花开始画。浅色的线条要跟着水走，深色的线条留给浪的背面。最后补上一面红帆，才有了可以用来对比的大小。',
        tags: ['Midjourney', '可商用'], images: await images('linjian', 1, 1), now: at(80) }).id;
      store.setFeatured(sea, true, { actor: member('owner'), now: at(70) });
      store.setFeatured(notes, true, { actor: member('owner'), now: at(25) });
      reply(work, 'steward', '尾巴的走向和远处的山脊连在了一起，这个细节好喜欢。', 9);
      reply(work, 'mobai', '谢谢！最初整座山都是红的，后来一点点减了下来。', 8);
      reply(notes, 'assistant', '收件箱的思路很适合我。', 36);
      reply(notes, 'newbie', '试过用标签代替目录吗？', 35);
      reply(notes, 'yuanshan', '试过，现在我只用标签标记进度。', 34);
      reply(sea, 'mobai', '海浪的线条很有节奏。', 75);
      reply(sea, 'steward', '这艘小船很有故事。', 74);
      store.bookmark(notes, member('demo'), true, at(30));
      store.bookmark(sea, member('demo'), true, at(65));
      store.banners.replace(scope, store.banners.get(scope, bannerAccess.canSeeBoard).version, [
        { topicId: paper, title: '山海有灵', cover: null },
        { topicId: sea, title: '云端漫游', cover: null },
        { topicId: mountain, title: '山海见雪', cover: null },
      ], bannerAccess);
      continue;
    }
    const rows = store.listTopics({ ...(scope === 'home' ? {} : { board: scope }), sort: 'active', page: 1, pageSize: 20 }).items.filter(topic => scope !== 'home' || topic.board !== 'vip');
    const pinned = rows.filter(topic => topic.pinned).slice(0, 5);
    const chosen = [...pinned, ...rows.filter(topic => !topic.pinned && topic.featured && topic.thumbs.length).slice(0, Math.min(2, 5 - pinned.length))];
    store.banners.replace(scope, store.banners.get(scope, bannerAccess.canSeeBoard).version,
      chosen.map(topic => ({ topicId: topic.id, title: '', cover: null })), bannerAccess);
  }

  // A distinct sample reader backs the owner's personal identity. Its balance,
  // inventory, visits and achievement history start empty; display privileges
  // come from the same owner-reader marker used by the production service.
  const byUid = new Map(Object.entries(profilePeople).map(([id, info]) => [info.uid, member(id)]));
  const frames = createCommunityFrameAuthority({ store, directory });
  // Synthetic invitation records use the actual settlement module. They are
  // opt-in preview data and never create accounts or send registration mail.
  const invitationCodes = new Map(Object.keys(profilePeople).map(id => [id, randomBytes(18).toString('base64url')]));
  const invitationRows = invitationsDemo ? new Map([
    ['newbie', { inviter: member('demo'), registeredAt: at(2 * 24 * 60) }],
    ['linjian', { inviter: member('demo'), registeredAt: at(200 * 24 * 60) }],
  ]) : new Map();
  if (invitationsDemo || campusDemo) {
    // These isolated previews use returning sample readers. Production consent is untouched.
    const version = store.convention.current().version;
    for (const id of invitationsDemo ? Object.keys(profilePeople) : ['demo', 'linjian', 'mobai']) {
      store.convention.read(member(id), version, now - 10000);
      store.convention.agree(member(id), version, now);
    }
  }
  if (invitationsDemo) {
    const topic = store.createTopic({ board: 'chat', author: member('linjian'), title: '本地邀请审核示例', body: '这是一条用于演示邀请审核奖励的模拟帖子。',
      referral: invitationRows.get('linjian'), now: at(20) });
    store.approveTopic(topic.id, at(10), invitationRows.get('linjian'));
  }
  if (visualDemo) {
    const remaining = 368 - store.ledger.balance(member('demo'));
    if (remaining > 0) store.ledger.credit(member('demo'), remaining, 'initial', null, at(60 * 24 * 20));
  }
  const serviceFor = (siteOrigin) => createCommunityService({
    store, siteOrigin, directory, ownerId: 'owner', simplePosting, profile: profiles.access, drainFileQueue: profiles.drainFileQueue,
    ...(invitationsDemo ? {
      referralOrigin: siteOrigin,
      referralAttribution: async id => invitationRows.get(id) || null,
      referralSelf: async req => {
        const as = /(?:^|;\s*)preview_as=([a-z]+)/.exec(String(req.headers.cookie || ''))?.[1] || 'demo';
        const id = as === 'owner' ? previewOwnerReaderId : people[as] ? as : 'demo';
        return { readerId: id, code: invitationCodes.get(id), invitees: [...invitationRows].filter(([, value]) => value.inviter.id === id)
          .map(([readerId, value]) => ({ readerId, registeredAt: value.registeredAt })) };
      },
    } : {}),
    ownerReaderIdentity: async req => {
      const reader = await profiles.ownerReaderIdentity(req);
      return reader ? { kind: 'reader', id: reader.id, name: reader.nickname, vip: reader.vip } : null;
    },
    identify: async (req) => {
      const as = /(?:^|;\s*)preview_as=([a-z]+)/.exec(String(req.headers.cookie || ''))?.[1] || 'demo';
      if (as === 'owner') return { kind: 'owner', id: 'owner', name: ownerName, vip: true };
      const info = people[as] || people.demo;
      return { kind: 'reader', id: people[as] ? as : 'demo', name: info.name, vip: info.vip };
    },
    people: async (authors) => new Map(authors.flatMap((author) => {
      if (author.kind === 'owner') return [[`owner:${author.id}`, { name: ownerName, uid: 'owner', avatar: null, vip: true, joinedAt: null, bio: '' }]];
      const info = profilePeople[author.id];
      const current = profiles.publicRow(author.id);
      return info ? [[`reader:${author.id}`, { name: current?.nickname ?? info.name, uid: info.uid, avatar: current?.avatar ?? null, vip: info.vip, joinedAt: at(joinedDays(author.id) * 24 * 60), bio: current?.signature ?? info.bio, active: current?._verified === true && !current.disabled, ...(info.ownerReader ? { ownerReader: true } : {}) }]] : [];
    })),
    findMember: async (uid) => uid === 'owner' ? member('owner') : byUid.get(uid) || null,
    findByNames: async (names) => new Map([...Object.entries(profilePeople).map(([id, info]) => [profiles.publicRow(id)?.nickname ?? info.name, member(id)]), [ownerName, member('owner')]].filter(([name]) => names.includes(name))),
    avatarFile: profiles.avatarFile,
    audit: async () => {},
    words: ['赌博'],
  });
  return {
    // The integrated preview owns this room for the same lifetime as its sample accounts.
    teahouseDirectory: resolve(directory, 'teahouse'),
    invitationEligible: code => invitationsDemo && [...invitationCodes.values()].includes(code),
    // The preview may be opened as 127.0.0.1 or localhost; writes still
    // require the page's own origin, as in production.
    service(port) {
      const services = new Map([`127.0.0.1:${port}`, `localhost:${port}`].map((host) => [host, serviceFor(`http://${host}`)]));
      const primary = services.get(`127.0.0.1:${port}`);
      return { handle: (req, res) => (services.get(req.headers.host) || primary).handle(req, res),
        teahouseIdentity: req => (services.get(req.headers.host) || primary).teahouseIdentity(req),
        teahouseAuthors: (req, authors) => (services.get(req.headers.host) || primary).teahouseAuthors(req, authors),
        shareTopic: primary.shareTopic, shareImage: primary.shareImage };
    },
    readerService(port) {
      const services = new Map([`127.0.0.1:${port}`, `localhost:${port}`].map(host => [host, profiles.readerService(`http://${host}`, frames)]));
      const service = req => services.get(req.headers.host) || services.get(`127.0.0.1:${port}`);
      return { registrationEnabled: false, identity: req => service(req).identity(req), displayIdentity: req => service(req).displayIdentity(req), handle: (req, res) => service(req).handle(req, res) };
    },
    authorService: {
      identity: async req => /(?:^|;\s*)preview_as=owner(?:;|$)/.test(String(req.headers.cookie || '')) ? { name: ownerName } : null,
      async handle(req, res) {
        const session = req.method === 'GET' && String(req.url || '').split('?')[0] === '/api/author/session';
        res.writeHead(session ? 200 : 404, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' });
        res.end(JSON.stringify(session ? await this.identity(req) : { error: '本地样例不开放品牌编辑。' }));
      },
    },
    close() {
      store.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}
