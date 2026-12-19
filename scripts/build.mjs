import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const manifest = join(root, 'native', 'Cargo.toml');
const target = resolve(process.env.CARGO_TARGET_DIR ?? join(root, 'native', 'target'));
const result = spawnSync(process.env.CARGO ?? 'cargo', ['build', '--release', '--locked', '--manifest-path', manifest], { cwd: root, stdio: 'inherit' });
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);

const binaryName = (kind) => process.platform === 'win32' ? `sonatry_${kind}.dll` : `libsonatry_${kind}.${process.platform === 'darwin' ? 'dylib' : 'so'}`;
const platform = `${process.platform}-${process.arch}`;
const built = [];

function stage(packageName, source, name) {
  const folder = join(root, 'packages', packageName, 'native', platform);
  mkdirSync(folder, { recursive: true });
  const destination = join(folder, name);
  copyFileSync(source, destination);
  const sha256 = createHash('sha256').update(readFileSync(destination)).digest('hex');
  writeFileSync(join(folder, 'BUILD.json'), `${JSON.stringify({ version, abiVersion: 1, platform, file: name, sha256 }, null, 2)}\n`);
  built.push({ package: packageName, file: name, sha256 });
}

stage('native-bridge', join(target, 'release', binaryName('node_bridge')), 'sonatry_bridge.node');
if (process.env.SONATRY_CORE_LIBRARY) stage('core', resolve(process.env.SONATRY_CORE_LIBRARY), binaryName('core'));
if (process.env.SONATRY_DATA_LIBRARY) stage('data', resolve(process.env.SONATRY_DATA_LIBRARY), binaryName('data'));
console.log(JSON.stringify({ built }, null, 2));
