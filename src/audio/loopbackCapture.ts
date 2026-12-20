import { AudioSourceMode } from '../../shared/types';
import {
  computeRms,
  downsampleTo16k,
  encodeWavFromInt16,
  float32ToInt16,
} from './wavEncoder';

export interface LoopbackCaptureCallbacks {
  audioSource?: AudioSourceMode;
  micDeviceId?: string;
  onPcmFrame?: (pcm16: Int16Array) => void;
  onSpeechSegment?: (wavBlob: Blob) => void;
  onLevel?: (rms: number) => void;
  onError?: (err: Error) => void;
}

const TARGET_SAMPLE_RATE = 16000;
const VAD_RMS_THRESHOLD = 0.003;
const SILENCE_FLUSH_MS = 650;
const MAX_SEGMENT_MS = 6000;
const MIN_SEGMENT_SAMPLES = TARGET_SAMPLE_RATE * 0.45; // 450ms minimum speech

function mixToMono(buffer: AudioBuffer): Float32Array {
  const channels = buffer.numberOfChannels;
  const length = buffer.length;
  if (channels <= 1) {
    return buffer.getChannelData(0);
  }
  const mixed = new Float32Array(length);
  for (let ch = 0; ch < channels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      mixed[i] += data[i];
    }
  }
  const inv = 1 / channels;
  for (let i = 0; i < length; i++) {
    mixed[i] *= inv;
  }
  return mixed;
}

export class LoopbackAudioCapture {
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;

  private vadChunks: Int16Array[] = [];
  private vadSampleCount = 0;
  private isSpeaking = false;
  private silenceMs = 0;
  private running = false;

  async start(callbacks: LoopbackCaptureCallbacks): Promise<void> {
    if (this.running) return;

    try {
      let captureStream: MediaStream;

      if (callbacks.audioSource === 'mic') {
        captureStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId:
              callbacks.micDeviceId && callbacks.micDeviceId !== 'default'
                ? { exact: callbacks.micDeviceId }
                : undefined,
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
          video: false,
        });
      } else {
        const displayStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true,
        });

        // Discard video track immediately; we only need WASAPI loopback audio
        for (const videoTrack of displayStream.getVideoTracks()) {
          videoTrack.stop();
          displayStream.removeTrack(videoTrack);
        }
        captureStream = displayStream;
      }

      const audioTracks = captureStream.getAudioTracks();
      if (audioTracks.length === 0) {
        throw new Error(
          'No audio track available. If using Bluetooth Hands-Free, switch output to Stereo or select Microphone/Stereo Mix in Settings.'
        );
      }

      this.stream = captureStream;
      this.audioCtx = new AudioContext();
      this.source = this.audioCtx.createMediaStreamSource(captureStream);
      this.processor = this.audioCtx.createScriptProcessor(4096, 2, 1);

      const inputRate = this.audioCtx.sampleRate;
      const frameDurationMs = (4096 / inputRate) * 1000;

      this.processor.onaudioprocess = (event) => {
        if (!this.running) return;

        const input = mixToMono(event.inputBuffer);
        const rms = computeRms(input);
        callbacks.onLevel?.(rms);

        const downsampled = downsampleTo16k(input, inputRate, TARGET_SAMPLE_RATE);
        const pcm16 = float32ToInt16(downsampled);

        // Stream raw PCM frames for WebSocket STT (Deepgram)
        callbacks.onPcmFrame?.(pcm16);

        // Energy-based VAD buffering for chunked REST STT (Groq Whisper)
        if (callbacks.onSpeechSegment) {
          this.processVadFrame(pcm16, rms, frameDurationMs, callbacks.onSpeechSegment);
        }
      };

      this.source.connect(this.processor);
      const silentGain = this.audioCtx.createGain();
      silentGain.gain.value = 0;
      this.processor.connect(silentGain);
      silentGain.connect(this.audioCtx.destination);

      this.running = true;
    } catch (err) {
      await this.stop();
      const error = err instanceof Error ? err : new Error('Failed to start audio capture');
      callbacks.onError?.(error);
      throw error;
    }
  }

  private processVadFrame(
    pcm16: Int16Array,
    rms: number,
    frameDurationMs: number,
    onSegment: (blob: Blob) => void
  ): void {
    if (rms >= VAD_RMS_THRESHOLD) {
      this.isSpeaking = true;
      this.silenceMs = 0;
      this.vadChunks.push(pcm16);
      this.vadSampleCount += pcm16.length;
    } else if (this.isSpeaking) {
      this.silenceMs += frameDurationMs;
      this.vadChunks.push(pcm16);
      this.vadSampleCount += pcm16.length;

      if (this.silenceMs >= SILENCE_FLUSH_MS) {
        this.flushVadSegment(onSegment);
      }
    }

    const bufferedMs = (this.vadSampleCount / TARGET_SAMPLE_RATE) * 1000;
    if (this.isSpeaking && bufferedMs >= MAX_SEGMENT_MS) {
      this.flushVadSegment(onSegment);
    }
  }

  private flushVadSegment(onSegment: (blob: Blob) => void): void {
    if (this.vadSampleCount >= MIN_SEGMENT_SAMPLES && this.vadChunks.length > 0) {
      const wavBuffer = encodeWavFromInt16(this.vadChunks, TARGET_SAMPLE_RATE);
      onSegment(new Blob([wavBuffer], { type: 'audio/wav' }));
    }
    this.vadChunks = [];
    this.vadSampleCount = 0;
    this.isSpeaking = false;
    this.silenceMs = 0;
  }

  async stop(): Promise<void> {
    this.running = false;
    this.vadChunks = [];
    this.vadSampleCount = 0;
    this.isSpeaking = false;
    this.silenceMs = 0;

    if (this.processor) {
      this.processor.disconnect();
      this.processor.onaudioprocess = null;
      this.processor = null;
    }
    if (this.source) {
      this.source.disconnect();
      this.source = null;
    }
    if (this.audioCtx) {
      await this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
  }
}
