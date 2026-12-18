import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import { resolve, dirname, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { existsSync } from 'node:fs';
import ts from 'typescript';
import { publicationFiles, runtimeModuleTarget, runtimeSources, scanPublication } from '../scripts/publication-files.mjs';

test('Turbopack runtime aliases may only point to their own installed V3 package', () => {
  const build = resolve('app/.next-release-0123456789abcdef');
  const modules = resolve(build, 'node_modules');
  const alias = resolve(modules, 'shiki-43d062b67f27bbdc');
  for (const name of ['shiki', 'next-mdx-remote']) {
    const file = resolve(modules, name + '-0123456789abcdef');
    const link = '../../node_modules/' + name;
    assert.equal(resolve(modules, runtimeModuleTarget(build, file, link)), resolve(build, '../node_modules', name));
  }
  for (const destination of ['../../node_modules/next', '../server', '../../../node_modules/shiki',
    resolve(build, '../node_modules/shiki')]) {
    assert.throws(() => runtimeModuleTarget(build, alias, destination), /Unsafe/);
  }
  for (const file of ['node_modules/next-0123456789abcdef', 'node_modules/shiki-bad', 'other/shiki-43d062b67f27bbdc']) {
    assert.throws(() => runtimeModuleTarget(build, resolve(build, file), '../../node_modules/shiki'), /Unsafe/);
  }
});

test('V3 runtime selection keeps runtime and recovery inputs outside the test and build tree', {
  skip: !existsSync(resolve('previews/frontend-v3/package-lock.json')),
}, async () => {
  const sources = await publicationFiles(resolve('.'), {frontend:'v3'});
  assert.ok(sources.includes('scripts/prepare-runtime.mjs'));
  const runtime = new Set(runtimeSources(sources));
  for (const path of ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'patches/query-string@9.5.1.patch',
    'server.mjs', 'server/payload/runtime.ts', 'src/upload-policy.mjs', 'scripts/start.mjs',
    'scripts/frontend-v3-release.mjs', 'scripts/frontend-selection.mjs', 'scripts/healthcheck.mjs',
    'scripts/scheduled-backup.mjs', 'scripts/backup-payload.mjs', 'scripts/restore-payload.mjs',
    'previews/frontend-v3/package-lock.json', 'previews/frontend-v3/next.config.ts',
    'previews/frontend-v3/src/i18n/request.ts', 'previews/frontend-v3/public/hero-particles-dark.webp']) {
    assert.ok(runtime.has(path), path);
  }
  for (const file of runtime) {
    assert.doesNotMatch(file, /^(?:docs|tests|src\/vendor|\.github)\/|\/(?:tests|fixtures|node_modules)\/|^scripts\/(?:build-|preview-|prepare-runtime)/);
  }
});

test('publication retains the local admin harness and the lockfile-required dependency patch', async () => {
  const files = new Set(await publicationFiles());
  for (const file of ['scripts/build-admin-console.ts', 'server/admin-console-assets.ts', 'scripts/preview-admin-console.ts', 'scripts/fixtures/admin-console-preview.ts', 'docs/ADMIN-CONSOLE-LOCAL.md', 'docs/READER-ADMIN-REMARKS.md', 'patches/query-string@9.5.1.patch']) {
    assert.ok(files.has(file), `missing admin dependency ${file}`);
  }
});

test('publication includes relative imports of every shipped build script and test',async()=>{
  const root=resolve('.');
  const frontends=['v1'];
  if (existsSync(resolve(root,'previews/frontend-v3/package-lock.json'))) frontends.push('v3');
  for(const frontend of frontends) {
    const files=new Set(await publicationFiles(root,{frontend}));
    if (frontend !== 'v3') assert.ok(![...files].some(file=>file.startsWith('previews/frontend-v3/')),`${frontend} includes the V3 application`);
    assert.equal(files.has('tests/admin-console-escape-browser.test.mjs'), frontend === 'v3',
      `${frontend} should ship the admin Escape regression only when the V3 harness is present`);
    for(const file of files) {
      if(!/^(scripts|tests)\//.test(file)||!/\.(mjs|ts)$/.test(file))continue;
      const text=await readFile(resolve(root,file),'utf8');
      const imports=[];
      const visit=node=>{
        if((ts.isImportDeclaration(node)||ts.isExportDeclaration(node))&&node.moduleSpecifier&&ts.isStringLiteral(node.moduleSpecifier)) imports.push(node.moduleSpecifier.text);
        if(ts.isCallExpression(node)&&node.expression.kind===ts.SyntaxKind.ImportKeyword&&node.arguments.length===1&&ts.isStringLiteral(node.arguments[0])) imports.push(node.arguments[0].text);
        ts.forEachChild(node,visit);
      };
      visit(ts.createSourceFile(file,text,ts.ScriptTarget.Latest));
      for(const imported of imports.filter(path=>path.startsWith('.')&&/\.(mjs|ts)$/.test(path))) {
        const dependency=relative(root,resolve(dirname(resolve(root,file)),imported)).replaceAll('\\','/');
        // These modules are built before the tests import them; generated output is never shipped as source.
        if (dependency.startsWith('dist/') || ['outputs/verification/library-scene-test.mjs', 'outputs/verification/opening-sky-test.mjs'].includes(dependency)) continue;
        assert.ok(files.has(dependency),`${frontend}: ${file} imports missing publication file ${dependency}`);
      }
    }
  }
});

test('publication retains growth asset generators and internal community rules for collaborators', async () => {
  const files = new Set(await publicationFiles());
  for (const file of ['scripts/build-growth-constellation.mjs', 'scripts/growth-constellation.ts', 'scripts/build-trust-moon.mjs', 'scripts/trust-moon.ts', 'scripts/build-vip-badge.mjs', 'scripts/vip-badge.ts', 'scripts/vip-badge-glyphs.ts', 'scripts/community-staff-compact-art.ts', 'docs/COMMUNITY-STARDUST-RULES.md', 'docs/COMMUNITY-CONVENTION.md', 'docs/COMMUNITY-EXPERIENCE-RULES.md']) {
    assert.ok(files.has(file), `the prepared source is missing ${file}`);
  }
});

test('publication keeps the complete community repair acceptance checklist', async () => {
  assert.ok(new Set(await publicationFiles()).has('docs/COMMUNITY-REPAIR-20261007.md'));
});

test('publication retains hierarchical moderation rules and the explicit profile migration', async () => {
  const files = new Set(await publicationFiles());
  for (const file of ['docs/COMMUNITY-STAFF.md', 'scripts/migrate-reader-profiles.mjs', 'server/reader-profile-workflow-migration.ts', 'server/reader-profile-backup.ts']) assert.ok(files.has(file), `missing staff/profile maintenance source ${file}`);
});

test('publication includes the explicit profile workflow upgrade, durable backup/restore helpers and maintenance contract',async()=>{
  const files=new Set(await publicationFiles());
  for(const file of ['scripts/migrate-reader-profiles.mjs','server/reader-profile-workflow-migration.ts','server/reader-profile-backup.ts','server/reader-workflow.ts','scripts/backup-payload.mjs','scripts/restore-payload.mjs','docs/COMMUNITY-PROFILES.md'])
    assert.ok(files.has(file),`profile maintenance publication is missing ${file}`);
});

test('publication retains the complete banner source, migration and linked maintenance guide', async () => {
  const files = new Set(await publicationFiles());
  for (const file of [
    'src/community-banners.ts',
    'src/community-banner-controller.ts', 'src/community-banner-controller.mjs',
    'src/community-banner-editor.ts', 'src/community-banner-editor.mjs',
    'src/community-frame-banners.ts', 'src/community-frame-banners.mjs',
    'src/community-layout/feed-showcase.ts',
    'server/community-banners.ts', 'server/payload/community-migration.ts',
    'scripts/migrate-community.mjs', 'docs/COMMUNITY-BANNERS.md',
  ]) assert.ok(files.has(file), `the release source is missing ${file}`);
  const guide = await readFile('docs/COMMUNITY-LOCAL-INTEGRATION.md', 'utf8');
  assert.match(guide, /\]\(COMMUNITY-BANNERS\.md\)/);
});

test('publication scan rejects credentials without revealing their values',async t=>{
  const root=await mkdtemp(resolve(tmpdir(),'sansphase-publication-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const secret='isolated-test-secret-value';
  await writeFile(resolve(root,'leak.json'),JSON.stringify({value:secret}));
  await writeFile(resolve(root,'safe.mjs'),'export const publicValue=1;');
  const report=await scanPublication(root,['.local/private.json','leak.json','safe.mjs'],[secret]);
  assert.equal(report.length,2);
  assert.ok(report.some(x=>x.reason==='known-private-value'));
  assert.ok(report.some(x=>x.reason==='private-or-generated-path'));
  assert.ok(!JSON.stringify(report).includes(secret));
});
