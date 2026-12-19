import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NativeClient, SonatryError, assertOpen, libraryPath, pause, terminal, throwIfAborted } from '@sonatry/native-bridge';

const directory = dirname(fileURLToPath(import.meta.url));

export { SonatryError };

export class CoreEngine {
  #client;
  #id;
  #closed = false;
  #closing;

  static async create(config, options = {}) {
    const client = new NativeClient('core', libraryPath('core', directory, options.libraryPath));
    const result = await client.call('engine.create', { config });
    if (!Number.isSafeInteger(result?.engineId) || result.engineId <= 0) {
      throw new SonatryError('invalid_native_response', 'Sonatry returned an invalid engine ID.');
    }
    return new CoreEngine(client, result.engineId);
  }

  constructor(client, id) { this.#client = client; this.#id = id; }

  get id() { return this.#id; }
  get closed() { return this.#closed; }

  async modules() { return this.invoke('engine.modules'); }
  async types() { return this.invoke('engine.types'); }

  async createSession(request) {
    const snapshot = await this.invoke('session.create', { request });
    return new CoreSession(this, snapshot);
  }

  async startSession(request) {
    const session = await this.createSession(request);
    try { await session.start(); return session; }
    catch (error) { await session.close().catch(() => {}); throw error; }
  }

  async invoke(op, fields = {}) {
    assertOpen(this.#closed, 'Engine');
    return this.#client.call(op, { ...fields, engineId: this.#id });
  }

  async writeAudio(sessionId, trackId, frame) {
    assertOpen(this.#closed, 'Engine');
    return this.#client.writeAudio(this.#id, sessionId, trackId, frame);
  }

  async readAudio(sessionId, options = {}) {
    assertOpen(this.#closed, 'Engine');
    return this.#client.readCoreAudio(this.#id, sessionId, options.capacity);
  }

  close() {
    if (!this.#closing) {
      this.#closed = true;
      this.#closing = this.#client.call('engine.close', { engineId: this.#id }).then(() => {});
    }
    return this.#closing;
  }

  [Symbol.asyncDispose]() { return this.close(); }
}

export class CoreSession {
  #engine;
  #id;
  #closed = false;
  #closing;

  constructor(engine, snapshot) {
    if (typeof snapshot?.id !== 'string') throw new SonatryError('invalid_native_response', 'Sonatry returned an invalid session ID.');
    this.#engine = engine;
    this.#id = snapshot.id;
  }

  get id() { return this.#id; }

  async invoke(op, fields = {}) {
    assertOpen(this.#closed, 'Session');
    return this.#engine.invoke(op, { ...fields, sessionId: this.#id });
  }

  start() { return this.invoke('session.start'); }
  stop() { return this.invoke('session.stop'); }
  cancel() { return this.invoke('session.cancel'); }
  snapshot() { return this.invoke('session.snapshot'); }
  transcript() { return this.invoke('session.transcript'); }
  readEvents(options = {}) { return this.invoke('session.events', options); }
  completeInput(trackId) { return this.invoke('session.complete_input', { trackId }); }

  async writeAudio(trackId, frame) {
    assertOpen(this.#closed, 'Session');
    return this.#engine.writeAudio(this.#id, trackId, frame);
  }

  async readAudio(options = {}) {
    assertOpen(this.#closed, 'Session');
    return this.#engine.readAudio(this.#id, options);
  }

  async wait(options = {}) {
    const { signal, pollMilliseconds = 25 } = options;
    validatePoll(pollMilliseconds);
    const abort = () => { this.cancel().catch(() => {}); };
    signal?.addEventListener('abort', abort, { once: true });
    try {
      if (signal?.aborted) { await this.cancel(); throwIfAborted(signal); }
      while (true) {
        throwIfAborted(signal);
        const snapshot = await this.snapshot();
        if (terminal(snapshot.state)) return this.transcript();
        await pause(pollMilliseconds, signal);
      }
    } catch (error) {
      if (signal?.aborted) await this.cancel().catch(() => {});
      throw error;
    } finally { signal?.removeEventListener('abort', abort); }
  }

  async *events(options = {}) {
    const { signal, limit = 128, pollMilliseconds = 25 } = options;
    validatePoll(pollMilliseconds);
    let after = options.after ?? 0;
    while (true) {
      throwIfAborted(signal);
      const batch = await this.readEvents({ after, limit });
      for (const event of batch.events) {
        after = event.sequence;
        yield event;
      }
      if (batch.events.length === 0) {
        const snapshot = await this.snapshot();
        if (terminal(snapshot.state) && after >= snapshot.lastEventSequence) return;
        await pause(pollMilliseconds, signal);
      }
    }
  }

  close() {
    if (!this.#closing) {
      this.#closed = true;
      this.#closing = this.#engine.closed ? this.#engine.close() : this.#engine.invoke('session.close', { sessionId: this.#id })
        .catch((error) => { if (this.#engine.closed) return this.#engine.close(); throw error; })
        .then(() => {});
    }
    return this.#closing;
  }

  [Symbol.asyncDispose]() { return this.close(); }
}

function validatePoll(value) {
  if (!Number.isInteger(value) || value < 1 || value > 60_000) throw new RangeError('Polling interval must be 1–60000 milliseconds.');
}
