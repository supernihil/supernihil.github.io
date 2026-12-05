/// <reference types="vite/client" />
// Web APIs that TypeScript's DOM library does not describe yet.
declare module "gifenc";

interface EncodedAudioChunkMetadata { decoderConfig?: { codec: string; sampleRate: number; numberOfChannels: number; description?: BufferSource } }
interface AudioEncoderConfig { codec: string; sampleRate: number; numberOfChannels: number; bitrate?: number }
interface EncodedAudioChunk { readonly type: "key" | "delta"; readonly timestamp: number; readonly duration: number | null; readonly byteLength: number; copyTo(dest: BufferSource): void }
declare class AudioEncoder {
  constructor(init: { output: (chunk: EncodedAudioChunk, meta?: EncodedAudioChunkMetadata) => void; error: (e: DOMException) => void });
  static isConfigSupported(c: AudioEncoderConfig): Promise<{ supported: boolean }>;
  configure(c: AudioEncoderConfig): void;
  encode(d: AudioData): void;
  flush(): Promise<void>;
  close(): void;
}
declare class AudioData {
  constructor(init: { format: "f32-planar" | "f32" | "s16"; sampleRate: number; numberOfFrames: number; numberOfChannels: number; timestamp: number; data: BufferSource });
  close(): void;
}

// CORVAX ships no types: the small part FlikFlak uses
declare module "@sloev/corvax" {
  export interface CxChannel { readyState: string; binaryType: string; bufferedAmount?: number; bufferedAmountLowThreshold?: number; onmessage: ((e: { data: any }) => void) | null; onclose: ((e: any) => void) | null; onbufferedamountlow?: (() => void) | null; send(d: string | ArrayBuffer | Uint8Array): void; close(): void }
  export interface CxTopic { publish(o?: { lease?: number; beacon?: boolean }): Promise<{ stored: number }>; unpublish(): Promise<void>; search(): Promise<{ address: string; presence: string; expires: number }[]>; close(): Promise<void> }
  export class Peer {
    static create(o?: Record<string, unknown>): Promise<Peer>;
    address: string;
    seed: string;
    publish(extra?: Record<string, unknown>): Promise<unknown>;
    accept(fn: (x: { from: string; channel: CxChannel; kind: string }) => void, o?: { protocol?: string }): () => void;
    connect(address: string, o?: { timeout?: number; protocol?: string }): Promise<{ channel: CxChannel; kind: string; address: string }>;
    topic(name: string): Promise<CxTopic>;
    close(): Promise<void>;
  }
}
