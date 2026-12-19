import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

export function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} to a public test fixture before running the integration test.`);
  return value;
}

export function configuration(modelPath) {
  const plugin = process.env.SONATRY_TEST_AUDIO_PLUGIN;
  return {
    moduleLibraries: plugin ? [plugin] : [],
    maxConcurrentInference: 1,
    plugins: {
      wav: { type: 'wav', settings: {} },
      pcm: { type: 'pcm', settings: {} },
      fixed: { type: 'fixed', settings: {} },
      whisper: { type: 'whisper', settings: { modelPath, threads: 4, useGpu: false } },
      ...(plugin ? { gain: { type: 'example.gain', settings: { gain: 1 } } } : {}),
    },
  };
}

export function request(path, language, sourceId = 'wav', captureAudio = false) {
  const gain = Boolean(process.env.SONATRY_TEST_AUDIO_PLUGIN);
  const pipeline = gain || captureAudio ? {
    nodes: [{ id: 'source', moduleId: sourceId }, ...(gain ? [{ id: 'gain', moduleId: 'gain' }] : []), { id: 'fixed', moduleId: 'fixed' }, { id: 'asr', moduleId: 'whisper' }],
    connections: [
      ...(gain ? [
        { fromNode: 'source', fromPort: 'audio.frame', toNode: 'gain', toPort: 'audio.frame' },
        { fromNode: 'gain', fromPort: 'audio.frame', toNode: 'fixed', toPort: 'audio.frame' },
      ] : [{ fromNode: 'source', fromPort: 'audio.frame', toNode: 'fixed', toPort: 'audio.frame' }]),
      { fromNode: 'fixed', fromPort: 'speech.segment', toNode: 'asr', toPort: 'speech.segment' },
    ],
    outputs: [{ nodeId: 'asr', port: 'transcript.segment', name: 'transcript' }, ...(captureAudio ? [{ nodeId: 'source', port: 'audio.frame', name: 'archive' }] : [])],
  } : undefined;
  return {
    title: `Public ${language} SDK fixture`,
    profile: { id: 'sdk-fixture', recognizerId: 'whisper', segmenterId: 'fixed', language, chunkSeconds: 5, audioQueueCapacity: 4, pipeline },
    tracks: [{ id: 'file', sourceId, location: path }],
  };
}

export async function nextAudioOutput(session, capacity) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const frame = await session.readAudio({ capacity });
    if (frame) return frame;
    await delay(1);
  }
  throw new Error('The named audio output did not produce a frame.');
}

export async function waitForRunning(session) {
  for (let attempt = 0; attempt < 1000; attempt++) {
    const snapshot = await session.snapshot();
    if (snapshot.state === 'running') return;
    if (!['created', 'starting'].includes(snapshot.state)) throw new Error(`PCM startup ended as ${snapshot.state}: ${JSON.stringify(snapshot.failure)}`);
    await delay(5);
  }
  throw new Error('PCM source did not enter running state within five seconds.');
}

export async function pcm16Wav(path) {
  const file = await readFile(path);
  if (file.toString('ascii', 0, 4) !== 'RIFF' || file.toString('ascii', 8, 12) !== 'WAVE') throw new Error('Fixture must be RIFF/WAVE.');
  let sampleRate;
  let channels;
  let pcm;
  for (let offset = 12; offset + 8 <= file.length;) {
    const kind = file.toString('ascii', offset, offset + 4);
    const size = file.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (start + size > file.length) throw new Error('Fixture WAV chunk is truncated.');
    if (kind === 'fmt ') {
      if (size < 16 || file.readUInt16LE(start) !== 1 || file.readUInt16LE(start + 14) !== 16) throw new Error('Fixture must contain PCM16.');
      channels = file.readUInt16LE(start + 2);
      sampleRate = file.readUInt32LE(start + 4);
    } else if (kind === 'data') pcm = file.subarray(start, start + size);
    offset = start + size + (size % 2);
  }
  if (!pcm || !sampleRate || !channels || pcm.length % (channels * 2) !== 0) throw new Error('Fixture lacks complete PCM16 frames.');
  return { sampleRate, channels, pcm, frameCount: pcm.length / (channels * 2) };
}
