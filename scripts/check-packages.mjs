import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [packageArgument, consumerArgument] = process.argv.slice(2);
if (!packageArgument || !consumerArgument || !process.env.npm_execpath) throw new Error('Usage: npm run test:packages -- <packed-directory> <new-consumer-directory>');
const packages = resolve(packageArgument);
const consumer = resolve(consumerArgument);
if (existsSync(consumer)) throw new Error('Use a new consumer directory to test a clean package installation.');
const environment = { ...process.env, PATH: [dirname(process.execPath), '/usr/bin', '/bin'].join(':') };
for (const key of ['SONATRY_CORE_LIBRARY', 'SONATRY_DATA_LIBRARY', 'SONATRY_NODE_ADDON', 'NODE_PATH', 'CARGO', 'CARGO_HOME', 'RUSTUP_HOME', 'CARGO_TARGET_DIR']) delete environment[key];
const workspace = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const version = workspace.version;
const tarball = (name) => join(packages, `sonatry-${name}-${version}.tgz`);
const run = (arguments_, cwd) => {
  const result = spawnSync(process.execPath, arguments_, { cwd, env: environment, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
};

function initialize(folder, names) {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'package.json'), `${JSON.stringify({ name: 'sonatry-package-consumer', version: '1.0.0', private: true, type: 'module' }, null, 2)}\n`);
  run([process.env.npm_execpath, 'install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', ...names.map(tarball)], folder);
  for (const name of names) {
    const installed = join(folder, 'node_modules', '@sonatry', name);
    if (lstatSync(installed).isSymbolicLink()) throw new Error('Consumer must use package contents, not a source-tree link.');
    const native = join(installed, 'native', `${process.platform}-${process.arch}`);
    const manifest = JSON.parse(readFileSync(join(native, 'BUILD.json'), 'utf8'));
    const sha256 = createHash('sha256').update(readFileSync(join(native, manifest.file))).digest('hex');
    if (sha256 !== manifest.sha256 || manifest.version !== version || manifest.abiVersion !== 1) throw new Error(`Invalid packaged native manifest: ${name}`);
  }
}

const coreOnly = join(consumer, 'core-only');
initialize(coreOnly, ['native-bridge', 'core']);
const installedNames = readdirSync(join(coreOnly, 'node_modules', '@sonatry')).sort();
if (JSON.stringify(installedNames) !== JSON.stringify(['core', 'native-bridge'])) throw new Error('Core-only installation pulled an unrelated package.');
writeFileSync(join(coreOnly, 'consumer.mjs'), `import { CoreEngine } from '@sonatry/core';\nconst engine = await CoreEngine.create({ plugins: {} });\ntry { console.log(JSON.stringify({ coreOnly: true, modules: await engine.modules() })); } finally { await engine.close(); }\n`);
run(['consumer.mjs'], coreOnly);

const full = join(consumer, 'core-and-data');
initialize(full, ['native-bridge', 'core', 'data']);
for (const file of ['native.test.mjs', 'fixtures.mjs', 'data-scenario.mjs']) copyFileSync(join(root, 'tests', 'integration', file), join(full, file));
copyFileSync(join(root, 'tests', 'types', 'consumer.ts'), join(full, 'consumer.ts'));
run([join(root, 'node_modules', 'typescript', 'bin', 'tsc'), '--typeRoots', join(root, 'node_modules', '@types'), '--noEmit', '--strict', '--module', 'NodeNext', '--moduleResolution', 'NodeNext', '--target', 'ES2023', '--lib', 'ES2023,ESNext.Disposable', '--types', 'node', 'consumer.ts'], full);
run(['--test', 'native.test.mjs'], full);
console.log(JSON.stringify({ packageOnlyConsumer: consumer, platform: `${process.platform}-${process.arch}`, version, coreOnly: true, nativeManifestsVerified: true, toolchainAtRuntime: false }));
