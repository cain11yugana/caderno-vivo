import { Mp3Encoder } from '@breezystack/lamejs';

export interface WavMetadata {
  sampleRate: number;
  numChannels: number;
  bitsPerSample: number;
  dataOffset: number;
  dataByteLength: number;
}

export function parseWavHeader(wavBytes: Uint8Array): WavMetadata {
  if (wavBytes.length < 44) {
    throw new Error('WAV buffer too small');
  }
  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  const riff = String.fromCharCode(wavBytes[0], wavBytes[1], wavBytes[2], wavBytes[3]);
  const wave = String.fromCharCode(wavBytes[8], wavBytes[9], wavBytes[10], wavBytes[11]);

  if (riff !== 'RIFF' || wave !== 'WAVE') {
    throw new Error('Invalid RIFF/WAVE header');
  }

  let offset = 12;
  let numChannels = 1;
  let sampleRate = 24000;
  let bitsPerSample = 16;
  let dataOffset = 44;
  let dataByteLength = wavBytes.length - 44;

  while (offset + 8 <= wavBytes.length) {
    const chunkId = String.fromCharCode(
      wavBytes[offset],
      wavBytes[offset + 1],
      wavBytes[offset + 2],
      wavBytes[offset + 3]
    );
    const chunkSize = view.getUint32(offset + 4, true);

    if (chunkId === 'fmt ') {
      numChannels = view.getUint16(offset + 10, true);
      sampleRate = view.getUint32(offset + 12, true);
      bitsPerSample = view.getUint16(offset + 22, true);
    } else if (chunkId === 'data') {
      dataOffset = offset + 8;
      dataByteLength = Math.min(chunkSize, wavBytes.length - dataOffset);
      break;
    }

    offset += 8 + chunkSize + (chunkSize % 2);
  }

  return {
    sampleRate,
    numChannels,
    bitsPerSample,
    dataOffset,
    dataByteLength,
  };
}

/**
 * Encodes a 16-bit PCM WAV buffer (such as Gemini TTS unary output) into an MP3 byte array.
 */
export function encodeWavToMp3(wavBytes: Uint8Array, kbps = 128): Uint8Array {
  const meta = parseWavHeader(wavBytes);
  const pcmByteLength = meta.dataByteLength - (meta.dataByteLength % 2);
  const sampleCount = pcmByteLength / 2;

  const pcmSamples = new Int16Array(sampleCount);
  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset + meta.dataOffset, pcmByteLength);
  for (let i = 0; i < sampleCount; i += 1) {
    pcmSamples[i] = view.getInt16(i * 2, true);
  }

  const encoder = new Mp3Encoder(meta.numChannels, meta.sampleRate, kbps);
  const mp3Chunks: Uint8Array[] = [];
  const blockSize = 1152;

  if (meta.numChannels === 1) {
    for (let i = 0; i < pcmSamples.length; i += blockSize) {
      const chunk = pcmSamples.subarray(i, i + blockSize);
      const mp3Buf = encoder.encodeBuffer(chunk);
      if (mp3Buf.length > 0) {
        mp3Chunks.push(new Uint8Array(mp3Buf));
      }
    }
  } else {
    const left = new Int16Array(Math.floor(sampleCount / 2));
    const right = new Int16Array(Math.floor(sampleCount / 2));
    for (let i = 0, j = 0; i + 1 < sampleCount; i += 2, j += 1) {
      left[j] = pcmSamples[i];
      right[j] = pcmSamples[i + 1];
    }
    for (let i = 0; i < left.length; i += blockSize) {
      const lChunk = left.subarray(i, i + blockSize);
      const rChunk = right.subarray(i, i + blockSize);
      const mp3Buf = encoder.encodeBuffer(lChunk, rChunk);
      if (mp3Buf.length > 0) {
        mp3Chunks.push(new Uint8Array(mp3Buf));
      }
    }
  }

  const flushed = encoder.flush();
  if (flushed.length > 0) {
    mp3Chunks.push(new Uint8Array(flushed));
  }

  const totalBytes = mp3Chunks.reduce((sum, arr) => sum + arr.length, 0);
  const output = new Uint8Array(totalBytes);
  let cursor = 0;
  for (const chunk of mp3Chunks) {
    output.set(chunk, cursor);
    cursor += chunk.length;
  }

  return output;
}

export function estimateWavDurationSeconds(wavBytes: Uint8Array): number {
  const meta = parseWavHeader(wavBytes);
  const bytesPerSample = (meta.bitsPerSample / 8) * meta.numChannels;
  if (bytesPerSample <= 0 || meta.sampleRate <= 0) return 0;
  return Math.max(1, Math.round(meta.dataByteLength / (meta.sampleRate * bytesPerSample)));
}
