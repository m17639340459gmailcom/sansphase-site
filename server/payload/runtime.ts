import { createReaderProfileCommands, normalizeReaderAvatar } from '../reader-profile-commands.ts';
import { createLocalCommunityProfileAccess } from '../community-profile-access.ts';
import { createCommunityFrameClient } from '../community-frame-client.ts';
import { createCommunityProfileReviewerClient } from '../community-profile-reviewer.ts';
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { getPayload } from "payload";
import { makePayloadConfig } from "./config.ts";
import { assertPayloadAuthSchemaReady } from './auth-security-migration.ts';
import { createPayloadStore } from "./store.ts";
import { createAuthorService } from "../author-service.ts";
import { createReaderService } from '../reader-service.ts';
import { createSchoolService, prepareSchools, type SchoolCatalog } from '../school-service.ts';
import {createReaderAdminService} from '../reader-admin-service.ts';
import { createContentService } from "../content-service.ts";
import {createPublicationRevision} from './publication-revision.ts';
import { smtpConfigured } from './smtp-settings.ts';
import { createLoginLedger } from '../login-ledger.ts';
import { createReaderUidStore } from '../reader-uids.ts';
import { createReaderRetention } from '../reader-retention.ts';
import { createReaderWorkflow } from '../reader-workflow.ts';
import { createReaderInvitations } from '../reader-invitations.ts';
import { assertReaderInvitationsReady } from './invitation-migration.ts';
import { assertReaderAdminRemarksReady } from './reader-migration.ts';
import { assertVipBookSchemaReady } from './vip-book-migration.ts';
import { cleanReaderFiles } from '../reader-file-cleanup.ts';
import { createMediaRetention } from './media-retention.ts';
import { createCommunityRuntime } from '../community-runtime.ts';
import { createIdentityAuthority } from '../community-identity-authority.ts';
import { createIdentityClient } from '../community-identity-protocol.ts';
import { createIdentityStore } from '../community-identity-store.ts';
import { readOwnerReaderId } from '../owner-reader.ts';
import { createLoginVerification, readLoginVerificationSettings } from '../login-verification.ts';
export type MainCommunityIdentitySettings = { communityOrigin: 'https://community.sansphase.com'; bridgeSecret: string; stateEncryptionKey: string };
type RuntimeSettings = {directory: string; secret: string; siteOrigin: string; sourceURL: string; authorId: string; ownerReaderId?: string; smtp?: unknown; push?: boolean; communityEnabled?: boolean; communityIdentity?: unknown; loginVerification?: unknown};

export function readMainCommunityIdentitySettings(settings: Pick<RuntimeSettings, 'secret' | 'communityIdentity'>): MainCommunityIdentitySettings | null {
  const config = settings.communityIdentity;
  if (config === undefined) return null;
  if (!config || typeof config !== 'object' || !('communityOrigin' in config) || config.communityOrigin !== 'https://community.sansphase.com'
    || !('bridgeSecret' in config) || typeof config.bridgeSecret !== 'string' || Buffer.byteLength(config.bridgeSecret) < 32
    || !('stateEncryptionKey' in config) || typeof config.stateEncryptionKey !== 'string' || Buffer.byteLength(config.stateEncryptionKey) < 32
    || config.bridgeSecret === config.stateEncryptionKey || config.bridgeSecret === settings.secret || config.stateEncryptionKey === settings.secret) throw Error('Main community identity configuration requires the approved destination and separate private keys.');
  return { communityOrigin: config.communityOrigin, bridgeSecret: config.bridgeSecret, stateEncryptionKey: config.stateEncryptionKey };
}

export async function createPayloadRuntime(
  configPath = process.env.PAYLOAD_CONFIG_FILE || ".local/payload-env.json",
) {
  const settings = JSON.parse(await readFile(resolve(configPath), "utf8")) as RuntimeSettings;
  settings.directory = resolve(settings.directory);
  settings.siteOrigin = process.env.SITE_ORIGIN || settings.siteOrigin;
  const ownerReaderId = readOwnerReaderId(settings);
  const bridgeSettings = readMainCommunityIdentitySettings(settings);
  const loginSettings = readLoginVerificationSettings(settings.loginVerification, settings.secret,
    bridgeSettings ? [bridgeSettings.bridgeSecret, bridgeSettings.stateEncryptionKey] : []);
  if (bridgeSettings) {
    // Fail before opening the account runtime if explicit state preparation is
    // missing. Startup never initializes this server-to-server state database.
    const prepared = createIdentityStore({ directory: settings.directory, stateEncryptionKey: bridgeSettings.stateEncryptionKey });
    prepared.close();
  }
  const manifest = JSON.parse(
    await readFile(
      resolve(settings.directory, "migration-complete.json"),
      "utf8",
    ),
  );
  if (manifest.provider !== "payload")
    throw new Error("Payload data has not passed migration validation.");
  // Existing production databases are upgraded explicitly with a verified
  // backup. Startup only checks readiness; it never enables schema push.
  if (settings.push !== true) assertPayloadAuthSchemaReady(settings.directory);
  if (settings.push !== true) assertReaderInvitationsReady(settings.directory);
  if (settings.push !== true) assertReaderAdminRemarksReady(settings.directory);
  if (settings.push !== true) assertVipBookSchemaReady(settings.directory);
  const payload = await getPayload({ config: makePayloadConfig(settings) });
  if (settings.push===true) prepareSchools(settings.directory);
  const schools=createSchoolService(settings.directory);
  const loginLedger = createLoginLedger(settings.directory);
  const uidStore = createReaderUidStore(settings.directory);
  const workflow = createReaderWorkflow(settings.directory, settings.secret);
  const invitations = createReaderInvitations({ directory: settings.directory });
  const loginVerification = createLoginVerification({ directory: settings.directory, siteOrigin: settings.siteOrigin, settings: loginSettings, workflow });
  const profileCommands = createReaderProfileCommands({ payload, directory: settings.directory, workflow, uidStore });
  const mediaRetention = createMediaRetention({ payload, directory: settings.directory });
  const store = createPayloadStore(payload, { ...settings, mediaRetention });
  const publicationRevision=createPublicationRevision(settings.directory);
  const options = { ...settings, url: settings.sourceURL, store, loginLedger, loginVerification };
  const catalogClient=bridgeSettings ? createIdentityClient({origin:bridgeSettings.communityOrigin,secret:bridgeSettings.bridgeSecret,path:'/api/community-identity/decorations'}):null;
  const authorService=createAuthorService({...options,schools,schoolCatalog:catalogClient?()=>catalogClient.request<SchoolCatalog>('school-catalog',{}):undefined});
  const frames = bridgeSettings ? createCommunityFrameClient({ origin: bridgeSettings.communityOrigin, secret: bridgeSettings.bridgeSecret }) : undefined;
  const readerService=createReaderService({payload,siteOrigin:settings.siteOrigin,directory:settings.directory,emailReady:smtpConfigured(settings.smtp),authorService,loginLedger,uidStore,workflow,profileCommands,frames,ownerReaderId,loginVerification,invitations,schools});
  const community = createCommunityRuntime({
    payload, directory: settings.directory, siteOrigin: settings.siteOrigin, authorId: settings.authorId, uidStore,
    queueFile: workflow.queueFile,
    drainFileQueue: () => cleanReaderFiles({ workflow, payload, directory: settings.directory, limit: 1000 }),
    readerIdentity: readerService.identity,
    ownerReaderIdentity: readerService.ownerReaderIdentity, ownerReaderId,
    referrals: {
      referralOrigin: settings.siteOrigin,
      referralAttribution: async id => invitations.attribution(id),
      referralSelf: async req => {
        const reader = await readerService.identityStrict(req) || await readerService.ownerReaderIdentity(req);
        return reader ? invitations.self(reader.id) : null;
      },
      assertReferralActive: ids => invitations.assertActive(ids),
    },
    profile: createLocalCommunityProfileAccess({ commands: profileCommands, readerIdentity: readerService.identityStrict, ownerReaderIdentity: readerService.ownerReaderIdentity, ownerIdentity: req => authorService.identityStrict(req), ownerId: settings.authorId }),
    ownerIdentity: req => authorService.identity(req),
    ownerName: async () => {
      const found = await payload.find({ collection: 'site_profile', limit: 1, depth: 0, overrideAccess: true });
      return String((found.docs[0] as { name?: string } | undefined)?.name || '無相');
    },
    ownerAvatar: {
      current: async () => {
        const found = await payload.find({ collection: 'site_profile', limit: 1, depth: 0, overrideAccess: true });
        const avatar = (found.docs[0] as { avatar?: string | null } | undefined)?.avatar;
        return typeof avatar === 'string' ? avatar : null;
      },
      read: async id => {
        // The directory checks the current published brand reference before and
        // after this existing media reader; no caller-selected asset is exposed.
        let media: Response;
        try { media = await store.readMedia(id, undefined, 384, { presentation: true }); }
        catch (error) { if (error && typeof error === 'object' && ('status' in error && error.status === 404 || 'code' in error && error.code === 'ENOENT')) return null; throw error; }
        const type = media.headers.get('Content-Type')?.split(';')[0] || '';
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(type) || Number(media.headers.get('Content-Length')) > 25 * 1024 * 1024) {
          await media.body?.cancel(); return null;
        }
        return normalizeReaderAvatar(Buffer.from(await media.arrayBuffer()), type);
      },
    },
  });
  const purgeClient = bridgeSettings ? createIdentityClient({ origin: bridgeSettings.communityOrigin, secret: bridgeSettings.bridgeSecret, path: '/api/community-identity/purge' }) : null;
  const identityAuthority = bridgeSettings ? createIdentityAuthority({
    directory: settings.directory, siteOrigin: settings.siteOrigin, communityOrigin: bridgeSettings.communityOrigin,
    ownerId: settings.authorId, secret: bridgeSettings.bridgeSecret, stateEncryptionKey: bridgeSettings.stateEncryptionKey,
    readerIdentity: readerService.identityStrict, ownerIdentity: req => authorService.identityStrict(req),
    communityBlocks:schools.communityBlocks,
    ownerReaderIdentity: readerService.ownerReaderIdentity,
    profiles: profileCommands,
    invitations,
    profileReviewer: createCommunityProfileReviewerClient({ origin: bridgeSettings.communityOrigin, secret: bridgeSettings.bridgeSecret,
      accountsActive: async members => {
        for (const member of members) {
          if (member.kind !== 'reader') return false;
          try {
            const reader = await payload.findByID({ collection: 'readers', id: member.id, depth: 0 }) as unknown as { _verified?: boolean; disabled?: boolean };
            if (reader._verified !== true || reader.disabled) return false;
          } catch (error) {
            if (error && typeof error === 'object' && 'status' in error && error.status === 404) return false;
            throw error;
          }
        }
        return true;
      } }),
    ...community.directory,
    purgeRemote: async readerId => {
      const result = await purgeClient!.request<{ ok?: boolean }>('purge', { readerId });
      if (result?.ok !== true) throw Error('Independent community cleanup was not confirmed.');
    },
  }) : undefined;
  const purgeCommunity = async (id: string) => {
    invitations.purge(id);
    community.purgeReaderData(id, workflow.queueFile);
    if (identityAuthority) await identityAuthority.purgeReaderData(id);
  };
  const readerRetention = createReaderRetention({ payload: payload as unknown as Parameters<typeof createReaderRetention>[0]['payload'], directory: settings.directory, uidStore, loginLedger, workflow, mediaRetention, purgeCommunity, ownerReaderId });
  return {
    payload,
    store,
    settings,
    siteOrigin: settings.siteOrigin,
    contentService: createContentService({...options,revision:publicationRevision.read}),
    schools,
    authorService,
    readerService,
    invitationEligible: (code: string) => Boolean(invitations.resolveCode(code)),
    communityService: community.service,
    identityAuthority,
    communityDestination: bridgeSettings?.communityOrigin,
    // Access is opt-in; the store still serves the existing account cleanup path.
    communityEnabled: !bridgeSettings && settings.communityEnabled === true && Boolean(community.store),
    readerAdminService:createReaderAdminService({payload,authorService,siteOrigin:settings.siteOrigin,directory:settings.directory,authorId:settings.authorId,loginLedger,uidStore,workflow,mediaRetention,purgeCommunity,profileCommands}),
    readerRetention,
    healthCheck:async()=>{await payload.find({collection:'site_profile',limit:1,depth:0});},
    close: async () => {
      publicationRevision.close();
      schools.close();
      await readerRetention.close();
      identityAuthority?.close();
      community.close();
      loginLedger.close();
      uidStore.close();
      invitations.close();
      await payload.destroy();
      (payload.db as unknown as {client: {close: () => void}}).client.close();
    },
  };
}
