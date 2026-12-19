import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CoreEngine } from '@sonatry/core';
import { DataStore } from '@sonatry/data';
import { configuration, request, required, pcm16Wav, waitForRunning, nextAudioOutput } from './fixtures.mjs';

import { verifyData } from './data-scenario.mjs';

test('real Core and Data: concurrent ASR, isolated cancellation, binary audio and durable exact sources', { timeout: 300_000 }, async () => {
  const model = required('SONATRY_TEST_MODEL');
  const english = required('SONATRY_TEST_WAV');
  const russian = required('SONATRY_TEST_RUSSIAN_WAV');
  const folder = await mkdtemp(join(tmpdir(), 'sonatry-node-native-'));
  const engine = await CoreEngine.create(configuration(model));
  let stream;
  const sessions = [];
  const report = { platform: `${process.platform}-${process.arch}`, node: process.version, scenarios: [] };
  try {
    const definitions = await engine.modules();
    assert(definitions.some((module) => module.id === 'whisper'));
    const types = await engine.types();
    assert(types.some((module) => module.id === 'whisper'));
    if (process.env.SONATRY_TEST_AUDIO_PLUGIN) {
      const gain = definitions.find((module) => module.id === 'gain');
      assert.equal(gain.typeId, 'example.gain');
      assert.equal(gain.parameters.properties.gain.maximum, 4);
      assert(types.some((module) => module.id === 'example.gain'));
      report.scenarios.push({ name: 'external-native-module', type: gain.typeId, schemaOwner: 'plugin' });
    }
    const [en, ru] = await Promise.all([engine.startSession(request(english, 'en')), engine.startSession(request(russian, 'ru'))]);
    sessions.push(en, ru);
    const recordedEvents = [];
    const reading = (async () => { for await (const event of ru.events({ limit: 2 })) recordedEvents.push(event); })();
    const [enDocument, ruDocument] = await Promise.all([en.wait(), ru.wait()]);
    await reading;
    assert.equal(enDocument.session.state, 'completed', JSON.stringify(enDocument.session.failure));
    assert.equal(ruDocument.session.state, 'completed', JSON.stringify(ruDocument.session.failure));
    assert.match(enDocument.segments.map((segment) => segment.text).join(' '), /(?:country|Americans|ask)/i);
    assert.match(ruDocument.segments.map((segment) => segment.text).join(' '), /[А-Яа-яЁё]/u);
    assert(ruDocument.segments.length >= 2);
    assert(recordedEvents.length > 0);
    assert.equal(new Set(recordedEvents.map((event) => event.sequence)).size, recordedEvents.length);
    assert.equal(recordedEvents.at(-1).sequence, ruDocument.session.lastEventSequence);
    report.scenarios.push({ name: 'two-sessions', englishSegments: enDocument.segments.length, russianSegments: ruDocument.segments.length, events: recordedEvents.length });

    const [waiting, survivor] = await Promise.all([engine.startSession(request('memory', 'en', 'pcm')), engine.startSession(request(russian, 'ru'))]);
    sessions.push(waiting, survivor);
    const controller = new AbortController();
    const canceled = assert.rejects(waiting.wait({ signal: controller.signal }), { name: 'AbortError' });
    controller.abort();
    await canceled;
    const survivorDocument = await survivor.wait();
    assert.equal((await waiting.snapshot()).state, 'canceled');
    assert.equal(survivorDocument.session.state, 'completed');
    assert.match(survivorDocument.segments.map((segment) => segment.text).join(' '), /[А-Яа-яЁё]/u);
    report.scenarios.push({ name: 'abort-one-session', canceled: waiting.id, completed: survivor.id });

    const fixture = await pcm16Wav(english);
    const pcmSession = await engine.startSession(request('memory', 'en', 'pcm', true));
    sessions.push(pcmSession);
    await waitForRunning(pcmSession);
    stream = await DataStore.open(join(folder, 'stream.db'));
    await stream.putSession({ id: pcmSession.id, title: 'Live public PCM fixture', state: 'running', revision: 1 }, 0);
    await stream.putTrack({ sessionId: pcmSession.id, id: 'file', sampleRate: fixture.sampleRate, channels: fixture.channels });
    for (let start = 0; start < fixture.frameCount; start += fixture.sampleRate) {
      const frameCount = Math.min(fixture.sampleRate, fixture.frameCount - start);
      const samples = new Float32Array(frameCount * fixture.channels);
      for (let index = 0; index < samples.length; index++) samples[index] = fixture.pcm.readInt16LE((start * fixture.channels + index) * 2) / 32768;
      await pcmSession.writeAudio('file', { startSample: start, sampleRate: fixture.sampleRate, channels: fixture.channels, samples });
      if (start === 0) await assert.rejects(nextAudioOutput(pcmSession, 1), (error) => error.code === 'buffer_too_small');
      const output = await nextAudioOutput(pcmSession, fixture.sampleRate);
      assert.equal(output.name, 'archive');
      assert.equal(output.nodeId, 'source');
      assert.equal(output.trackId, 'file');
      assert.equal(output.startSample, start);
      assert.equal(output.samples.length, frameCount * fixture.channels);
      const bytes = Buffer.alloc(output.samples.length * 2);
      for (let index = 0; index < output.samples.length; index++) bytes.writeInt16LE(Math.min(32767, Math.max(-32768, Math.round(output.samples[index] * 32768))), index * 2);
      await stream.appendAudio(pcmSession.id, output.trackId, bytes, { expectedFrames: output.startSample });
      if (start === 0) {
        assert.equal((await pcmSession.snapshot()).state, 'running');
        assert.equal((await stream.audioInfo(pcmSession.id, 'file')).frameCount, frameCount);
        assert.deepEqual((await stream.readAudio(pcmSession.id, 'file', 10, 100)).pcm, fixture.pcm.subarray(20, 220));
        assert.equal(await pcmSession.readAudio(), null);
      }
    }
    await pcmSession.completeInput('file');
    const pcmDocument = await pcmSession.wait();
    assert.equal(pcmDocument.session.state, 'completed');
    assert.match(pcmDocument.segments.map((segment) => segment.text).join(' '), /(?:country|Americans|ask)/i);
    assert.equal((await stream.audioInfo(pcmSession.id, 'file')).frameCount, fixture.frameCount);
    assert.deepEqual((await stream.readAudio(pcmSession.id, 'file', fixture.frameCount - 100, 100)).pcm, fixture.pcm.subarray(fixture.pcm.length - 200));
    await stream.commit({ segments: pcmDocument.segments.map((segment) => ({ segment, expectedRevision: 0 })) });
    report.scenarios.push({ name: 'binary-pcm-asr-live-data', frames: fixture.frameCount, segments: pcmDocument.segments.length, liveRangeReadable: true, undersizedReadRetainsFrame: true });

    report.scenarios.push(await verifyData(ruDocument, russian, folder));
    if (process.env.SONATRY_TEST_REPORT) await writeFile(process.env.SONATRY_TEST_REPORT, `${JSON.stringify(report, null, 2)}\n`);
  } finally {
    if (stream) await stream.close();
    for (const session of sessions) await session.close();
    await engine.close();
    await rm(folder, { recursive: true, force: true });
  }
});
