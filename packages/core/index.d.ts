export { SonatryError } from '@sonatry/native-bridge';
export type SessionState = 'created' | 'starting' | 'running' | 'stopping' | 'completed' | 'canceled' | 'failed' | 'interrupted';
export interface PluginInstance { type: string; enabled?: boolean; settings?: Record<string, unknown>; }
export interface EngineConfiguration {
  plugins: Record<string, PluginInstance>; maxConcurrentInference?: number;
  baseDirectory?: string; moduleLibraries?: string[];
}
export interface PipelineNode { id: string; moduleId: string; }
export interface PipelineConnection { fromNode: string; fromPort: string; toNode: string; toPort: string; }
export interface PipelineOutput { nodeId: string; port: string; name: string; }
export interface PipelineDefinition { nodes: PipelineNode[]; connections: PipelineConnection[]; outputs?: PipelineOutput[]; }
export interface SessionProfile {
  id: string; recognizerId: string; segmenterId: string; language: string;
  chunkSeconds?: number; audioQueueCapacity?: number; pipeline?: PipelineDefinition | null;
}
export interface TrackInput { id: string; sourceId: string; location: string; offsetUs?: number; pipeline?: PipelineDefinition | null; }
export interface SessionRequest { title: string; profile: SessionProfile; tracks: TrackInput[]; }
export interface SessionFailure { code: string; message: string; }
export interface SessionSnapshot {
  id: string; title: string; state: SessionState; profile: SessionProfile; tracks: TrackInput[];
  createdAt: string; finishedAt?: string | null; lastEventSequence: number; segmentCount: number; failure?: SessionFailure | null;
}
export interface TranscriptSegment {
  segmentId: string; sessionId: string; trackId: string; startUs: number; endUs: number;
  text: string; language: string; speakerId?: string | null; revision: number; isFinal: boolean;
}
export interface TranscriptDocument { schemaVersion: number; session: SessionSnapshot; segments: TranscriptSegment[]; }
export interface SessionEvent<T = unknown> { sequence: number; type: string; sessionId: string; timestamp: string; payload: T; }
export interface EventPage { events: SessionEvent[]; lastSequence: number; oldestSequence: number; }
export interface AudioFrame { startSample: number; sampleRate: number; channels: number; samples: Float32Array; }
export interface AudioOutput extends AudioFrame { name: string; nodeId: string; trackId: string; sampleCount: number; }
export interface PollOptions { signal?: AbortSignal; pollMilliseconds?: number; }
export interface ModuleDefinition {
  id: string; kind: string; description: string;
  consumes: { name: string; schema: string }[]; produces: { name: string; schema: string }[];
  parameters: unknown; externalInput: boolean;
}
export interface ConfiguredModuleDefinition extends ModuleDefinition { typeId: string; }
export class CoreEngine {
  private constructor();
  static create(config: EngineConfiguration, options?: { libraryPath?: string }): Promise<CoreEngine>;
  readonly id: number;
  readonly closed: boolean;
  modules(): Promise<ConfiguredModuleDefinition[]>;
  types(): Promise<ModuleDefinition[]>;
  createSession(request: SessionRequest): Promise<CoreSession>;
  startSession(request: SessionRequest): Promise<CoreSession>;
  invoke<T = unknown>(op: string, fields?: Record<string, unknown>): Promise<T>;
  writeAudio(sessionId: string, trackId: string, frame: AudioFrame): Promise<unknown>;
  readAudio(sessionId: string, options?: { capacity?: number }): Promise<AudioOutput | null>;
  close(): Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;
}
export class CoreSession {
  private constructor();
  readonly id: string;
  start(): Promise<SessionSnapshot>;
  stop(): Promise<SessionSnapshot>;
  cancel(): Promise<SessionSnapshot>;
  snapshot(): Promise<SessionSnapshot>;
  transcript(): Promise<TranscriptDocument>;
  readEvents(options?: { after?: number; limit?: number }): Promise<EventPage>;
  completeInput(trackId: string): Promise<unknown>;
  writeAudio(trackId: string, frame: AudioFrame): Promise<unknown>;
  readAudio(options?: { capacity?: number }): Promise<AudioOutput | null>;
  wait(options?: PollOptions): Promise<TranscriptDocument>;
  events(options?: PollOptions & { after?: number; limit?: number }): AsyncIterable<SessionEvent>;
  invoke<T = unknown>(op: string, fields?: Record<string, unknown>): Promise<T>;
  close(): Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;
}
