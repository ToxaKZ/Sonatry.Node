import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const destination = resolve(process.argv[2] ?? join(root, 'artifacts'));
const platform = `${process.platform}-${process.arch}`;
const names = ['native-bridge', 'core', 'data'];
if (!process.env.npm_execpath) throw new Error('Run this script with npm run pack:local.');
const nativeFile = (kind) => process.platform === 'win32' ? `sonatry_${kind}.dll` : `libsonatry_${kind}.${process.platform === 'darwin' ? 'dylib' : 'so'}`;
for (const name of names) {
  const file = name === 'native-bridge' ? 'sonatry_bridge.node' : nativeFile(name);
  if (!existsSync(join(root, 'packages', name, 'native', platform, file))) throw new Error(`Build and stage the ${name} native binary before packing.`);
}
mkdirSync(destination, { recursive: true });
for (const name of names) {
  const result = spawnSync(process.execPath, [process.env.npm_execpath, 'pack', '--workspace', `@sonatry/${name}`, '--pack-destination', destination, '--json'], { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
