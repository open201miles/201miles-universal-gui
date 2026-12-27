import {createHash} from 'node:crypto';
import {mkdir, readdir, readFile, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join, relative, resolve} from 'node:path';
import {requireCleanSource} from './release-source.mjs';

const defaultRoot = fileURLToPath(new URL('../', import.meta.url));
const receiptPath = root => join(root, 'release', '.build-source.json');

async function packageVersion(root) {
  const {version} = JSON.parse(await readFile(join(root,'package.json'), 'utf8'));
  if (typeof version !== 'string' || !/^(?:0|[1-9][0-9]{0,5})(?:\.(?:0|[1-9][0-9]{0,5})){2}$/.test(version))
    throw new Error('Release version must have three numeric components.');
  return version;
}

export async function prepareReleaseSource({root = defaultRoot, git} = {}) {
  const commit = requireCleanSource(root, git), version = await packageVersion(root);
  await mkdir(join(root, 'release'), {recursive:true});
  await writeFile(receiptPath(root), JSON.stringify({schema:'ellmos-system-gui.build-source.v1', source_commit:commit, version}) + '\n');
  return commit;
}

export async function writeReleaseManifest({root = defaultRoot, git} = {}) {
  const sourceCommit = requireCleanSource(root, git);
  let prepared;
  try { prepared = JSON.parse(await readFile(receiptPath(root), 'utf8')); }
  catch { throw new Error('Release build has no source preparation receipt; run npm run build:release.'); }
  if (prepared.schema !== 'ellmos-system-gui.build-source.v1' || prepared.source_commit !== sourceCommit)
    throw new Error('Release source changed since build preparation; rebuild first.');
  const version = await packageVersion(root);
  if (version !== prepared.version) throw new Error('Release version changed since build preparation; rebuild first.');
  const dist = join(root, 'dist'), manifest = {};
  async function collect(directory) {
    for (const entry of await readdir(directory, {withFileTypes:true})) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await collect(path);
      else if (entry.isFile() && entry.name !== 'dist-manifest.json')
        manifest[relative(dist,path).replaceAll('\\','/')] = createHash('sha256').update(await readFile(path)).digest('hex');
    }
  }
  await collect(dist);
  if (requireCleanSource(root, git) !== sourceCommit) throw new Error('Release source changed while hashing the build.');
  const record = {schema:'ellmos-system-gui.dist.v1', source_commit:sourceCommit, version,
    files:Object.fromEntries(Object.entries(manifest).sort(([a],[b])=>a.localeCompare(b)))};
  await writeFile(join(dist,'dist-manifest.json'), JSON.stringify(record,null,2) + '\n');
  return record;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.includes('--prepare-source')) console.log('Prepared clean release source', await prepareReleaseSource());
    else if (process.argv.includes('--check-source')) console.log('Clean release source', requireCleanSource(defaultRoot));
    else console.log(Object.keys((await writeReleaseManifest()).files).length, 'files hashed');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
