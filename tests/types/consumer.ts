import { CoreEngine, type SessionRequest, type TranscriptSegment } from '@sonatry/core';
import { DataStore, type Artifact, type WriteBatch } from '@sonatry/data';

async function useSdk(request: SessionRequest, artifact: Artifact) {
  await using engine = await CoreEngine.create({ plugins: {} });
  await using session = await engine.startSession(request);
  const transcript = await session.wait({ signal: new AbortController().signal });
  const segments: TranscriptSegment[] = transcript.segments;
  await using data = await DataStore.open('/tmp/example-sonatry.db');
  await data.putSession(transcript.session, 0);
  await data.putTrack({ sessionId: session.id, id: 'file', sampleRate: 16000, channels: 1 });
  const batch: WriteBatch = { segments: segments.map((segment) => ({ segment, expectedRevision: 0 })), artifacts: [{ artifact, expectedVersion: 0 }] };
  await data.commit(batch);
  const frame = await session.readAudio();
  const samples: Float32Array | undefined = frame?.samples;
  const audio: Buffer = (await data.readAudio(session.id, 'file', 0, 10)).pcm;
  return { segments, audio, samples };
}

void useSdk;
