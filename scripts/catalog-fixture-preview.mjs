// Local demonstration server. No content database or login service; the
// community uses a throwaway database that is removed when the preview stops.
import { createPreviewServer } from '../server.mjs';
import { makeReadingDemo } from './fixtures/reading-demo.mjs';
import { createMusicDemo } from './fixtures/music-demo.mjs';
import { createCommunityDemo } from './fixtures/community-demo.mjs';
import { createCommunityPreviewService, previewIdentityPath } from './fixtures/community-preview-identity.ts';
import { createLocalDiagnostics } from '../server/local-diagnostics.ts';
import { createTeahouseService } from '../server/teahouse-service.ts';
import { access } from 'node:fs/promises';
import { resolve } from 'node:path';

const port=Number(process.env.PORT || 4177);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('PORT must be an integer between 1024 and 65535.');
const origin=`http://127.0.0.1:${port}`;
// Keep the combined catalogue and diagnostics previews separate from the community host.
const communityOnly = process.argv.includes('--community-only');
const root = communityOnly ? process.env.COMMUNITY_PREVIEW_ROOT || undefined : undefined;
if (root) {
  for (const file of ['index.html', 'teahouse.html', 'teahouse-client.mjs', 'teahouse.css']) {
    await access(resolve(root, file));
  }
}
const diagnosticsEnabled = process.env.LOCAL_DIAGNOSTICS === '1';
const diagnosticsService = diagnosticsEnabled ? createLocalDiagnostics({ origin, release: 'local-diagnostics-preview' }) : undefined;
const music=createMusicDemo();
const community=await createCommunityDemo({ visualDemo: true, newsDemo: process.env.COMMUNITY_NEWS_DEMO === '1', invitationsDemo: process.env.COMMUNITY_INVITATIONS_DEMO === '1', campusDemo: communityOnly && process.argv.includes('--campus') });
const data={...makeReadingDemo(),author:null,announcements:[{title:'本地预演',summary:'文章、作品、推荐与试听音均为模拟内容，仅用于确认展示效果。',image:'./assets/materials/eso-triangulum.jpg'}],profile:{
  name:'無相',signature:'本地预演',bio:'此页面用于预览，模拟内容不会发布到正式网站。',socialLinks:[],music:music.settings,
}};
const members = community.service(port);
const server = createPreviewServer({
  root, siteOrigin: origin, diagnosticsService, invitationEligible: community.invitationEligible,
  contentService: { snapshot: async () => ({ data: structuredClone(data) }), media: music.media },
  communityService: createCommunityPreviewService(members, port),
  readerService: community.readerService(port), authorService: community.authorService,
  communityEnabled: true, communityOnly, teahouseEnabled: communityOnly, release: 'local-community-visual-demo',
  requestMiddleware: communityOnly ? async (req, res, next) => {
    if (await chat.handle(req, res)) return;
    await next();
  } : undefined,
});
const chat = communityOnly ? createTeahouseService({
  server, directory: community.teahouseDirectory, origin,
  identify: members.teahouseIdentity, authors: members.teahouseAuthors,
}) : null;
server.listen(port,'127.0.0.1',()=>console.log(`Local preview: ${origin}/#/community/home\nRole preview: ${origin}${previewIdentityPath}`));
if (diagnosticsEnabled) console.log(`Local diagnostic report (temporary, synthetic preview): ${origin}/api/diagnostics/report`);
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  try {
    if (chat) await chat.close();
    else await new Promise(done => server.close(done));
  } finally { community.close(); }
}
server.on('error', error => { console.error(error.message); process.exitCode = 1; void stop(); });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, stop);
process.on('exit', () => { if (!stopping) community.close(); });
