import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NativeClient, SonatryError, assertOpen, libraryPath } from '@sonatry/native-bridge';

const directory = dirname(fileURLToPath(import.meta.url));

export { SonatryError };

export class DataStore {
  #client;
  #id;
  #closed = false;
  #closing;

  static async open(path, options = {}) {
    const client = new NativeClient('data', libraryPath('data', directory, options.libraryPath));
    const result = await client.call('store.open', { path, audioDirectory: options.audioDirectory });
    if (!Number.isSafeInteger(result?.storeId) || result.storeId <= 0) {
      throw new SonatryError('invalid_native_response', 'Sonatry returned an invalid store ID.');
    }
    return new DataStore(client, result.storeId);
  }

  constructor(client, id) { this.#client = client; this.#id = id; }
  get id() { return this.#id; }

  invoke(op, fields = {}) {
    assertOpen(this.#closed, 'Data store');
    return this.#client.call(op, { ...fields, storeId: this.#id });
  }

  info() { return this.invoke('store.info'); }
  putSession(session, expectedRevision) { return this.invoke('session.put', { session, expectedRevision }); }
  getSession(sessionId) { return this.invoke('session.get', { sessionId }); }
  listSessions(options = {}) { return this.invoke('session.list', options); }
  deleteSession(sessionId) { return this.invoke('session.delete', { sessionId }); }
  putTrack(track) { return this.invoke('track.put', { track }); }
  listTracks(sessionId) { return this.invoke('track.list', { sessionId }); }
  commit(batch) { return this.invoke('batch.commit', batch); }
  importBatch(batch) { return this.invoke('import.commit', batch); }
  getSegment(sessionId, segmentId, revision) { return this.invoke('segment.get', { sessionId, segmentId, revision }); }
  listSegments(sessionId, options = {}) { return this.invoke('segment.list', { ...options, sessionId }); }
  listArtifacts(options) { return this.invoke('artifact.list', options); }
  latestArtifact(sessionId, scopeId, kind) { return this.invoke('artifact.latest', { sessionId, scopeId, kind }); }
  deleteSessionArtifacts(sessionId) { return this.invoke('artifact.delete-session', { sessionId }); }
  getDocument(scopeId, kind, id) { return this.invoke('document.get', { scopeId, kind, id }); }
  listDocuments(options) { return this.invoke('document.list', options); }
  deleteSessionDocuments(sessionId, scopeId, kind) { return this.invoke('document.delete-session', { sessionId, scopeId, kind }); }
  changes(options = {}) { return this.invoke('changes.list', options); }
  search(query, options = {}) { return this.invoke('search.query', { ...options, query }); }
  importAudio(sessionId, trackId, path) { return this.invoke('audio.import', { sessionId, trackId, path }); }
  audioInfo(sessionId, trackId) { return this.invoke('audio.info', { sessionId, trackId }); }
  listAudio(sessionId) { return this.invoke('audio.list', { sessionId }); }

  async appendAudio(sessionId, trackId, pcm16, options = {}) {
    assertOpen(this.#closed, 'Data store');
    return this.#client.appendAudio({ storeId: this.#id, sessionId, trackId, expectedFrames: options.expectedFrames }, pcm16);
  }

  async readAudio(sessionId, trackId, startFrame, frameCount) {
    assertOpen(this.#closed, 'Data store');
    if (!Number.isSafeInteger(startFrame) || startFrame < 0 || !Number.isSafeInteger(frameCount) || frameCount < 0) {
      throw new RangeError('Audio positions must be non-negative safe integers.');
    }
    const info = await this.audioInfo(sessionId, trackId);
    const capacity = frameCount * info.channels * 2;
    if (!Number.isSafeInteger(capacity) || capacity > 8_388_608) throw new RangeError('Audio read exceeds 8 MiB.');
    return this.#client.readAudio({ storeId: this.#id, sessionId, trackId, startFrame, frameCount }, capacity);
  }

  close() {
    if (!this.#closing) {
      this.#closed = true;
      this.#closing = this.#client.call('store.close', { storeId: this.#id }).then(() => {});
    }
    return this.#closing;
  }

  [Symbol.asyncDispose]() { return this.close(); }
}
