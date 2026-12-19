import { CoreEngine } from '@sonatry/core';

const [wavPath, modelPath, language = 'auto'] = process.argv.slice(2);
if (!wavPath || !modelPath) throw new Error('Usage: node examples/transcribe.mjs <audio.wav> <ggml-model.bin> [language]');
const engine = await CoreEngine.create({
  plugins: {
    wav: { type: 'wav' },
    fixed: { type: 'fixed' },
    whisper: { type: 'whisper', settings: { modelPath, threads: 4, useGpu: false } },
  },
});
try {
  const session = await engine.startSession({
    title: 'Imported audio',
    profile: { id: 'file', recognizerId: 'whisper', segmenterId: 'fixed', language, chunkSeconds: 5 },
    tracks: [{ id: 'file', sourceId: 'wav', location: wavPath }],
  });
  try {
    const result = await session.wait();
    if (result.session.state !== 'completed') throw new Error(result.session.failure?.message ?? `Session ${result.session.state}`);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } finally { await session.close(); }
} finally { await engine.close(); }
