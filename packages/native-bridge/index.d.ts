export class SonatryError extends Error {
  readonly code: string;
  constructor(code: string, message: string, options?: ErrorOptions);
}
export function decode<T = unknown>(response: string): T;
export function libraryPath(kind: 'core' | 'data', packageDirectory: string, configured?: string): string;
export class NativeClient {
  constructor(kind: 'core' | 'data', path: string);
  call<T = unknown>(op: string, fields?: Record<string, unknown>): Promise<T>;
  writeAudio<T = unknown>(engineId: number, sessionId: string, trackId: string, frame: { startSample: number; sampleRate: number; channels: number; samples: Float32Array }): Promise<T>;
  appendAudio<T = unknown>(request: Record<string, unknown>, pcm: Uint8Array): Promise<T>;
  readCoreAudio<T = Record<string, unknown>>(engineId: number, sessionId: string, capacity?: number): Promise<(T & { samples: Float32Array; sampleCount: number }) | null>;
  readAudio<T = Record<string, unknown>>(request: Record<string, unknown>, capacity: number): Promise<T & { pcm: Buffer; byteLength: number }>;
}
export function assertOpen(closed: boolean, name: string): void;
export function throwIfAborted(signal?: AbortSignal): void;
export function pause(milliseconds: number, signal?: AbortSignal): Promise<void>;
export function terminal(state: string): boolean;
