import test from 'node:test';
import assert from 'node:assert/strict';
import { SonatryError, decode, terminal, pause } from '@sonatry/native-bridge';
import { CoreEngine, CoreSession } from '@sonatry/core';
import { DataStore } from '@sonatry/data';

test('native result preserves errors without logging input', () => {
  assert.deepEqual(decode('{"ok":true,"data":{"revision":2}}'), { revision: 2 });
  assert.throws(() => decode('{"ok":false,"error":{"code":"revision_conflict","message":"Changed"}}'), (error) => error instanceof SonatryError && error.code === 'revision_conflict' && error.message === 'Changed');
  for (const value of ['no-json', '{}', '{"ok":false}', 'null']) {
    assert.throws(() => decode(value), (error) => error.code === 'invalid_native_response');
  }
});

test('cancellation interrupts an idle event reader delay', async () => {
  const controller = new AbortController();
  const waiting = pause(60_000, controller.signal);
  controller.abort();
  await assert.rejects(waiting, { name: 'AbortError' });
  assert.equal(terminal('running'), false);
  assert.equal(terminal('completed'), true);
});

test('session event reader drains an event arriving before the terminal snapshot', async () => {
  const calls = [];
  const engine = {
    async invoke(op, fields) {
      calls.push([op, fields]);
      if (op === 'session.snapshot') return { state: 'completed', lastEventSequence: 1 };
      const after = fields.after;
      const reads = calls.filter(([method]) => method === 'session.events').length;
      return { events: reads === 2 ? [{ sequence: 1, type: 'session.state' }] : [], lastSequence: 1, oldestSequence: 1 };
    },
  };
  const session = new CoreSession(engine, { id: 'session' });
  const events = [];
  for await (const event of session.events({ pollMilliseconds: 1 })) events.push(event);
  assert.equal(events.length, 1);
  assert.equal(events[0].sequence, 1);
  assert.equal(calls.filter(([method]) => method === 'session.events')[2][1].after, 1);
});

test('aborting wait cancels the selected session and detaches its listener', async () => {
  const controller = new AbortController();
  const operations = [];
  const engine = { async invoke(op) { operations.push(op); if (op === 'session.snapshot') { controller.abort(); return { state: 'running' }; } } };
  const session = new CoreSession(engine, { id: 'session' });
  await assert.rejects(session.wait({ signal: controller.signal, pollMilliseconds: 1 }), { name: 'AbortError' });
  assert(operations.includes('session.cancel'));
});

test('disposing a session after its engine joins engine cleanup', async () => {
  let closes = 0;
  const engine = { closed: true, async close() { closes++; } };
  const session = new CoreSession(engine, { id: 'session' });
  await session.close();
  await session.close();
  assert.equal(closes, 1);
  await assert.rejects(session.snapshot(), (error) => error.code === 'disposed');
});

test('data audio ranges are validated before native reads', async () => {
  const operations = [];
  const client = { async call(op) { operations.push(op); return { channels: 2 }; } };
  const store = new DataStore(client, 1);
  await assert.rejects(store.readAudio('session', 'track', -1, 1), RangeError);
  await assert.rejects(store.readAudio('session', 'track', 0, 3_000_000), RangeError);
  assert.deepEqual(operations, ['audio.info']);
  await store.close();
  await assert.rejects(store.readAudio('session', 'track', 0, 1), (error) => error.code === 'disposed');
});

test('session disposal joins a concurrent engine close', async () => {
  let finishSessionClose;
  let engineCloses = 0;
  const engine = {
    closed: false,
    invoke() { return new Promise((resolve, reject) => { finishSessionClose = reject; }); },
    async close() { engineCloses++; },
  };
  const session = new CoreSession(engine, { id: 'session' });
  const closing = session.close();
  engine.closed = true;
  finishSessionClose(new SonatryError('not_found', 'Engine already closed.'));
  await closing;
  assert.equal(engineCloses, 1);
});

test('core and data packages expose independent SDKs', () => {
  assert.equal(typeof CoreEngine.create, 'function');
  assert.equal(typeof DataStore.open, 'function');
});
