import type { IncomingMessage, ServerResponse } from 'node:http';
import type { CommunityAuthor } from './community-db.ts';
import type { PersonInfo } from './community-context.ts';
import { clientAddress } from './client-ip.ts';
import { createIdentityStore } from './community-identity-store.ts';
import type { IdentitySourceSession } from './community-identity-store.ts';
import { IdentityBridgeError, identityBridgePath, identityHandoffCookie, identityPeerOrigin, identityRequestBytes, identityAvatarRequestBytes, verifyIdentityRequest } from './community-identity-protocol.ts';
import type { IdentityDTO, ApprovedAvatarRead } from './community-identity-protocol.ts';
import { isApprovedAvatarVersion } from './community-avatar-url.ts';
import { normalizeReaderAvatar, readerProfileAvatarBytes } from './reader-profile-commands.ts';
import type { ReaderProfileCommands } from './reader-profile-commands.ts';
import type { ProfileKind } from './reader-workflow.ts';
import type { CommunityProfileReviewerCheck } from './community-profile-reviewer.ts';
import type { CommunityProfileReviewOperation } from './community-profile-reviewer.ts';
import { communityStaffRoles } from '../src/community-staff.mjs';
import type { CommunityProfileReviewerRole } from './community-profile-reviewer.ts';
import { readerProfileReason } from './reader-profile-commands.ts';
import { validatedFrameEligibility } from './community-frame-authority.ts';
import type { IdentityFrameEligibility, IdentityReferralAttribution, IdentityReferralSelf } from './community-identity-protocol.ts';
import { validInvitationCode } from './reader-invitations.ts';
import { readerNicknameMax } from '../src/reader-policy.ts';

type ReaderSource = { id: string; uid?: string | null; nickname: string; signature?: string | null; avatar?: string | null; vip?: boolean; vipStartedAt?: string | null; vipUntil?: string | null };
export type IdentityAuthorityOptions = {
  directory: string; siteOrigin: string; communityOrigin: string; ownerId: string; secret: string; stateEncryptionKey: string;
  readerIdentity: (req: IncomingMessage) => Promise<ReaderSource | null>;
  communityBlocks?: (readerId:string) => string[];
  ownerReaderIdentity?: (req: IncomingMessage) => Promise<ReaderSource | null>;
  ownerIdentity: (req: IncomingMessage) => Promise<{ name: string } | null>;
  people: (authors: CommunityAuthor[]) => Promise<Map<string, PersonInfo>>;
  findMember: (uid: string) => Promise<CommunityAuthor | null>;
  findByNames: (names: string[]) => Promise<Map<string, CommunityAuthor>>;
  avatar: (uid: string) => Promise<Buffer | null>;
  approvedAvatar?: (uid: string, knownVersion: string | null) => Promise<ApprovedAvatarRead | null>;
  frameEligibility?: (readerId: string) => Promise<IdentityFrameEligibility>;
  invitations?: {
    attribution: (readerId: string) => IdentityReferralAttribution | Promise<IdentityReferralAttribution>;
    self: (readerId: string) => IdentityReferralSelf | Promise<IdentityReferralSelf>;
  };
  purgeRemote?: (readerId: string) => Promise<unknown>;
  profiles?: ReaderProfileCommands;
  profileReviewer?: CommunityProfileReviewerCheck;
  now?: () => number;
};
const invalidSession = () => new IdentityBridgeError('请从主站重新进入社区。', 401);
const invalidInput = () => new IdentityBridgeError('身份请求内容无效。', 400);
const objectValue = (value: unknown): Record<string, unknown> => { if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalidInput(); return value as Record<string, unknown>; };
const exactKeys = (value: Record<string, unknown>, keys: readonly string[]) => { if (Object.keys(value).some(key => !keys.includes(key))) throw invalidInput(); };
const memberValue = (value: unknown): CommunityAuthor => {
  const member = objectValue(value);
  if (!['reader', 'owner'].includes(String(member.kind)) || typeof member.id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(member.id)) throw invalidInput();
  return { kind: member.kind as CommunityAuthor['kind'], id: member.id };
};
function selectedCookie(req: IncomingMessage, kind: 'reader' | 'owner') {
  const name = kind === 'reader' ? 'sansphase_reader_session' : 'sansphase_author_session';
  const values = String(req.headers.cookie || '').split(';').map(item => item.trim()).filter(item => item.startsWith(name + '='));
  if (values.length !== 1 || !new RegExp(`^${name}=[A-Za-z0-9._-]{1,8192}$`).test(values[0])) throw invalidSession();
  return values[0];
}
async function bodyOf(req: IncomingMessage, limit = identityRequestBytes) {
  if (Number(req.headers['content-length']) > limit) throw new IdentityBridgeError('身份请求内容过大。', 413);
  let size = 0; const chunks: Buffer[] = [];
  for await (const chunk of req) { size += chunk.length; if (size > limit) throw new IdentityBridgeError('身份请求内容过大。', 413); chunks.push(chunk); }
  return Buffer.concat(chunks);
}
const statusOf = (error: unknown) => error && typeof error === 'object' && 'status' in error && typeof error.status === 'number' && error.status >= 400 && error.status <= 599 ? error.status : 503;
export function createIdentityAuthority(options: IdentityAuthorityOptions) {
  const siteOrigin = identityPeerOrigin(options.siteOrigin), communityOrigin = identityPeerOrigin(options.communityOrigin);
  if (siteOrigin !== 'https://www.sansphase.com' || communityOrigin !== 'https://community.sansphase.com' || !options.ownerId || Buffer.byteLength(options.secret || '') < 32 || options.secret === options.stateEncryptionKey) throw Error('Identity authority requires the approved origins, fixed owner and separate private keys.');
  const store = createIdentityStore(options), now = options.now || Date.now;
  const send = (res: ServerResponse, value: unknown, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(value)); };
  const errorTo = (res: ServerResponse, error: unknown) => { if (!res.headersSent) send(res, { error: statusOf(error) >= 500 ? '账号服务暂不可用，请稍后再试。' : error instanceof Error ? error.message : '身份请求无效。' }, statusOf(error)); };
  async function identity(req: IncomingMessage, source?: IdentitySourceSession): Promise<IdentityDTO> {
    const request = source ? Object.assign(Object.create(req) as IncomingMessage, { headers: { cookie: source.cookie } }) : req;
    const reader = await options.readerIdentity(request);
    if (reader) {
      if (source && (source.kind !== 'reader' || source.id !== String(reader.id))) throw invalidSession();
      const blocks=options.communityBlocks?.(String(reader.id));
      return { viewer: { kind: 'reader', id: String(reader.id), name: reader.nickname, vip: reader.vip === true }, reader: { id: String(reader.id), uid: reader.uid || null, nickname: reader.nickname, signature: reader.signature || '', avatar: reader.avatar || null, role: 'reader', vip: reader.vip === true, vipStartedAt: reader.vipStartedAt || null, vipUntil: reader.vipUntil || null, ...(blocks?.length ? {communityBlocks:blocks} : {}) }, author: null };
    }
    const owner = await options.ownerIdentity(request);
    if (owner) {
      if (source && (source.kind !== 'owner' || source.id !== options.ownerId)) throw invalidSession();
      const personal = await options.ownerReaderIdentity?.(request);
      return { viewer: { kind: 'owner', id: options.ownerId, name: owner.name, vip: true }, reader: null, author: { name: owner.name },
        ...(personal ? { ownerReader: { id: String(personal.id), uid: personal.uid || null, nickname: personal.nickname, signature: personal.signature || '',
          avatar: personal.avatar || null, role: 'reader' as const, vip: personal.vip === true, vipStartedAt: personal.vipStartedAt || null, vipUntil: personal.vipUntil || null } } : {}) };
    }
    throw invalidSession();
  }
  async function validateSession(req: IncomingMessage, input: Record<string, unknown>) {
    if (typeof input.sessionRef !== 'string') throw invalidSession();
    const source = store.session(input.sessionRef, now());
    if (!source) throw invalidSession();
    return identity(req, source);
  }
  return {
    async handleEntry(req: IncomingMessage, res: ServerResponse) {
      try {
        if (req.method !== 'POST' || req.url !== '/api/community-entry') throw new IdentityBridgeError('不存在的操作。', 404);
        if (req.headers.origin !== siteOrigin || req.headers['x-reader-request'] !== '1') throw new IdentityBridgeError('请从主站操作。', 403);
        await bodyOf(req, 1024); store.prune(now());
        if (!store.limit(`entry-ip:${clientAddress(req).ip || 'unknown'}`, 30, 60_000, now())) throw new IdentityBridgeError('进入社区过于频繁，请稍后再试。', 429);
        const dto = await identity(req);
        if (!store.limit(`entry-member:${dto.viewer.kind}:${dto.viewer.id}`, 8, 60_000, now())) throw new IdentityBridgeError('进入社区过于频繁，请稍后再试。', 429);
        const issued = store.issue({ kind: dto.viewer.kind, id: dto.viewer.id, cookie: selectedCookie(req, dto.viewer.kind) }, now());
        res.setHeader('Set-Cookie', `${identityHandoffCookie}=${issued.binding}; Domain=sansphase.com; Path=/api/community-entry; HttpOnly; Secure; SameSite=Strict; Max-Age=60`);
        send(res, { url: `${communityOrigin}/community-enter#community-entry=${issued.ticket}`, expiresAt: new Date(issued.expiresAt).toISOString() });
      } catch (error) { errorTo(res, error); }
    },
    async handleBridge(req: IncomingMessage, res: ServerResponse) {
      try {
        if (req.method !== 'POST' || req.url !== identityBridgePath) throw new IdentityBridgeError('不存在的操作。', 404);
        const avatarEnvelope = req.headers['x-community-operation'] === 'profile-avatar';
        const body = await bodyOf(req, avatarEnvelope ? identityAvatarRequestBytes : identityRequestBytes);
        verifyIdentityRequest({ secret: options.secret, method: req.method, path: identityBridgePath, body, headers: req.headers, now: now(), consumeNonce: store.consumeNonce });
        store.prune(now());
        let value: Record<string, unknown>;
        try { value = objectValue(JSON.parse(body.toString('utf8'))); } catch { throw invalidInput(); }
        const input = objectValue(value.input);
        if (avatarEnvelope && value.operation !== 'profile-avatar' || !avatarEnvelope && body.length > identityRequestBytes) throw invalidInput();
        if (value.operation === 'referral-attribution') {
          exactKeys(value, ['operation', 'input']); exactKeys(input, ['readerId']);
          if (typeof input.readerId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(input.readerId)) throw invalidInput();
          if (!options.invitations) throw new IdentityBridgeError('邀请服务尚未配置。', 503);
          const result = await options.invitations.attribution(input.readerId);
          if (!result) { send(res, null); return; }
          if (result.inviter.kind !== 'reader' || result.inviter.id === input.readerId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(result.inviter.id)
            || !Number.isFinite(Date.parse(result.registeredAt))) throw new IdentityBridgeError('邀请归属暂不可用。', 503);
          send(res, { inviter: { kind: 'reader', id: result.inviter.id }, registeredAt: result.registeredAt }); return;
        }
        if (value.operation === 'referral-self') {
          exactKeys(value, ['operation', 'input']); exactKeys(input, ['sessionRef', 'asReader']);
          const dto = await validateSession(req, input);
          const asReader = Object.hasOwn(input, 'asReader');
          if (asReader && (input.asReader !== true || dto.viewer.kind !== 'owner')) throw invalidInput();
          const readerId = dto.viewer.kind === 'reader' ? dto.viewer.id : asReader ? dto.ownerReader?.id : null;
          if (!readerId) throw new IdentityBridgeError('请切换到已绑定的读者身份参与邀请。', 403);
          if (!options.invitations) throw new IdentityBridgeError('邀请服务尚未配置。', 503);
          const result = await options.invitations.self(readerId);
          const final = await validateSession(req, input);
          if (final.viewer.kind !== dto.viewer.kind || final.viewer.id !== dto.viewer.id || (asReader ? final.ownerReader?.id : final.viewer.id) !== readerId) throw invalidSession();
          if (result.readerId !== readerId || !validInvitationCode(result.code) || !Array.isArray(result.invitees) || result.invitees.length > 100
            || result.invitees.some(row => !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(row.readerId) || !Number.isFinite(Date.parse(row.registeredAt)))) throw new IdentityBridgeError('邀请记录暂不可用。', 503);
          send(res, { readerId, code: result.code, invitees: result.invitees.map(row => ({ readerId: row.readerId, registeredAt: row.registeredAt })) }); return;
        }
        if (value.operation === 'frame-eligibility') {
          exactKeys(value, ['operation', 'input']); exactKeys(input, ['readerId']);
          if (typeof input.readerId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(input.readerId)) throw invalidInput();
          if (!options.frameEligibility) throw new IdentityBridgeError('会员资格服务尚未配置。', 503);
          send(res, validatedFrameEligibility(await options.frameEligibility(input.readerId), now())); return;
        }
        if (value.operation === 'exchange') {
          if (typeof input.ticket !== 'string' || typeof input.binding !== 'string') throw invalidSession();
          const source = store.ticket(input.ticket, input.binding, now()); if (!source) throw invalidSession();
          const dto = await identity(req, source), sessionRef = store.exchange(input.ticket, input.binding, now());
          if (!sessionRef) throw invalidSession();
          send(res, { sessionRef, identity: dto }); return;
        }
        const profileOperation = typeof value.operation === 'string' && ['profile', 'profile-signature', 'profile-nickname', 'profile-avatar', 'profile-avatar-remove', 'profile-avatar-pending', 'profile-reviews', 'profile-review-image', 'profile-review', 'profile-advise'].includes(value.operation);
        if (!profileOperation && !['session', 'people', 'member', 'names', 'avatar'].includes(String(value.operation))) throw invalidInput();
        const dto = await validateSession(req, input);
        if (profileOperation) {
          const profiles = options.profiles;
          if (!profiles) throw new IdentityBridgeError('资料服务尚未配置。', 404);
          const check = async () => { const current = await validateSession(req, input); if (current.viewer.kind !== dto.viewer.kind || current.viewer.id !== dto.viewer.id) throw invalidSession(); };
          const reviewOperation = ['profile-reviews', 'profile-review-image', 'profile-review', 'profile-advise'].includes(String(value.operation));
          if (reviewOperation) {
            exactKeys(input, ['sessionRef', 'moderation', ...(value.operation === 'profile-reviews' ? [] : ['id']), ...(['profile-review','profile-advise'].includes(String(value.operation)) ? ['decision','reason'] : [])]);
            const assertion = objectValue(input.moderation); exactKeys(assertion, ['role', 'actor']);
            const actor = memberValue(assertion.actor); exactKeys(objectValue(assertion.actor), ['kind', 'id']);
            if (actor.kind !== dto.viewer.kind || actor.id !== dto.viewer.id
              || dto.viewer.kind === 'owner' && assertion.role !== 'owner'
              || dto.viewer.kind === 'reader' && (!communityStaffRoles.some(role => role.id === assertion.role) || assertion.role === 'owner')) throw new IdentityBridgeError('没有审核资料的权限。', 403);
            // HK alone owns moderator appointments. The signed assertion binds
            // the actor; a finite callback rechecks the current appointment
            // inside the account command's queue, immediately before approval.
            const reviewCheck = async (operation: CommunityProfileReviewOperation) => {
              await check();
              if (!options.profileReviewer) throw new IdentityBridgeError('资料审核服务尚未配置。', 503);
              const kinds = await options.profileReviewer(actor, assertion.role as CommunityProfileReviewerRole, operation);
              await check();
              return kinds;
            };
            if (value.operation === 'profile-reviews') {
              const kinds = (await reviewCheck({action:'inspect'})).filter((kind): kind is ProfileKind => kind !== 'background');
              const rows = await profiles.reviews(kinds), allowed = await reviewCheck({action:'inspect'}); send(res, rows.filter(row => allowed.includes(row.kind))); return;
            }
            if (typeof input.id !== 'string') throw invalidInput();
            if (value.operation === 'profile-review-image') { const image = await profiles.reviewImage(input.id, async () => { await reviewCheck({action:'inspect',kind:'avatar'}); }); send(res, { base64: image.toString('base64') }); return; }
            if (input.decision !== 'approve' && input.decision !== 'reject') throw invalidInput();
            if (!store.limit(`profile-review:${dto.viewer.kind}:${dto.viewer.id}`, 60, 60_000, now())) throw new IdentityBridgeError('操作过于频繁，请稍后再试。', 429);
            const reason = readerProfileReason(input.reason, input.decision);
            const checkProposal = async (kind?: ProfileKind, action?: 'inspect'|'advise'|'decide') => {
              if (!kind || action !== 'advise' && action !== 'decide') throw invalidInput(); await reviewCheck({action,kind});
            };
            const result = value.operation === 'profile-advise'
              ? await profiles.advise(input.id, input.decision, reason, { ...actor, source:'community' }, ['avatar','signature','nickname'], checkProposal)
              : await profiles.review(input.id, input.decision, { ...actor, source:'community' }, ['avatar','signature','nickname'], checkProposal, reason);
            send(res, result); return;
          }
          exactKeys(input, ['sessionRef', 'asReader', ...(value.operation === 'profile-signature' ? ['signature'] : value.operation === 'profile-nickname' ? ['nickname'] : value.operation === 'profile-avatar' ? ['base64'] : [])]);
          const asReader = Object.hasOwn(input, 'asReader');
          if (asReader && (input.asReader !== true || dto.viewer.kind !== 'owner')) throw invalidInput();
          if (dto.viewer.kind !== 'reader' && !asReader) throw new IdentityBridgeError('当前身份不能修改读者资料。', 403);
          const target = asReader ? dto.ownerReader?.id : dto.viewer.id;
          if (!target) throw new IdentityBridgeError('站长个人读者身份尚未配置或已停用。', 503);
          const personalCheck = async () => {
            const current = await validateSession(req, input);
            if (current.viewer.kind !== dto.viewer.kind || current.viewer.id !== dto.viewer.id || (asReader ? current.ownerReader?.id : current.viewer.id) !== target) throw invalidSession();
          };
          if (value.operation === 'profile') { const state = await profiles.state(target); await personalCheck(); send(res, state); return; }
          if (value.operation === 'profile-avatar-pending') { const image = await profiles.pendingAvatar(target, personalCheck); send(res, { base64: image.toString('base64') }); return; }
          if (!store.limit(`profile-write:${target}`, 30, 60_000, now())) throw new IdentityBridgeError('操作过于频繁，请稍后再试。', 429);
          if (value.operation === 'profile-signature') { send(res, await profiles.submitSignature(target, input.signature, personalCheck)); return; }
          if (value.operation === 'profile-nickname') { send(res, await profiles.submitNickname(target, input.nickname, personalCheck)); return; }
          if (value.operation === 'profile-avatar-remove') { send(res, await profiles.removeAvatar(target, personalCheck)); return; }
          if (typeof input.base64 !== 'string' || input.base64.length > Math.ceil(readerProfileAvatarBytes / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(input.base64)) throw invalidInput();
          const bytes = Buffer.from(input.base64, 'base64');
          if (bytes.toString('base64') !== input.base64 || bytes.length > readerProfileAvatarBytes) throw invalidInput();
          const image = await normalizeReaderAvatar(bytes, 'image/webp');
          send(res, await profiles.submitAvatar(target, image, personalCheck)); return;
        }
        if (value.operation === 'session') { send(res, dto); return; }
        if (value.operation === 'people') {
          if (!Array.isArray(input.authors) || input.authors.length > 100) throw invalidInput();
          const authors = input.authors.map(memberValue), map = await options.people(authors);
          const requested = new Set(authors.map(author => `${author.kind}:${author.id}`));
          send(res, [...map].filter(([key]) => requested.has(key)).map(([key, info]) => [key, { name: info.name, uid: info.uid, avatar: info.avatar, vip: info.vip === true, joinedAt: info.joinedAt, bio: info.bio, active: info.active === true,
            ownerReader: info.ownerReader === true,
            ...(Object.hasOwn(info, 'vipUntil') ? { vipUntil: typeof info.vipUntil === 'string' && Number.isFinite(Date.parse(info.vipUntil)) ? info.vipUntil : null } : {}) }])); return;
        }
        if (value.operation === 'member' || value.operation === 'avatar') {
          if (typeof input.uid !== 'string' || !/^[0-9a-z]{1,15}$/.test(input.uid)) throw invalidInput();
          if (value.operation === 'member') { const member = await options.findMember(input.uid); send(res, member ? memberValue(member) : null); return; }
          const versioned = Object.hasOwn(input, 'knownVersion');
          if (versioned && input.knownVersion !== null && !isApprovedAvatarVersion(input.knownVersion)) throw invalidInput();
          const check = async () => {
            const current = await validateSession(req, input);
            if (current.viewer.kind !== dto.viewer.kind || current.viewer.id !== dto.viewer.id) throw invalidSession();
          };
          if (versioned && options.approvedAvatar) {
            const avatar = await options.approvedAvatar(input.uid, input.knownVersion as string | null);
            await check();
            if (!avatar) { send(res, null); return; }
            if (!isApprovedAvatarVersion(avatar.version)) throw new IdentityBridgeError('头像服务暂不可用。');
            if ('unchanged' in avatar) {
              if (avatar.unchanged !== true || avatar.version !== input.knownVersion) throw new IdentityBridgeError('头像服务暂不可用。');
              send(res, { version: avatar.version, unchanged: true }); return;
            }
            if (!Buffer.isBuffer(avatar.bytes) || !avatar.bytes.length || avatar.bytes.length > 1_500_000) throw new IdentityBridgeError('头像服务暂不可用。');
            send(res, { version: avatar.version, base64: avatar.bytes.toString('base64') }); return;
          }
          // Older local adapters and peers still return full bytes. They never
          // claim a version confirmation that a new HK host could cache.
          const avatar = await options.avatar(input.uid);
          await check();
          if (avatar && avatar.length > 1_500_000) throw new IdentityBridgeError('头像服务暂不可用。');
          send(res, avatar ? { base64: avatar.toString('base64') } : null); return;
        }
        if (!Array.isArray(input.names) || input.names.length > 50 || input.names.some(name => typeof name !== 'string' || !name.trim() || [...name].length > readerNicknameMax)) throw invalidInput();
        const names = input.names as string[], result = await options.findByNames(names), requested = new Set(names);
        send(res, [...result].filter(([name]) => requested.has(name)).map(([name, member]) => [name, memberValue(member)]));
      } catch (error) {
        const status = error && typeof error === 'object' && 'status' in error && typeof error.status === 'number' ? error.status : 503;
        errorTo(res, error instanceof IdentityBridgeError ? error : [400,401,403,404,409,413,415,429].includes(status) && error instanceof Error ? new IdentityBridgeError(error.message,status) : error);
      }
    },
    async purgeReaderData(readerId: string) {
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(readerId) || !options.purgeRemote) throw new IdentityBridgeError('社区清理服务尚未配置。');
      await options.purgeRemote(readerId);
    },
    close() { store.close(); },
  };
}
