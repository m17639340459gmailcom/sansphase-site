import { communityRules, communityShopCats, beijingDay, communityReportReasons, checkinReward } from '../src/community-rules.mjs';
import { experienceCatalogue, vipCatalogue } from './community-experience.ts';
import { fail, same, memberKey } from './community-db.ts';
import type { CommunityAuthor } from './community-db.ts';
import type { Ctx } from './community-context.ts';
import { communityStaffDefaultPermissions } from '../src/community-staff.ts';
import type { CommunityStaffRole, CommunityStaffPermission } from '../src/community-staff.ts';
import { communityIconDefinition } from '../src/community-icon-policy.ts';

const r = communityRules;
const flag = (value: unknown) => value !== false;
const shippingText = (value: unknown, label: string, [min, max]: [number, number]) => {
  const text = typeof value === 'string' ? value.trim() : '';
  if ([...text].length < min || [...text].length > max || /[\u0000-\u001f<>]/.test(text)) throw fail(`请填写${label}（${min}–${max} 个字）。`);
  return text;
};
// A member reachable by public UID, or 404.
async function memberByUid(ctx: Ctx, uid: string) {
  const member = await ctx.options.findMember?.(uid);
  if (!member) throw fail('找不到这个成员。', 404);
  return member;
}
async function joinedAt(ctx: Ctx, member: CommunityAuthor) {
  if (member.kind === 'owner') return null;
  return (await ctx.people([member])).get(memberKey(member))?.joinedAt || ctx.live.members.joinedAt(member);
}

export async function memberRoutes(ctx: Ctx): Promise<boolean> {
  const { live, me, path, method, url, viewer } = ctx;
  const { members, economy, ledger } = live;
  const visibleGroups = () => economy.categories().filter(group => ctx.school.categoryAllowed(group.id));
  const visibleTypes = () => communityShopCats.filter(type => ctx.school.categoryAllowed(type.id));
  const requireShop = () => {
    if (ctx.school.shopBlocked) throw fail('当前账号不能访问商店。', 403);
  };
  if (method === 'GET') {
    if (path === 'convention') { ctx.send(live.convention.current()); return true; }
    if (path === 'me') {
      const map = await ctx.people([me]);
      const streak = economy.currentStreak(me), checked = economy.checked(me);
      const muted = members.muted(me);
      const allQueue = ctx.mod ? live.queue() : { topics: [], replies: [] };
      const queue = { topics: allQueue.topics.filter(topic => ctx.canModerateBoard(topic.board)), replies: allQueue.replies.filter(reply => {
        const board = live.topicAccess(reply.topicId)?.board;
        return Boolean(board && ctx.canModerateBoard(board));
      }) };
      const reports = ctx.mod ? live.openReports().filter(report => {
        if (ctx.owner) return true;
        const reply = report.target.kind === 'reply' ? live.reply(report.target.id) : null;
        const topic = live.topicAccess(reply ? reply.topicId : report.target.id);
        return Boolean(topic && ctx.canStaff('report.review',topic.board));
      }).length : 0;
      const orders = ctx.owner ? economy.goodsOrders().filter(order => order.status === 'pending').length : 0;
      ctx.send({
        ...ctx.person(me, map), ...ctx.school.navigation, vip: me.kind === 'reader' && !ctx.browsingAsReader ? ctx.membershipVip : viewer.vip,
        owner: ctx.owner, mod: ctx.mod, trustLevel: ctx.trustLevel, moderationBoards: ctx.moderationBoards, balance: ledger.balance(me),
        staff: ctx.staff,
        management: ctx.actualMod ? { role: ctx.actualOwner ? 'owner' : live.staff.state(me)?.role ?? null, staff: live.staff.state(ctx.actualOwner ? ctx.ownerMember : me), browsingAsReader: ctx.browsingAsReader,
          ...(ctx.actualOwner && ctx.browsingAsReader && !ctx.readOnly ? { interactive: true } : {}) } : null,
        moderationContact: members.moderationContact(me),
        convention: live.convention.state(me),
        checkedIn: checked, streak, nextReward: economy.nextCheckinReward(me, Date.now(), ctx.membershipVip),
        gainedToday: ledger.gainedToday(me), behaviourToday: ledger.behaviourToday(me), dailyCap: r.dailyCap,
        unread: members.unread(me, ctx.school.blockedBoards), agreed: members.agreed(me), inventory: economy.inventory(me),
        muted: muted ? { until: muted.until, reason: muted.reason } : null,
        manageTodo: ctx.mod ? queue.topics.length + queue.replies.length + reports + orders : 0,
        badgeState: ctx.appearancePreview(me, map)?.badgeState ?? members.badgeState(me, { joinedAt: map.get(memberKey(me))?.joinedAt }),
        iconState: ctx.iconState(me, map),
      });
      return true;
    }
    if (path === 'checkin') {
      const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(url.searchParams.get('month') || '') ? url.searchParams.get('month')! : beijingDay(Date.now()).slice(0, 7);
      const early = economy.earlyBirds();
      const map = await ctx.people([me, ...early.map(bird => bird.member)]);
      const streak = economy.currentStreak(me);
      const checkedIn = economy.checked(me);
      ctx.send({
        checkedIn, streak, dailyReward: checkinReward(false, ctx.membershipVip).base, balance: ledger.balance(me), gainedToday: ledger.gainedToday(me), behaviourToday: ledger.behaviourToday(me), vip: viewer.vip, owner: ctx.owner, browsingAsReader: ctx.browsingAsReader, readOnly: ctx.readOnly, uid: ctx.person(me, map).uid,
        month, days: economy.checkinDays(me, `${month}-01`, `${month}-31`), monthBonus: economy.monthBonus(me, month), checkinsToday: economy.checkinsToday(),
        earlyBirds: early.map(bird => ({ person: ctx.person(bird.member, map), at: bird.at })),
        makeup: economy.makeupState(me, { vip: ctx.membershipVip }), badges: members.badges(me), badgeState: ctx.appearancePreview(me, map)?.badgeState ?? members.badgeState(me, { joinedAt: map.get(memberKey(me))?.joinedAt }),
      });
      return true;
    }
    if (path === 'stardust') {
      let referrals = null;
      if (url.searchParams.get('tab') === 'invites' && me.kind === 'reader' && ctx.options.referralSelf && ctx.options.referralOrigin) {
        const self = await ctx.options.referralSelf(ctx.req);
        await ctx.refreshViewer();
        if (self && self.readerId === me.id) {
          if (!/^[A-Za-z0-9_-]{24}$/.test(self.code) || self.invitees.length > 100) throw fail('邀请信息暂不可用。', 503);
          const origin = new URL(ctx.options.referralOrigin);
          if (origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash
            || origin.protocol !== 'https:' && !(origin.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname))) throw fail('邀请地址暂不可用。', 503);
          ctx.options.assertReferralActive?.([me.id]);
          live.transaction(() => { for (const invitee of self.invitees) {
            ctx.options.assertReferralActive?.([me.id, invitee.readerId]);
            live.referrals.bind(invitee.readerId, { inviter: { kind: 'reader', id: me.id }, registeredAt: invitee.registeredAt });
          } });
          referrals = { shareUrl: `${origin.origin}/share/invite/${self.code}`, ...live.referrals.summary(me) };
        }
      }
      const flow = ['in', 'out'].includes(url.searchParams.get('flow') || '') ? url.searchParams.get('flow') as 'in' | 'out' : 'all';
      const rows = ledger.history(me, { flow, limit: 80 });
      const map = await ctx.people([me]), appearance = ctx.appearancePreview(me, map);
      const titles = new Map<string, { id: string; title: string }>();
      for (const row of rows) {
        if (!row.ref || (row.ref.kind !== 'topic' && row.ref.kind !== 'reply')) continue;
        const topicId = row.ref.kind === 'reply' ? live.reply(row.ref.id)?.topicId : row.ref.id;
        const topic = topicId ? live.topic(topicId) : null;
        if (topic && ctx.canSeeBoard(topic.board) && !topic.pending && !topic.hidden) titles.set(row.id, { id: topic.id, title: topic.title });
      }
      // What else a row is about: the item redeemed or refunded, or the day made up.
      const detail = (ref: { kind: string; id: string } | null) => ref?.kind === 'item' ? economy.item(ref.id)?.name ?? null : ref?.kind === 'day' || ref?.kind === 'month' ? ref.id : null;
      const level = appearance?.trustLevel ?? ctx.level;
      ctx.send({
        balance: ledger.balance(me), gainedToday: ledger.gainedToday(me), behaviourToday: ledger.behaviourToday(me), dailyCap: r.dailyCap,
        referrals,
        checkedIn: economy.checked(me), month: ledger.month(me), flow,
        ledger: rows.map(({ ref, ...row }) => ({ ...row, topic: titles.get(row.id) || null, detail: detail(ref) })),
        level, owner: ctx.owner, vip: ctx.ownerReaderPreview !== null || me.kind === 'reader' && ctx.membershipVip, browsingAsReader: ctx.browsingAsReader, readOnly: ctx.readOnly, steward: members.steward(me), staffRole: ctx.staff?.role ?? null, stats: members.stats(me),
        growth: appearance?.growth ?? live.experience.state(me), vipGrowth: appearance?.vipGrowth ?? live.experience.vipState(me, ctx.membershipVip), experienceCatalogue, vipCatalogue,
        progress: ctx.owner || level >= 3 ? null : members.levelProgress(me, level),
      });
      return true;
    }
    if (path === 'shop') {
      requireShop();
      const joined = await joinedAt(ctx, me);
      requireShop();
      const level = ctx.level, catalogue = economy.catalogue(me, { level, owner: ctx.owner, joinedAt: joined });
      ctx.send({ ...catalogue, items: catalogue.items.filter(ctx.school.itemAllowed), level, owner: ctx.owner,
        cats: visibleTypes(), categories: visibleGroups(), inventory: economy.inventory(me), decorations: members.decorations(me) });
      return true;
    }
    if (path === 'shop/mine') {
      const owned = economy.owned(me);
      const items = economy.items();
      ctx.send({
        balance: ledger.balance(me), categories: visibleGroups(), ...(ctx.school.shopLimited ? { cats: visibleTypes() } : {}),
        inventory: economy.inventory(me), decorations: members.decorations(me),
        looks: items.filter(item => item.cat === 'look' && owned.has(item.id)).map(item => ({ ...item, delivery: undefined })),
        digital: items.filter(item => item.kind === 'digital' && owned.has(item.id)).map(item => ({ id: item.id, name: item.name, desc: item.desc })),
        orders: economy.orders(me).map(({ member: _member, ...order }) => order),
      });
      return true;
    }
    const delivery = /^shop\/items\/([^/]+)\/delivery$/.exec(path);
    if (delivery) { ctx.send(economy.delivery(me, delivery[1])); return true; }
    if (path === 'rank') {
      const contributions = members.contributions().slice(0, 10);
      const streaks = economy.streakRanking();
      const early = economy.earlyBirds();
      const map = await ctx.people([...contributions.map(item => item.member), ...streaks.map(item => item.member), ...early.map(item => item.member)]);
      ctx.send({
        contributions: contributions.map(item => ({ person: ctx.person(item.member, map), score: item.score, likes: item.likes, accepted: item.accepted, featured: item.featured })),
        streaks: streaks.map(item => ({ person: ctx.person(item.member, map), streak: item.streak })),
        early: early.map(item => ({ person: ctx.person(item.member, map), at: item.at })),
      });
      return true;
    }
    const memberMatch = /^members\/([^/]+)$/.exec(path);
    if (memberMatch) {
      const member = await memberByUid(ctx, memberMatch[1]);
      const self = same(member, me);
      const tab = url.searchParams.get('tab') || 'topics';
      const contentTab = tab === 'topics' || tab === 'replies' || tab === 'bookmarks';
      const topicCandidates = contentTab ? live.listTopics({ author: member, sort: 'newest', page: 1, pageSize: 100 }).items : [];
      const bookmarkCandidates = contentTab && self ? live.topics(live.bookmarks(me)) : [];
      const renderedTopics = tab === 'topics' ? topicCandidates : tab === 'bookmarks' ? bookmarkCandidates : [];
      // Resolve the member and visible-content authors together. Build every
      // DTO/count in the final synchronous phase, after current actor identity.
      const map = await ctx.people([member, ...renderedTopics.flatMap(topic => topic.lastReply ? [topic.author, topic.lastReply.author] : [topic.author])]);
      const info = map.get(memberKey(member));
      if (!info) throw fail('找不到这个成员。', 404);
      const person = ctx.person(member, map);
      const stats = live.authorStats(member);
      const muted = members.muted(member);
      // Replies need no author lookup here. Read their body/images only after
      // the final wait so a withdrawn reply cannot survive as an old snapshot.
      const replyCandidates = contentTab ? live.memberReplies(member) : [];
      const publicTopics = new Map(live.publicTopicAccesses([...topicCandidates.map(topic=>topic.id), ...replyCandidates.map(reply=>reply.topicId)]).map(topic=>[topic.id,topic]));
      const visible = (id: string, board: string) => publicTopics.get(id)?.board === board && ctx.canSeeBoard(board);
      const topics=topicCandidates.filter(topic=>visible(topic.id,topic.board));
      const replies=replyCandidates.filter(reply=>visible(reply.topicId,reply.board));
      const bookmarks=bookmarkCandidates.filter(topic=>{
        const current=live.topicAccess(topic.id);
        return current&&current.board===topic.board&&ctx.canSeeBoard(current.board)
          && (!(current.pending||current.hidden)||same(current.author,me)||ctx.canModerateBoard(current.board));
      });
      const counts = contentTab ? { topics: topics.length, replies: replies.length, bookmarks: bookmarks.length }
        : live.memberContentCounts(member, { bookmarks: self, visibleBoards: live.boards.ids().filter(board => ctx.canSeeBoard(board)) });
      ctx.send({
        person, bio: info.bio, joinedAt: member.kind === 'owner' ? null : info.joinedAt || members.joinedAt(member),
        ...economy.coverDecoration(member), background: live.profileBackgrounds.state(member).approved,
        streak: economy.currentStreak(member), stats: { ...stats, topics: counts.topics, replies: counts.replies },
        follows: members.followCounts(member), following: !self && members.following(me, member), self, badges: members.badges(member),
        badgeState: ctx.appearancePreview(member, map)?.badgeState ?? members.badgeState(member, { joinedAt: info.joinedAt }),
        ...(self ? { iconState: ctx.iconState(member, map) } : {}),
        muted: (self || ctx.mod) && muted ? { id: muted.id, until: muted.until, reason: muted.reason } : null,
        canMute: ctx.canStaff('member.mute') && !self && member.kind === 'reader' && (()=>{try{live.staff.protect(me,member);return true;}catch{return false;}})(), canAppoint: ctx.canStaff('staff.appoint') && live.staff.canAppoint(me, member), steward: members.steward(member),
        staff: self ? ctx.staff : ctx.canStaff('staff.appoint') && live.staff.canAppoint(me, member) ? live.staff.state(member) : null,
        reasons: ctx.mod ? communityReportReasons : undefined,
        tab, topics: tab === 'topics' ? topics.map(topic => ({ ...ctx.topicDTO(topic,map), author: person })) : [], replies: tab === 'replies' ? replies : [],
        bookmarks: tab === 'bookmarks' ? bookmarks.map(topic=>ctx.topicDTO(topic,map)) : [], counts,
        quick: self ? { balance: ledger.balance(me), checkedIn: economy.checked(me), unread: members.unread(me, ctx.school.blockedBoards).all, orders: economy.orders(me).length } : null,
      });
      return true;
    }
    if (path === 'inbox') {
      const tab = url.searchParams.get('tab') || 'all';
      let items = members.inbox(me, tab, 60, ctx.school.blockedBoards);
      const map = await ctx.people(items.flatMap(item => item.actor ? [item.actor] : []));
      if (ctx.school.blockedBoards.length) {
        const visible = new Set(members.inbox(me, tab, 60, ctx.school.blockedBoards).map(item => item.id));
        items = items.filter(item => visible.has(item.id));
      }
      const topics = new Map<string, string>();
      for (const item of items) if (item.topicId && !topics.has(item.topicId)) {
        const topic = live.topic(item.topicId);
        if (topic && ctx.canSeeBoard(topic.board)) topics.set(item.topicId, topic.title);
      }
      ctx.send({
        tab, unread: members.unread(me, ctx.school.blockedBoards),
        items: items.map(item => ({ ...item, actor: item.actor ? ctx.person(item.actor, map) : null, topicTitle: item.topicId ? topics.get(item.topicId) || null : null })),
      });
      return true;
    }
    return false;
  }

  const body = await ctx.json();
  if (path === 'browse-mode') {
    if (!ctx.actualMod) throw fail('只有作者和版主可以切换浏览视角。', 403);
    if (typeof body.reader !== 'boolean') throw fail('请选择浏览视角。');
    if (ctx.actualOwner && body.reader && !await ctx.options.ownerReaderIdentity?.(ctx.req)) throw fail('站长的个人读者身份尚未配置或已停用。', 503);
    const secure = ctx.options.siteOrigin.startsWith('https:') ? '; Secure' : '';
    ctx.res.setHeader('Set-Cookie', `community_browse=${body.reader ? 'reader' : ''}; Path=/; HttpOnly; SameSite=Strict${secure}${body.reader ? '' : '; Max-Age=0'}`);
    ctx.send({ ok: true, browsingAsReader: body.reader });
    return true;
  }
  switch (path) {
    case 'active/visit': {
      if (Object.keys(body).length) throw fail('请从本站主动进入社区，经验由服务器结算。');
      const map = await ctx.people([me]);
      ctx.throttle('action');
      const visit = live.experience.visit(me, { vip: ctx.membershipVip }), appearance = ctx.appearancePreview(me, map);
      ctx.send({ uid: map.get(memberKey(me))?.uid ?? null, ...visit,
        growth: appearance?.growth ?? visit.growth, vipGrowth: appearance?.vipGrowth ?? visit.vipGrowth });
      return true;
    }
    case 'convention/read':
    case 'agree': {
      if (Object.keys(body).some(key => key !== 'version')) throw fail('请使用当前账号阅读并确认社区公约。');
      ctx.throttle('action');
      ctx.send(path === 'agree' ? live.convention.agree(me, body.version) : live.convention.read(me, body.version));
      return true;
    }
    case 'me/contact': {
      if (!ctx.staff) throw fail('只有当前管理身份能设置管理联系方式。', 403);
      ctx.throttle('action');
      const contact = await ctx.auditMutation('contact', () => {if(!ctx.staff)throw fail('管理权限发生变化，请刷新页面。',403);return members.setModerationContact(me, body);},
        result => ({ qqPublished: Boolean(result.qq), emailPublished: Boolean(result.email) }));
      ctx.send(contact);
      return true;
    }
    case 'checkin': {
      // Full-level owner reader visuals are not account membership. Query the
      // real profile, then recheck the authenticated execution identity at use.
      const profile = (await ctx.people([me])).get(memberKey(me));
      if (!profile || profile.active === false) throw fail('请重新登录后签到。', 401);
      ctx.throttle('action');
      ctx.send(economy.checkin(me, { vip: ctx.membershipVip }));
      return true;
    }
    case 'checkin/makeup': {
      const profile = (await ctx.people([me])).get(memberKey(me));
      if (!profile || profile.active === false) throw fail('请重新登录后补签。', 401);
      ctx.throttle('action');
      ctx.send(economy.makeup(me, String(body.day || ''), { vip: ctx.membershipVip }));
      return true;
    }
    case 'inbox/read-all': ctx.send({ read: members.readAll(me, undefined, ctx.school.blockedBoards) }); return true;
    case 'inbox/read': {
      const notice = members.notice(me, String(body.id || ''), ctx.school.blockedBoards);
      if (!notice) throw fail('通知不存在。', 404);
      members.read(me, notice.id);
      ctx.send({ ok: true });
      return true;
    }
    case 'shop/redeem': {
      requireShop();
      const joined = await joinedAt(ctx, me);
      requireShop();
      const itemId = String(body.item || '');
      // Check the live policy before idempotent replay as well as new debits.
      const checked = ctx.school.shopLimited ? economy.item(itemId) : null;
      if (ctx.school.shopLimited && (!checked || !ctx.school.itemAllowed(checked))) throw fail('没有这个物品。', 404);
      const result = live.requests.run(me, path, ctx.req.headers['x-idempotency-key'], body, () => {
        const item = checked ?? economy.item(itemId);
        if (!item) throw fail('没有这个物品。', 404);
        let shipping = null;
        if (item.kind === 'goods') {
          const input = (body.shipping || {}) as Record<string, unknown>;
          const phone = typeof input.phone === 'string' ? input.phone.replace(/[\s-]/g, '') : '';
          if (!/^1[3-9]\d{9}$/.test(phone)) throw fail('请填写正确的手机号，用于快递联系。');
          shipping = { name: shippingText(input.name, '收件人', [1, 30]), phone, address: shippingText(input.address, '收货地址', [5, 200]) };
        }
        const redeemed = live.transaction(() => {
          const result = economy.redeem(me, item.id, { level: ctx.level, owner: ctx.owner, joinedAt: joined, shipping });
          if (item.kind === 'cover' && me.kind === 'reader') live.profileBackgrounds.remove(me);
          return result;
        });
        if (item.kind === 'goods') members.notify(ctx.ownerMember, { type: 'system', actor: me, text: '兑换了实物，等待发货', data: { order: 'new', item: item.name }, link: '#/community/manage/orders' });
        return redeemed;
      }, () => ctx.throttle('action'));
      ctx.send(result, 201);
      return true;
    }
    case 'shop/equip': {
      const kind = String(body.kind || '');
      if (kind === 'icon') {
        if (body.ref !== null && typeof body.ref !== 'string' || Object.keys(body).some(key => !['kind', 'ref'].includes(key))) throw fail('请选择一枚已获得的图标，或恢复默认。');
        const ref = body.ref as string | null;
        if (ref !== null && ref !== '' && !communityIconDefinition(ref)) throw fail('图标不存在。');
        const map = await ctx.people([me]);
        const info = map.get(memberKey(me));
        if (!info || info.active === false) throw fail('请重新登录后选择图标。', 401);
        ctx.throttle('action');
        ctx.send(live.transaction(() => {
          // Read live growth, role and honors immediately before persisting the choice.
          const state = ctx.iconState(me, map);
          if (ref && !state.available.includes(ref as typeof state.available[number])) throw fail('这个图标当前不能佩戴。', 403);
          members.setIcon(me, ref);
          const iconState = ctx.iconState(me, map);
          return { icon: iconState.equipped, iconState };
        }));
        return true;
      }
      if (!['frame', 'color', 'cover'].includes(kind)) throw fail('装扮类型无效。');
      if (kind === 'frame' && body.ref === 'vipmoon') {
        if (Object.keys(body).some(key => !['kind', 'ref'].includes(key))) throw fail('请选择当前可佩戴的头像框。');
        const map = await ctx.people([me]);
        const info = map.get(memberKey(me));
        if (!info || info.active === false || me.kind !== 'reader' || !ctx.membershipVip) throw fail('这个头像框仅限有效 VIP 会员佩戴。', 403);
        ctx.throttle('action');
        ctx.send(live.transaction(() => { members.equip(me, 'frame', 'vipmoon'); return members.decorations(me); }));
        return true;
      }
      if (kind === 'cover' && body.ref !== null && typeof body.ref !== 'string') throw fail('请选择已拥有的主页背景，或恢复默认背景。');
      const ref = typeof body.ref === 'string' && body.ref ? body.ref : null;
      ctx.send(live.transaction(() => {
        const result = economy.equip(me, kind as 'frame' | 'color' | 'cover', ref);
        if (kind === 'cover' && me.kind === 'reader') live.profileBackgrounds.remove(me);
        return result;
      }));
      return true;
    }
  }
  const memberAction = /^members\/([^/]+)\/(follow|mute|steward)$/.exec(path);
  if (memberAction) {
    const member = await memberByUid(ctx, memberAction[1]);
    if (same(member, me)) throw fail('不能对自己这样做。');
    if (memberAction[2] === 'follow') { ctx.throttle('action'); ctx.send(members.follow(me, member, flag(body.on))); return true; }
    if (member.kind !== 'reader') throw fail('不能对站长这样做。', 403);
    if (memberAction[2] === 'mute') {
      ctx.requireStaff('member.mute'); live.staff.protect(me,member);
      const days = Number(body.days);
      if (![1, 7, 30].includes(days)) throw fail('请选择禁言天数。');
      const reason = String(body.reason || '');
      if (!(communityReportReasons as readonly string[]).includes(reason)) throw fail('请选择禁言原因。');
      const result = await ctx.auditMutation('mute', () => {ctx.requireStaff('member.mute');live.staff.protect(me,member);return members.mute(member, days, reason, me);}, { member: memberKey(member), days, reason });
      ctx.send(result);
      return true;
    }
    ctx.requireStaff('staff.appoint');
    if (typeof body.on !== 'boolean') throw fail('请选择任命或撤销版主。');
    const on = body.on;
    const boards = body.boards;
    const knownBoards = live.boards.ids();
    if (on && (!Array.isArray(boards) || boards.length === 0 || boards.some(board => typeof board !== 'string' || !knownBoards.includes(board)) || new Set(boards).size !== boards.length))
      throw fail('请至少选择一个有效的管理板块。');
    const current=live.staff.state(member);
    const legacyCompatibility=on && body.role===undefined && ctx.owner && live.staff.stored(member)?.legacy_origin===1 && current?.role==='moderator';
    if(on && !legacyCompatibility && (body.role===undefined || body.permissions===undefined || body.delegable===undefined))throw fail('任命需要明确职务、权限及可向下授予的权限，请刷新管理页面。');
    const role=(body.role ?? current?.role) as Exclude<CommunityStaffRole,'owner'>;
    if(on&&!['general','moderator','assistant'].includes(role))throw fail('请选择下一级职务。');
    const permissions=(body.permissions ?? current?.permissions ?? communityStaffDefaultPermissions[role]) as CommunityStaffPermission[];
    const delegable=(body.delegable ?? current?.delegable ?? []) as CommunityStaffPermission[];
    if(on)await ctx.refreshStaff([member]);
    const result=await ctx.auditMutation('staff-appointment', () => {
      ctx.requireStaff('staff.appoint');
      const result=on?{staff:(()=>{members.ensure(member);return live.staff.appoint(me,member,{role,boards:boards as string[],permissions,delegable});})(),revoked:[]}: {staff:null,revoked:live.staff.revoke(me,member)};
      members.notify(member,{type:'system',actor:me,text:on?'你的管理职务及权限已更新':'你的管理职务已撤销',data:{role:on?role:null,steward:on,boards:result.staff?.boards??[]}});
      return result;
    }, result => ({ member: memberKey(member), on, role, boards: result.staff?.boards??[], permissions:on?permissions:[],delegable:on?delegable:[],revoked:result.revoked.map(memberKey) }));
    ctx.send({ steward: on, staff:result.staff });
    return true;
  }
  return false;
}
