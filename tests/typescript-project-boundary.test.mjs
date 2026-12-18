import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, relative } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
// Original publication packages intentionally omit standalone previews.
const frontend = 'previews/frontend-v3';
const frontendPresent = existsSync(resolve(root, frontend));
function project(file) {
  const path = resolve(root, file);
  const result = ts.readConfigFile(path, ts.sys.readFile);
  assert.equal(result.error, undefined);
  const config = ts.parseJsonConfigFileContent(result.config, ts.sys, resolve(path, '..'));
  assert.equal(config.errors.length, 0);
  return config;
}
const name = path => relative(root, path).replaceAll('\\', '/');

test('the Node application and bundled frontend keep separate compiler ownership', () => {
  const formal = project('tsconfig.json');
  assert.equal(formal.options.moduleResolution, ts.ModuleResolutionKind.NodeNext);
  assert.equal(formal.options.erasableSyntaxOnly, true);
  const roots = formal.fileNames.map(name);
  assert.equal(roots.some(path => path.startsWith(frontend + '/')), false,
    'the standalone Bundler project must not be compiled again as NodeNext roots');
  assert.ok(roots.includes('server/frontend-v3.ts'));
  if (frontendPresent) {
    assert.ok(roots.includes('scripts/preview-frontend-integration.ts'));
    assert.ok(roots.includes('scripts/fixtures/frontend-integration.ts'));
    const app = project(frontend + '/tsconfig.json');
    assert.equal(app.options.moduleResolution, ts.ModuleResolutionKind.Bundler);
    const owned = new Set(app.fileNames.map(name));
    for (const file of ['next.config.ts', 'src/lib/site-publishing-data.ts', 'src/app/[locale]/(site)/about/page.tsx']) {
      assert.ok(owned.has(frontend + '/' + file), 'frontend check retains ' + file);
    }
  }
});

test('the shared build checks the root project without requiring retired V2 sources', async () => {
  const packageFile = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(packageFile.scripts['check:types'], 'tsc --noEmit');
  assert.equal(packageFile.scripts['check:types:frontend-v2'], undefined);
  assert.match(packageFile.scripts.build, /check:types/);
});

test('CI builds V3 and runs its integration and browser checks on that build', async () => {
  const workflow = await readFile(resolve(root, '.github/workflows/check.yml'), 'utf8');
  assert.doesNotMatch(workflow, /hero-upgrade|check:types:frontend-v2|hashFiles\([^)]*frontend-v3/);
  assert.match(workflow, /npm ci .*--prefix previews\/frontend-v3/);
  assert.match(workflow, /pnpm build\b[\s\S]*pnpm test\b[\s\S]*build-site\.mjs --frontend=v3/);
  assert.match(workflow, /SANSPHASE_V3_DIST_DIR=.*frontend-v3\.json.*buildDirectory/);
  assert.match(workflow, /SANSPHASE_UI_TEST_BROWSER=.*google-chrome/);
  assert.match(workflow, /export SANSPHASE_TEST_V3_BUILD=.*previews\/frontend-v3/);
  assert.match(workflow, /prepare-runtime\.mjs[\s\S]*pnpm install --prod --frozen-lockfile[\s\S]*npm ci --omit=dev/);
  const tests = workflow.slice(workflow.indexOf('node --test'));
  assert.match(tests, /--test-reporter=tap[\s\S]*grep .*# skipped 0/);
  for (const file of [
    'previews/frontend-v3/tests/site-publishing.test.mjs',
    'tests/frontend-v3-integration.test.ts', 'tests/frontend-v3-books-integration.test.ts',
    'tests/frontend-v3-book-browser.test.mjs', 'tests/frontend-v3-material-browser.test.mjs',
    'tests/admin-console-escape-browser.test.mjs',
  ]) {
    assert.ok(tests.includes(file), 'missing V3 check: ' + file);
    if (frontendPresent) assert.ok(existsSync(resolve(root, file)), file);
  }
});
