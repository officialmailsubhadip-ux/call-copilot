import { describe, expect, it } from 'vitest';
import {
  computeRms,
  downsampleTo16k,
  encodeWavFromInt16,
  float32ToInt16,
} from '../audio/wavEncoder';
import {
  buildReplyUserPrompt,
  isSameLanguage,
  REPLY_SYSTEM_PROMPT,
} from '../services/llm';

describe('wavEncoder', () => {
  it('downsamples 48kHz to 16kHz at 1/3 length', () => {
    const input = new Float32Array(4800).fill(0.5);
    const out = downsampleTo16k(input, 48000, 16000);
    expect(out.length).toBe(1600);
    expect(out[0]).toBeCloseTo(0.5, 4);
  });

  it('converts Float32 to Int16 within bounds', () => {
    const pcm = float32ToInt16(new Float32Array([-1.5, -1, 0, 1, 1.5]));
    expect(Array.from(pcm)).toEqual([-32768, -32768, 0, 32767, 32767]);
  });

  it('computes RMS energy accurately', () => {
    expect(computeRms(new Float32Array([0, 0, 0]))).toBe(0);
    expect(computeRms(new Float32Array([0.5, -0.5, 0.5, -0.5]))).toBeCloseTo(0.5, 5);
  });

  it('encodes valid RIFF/WAVE header and data size', () => {
    const chunk = new Int16Array([100, -100, 200, -200]);
    const buf = encodeWavFromInt16([chunk], 16000);
    expect(buf.byteLength).toBe(44 + 8);
    const view = new DataView(buf);
    const riff = String.fromCharCode(
      view.getUint8(0),
      view.getUint8(1),
      view.getUint8(2),
      view.getUint8(3)
    );
    expect(riff).toBe('RIFF');
    expect(view.getUint32(40, true)).toBe(8);
  });
});

describe('llm prompt & language helpers', () => {
  it('includes required system prompt rules', () => {
    expect(REPLY_SYSTEM_PROMPT).toContain('Output only the spoken reply.');
    expect(REPLY_SYSTEM_PROMPT).toContain('natural, complete, and confident spoken answer');
  });

  it('builds prompt with custom instruction, resume context, and recent transcript', () => {
    const prompt = buildReplyUserPrompt(
      [
        {
          id: '1',
          originalText: 'আপনি কবে শুরু করতে পারবেন?',
          translatedText: 'When can you start?',
          detectedLanguage: 'bn',
          timestamp: 1000,
        },
      ],
      {
        replyMode: 'polite',
        replyLanguage: 'English',
        maxLength: 'standard',
        customInstruction: 'I am a WordPress developer, mention I can start next week',
        resumeContext: '5 years of full stack development, worked on WooCommerce and high-traffic portals',
      }
    );

    expect(prompt).toContain('When can you start?');
    expect(prompt).toContain('WordPress developer');
    expect(prompt).toContain('WooCommerce and high-traffic portals');
    expect(prompt).toContain('Reply language: English');
  });

  it('detects matching source and target languages', () => {
    expect(isSameLanguage('en-US', 'English')).toBe(true);
    expect(isSameLanguage('bn', 'English')).toBe(false);
    expect(isSameLanguage('hi', 'Hindi')).toBe(true);
  });
});
