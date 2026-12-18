import { constants } from 'node:fs';
import { copyFile, cp, lstat, mkdir, readlink, realpath, symlink } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { verifyBuild } from '../server/production-config.ts';
import { verifyFrontendBuild } from './frontend-selection.mjs';
import { frontendV3AppPath } from './frontend-v3-release.mjs';
import { publicationFiles, runtimeModuleTarget, runtimeSources, scanPublication } from './publication-files.mjs';

// Run only in a clean, tested V3 build. Install production dependencies
// separately on the target platform. Never prune a development or live tree.
const source = await realpath('.');
if (process.argv.length !== 3 || !process.argv[2]) throw Error('Specify a new runtime directory.');
const target = resolve(process.argv[2]);
if (await realpath(dirname(target)) !== dirname(target) || target.startsWith(source + sep)) {
  throw Error('Use a separate directory outside the build tree.');
}
async function verify(directory) {
  const root = resolve(directory, 'dist');
  const manifest = await verifyBuild(root);
  const { buildDirectory } = await verifyFrontendBuild(root, manifest, 'v3', directory);
  return { manifest, buildDirectory };
}

const { manifest, buildDirectory } = await verify(source);
const inputs = runtimeSources(await publicationFiles(source, { frontend: 'v3' }));
if ((await scanPublication(source, inputs, [])).length) throw Error('Runtime source scan failed.');
await mkdir(target, { mode: 0o700 }); // must fail if the destination already exists
for (const file of [...inputs, 'dist/build-info.json', ...manifest.files.map(entry => 'dist/' + entry.path)]) {
  const from = resolve(source, file);
  const to = resolve(target, file);
  if (!from.startsWith(source + sep) || !to.startsWith(target + sep) ||
      !(await lstat(from)).isFile() || await realpath(from) !== from) throw Error('Unsafe runtime input.');
  await mkdir(dirname(to), { recursive: true });
  await copyFile(from, to, constants.COPYFILE_EXCL);
}
const build = resolve(source, frontendV3AppPath, buildDirectory);
const omit = new Set(['cache', 'diagnostics', 'types', 'trace', 'trace-build', join('server', 'route-cache')]);
const output = resolve(target, frontendV3AppPath, buildDirectory);
const aliases = [];
await cp(build, output, {
  recursive: true, force: false, errorOnExist: true,
  async filter(path) {
    const file = path.slice(build.length + 1);
    if (omit.has(file)) return false;
    const entry = await lstat(path);
    if (entry.isSymbolicLink()) {
      const link = runtimeModuleTarget(build, path, await readlink(path));
      const expected = resolve(dirname(path), link);
      if (await realpath(path) !== expected || !(await lstat(expected)).isDirectory()) throw Error('Unsafe Next module directory.');
      aliases.push({ file, link });
      return false;
    }
    if (!entry.isFile() && !entry.isDirectory()) throw Error('Unsafe Next build entry.');
    return true;
  },
});
for (const { file, link } of aliases) await symlink(link, resolve(output, file), 'dir');
const checked = await verify(target);
if (checked.manifest.release !== manifest.release || checked.buildDirectory !== buildDirectory) {
  throw Error('The runtime changed during assembly.');
}
console.log(JSON.stringify({ release: manifest.release, buildDirectory, sources: inputs.length, publicFiles: manifest.files.length }));
