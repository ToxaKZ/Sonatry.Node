import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { required } from './fixtures.mjs';
import { verifyData } from './data-scenario.mjs';

test('real Data library independently stores revisions, artifacts and binary audio', { timeout: 30_000 }, async () => {
  const russian = required('SONATRY_TEST_RUSSIAN_WAV');
  const folder = await mkdtemp(join(tmpdir(), 'sonatry-node-data-'));
  const sid = randomUUID();
  const base = { sessionId: sid, trackId: 'file', language: 'ru', revision: 1, isFinal: true };
  const document = {
    session: { id: sid, title: 'Public WAV Data fixture', state: 'completed', createdAt: new Date().toISOString() },
    segments: [
      { ...base, segmentId: randomUUID(), startUs: 0, endUs: 5_000_000, text: 'Проверка записи' },
      { ...base, segmentId: randomUUID(), startUs: 5_000_000, endUs: 10_000_000, text: 'Проверка источников' },
    ],
  };
  try { await verifyData(document, russian, folder); }
  finally { await rm(folder, { recursive: true, force: true }); }
});
