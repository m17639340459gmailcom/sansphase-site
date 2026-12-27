import { build, transform } from "esbuild";
import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  writeFile,
  realpath,
  unlink,
  cp,
} from "node:fs/promises";
import { dirname, resolve, basename, relative, isAbsolute } from "node:path";
import { JSDOM } from "jsdom";
import { createElement, ArrowRight } from "lucide";
import { loaderDial } from "../src/loader-dial.mjs";
import { validateSceneCdnOrigin } from "../src/scene-delivery.mjs";
import { composeSiteStyles } from "./compose-site-styles.mjs";
import { typedBrowserModules } from './typed-browser-modules.mjs';
import { composeCommunityStyles } from './compose-community-styles.mjs';
import { preserveBrowserPackageNotices } from './browser-package-notices.ts';

const outdir = process.argv[2] || "dist";
const sceneCdnOrigin = validateSceneCdnOrigin(process.env.SANSPHASE_SCENE_CDN_ORIGIN);
const outputRelative = relative(resolve("."), resolve(outdir));
if (
  !outputRelative ||
  outputRelative.startsWith("..") ||
  isAbsolute(outputRelative)
)
  throw new Error("Build output must remain inside this workspace");
await mkdir(outdir, { recursive: true });
await cp("public", outdir, { recursive: true });
// Reuse just the chat and its overlays in the community's persistent shell.
const teaRoom = JSDOM.fragment(await readFile("src/teahouse/index.html", "utf8"));
const teaRoomMarkup = [".chat-shell", "#announcements-dialog", "#image-dialog", "#toast"]
  .map(selector => teaRoom.querySelector(selector).outerHTML).join("");
const result = await build({
  entryPoints: {
    "cosmos.bundle": "src/library-cosmos.tsx",
    "ui.bundle": "src/library-ui.tsx",
    "article-page": "src/article-page.ts",
    "author.bundle": "src/author-entry.mjs",
    "music.bundle": "src/music-player.mjs",
    "community-appearance": "src/community-appearance.ts",
    "community-layout": "src/community-layout.ts",
    "community-landing": "src/community-landing.ts",
    "community-compose-editor": "src/community-compose-editor.ts",
    "community-profile-dialog": "src/community-profile-dialog.ts",
    "community-shop-dialog": "src/community-shop-dialog.ts",
    "community-delivery-contact": "src/community-delivery-contact.ts",
    "community-profile-crop": "src/community-profile-crop.ts",
    "community-page-cache": "src/community-page-cache.ts",
    "image-compression-library": "src/image-compression-library.ts",
    "upload-image-metadata": "src/upload-image-metadata.ts",
    "login-verification-library": "src/login-verification-library.ts",
    "teahouse-client": "src/teahouse/client.ts",
    "site-diagnostics": "src/site-diagnostics.ts",
  },
  bundle: true,
  format: "esm",
  platform: "browser",
  target: ["es2022"],
  minify: true,
  jsx: "automatic",
  loader: { ".glsl": "text", ".css": "empty", ".jpg": "file" },
  assetNames: "assets/scene/[name]-[hash]",
  define: {
    "process.env.NODE_ENV": '"production"',
    __SANSPHASE_TEAHOUSE_ROOM__: JSON.stringify(teaRoomMarkup),
    __SANSPHASE_SCENE_CDN_ORIGIN__: JSON.stringify(sceneCdnOrigin),
  },
  splitting: true,
  chunkNames: "chunks/[name]-[hash]",
  outExtension: { ".js": ".mjs" },
  metafile: true,
  legalComments: "eof",
  outdir,
});
// Site pages and their styles have one source of truth under src/. The build
// output is disposable; it is never edited by hand.
for (const file of [
  "index.html",
  "app.mjs",
  "blog-route.mjs",
  "blog-metadata.mjs",
  "article-contents.mjs",
  "community-equipment-controller.mjs",
  "community-steward-controller.mjs",
  "visitor-controls.css",
  "reader.css",
  "login-verification.css",
  "reader-ui.mjs",
  "login-verification.mjs",
  "login-verification-control.mjs",
  "reader-frames.mjs",
  "reader-policy.mjs",
  "reader-membership.mjs",
  "admin-readers.mjs",
  "admin-route.mjs",
  "admin-console-navigation.mjs",
  "visitor-location.mjs",
  "site-copy.mjs",
  "catalog.mjs",
  "catalog.css",
  "page-session.js",
  "core.mjs",
  "access-policy.mjs",
  "image-sources.mjs",
  "content-images.mjs",
  "content-reader.mjs",
  "book-reader.mjs",
  "book-section-reader.mjs",
  "section-reading-position.mjs",
  "book-image-viewer.mjs",
  "book-shell.mjs",
  "vip-book-prompt.mjs",
  "book-reader.css",
  "book-progress.mjs",
  "navigation-prefetch.mjs",
  "home-preload.mjs",
  "route-assets.mjs",
  "route-styles.mjs",
  "scene-delivery.mjs",
  "data.mjs",
  "universe.mjs",
  "universe-scenes.mjs",
  "black-hole-view.mjs",
  "route-transition.mjs",
  "journey.mjs",
  "nav-slider.mjs",
  "loader-dial.mjs",
  "blog-background.css",
  "author.css",
  "community.mjs",
  "community-routing.mjs",
  "community-introduction.mjs",
  "community-runtime-client.mjs",
  "community-icon-policy.mjs",
  "community-icon-display.mjs",
  "community-news.mjs",
  "community-store.mjs",
  "community-entry.mjs",
  "share-links.mjs",
  "community-ui.mjs",
  "community-passive-refresh.mjs",
  "community-staff.mjs",
  "community-staff-art.mjs",
  "community-vip-frame.mjs",
  "community-write-request.mjs",
  "community-editor-size.mjs",
  "community-editor-preparation.mjs",
  "community-post.mjs",
  "community-pages.mjs",
  "community-invitations.mjs",
  "community-profile.mjs",
  "community-convention.mjs",
  "community-convention-consent.mjs",
  "community-management.mjs",
  "community-board-editor.mjs",
  "community-board-icons.mjs",
  "community-banner-controller.mjs",
  "community-banner-editor.mjs",
  "community-frame-banners.mjs",
  "community-stewards.mjs",
  "community-shop-editor.mjs",
  "community-equipment-import.mjs",
  "community-name-effects.mjs",
  "community-profile-contrast.mjs",
  "community-rules.mjs",
  "community-growth.mjs",
  "community-growth-art.mjs",
  "community-level-explorer.mjs",
  "upload-policy.mjs",
  "upload-image.mjs",
  "community-sky.mjs",
  "community-body-images.mjs",
  "community-badge-icons.mjs",
  "community-badge-policy.mjs",
  "community-badge-explorer.mjs",
  "community-checkin-stars.mjs",
]) {
  if (typedBrowserModules.has(file)) {
    const stem = file.slice(0, -'.mjs'.length);
    const adapter = (await readFile(`src/${file}`, 'utf8')).trim();
    if (adapter !== `// Source adapter for Node tests while the browser receives compiled output.\nexport * from './${stem}.ts';`)
      throw new Error(`Unexpected TypeScript source adapter: ${file}`);
    const source = await readFile(`src/${stem}.ts`, 'utf8');
    const compiled = await transform(source, { loader: 'ts', format: 'esm', target: 'es2022' });
    await writeFile(`${outdir}/${file}`, compiled.code);
  } else {
    await copyFile(`src/${file}`, `${outdir}/${file}`);
  }
}
await writeFile(`${outdir}/styles.css`, await composeSiteStyles());
await writeFile(`${outdir}/community.css`, await composeCommunityStyles());
await copyFile('src/teahouse/index.html', `${outdir}/teahouse.html`);
await copyFile('src/teahouse/chat.css', `${outdir}/teahouse.css`);
await mkdir("outputs/verification", { recursive: true });
await writeFile(
  "outputs/verification/library-build-meta.json",
  JSON.stringify(result.metafile, null, 2),
);
// Discover the emitted content hashes, never duplicate asset names by hand.
// Start the existing homepage textures during HTML parsing, instead of waiting
// for the React/Three module graph to download and mount the scene.
const sceneImages=Object.keys(result.metafile.outputs)
  .filter(path=>/assets\/scene\/.*\.jpg$/.test(path.replaceAll('\\','/')))
  .map(path=>'./'+relative(resolve(outdir),resolve(path)).replaceAll('\\','/'))
  .sort((a,b)=>Number(!a.includes('eso0932a-'))-Number(!b.includes('eso0932a-')));
await build({
  entryPoints: ["src/startup-assets.mjs"],
  outfile: `${outdir}/startup-assets.js`,
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["es2022"],
  minify: true,
  define: {
    __SANSPHASE_SCENE_CDN_ORIGIN__: JSON.stringify(sceneCdnOrigin),
    __SANSPHASE_SCENE_IMAGES__: JSON.stringify(sceneImages),
  },
});
const destination = `${outdir}/assets/licenses`;
await mkdir(destination, { recursive: true });
await copyFile(new URL('../LICENSE', import.meta.resolve('compressorjs')), `${destination}/compressorjs-LICENSE.txt`);
await copyFile(new URL('../../LICENSE', import.meta.resolve('image-size')), `${destination}/image-size-LICENSE.txt`);
await mkdir(`${outdir}/assets/fonts`, { recursive: true });
await copyFile(new URL("./files/new-tegomin-latin-400-normal.woff2", import.meta.resolve("@fontsource/new-tegomin/latin.css")), `${outdir}/assets/fonts/new-tegomin-latin.woff2`);
await copyFile(new URL("./LICENSE", import.meta.resolve("@fontsource/new-tegomin/latin.css")), `${destination}/new-tegomin-OFL.txt`);
await copyFile(new URL("./LICENSE.md", import.meta.resolve("simple-icons")), `${destination}/simple-icons-LICENSE.md`);
await copyFile(new URL("../LICENSE", import.meta.resolve("react-colorful")), `${destination}/react-colorful-LICENSE.txt`);
await copyFile(new URL("../LICENSE.md", import.meta.resolve("plyr")), `${destination}/plyr-LICENSE.md`);
await copyFile("src/vendor/cldr/LICENSE", `${destination}/unicode-cldr-LICENSE.txt`);
await copyFile(new URL("./plyr.css", import.meta.resolve("plyr")), `${outdir}/plyr.css`);
await copyFile(new URL("./plyr.svg", import.meta.resolve("plyr")), `${outdir}/assets/plyr.svg`);
await copyFile("src/library-home.css", `${outdir}/home.css`);
await copyFile("src/library-cosmos.css", `${outdir}/cosmos.bundle.css`);
await mkdir(`${outdir}/assets/materials`, { recursive: true });
await copyFile(
  "src/vendor/eso-milky-way/eso0932a.jpg",
  `${outdir}/assets/materials/eso-milky-way.jpg`,
);
await copyFile(
  "src/vendor/eso-milky-way/sources.json",
  `${destination}/eso-milky-way-sources.json`,
);
await copyFile(
  "src/vendor/eso-galactic-centre/eso0934a.jpg",
  `${outdir}/assets/materials/eso-galactic-centre.jpg`,
);
await copyFile(
  "src/vendor/eso-galactic-centre/sources.json",
  `${destination}/eso-galactic-centre-sources.json`,
);
await copyFile(
  "src/vendor/eso-scene-photographs/eso1625a-wallpaper.jpg",
  `${outdir}/assets/materials/eso-orion.jpg`,
);
await copyFile(
  "src/vendor/user-space-assets/blog-space.png",
  `${outdir}/assets/materials/blog-space.png`,
);
await copyFile(
  "src/vendor/user-space-assets/sources.json",
  `${destination}/user-space-assets-sources.json`,
);
await copyFile(
  "src/vendor/react-bits/GlassSurface.css",
  `${outdir}/blog-glass-surface.css`,
);
for (const [original, name] of [
  ["eso1105a", "eso-m78"],
  ["eso1424a", "eso-triangulum"],
])
  await copyFile(
    `src/vendor/eso-scene-photographs/${original}.jpg`,
    `${outdir}/assets/materials/${name}.jpg`,
  );
await copyFile(
  "src/vendor/eso-scene-photographs/sources.json",
  `${destination}/eso-scene-photographs-sources.json`,
);
for (const file of ["sources.json", "LICENSE", "NOISE-LICENSE"])
  await copyFile(
    `src/vendor/space-3d/${file}`,
    `${destination}/space-3d-${file}`,
  );
await copyFile(
  "src/vendor/reference-materials/alien-cracked-normal.png",
  `${outdir}/assets/materials/reference-glass-normal.png`,
);
await copyFile(
  "src/vendor/reference-materials/matcap-test.jpg",
  `${outdir}/assets/materials/reference-matcap.jpg`,
);
await copyFile(
  "src/vendor/reference-materials/cliffs-MRO.png",
  `${outdir}/assets/materials/reference-cliffs-MRO.png`,
);
await copyFile(
  "src/vendor/reference-materials/sources.json",
  `${destination}/reference-materials-sources.json`,
);
await copyFile(
  "src/vendor/active-theory-glass/sources.json",
  `${destination}/reference-glass-sources.json`,
);
await copyFile(
  "src/vendor/active-theory-tubes/sources.json",
  `${destination}/reference-tubes-sources.json`,
);
const sources = await preserveBrowserPackageNotices(result.metafile, destination);
await copyFile(
  "src/vendor/react-bits/LICENSE.md",
  `${destination}/react-bits-LICENSE.md`,
);
await copyFile(
  "src/vendor/react-bits/sources.json",
  `${destination}/react-bits-sources.json`,
);
await copyFile(
  "src/vendor/three-font/source.json",
  `${destination}/helvetiker-font-source.json`,
);
await copyFile(
  "src/vendor/threejs-components/sources.json",
  `${destination}/threejs-components-sources.json`,
);
await writeFile(
  `${destination}/packages.json`,
  JSON.stringify(sources, null, 2),
);
// Build the chapter arrow from the same Lucide family; the controller stays
// DOM-independent and can be tested without importing React rendering code.
const dom = new JSDOM();
globalThis.document = dom.window.document;
const chapterArrow = createElement(ArrowRight, {
  "aria-hidden": "true",
  focusable: "false",
}).outerHTML;
// The boot screen shows the same loading dial as the homepage loader.
await writeFile(`${outdir}/index.html`, (await readFile(`${outdir}/index.html`, 'utf8')).replace('<span class="startup-icon" aria-hidden="true"></span>', loaderDial));
delete globalThis.document;
dom.window.close();
await writeFile(
  `${outdir}/chapter-icons.mjs`,
  `// Generated from lucide@1.45.0. See assets/licenses.\nexport const chapterArrow=${JSON.stringify(chapterArrow)};\n`,
);
// Remove only obsolete, generated chunk files from this build's own directory.
const chunkDir = await realpath(`${outdir}/chunks`),
  distDir = await realpath(outdir);
if (dirname(chunkDir) !== distDir)
  throw new Error("Unexpected chunk output location");
const activeChunks = new Set(
  Object.keys(result.metafile.outputs)
    .filter((p) => dirname(resolve(p)) === chunkDir)
    .map((p) => basename(p)),
);
for (const file of await readdir(chunkDir))
  if (/^chunk-[A-Z0-9]+\.mjs$/.test(file) && !activeChunks.has(file))
    await unlink(resolve(chunkDir, file));
console.log(
  `Library build complete: ${sources.length} third-party packages, local assets and source notices.`,
);
