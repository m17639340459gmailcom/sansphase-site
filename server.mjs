import {byteRange} from './server/http-range.ts';
import {legacyContent,publicBootstrap,publicPage,publicPageResponse} from './server/content-delivery.ts';
import {publicKind,visibleBootstrap} from './server/reader-access.ts';
import {bookManifest,bookPart} from './server/book-delivery.ts';
import {createBookReadLimit} from './server/book-read-limit.ts';
import {imageSources} from './src/image-sources.mjs';
import {uploadTimeoutMs} from './src/upload-policy.mjs';
import {communityHostDocument} from './server/community-host-document.ts';
import {createSharePreview} from './server/share-preview.ts';
import {publicBlogDocument,publicBlogRobots,publicBlogSitemap,publicBlogSlug} from './server/blog-seo.ts';
import {frontendV2Document,originalFrontendDocument} from './server/frontend-v2.ts';
import {adminConsoleDocument} from './server/admin-console-assets.ts';
import http from "node:http";
import { open, readFile, realpath } from "node:fs/promises";
import { Readable } from "node:stream";
import { serializeContent } from "./server/content-service.ts";
import { pipeline } from "node:stream/promises";
import { resolve, extname, sep, posix } from "node:path";
import { fileURLToPath } from "node:url";
const defaultRoot = fileURLToPath(new URL("./dist/", import.meta.url));
// Public bundles remain readable by browsers. Source, private data and debug
// artefacts are never static assets, even if copied into dist accidentally.
const privateStaticDirectories = new Set(['src', 'server', 'scripts', 'tests', 'docs', 'archive', 'outputs', 'uploads', 'logs', 'node_modules', 'frontend-v2']);
const privateStaticPath = path => {
  const segments = path.toLowerCase().split('/').filter(Boolean);
  return path.includes(':') || segments.some((part, index) => part.startsWith('.') && !(index === 0 && part === '.well-known'))
    || privateStaticDirectories.has(segments[0])
    || /\.(?:ts|tsx|map|env|log|db|db-wal|db-shm|sqlite|sqlite3|sqlite-wal|sqlite-shm|sql|toml|pem|key|p12|pfx|bak|backup)$/i.test(path)
    || /^(?:package(?:-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|server\.mjs|tsconfig(?:\.[\w-]+)?\.json|AGENTS\.md)$/i.test(segments.at(-1) || '');
};
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

export function createPreviewServer({
  root = defaultRoot,
  contentService,
  authorService,
  readerService,
  readerAdminService,
  schools,
  communityService,
  communityEnabled = false,
  identityAuthority,
  invitationEligible,
  communityDestination,
  communityOnly = false,
  teahouseEnabled = false,
  mainSiteOrigin,
  siteOrigin = 'https://www.sansphase.com',
  requestMiddleware,
  mainFrontend = 'v1',
  healthCheck = async () => {},
  release = 'development',
  requestLogger,
  diagnosticsService,
} = {}) {
  const rootPath = resolve(root);
  const bookReadRetryAfter = createBookReadLimit();
  const communityOpen = communityEnabled === true && Boolean(communityService);
  const schoolByRequest = new WeakMap();
  const shares = createSharePreview({siteOrigin,root:rootPath,communityOnly,communityDestination,invitationEligible,
    snapshot:contentService?.snapshot?.bind(contentService),
    topic:communityOpen ? communityService.shareTopic?.bind(communityService) : undefined,
    topicImage:communityOpen ? communityService.shareImage?.bind(communityService) : undefined});
  let communityModules;
  const loadCommunityModules = () => communityModules ??= readFile(resolve(rootPath, 'static-delivery.json'), 'utf8')
    .then(text => {
      const delivery = JSON.parse(text);
      return Array.isArray(delivery.communityModulepreloads) && delivery.communityModulepreloads.length
        ? delivery.communityModulepreloads : undefined;
    }).catch(error => { if (error.code === 'ENOENT') return undefined; throw error; });
  const rootPrefix = rootPath.endsWith(sep) ? rootPath : rootPath + sep;
  const handle = async (req, res) => {
    let fileHandle;
    const started=performance.now();
    res.once('finish',()=>requestLogger?.({event:'http',method:req.method,path:(req.url||'/').split('?')[0],status:res.statusCode,durationMs:Math.round(performance.now()-started)}));
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Preview-App", "sansphase-local");
    const respond = (status, body = "") => {
      res.writeHead(status, {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Length": Buffer.byteLength(body),
      });
      res.end(req.method === "HEAD" ? undefined : body);
    };
    try {
      if (await shares.handle(req,res)) return;
      if(req.url.split('?')[0]==='/healthz' && ['GET','HEAD'].includes(req.method)) {
        let healthy=true;
        try {await healthCheck();} catch {healthy=false;}
        res.writeHead(healthy?200:503,{'Content-Type':'application/json; charset=utf-8'});
        res.end(req.method==='HEAD'?undefined:JSON.stringify({status:healthy?'ok':'unavailable',release}));
        return;
      }
      const endpoint = req.url.split('?')[0];
      if (identityAuthority && endpoint === '/api/community-entry') {
        await identityAuthority.handleEntry(req, res);
        return;
      }
      if (identityAuthority && endpoint === '/api/community-identity/bridge') {
        await identityAuthority.handleBridge(req, res);
        return;
      }
      if (req.url.startsWith("/api/author/") && authorService) {
        await authorService.handle(req, res);
        return;
      }
      if (req.url.startsWith('/api/reader/') && readerService) {
        await readerService.handle(req, res);
        return;
      }
      if (req.url.startsWith('/api/community/')) {
        if (!communityOpen) {
          res.writeHead(503, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store'});
          res.end(req.method === 'HEAD' ? undefined : JSON.stringify({error:'社区尚未开放。'}));
          return;
        }
        await communityService.handle(req, res);
        return;
      }
      if (req.url.startsWith('/api/manage/') && readerAdminService) {
        await readerAdminService.handle(req, res);
        return;
      }
      if (!["GET", "HEAD"].includes(req.method)) {
        res.setHeader("Allow", "GET, HEAD");
        respond(405);
        return;
      }
      const requestURL = new URL(req.url, "http://localhost");
      const frontendDocument = frontendV2Document(req);
      if (frontendDocument && communityOnly) { respond(404, 'Not found'); return; }
      if (frontendDocument && !contentService) { respond(503, 'Content service unavailable'); return; }
      const articlePath = requestURL.pathname.startsWith('/blog/');
      const articleSlug = articlePath ? publicBlogSlug(requestURL.pathname) : null;
      if (articlePath && (!articleSlug || communityOnly || !contentService || requestURL.searchParams.has('preview') || requestURL.searchParams.has('previewKind'))) { respond(404, 'Not found'); return; }
      const path = decodeURIComponent(requestURL.pathname).replaceAll(
        "\\",
        "/",
      );
      // File resolution also normalizes slashes and dot segments. Classify the
      // same destination here so encoded separators cannot bypass host isolation
      // or the console's response headers (including on case-insensitive hosts).
      const routePath = posix.normalize(path).toLowerCase();
      const adminAsset = routePath === '/admin-console' || routePath.startsWith('/admin-console/');
      const adminAlias = routePath === '/manage' || routePath === '/manage/';
      if (communityOnly && (adminAsset || adminAlias)) { respond(404, 'Not found'); return; }
      if (routePath === '/admin-console' || adminAlias) {
        res.writeHead(302, { Location: '/admin-console/' });
        res.end();
        return;
      }
      const adminPage = routePath === '/admin-console/' || routePath === '/admin-console/index.html';
      if (adminAsset) {
        // The shell and bundles contain no account data. React-admin checks the
        // existing author session before rendering; every manage API separately
        // authorizes the request. Keeping the shell available preserves hash
        // bookmarks through the existing login flow without a second login UI.
        res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        if (adminPage) res.setHeader('Cache-Control', 'private, no-store');
      }
      const teahousePage = path === '/teahouse' || path === '/teahouse.html';
      if (teahousePage && !(communityOnly && communityOpen && teahouseEnabled === true)) { respond(404, 'Not found'); return; }
      if (teahousePage) {
        const socketOrigin = new URL(siteOrigin);
        socketOrigin.protocol = socketOrigin.protocol === 'https:' ? 'wss:' : 'ws:';
        res.setHeader('Content-Security-Policy', `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: blob: data:; connect-src 'self' ${socketOrigin.origin}; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`);
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.setHeader('Cache-Control', 'private, no-store');
      }
      const discoveryPath = path === '/robots.txt' || path === '/sitemap.xml';
      if (discoveryPath && (communityOnly || !contentService)) { respond(404, 'Not found'); return; }
      if (path === '/robots.txt') {
        res.setHeader('Content-Type','text/plain; charset=utf-8');
        const text = publicBlogRobots(siteOrigin);
        res.setHeader('Content-Length',Buffer.byteLength(text));
        res.end(req.method === 'HEAD' ? undefined : text); return;
      }
      if (
        contentService &&
        (path.startsWith("/api/") || path === "/" || path === "/index.html" || articleSlug || path === '/sitemap.xml' || frontendDocument)
      ) {
        try {
          let viewerPromise;
          const school = schoolByRequest.get(req);
          const viewer = () => viewerPromise ??= (async () => {
            if (!readerService) return null;
            const reader = await readerService.identity(req);
            if (reader) return reader;
            return await authorService?.identity(req) ? {role:'owner',vip:true} : null;
          })();
          if (path.startsWith("/api/media/")) {
            const mediaParams = requestURL.searchParams;
            const homeCover = mediaParams.getAll('view').includes('home-cover');
            if (homeCover && (communityOnly || mediaParams.size !== 1 || req.headers.range)) {
              respond(404, 'Not found'); return;
            }
            const identity = homeCover ? null : readerService ? await viewer() : {role:'owner',vip:true};
            const member = Boolean(identity);
            const upstream = await contentService.media(
              path.slice("/api/media/".length),
              {
                previewId: requestURL.searchParams.get("preview"),
                cookie: req.headers.cookie,
                download: requestURL.searchParams.has("download"),
                range: req.headers.range,
                width: requestURL.searchParams.get('w'),
                presentation: requestURL.searchParams.get('view') === 'content',
                member,
                school,
                vip: identity?.role === 'owner' || identity?.vip === true || Boolean(member && school?.free),
                homeCover,
              },
            );
            const type =
              upstream.headers.get("content-type") ||
              "application/octet-stream";
            // Re-check publication/auth above before any cache response, so an
            // unpublished image cannot be retrieved with a cached validator.
            const etag = upstream.headers.get('etag');
            if (!requestURL.searchParams.has('preview') && etag) {
              res.setHeader('ETag', etag);
              res.setHeader('Cache-Control', 'private, max-age=0, must-revalidate');
              if (!req.headers.range && req.headers['if-none-match'] === etag) {
                await upstream.body?.cancel();
                res.writeHead(304);
                res.end();
                return;
              }
            }
            res.statusCode=upstream.status;
            // Nginx paces MP3 playback above its encoded audio bitrate, so a
            // whole song cannot monopolize the origin while a page opens.
            // Bytes, Range seeking and immediate playback are unchanged.
            // Uncompressed/unknown formats and explicit downloads are exempt.
            if(upstream.status<300&&/^audio\/(mpeg|mp3)(?:;|$)/i.test(type)&&!requestURL.searchParams.has('download')&&!requestURL.searchParams.has('preview')) {
              // Nginx's unbuffered upstream path bypasses response pacing.
              // Its bounded proxy buffers are required for this response only;
              // production keeps proxy_max_temp_file_size=0 (no disk spooling).
              res.setHeader('X-Accel-Buffering','yes');
              res.setHeader('X-Accel-Limit-Rate',String(96*1024));
            }
            res.setHeader('Server-Timing',`media;dur=${(performance.now()-started).toFixed(1)}`);
            for(const header of ['Content-Length','Content-Range','Accept-Ranges']) if(upstream.headers.has(header)) res.setHeader(header,upstream.headers.get(header));
            res.setHeader("Content-Type", type);
            res.setHeader(
              "Content-Security-Policy",
              "sandbox; default-src 'none'",
            );
            if (
              requestURL.searchParams.has("download") ||
              !/^((image\/(png|jpeg|webp|gif|avif))|audio\/[a-z0-9.+-]+)(?:;|$)/i.test(type)
            )
              res.setHeader(
                "Content-Disposition",
                upstream.headers
                  .get("content-disposition")
                  ?.replace(/^inline/, "attachment") || "attachment",
              );
            if (req.method === "HEAD" || !upstream.body) {
              await upstream.body?.cancel();
              res.end();
            } else await pipeline(Readable.fromWeb(upstream.body), res);
            return;
          }
          if (path.startsWith("/api/") && path !== "/api/content") {
            respond(404, "Not found");
            return;
          }
          // Author identity and previews belong to this request, never to the
          // shared public snapshot used by subsequent visitors/media requests.
          const params = requestURL.searchParams;
          const view = params.get('view');
          if (path === '/api/content' && params.has('activity')) {
            res.setHeader('Cache-Control', 'private, no-store');
            if (communityOnly) { respond(404, 'Not found'); return; }
            const includeFeatured = params.get('featured') === '1';
            if (params.size !== (includeFeatured ? 4 : 3) || view !== 'bootstrap' || params.get('public') !== '1' || params.get('activity') !== 'resources') {
              respond(400, 'Invalid content query'); return;
            }
            const { resourceActivity, featured } = await contentService.snapshot(school);
            if (!resourceActivity) { respond(503, 'Content service unavailable'); return; }
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(req.method === 'HEAD' ? undefined : serializeContent({ resourceActivity, ...(includeFeatured ? { featured } : {}) }));
            return;
          }
          const kind = params.get('kind');
          if (path === '/api/content' && ['list','detail','book-part'].includes(view) && !publicKind(kind) && readerService) {
            const reader = await viewer();
            if (!reader) { respond(401, '请先登录后查看此内容。'); return; }
            if (view === 'book-part' && kind === 'resource-center' && reader.role === 'reader' && reader.id) {
              const retryAfter = bookReadRetryAfter(String(reader.id));
              if (retryAfter) {
                res.setHeader('Retry-After', String(retryAfter));
                respond(429, '读取章节过于频繁，请稍后再试。');
                return;
              }
            }
          }
          // Deny restricted reads before rebuilding the shared snapshot. This
          // matters when many visitors or bots request book/article URLs.
          let snapshot = (await contentService.snapshot(school)).data;
          if (path === '/sitemap.xml') {
            const xml = publicBlogSitemap(snapshot.notes || [], siteOrigin, mainFrontend === 'v3');
            res.setHeader('Content-Type','application/xml; charset=utf-8');
            res.setHeader('Content-Length',Buffer.byteLength(xml));
            res.end(req.method === 'HEAD' ? undefined : xml); return;
          }
          let article = articleSlug ? publicPage(snapshot,new URLSearchParams({view:'detail',kind:'notes',id:articleSlug})).item : null;
          let bookPreview;
          if(requestURL.searchParams.has('preview')&&requestURL.searchParams.get('previewKind')==='resource-center'){
            res.setHeader('Cache-Control','private, no-store');
            bookPreview=(await contentService.preview(requestURL.searchParams.get('preview'),req.headers.cookie,'resource-center')).note;
            if(path==='/api/content'&&view==='book-part'){
              if(requestURL.searchParams.get('kind')!=='resource-center'||requestURL.searchParams.get('id')!==bookPreview.id){respond(404,'Not found');return;}
              res.setHeader('Content-Type','application/json; charset=utf-8');
              res.end(req.method==='HEAD'?undefined:JSON.stringify(bookPart(bookPreview,Object.fromEntries(requestURL.searchParams))));return;
            }
          }
          if(path==='/api/content'&&requestURL.searchParams.get('public')==='1'&&['list','detail','book-part'].includes(view)&&!requestURL.searchParams.has('preview')&&publicKind(requestURL.searchParams.get('kind'))) {
            const {body,etag}=publicPageResponse(snapshot,requestURL.searchParams);
            res.setHeader('ETag',etag);
            // Browser-private and always revalidated: withdrawal is checked
            // before a 304, and author identity never enters this response.
            res.setHeader('Cache-Control','private, no-cache');
            res.setHeader('Server-Timing',`content;dur=${(performance.now()-started).toFixed(1)}`);
            // If-None-Match uses weak comparison (RFC 9110). Nginx gzip can
            // return W/ validators even though the selected content is unchanged.
            const unchanged=req.headers['if-none-match']?.split(',').some(value=>value.trim()==='*'||value.trim().replace(/^W\//,'')===etag);
            if(unchanged){res.writeHead(304);res.end();return;}
            res.setHeader('Content-Type','application/json; charset=utf-8');
            res.end(req.method==='HEAD'?undefined:body);return;
          }
          const access = readerService ? await viewer() : null;
          const bookTrials = path === '/api/content' && ['list','detail','book-part'].includes(view);
          const visible = readerService ? visibleBootstrap(snapshot,access && school?.free ? {...access,vip:true} : access,{bookTrials}) : snapshot;
          const data = path === '/api/content'
            ? view ? publicPage(visible,requestURL.searchParams) : legacyContent(visible)
            : publicBootstrap(visible);
          if (authorService) data.author = await authorService.identity(req);
          // Sampling is chosen for this response only, without cookies or IDs.
          const diagnostics = diagnosticsService?.bootstrap
            ? diagnosticsService.bootstrap(req) : diagnosticsService ? { enabled: true } : undefined;
          if (diagnostics?.enabled === true) data.diagnostics = { enabled: true };
          else delete data.diagnostics;
          data.communityEnabled = communityOpen;
          data.teahouseEnabled = communityOnly && communityOpen && teahouseEnabled === true;
          if (communityDestination) data.communityDestination = communityDestination;
          if (communityOnly) { data.communityOnly = true; data.mainSiteOrigin = mainSiteOrigin; }
          if (readerService) {
            data.reader = await (readerService.displayIdentity || readerService.identity).call(readerService, req);
            data.readerRegistrationEnabled = readerService.registrationEnabled;
          }
          if(bookPreview){const {bodyHTML,...metadata}=bookPreview;data.preview={...metadata,book:bookManifest(bookPreview)};}
          else if (requestURL.searchParams.has("preview"))
            data.preview = (
              await contentService.preview(
                requestURL.searchParams.get("preview"),
                req.headers.cookie,
              )
            ).note;
          if (path === "/api/content") {
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(req.method === "HEAD" ? undefined : serializeContent(data));
            return;
          }
          let html = frontendDocument ? await frontendDocument.read() : await readFile(resolve(rootPath, "index.html"), "utf8");
          if (originalFrontendDocument(req)) html = html.replace('<html', '<html data-frontend-entry="original"');
          if (article) {
            // Identity/template reads can yield while an author withdraws or
            // edits this article. Check the current publication once more;
            // rendering, metadata and bootstrap then share one final snapshot.
            snapshot = (await contentService.snapshot(school)).data;
            article = publicPage(snapshot,new URLSearchParams({view:'detail',kind:'notes',id:articleSlug})).item;
            Object.assign(data,publicBootstrap(readerService ? visibleBootstrap(snapshot,access) : snapshot));
            data.notes = [article]; data.articleEntry = {id:article.id};
          }
          if (!article) html = html.replace('</head>', shares.head(snapshot) + '</head>');
          if (communityOnly) html = communityHostDocument(html, await loadCommunityModules());
          if (data.profile?.background) {
            html = html.replaceAll(
              "./assets/materials/blog-space.png",
              data.profile.background,
            );
            const responsive = imageSources(data.profile.background);
            html = html.replace(`<img data-background-src="${data.profile.background}"`, `<img ${responsive.replace('srcset=', 'data-background-srcset=').replace('sizes=', 'data-background-sizes=')} data-background-src="${data.profile.background}"`);
          }
          html = html.replace(
            "</head>",
            `<script id="site-content" type="application/json">${serializeContent(data)}</script></head>`,
          );
          if (article) html = publicBlogDocument(html,article,{siteOrigin,siteName:snapshot.profile?.name,siteContent:data,mainId:frontendDocument?.articleMainId});
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.setHeader("Content-Length", Buffer.byteLength(html));
          res.end(req.method === "HEAD" ? undefined : html);
          return;
        } catch (error) {
          if (res.headersSent) {
            res.destroy();
            return;
          }
          if (error.code === 'VIP_REQUIRED') {
            res.writeHead(403, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store'});
            res.end(req.method === 'HEAD' ? undefined : JSON.stringify({code:error.code,item:error.item}));
            return;
          }
          respond(
            [400, 401, 403, 404].includes(error.status) ? error.status : 503,
            error.status === 401 || error.status === 403
              ? "请先登录作者后台后再预览。"
              : "内容暂时无法读取，请稍后刷新。",
          );
          return;
        }
      }
      const file = resolve(
        rootPath,
        "." + (adminPage ? '/admin-console/index.html' : teahousePage ? '/teahouse.html' : path === "/" ? "/index.html" : path),
      );
      if (!file.startsWith(rootPrefix)) {
        respond(403, "Forbidden");
        return;
      }
      if (privateStaticPath(path)) { respond(404, "Not found"); return; }
      const [publicRoot, publicFile] = await Promise.all([realpath(rootPath), realpath(file)]);
      const publicPrefix = publicRoot.endsWith(sep) ? publicRoot : publicRoot + sep;
      if (!publicFile.startsWith(publicPrefix)) { respond(403, "Forbidden"); return; }
      fileHandle = await open(publicFile, "r");
      const stats = await fileHandle.stat();
      if (!stats.isFile()) {
        await fileHandle.close();
        fileHandle = undefined;
        respond(404, "Not found");
        return;
      }
      if (adminPage) {
        // Fixed public routing metadata only. Keep the author checks in the
        // existing console and APIs; neither URL queries nor cookies choose it.
        const html = adminConsoleDocument(await fileHandle.readFile('utf8'), mainFrontend);
        await fileHandle.close(); fileHandle = undefined;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Content-Length', Buffer.byteLength(html));
        res.writeHead(200);
        res.end(req.method === 'HEAD' ? undefined : html);
        return;
      }
      // Stable file names revalidate, while esbuild's content-hashed chunks can
      // be cached across releases. Personalized HTML and API responses stay private.
      if(!['.html'].includes(extname(file))) {
        const etag=`W/"${stats.size.toString(16)}-${stats.mtimeMs.toString(16)}"`;
        res.setHeader('ETag',etag);
        res.setHeader('Cache-Control',/^(?:\/chunks\/[^/]+-[A-Z0-9]+\.mjs|\/assets\/scene\/[^/]+-[A-Z0-9]{8}\.jpg|\/assets\/site\/[a-f0-9]{24}\/.+)$/.test(path)?'public, max-age=31536000, immutable':'public, max-age=0, must-revalidate');
        if(req.headers['if-none-match']?.split(',').map(x=>x.trim()).some(x=>x===etag||x==='*')) {
          await fileHandle.close();fileHandle=undefined;res.writeHead(304);res.end();return;
        }
      }
      // HEAD ignores Range. Weak ETags cannot satisfy If-Range, so that request
      // receives the complete representation instead of an unsafe partial one.
      const range =
        req.method === "GET" && !req.headers["if-range"]
          ? byteRange(req.headers.range, stats.size)
          : null;
      res.setHeader("Accept-Ranges", "bytes");
      if (range === false) {
        await fileHandle.close();
        fileHandle = undefined;
        res.setHeader("Content-Range", `bytes */${stats.size}`);
        respond(416);
        return;
      }
      const length = range ? range.end - range.start + 1 : stats.size;
      res.setHeader(
        "Content-Type",
        types[extname(file).toLowerCase()] || "application/octet-stream",
      );
      res.setHeader("Content-Length", length);
      if (range) {
        res.setHeader(
          "Content-Range",
          `bytes ${range.start}-${range.end}/${stats.size}`,
        );
      }
      if (req.method === "HEAD" || length === 0) {
        await fileHandle.close();
        fileHandle = undefined;
        res.writeHead(range ? 206 : 200);
        res.end();
        return;
      }
      const stream = fileHandle.createReadStream(range || {});
      fileHandle = undefined; // The stream owns and closes the open descriptor.
      res.writeHead(range ? 206 : 200);
      await pipeline(stream, res);
    } catch (error) {
      if (fileHandle) await fileHandle.close().catch(() => {});
      if (res.destroyed) return;
      if (res.headersSent) {
        res.destroy(error);
        return;
      }
      respond(
        ["ENOENT", "ENOTDIR"].includes(error.code) ? 404 : 400,
        "Not found",
      );
    }
  };
  return http.createServer({requestTimeout:uploadTimeoutMs}, (req, res) => {
    const dispatch = requestMiddleware ? () => requestMiddleware(req, res, () => handle(req, res)) : () => handle(req, res);
    Promise.resolve().then(async () => {
      // This narrow service verifies its socket peer, Host and Origin itself.
      // It handles only diagnostics, leaving business access gates unchanged.
      if (diagnosticsService && await diagnosticsService.handle(req, res)) return;
      delete req.headers['x-sansphase-school-pages'];
      if (schools && readerService && /(?:^|;\s*)sansphase_reader_session=/.test(req.headers.cookie || '') && ['GET','HEAD'].includes(req.method)) {
        const url = new URL(req.url,'http://localhost');
        const pathname = decodeURIComponent(url.pathname).toLowerCase();
        if (!/^\/(?:_next|assets|fonts|images|admin-console|api\/(?!media\/|content$))/.test(pathname)) {
          const reader = await readerService.identityStrict(req);
          const school = reader?.id && schools.access(reader.id);
          if (school) {
            schoolByRequest.set(req,school);
            req.headers['x-sansphase-school-pages']=school.pages.join(',') || 'none';
            const [area,slug,chapter] = pathname.replace(/^\/(?:en|zh)\//,'/').replace(/^\/share\/blog\//,'/blog/').split('/').filter(Boolean);
            const section = new Map([['projects','works'],['work','works'],['blog','about']]).get(area) || area;
            const itemKind = area==='blog'?'notes':area==='resources'?(slug==='articles'?'resources':'resource-center'):
              ['works','software'].includes(section)?section:null;
            const id = area==='resources' && slug==='articles'?chapter:slug;
            if (school.pages.includes(section) || (itemKind && id &&
                !(await contentService.snapshot(school)).data[itemKind]?.some(item=>item.id===id))) {
              res.writeHead(404,{'Cache-Control':'private, no-store'});res.end('Not found');return;
            }
          }
        }
      }
      await dispatch();
    }).catch(() => {
      if (res.headersSent) { res.destroy(); return; }
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store' });
      res.end('服务暂时不可用，请稍后重试。');
    });
  });
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await import("./scripts/dev.mjs");
}
