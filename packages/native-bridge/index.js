import { createRequire } from 'node:module';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { types } from 'node:util';

const directory = dirname(fileURLToPath(import.meta.url));
let native;

export class SonatryError extends Error {
  constructor(code, message, options) {
    super(message, options);
    this.name = 'SonatryError';
    this.code = code;
  }
}

export function decode(response) {
  let envelope;
  try { envelope = JSON.parse(response); }
  catch (cause) { throw new SonatryError('invalid_native_response', 'Sonatry returned invalid JSON.', { cause }); }
  if (envelope?.ok === true) return envelope.data;
  if (envelope?.ok === false && typeof envelope.error?.code === 'string' && typeof envelope.error?.message === 'string') {
    throw new SonatryError(envelope.error.code, envelope.error.message);
  }
  throw new SonatryError('invalid_native_response', 'Sonatry returned an invalid result envelope.');
}

function addon() {
  if (!native) {
    const path = process.env.SONATRY_NODE_ADDON ?? join(directory, 'native', `${process.platform}-${process.arch}`, 'sonatry_bridge.node');
    native = createRequire(import.meta.url)(isAbsolute(path) ? path : resolve(path));
  }
  return native;
}

export function libraryPath(kind, packageDirectory, configured) {
  const environment = kind === 'core' ? 'SONATRY_CORE_LIBRARY' : 'SONATRY_DATA_LIBRARY';
  const name = process.platform === 'win32' ? `sonatry_${kind}.dll` : `libsonatry_${kind}.${process.platform === 'darwin' ? 'dylib' : 'so'}`;
  return resolve(configured ?? process.env[environment] ?? join(packageDirectory, 'native', `${process.platform}-${process.arch}`, name));
}

export class NativeClient {
  #library;

  constructor(kind, path) {
    this.#library = new (addon().NativeLibrary)(path, kind);
  }

  async call(op, fields = {}) {
    return decode(await this.#library.call(JSON.stringify({ ...fields, op })));
  }

  async writeAudio(engineId, sessionId, trackId, frame) {
    if (!types.isFloat32Array(frame.samples)) throw new TypeError('Audio samples must be a Float32Array.');
    if (types.isSharedArrayBuffer(frame.samples.buffer)) throw new TypeError('Copy shared audio into a non-shared Float32Array before submitting it.');
    if (!Number.isInteger(frame.sampleRate) || frame.sampleRate < 1 || frame.sampleRate > 384000 || !Number.isInteger(frame.channels) || frame.channels < 1 || frame.channels > 8) {
      throw new RangeError('Audio format requires an integer sample rate of 1–384000 and 1–8 channels.');
    }
    return decode(await this.#library.writeAudio(engineId, sessionId, trackId, frame));
  }

  async appendAudio(request, pcm) {
    if (!types.isUint8Array(pcm)) throw new TypeError('PCM16 audio must be a Buffer or Uint8Array.');
    if (types.isSharedArrayBuffer(pcm.buffer)) throw new TypeError('Copy shared audio into a non-shared Uint8Array before submitting it.');
    return decode(await this.#library.appendAudio(JSON.stringify(request), Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength)));
  }

  async readCoreAudio(engineId, sessionId, capacity = 480000) {
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 2_097_152) throw new RangeError('Core audio read requires 1–2097152 sample capacity.');
    const result = await this.#library.readCoreAudio(engineId, sessionId, capacity);
    const frame = decode(result.receipt)?.frame;
    if (frame === null) return null;
    if (!Number.isSafeInteger(frame?.sampleCount) || frame.sampleCount < 1 || frame.sampleCount > result.samples.length
      || !Number.isSafeInteger(frame.startSample) || frame.startSample < 0
      || typeof frame.name !== 'string' || typeof frame.nodeId !== 'string' || typeof frame.trackId !== 'string'
      || !Number.isInteger(frame.channels) || frame.channels < 1 || frame.channels > 8 || frame.sampleCount % frame.channels !== 0
      || !Number.isInteger(frame.sampleRate) || frame.sampleRate < 1 || frame.sampleRate > 384000) {
      throw new SonatryError('invalid_native_response', 'Sonatry returned invalid audio output metadata.');
    }
    return { ...frame, samples: result.samples.subarray(0, frame.sampleCount) };
  }

  async readAudio(request, capacity) {
    const result = await this.#library.readAudio(JSON.stringify(request), capacity);
    const receipt = decode(result.receipt);
    const length = receipt?.byteLength;
    if (!Number.isSafeInteger(length) || length < 0 || length > result.pcm.length) {
      throw new SonatryError('invalid_native_response', 'Sonatry returned an invalid audio byte length.');
    }
    return { ...receipt, pcm: result.pcm.subarray(0, length) };
  }
}

export function assertOpen(closed, name) {
  if (closed) throw new SonatryError('disposed', `${name} is closed.`);
}

export function throwIfAborted(signal) {
  signal?.throwIfAborted();
}

export async function pause(milliseconds, signal) {
  throwIfAborted(signal);
  await delay(milliseconds, undefined, { signal });
}

export function terminal(state) {
  return ['completed', 'canceled', 'failed', 'interrupted'].includes(state);
}
