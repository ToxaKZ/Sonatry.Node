export { SonatryError } from '@sonatry/native-bridge';
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
export interface DataSession {
  id: string; title: string; state?: string; metadata?: JsonValue; createdAt?: string;
  finishedAt?: string | null; revision?: number;
}
export interface DataTrack {
  id: string; sessionId: string; label?: string; sampleRate: number; channels: number; metadata?: JsonValue;
}
export interface SegmentRevision {
  segmentId: string; sessionId: string; trackId: string; startUs: number; endUs: number;
  text: string; language: string; revision: number; isFinal: boolean; speakerId?: string | null;
}
export interface SourceReference { segmentId: string; revision: number; role?: 'primary' | 'context'; }
export interface Artifact {
  id: string; sessionId: string; scopeId: string; kind: string; version: number;
  sourceHash?: string; sources?: SourceReference[]; provider?: JsonValue;
  createdAt?: string; content: JsonValue; needsReview?: boolean;
  processorId?: string; processorVersion?: string; configurationHash?: string; payloadSchemaVersion?: number;
}
export interface Document { id: string; kind: string; scopeId: string; sessionId?: string | null; revision: number; payload: JsonValue; }
export interface WriteBatch {
  segments?: { segment: SegmentRevision; expectedRevision: number }[];
  artifacts?: { artifact: Artifact; expectedVersion?: number | null }[];
  documents?: { document: Document; expectedRevision: number }[];
}
export interface Page<T> { items: T[]; nextOffset: number | null; }
export interface PageOptions { offset?: number; limit?: number; }
export interface SegmentQuery extends PageOptions { trackId?: string; startUs?: number; endUs?: number; }
export interface ArtifactQuery extends PageOptions { sessionId?: string; scopeId: string; kind?: string; sources?: SourceReference[]; }
export interface DocumentQuery extends PageOptions { sessionId?: string; scopeId: string; kind?: string; }
export interface SearchHit { segment: SegmentRevision; snippet: string; rank: number; }
export interface Change { sequence: number; kind: string; sessionId: string | null; payload: JsonValue; }
export interface StoreInfo { schemaVersion: number; version: string; capabilities: string[]; recovery: JsonValue; }
export interface AudioInfo {
  sessionId: string; trackId: string; sampleRate: number; channels: number;
  frameCount: number; byteLength: number; format: 'pcm_s16le';
}
export interface AudioRange { sampleRate: number; channels: number; startFrame: number; frameCount: number; byteLength: number; pcm: Buffer; }
export class DataStore {
  private constructor();
  static open(path: string, options?: { audioDirectory?: string; libraryPath?: string }): Promise<DataStore>;
  readonly id: number;
  info(): Promise<StoreInfo>;
  invoke<T = unknown>(op: string, fields?: Record<string, unknown>): Promise<T>;
  putSession(session: DataSession, expectedRevision?: number | null): Promise<DataSession>;
  getSession(sessionId: string): Promise<DataSession>;
  listSessions(options?: PageOptions): Promise<Page<DataSession>>;
  deleteSession(sessionId: string): Promise<null>;
  putTrack(track: DataTrack): Promise<DataTrack>;
  listTracks(sessionId: string): Promise<DataTrack[]>;
  commit(batch: WriteBatch): Promise<null>;
  importBatch(batch: WriteBatch): Promise<null>;
  getSegment(sessionId: string, segmentId: string, revision?: number): Promise<SegmentRevision>;
  listSegments(sessionId: string, options?: SegmentQuery): Promise<Page<SegmentRevision>>;
  listArtifacts(options: ArtifactQuery): Promise<Page<Artifact>>;
  latestArtifact(sessionId: string, scopeId: string, kind: string): Promise<Artifact | null>;
  deleteSessionArtifacts(sessionId: string): Promise<null>;
  getDocument(scopeId: string, kind: string, id: string): Promise<Document>;
  listDocuments(options: DocumentQuery): Promise<Page<Document>>;
  deleteSessionDocuments(sessionId: string, scopeId: string, kind?: string): Promise<null>;
  changes(options?: { after?: number; limit?: number }): Promise<Change[]>;
  search(query: string, options?: PageOptions & { sessionId?: string }): Promise<Page<SearchHit>>;
  importAudio(sessionId: string, trackId: string, path: string): Promise<AudioInfo>;
  audioInfo(sessionId: string, trackId: string): Promise<AudioInfo>;
  listAudio(sessionId: string): Promise<AudioInfo[]>;
  appendAudio(sessionId: string, trackId: string, pcm16: Uint8Array, options?: { expectedFrames?: number }): Promise<AudioInfo>;
  readAudio(sessionId: string, trackId: string, startFrame: number, frameCount: number): Promise<AudioRange>;
  close(): Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;
}
