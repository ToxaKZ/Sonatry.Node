import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';
import { NativeClient } from '@sonatry/native-bridge';

test('Node-API bridge runs calls off the event loop and frees native responses', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'sonatry-node-abi-'));
  try {
    const library = join(folder, 'valid.dylib');
    execFileSync('clang', ['-std=c11', '-dynamiclib', resolve('tests/fixtures/abi_fixture.c'), '-o', library]);
    const client = new NativeClient('core', library);
    assert.equal((await client.call('first')).text, 'Привет');
    assert.equal((await client.call('second')).freedResponses, 1);
    let timerRan = false;
    const timer = setTimeout(() => { timerRan = true; }, 10);
    await client.call('sleep');
    clearTimeout(timer);
    assert.equal(timerRan, true);
    await assert.rejects(client.call('null-response'), /null response/);
    await assert.rejects(client.call('invalid-utf8'), /invalid UTF-8/);
    assert.equal((await client.call('after-utf8-error')).freedResponses, 4);
    await assert.rejects(client.call('oversized', { value: 'x'.repeat(8_388_608) }), /exceeds 8 MiB/);
    await assert.rejects(client.writeAudio(1, 'session', 'track', { startSample: 0, sampleRate: 16000, channels: 1, samples: new Float32Array(new SharedArrayBuffer(16)) }), /non-shared/);
    await assert.rejects(client.writeAudio(1, 'session', 'track', { startSample: 0, sampleRate: 16000, channels: 1, samples: new Float32Array([0.5]) }), /does not provide binary audio input/);
    await assert.rejects(client.appendAudio({}, new Uint8Array(new SharedArrayBuffer(16))), /non-shared/);
    const foreignShared = runInNewContext('new SharedArrayBuffer(16)');
    await assert.rejects(client.writeAudio(1, 'session', 'track', { startSample: 0, sampleRate: 16000, channels: 1, samples: new Float32Array(foreignShared) }), /non-shared/);
    await assert.rejects(client.appendAudio({}, new Uint8Array(foreignShared)), /non-shared/);
    for (const invalid of [{ sampleRate: 16000.5, channels: 1 }, { sampleRate: 16000, channels: 1.5 }]) {
      await assert.rejects(client.writeAudio(1, 'session', 'track', { startSample: 0, ...invalid, samples: new Float32Array([0.5]) }), RangeError);
    }
    await assert.rejects(client.readCoreAudio(1, 'session'), /does not provide binary audio output/);
    await assert.rejects(client.readCoreAudio(1, 'session', 0), RangeError);
    await assert.rejects(client.readCoreAudio(1, 'session', 2_097_153), RangeError);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test('Node-API bridge rejects incompatible native ABI before calls', () => {
  const folder = mkdtempSync(join(tmpdir(), 'sonatry-node-abi-'));
  try {
    const library = join(folder, 'invalid.dylib');
    execFileSync('clang', ['-std=c11', '-dynamiclib', '-DTEST_ABI=2', resolve('tests/fixtures/abi_fixture.c'), '-o', library]);
    assert.throws(() => new NativeClient('core', library), /Unsupported Sonatry native ABI/);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test('Core audio output transfers only written samples and no capacity on an empty poll', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'sonatry-node-audio-abi-'));
  try {
    const library = join(folder, 'audio.dylib');
    execFileSync('clang', ['-std=c11', '-dynamiclib', '-DTEST_CORE_READ', resolve('tests/fixtures/abi_fixture.c'), '-o', library]);
    const { NativeLibrary } = createRequire(import.meta.url)(resolve(`packages/native-bridge/native/${process.platform}-${process.arch}/sonatry_bridge.node`));
    const binding = new NativeLibrary(library, 'core');
    const empty = await binding.readCoreAudio(1, 'session', 480000);
    assert.equal(empty.samples.length, 0);
    assert.equal(empty.samples.buffer.byteLength, 0);
    const frame = await binding.readCoreAudio(2, 'session', 480000);
    assert.deepEqual(Array.from(frame.samples), [0.25, -0.25, 0.75]);
    assert.equal(frame.samples.buffer.byteLength, 12);
    const client = new NativeClient('core', library);
    await assert.rejects(client.readCoreAudio(2, 'session', 1), (error) => error.code === 'buffer_too_small');
  } finally { rmSync(folder, { recursive: true, force: true }); }
});
