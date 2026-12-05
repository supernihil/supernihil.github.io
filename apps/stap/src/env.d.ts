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
