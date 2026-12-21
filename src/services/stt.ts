export interface SttResult {
  text: string;
  isFinal: boolean;
  speechFinal: boolean;
  detectedLanguage?: string;
}

export interface DeepgramClientOptions {
  apiKey: string;
  sourceLanguage: string; // 'auto' or ISO-639-1
  onTranscript: (result: SttResult) => void;
  onStatusChange?: (status: 'connecting' | 'connected' | 'closed' | 'error') => void;
  onError?: (err: Error) => void;
}

export class DeepgramStreamClient {
  private ws: WebSocket | null = null;
  private keepAliveTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private shouldReconnect = false;
  private readonly options: DeepgramClientOptions;

  constructor(options: DeepgramClientOptions) {
    this.options = options;
  }

  connect(): void {
    this.shouldReconnect = true;
    this.openSocket();
  }

  private openSocket(): void {
    const { apiKey, sourceLanguage } = this.options;
    if (!apiKey) {
      this.options.onError?.(new Error('Deepgram API key is missing.'));
      this.options.onStatusChange?.('error');
      return;
    }

    const params = new URLSearchParams({
      model: 'nova-3',
      encoding: 'linear16',
      sample_rate: '16000',
      channels: '1',
      interim_results: 'true',
      endpointing: '600',
      smart_format: 'true',
    });

    if (sourceLanguage === 'auto') {
      params.set('detect_language', 'true');
    } else {
      params.set('language', sourceLanguage);
    }

    const url = `wss://api.deepgram.com/v1/listen?${params.toString()}`;
    this.options.onStatusChange?.('connecting');

    // Browser/Renderer WebSocket authenticates via Sec-WebSocket-Protocol ['token', key]
    this.ws = new WebSocket(url, ['token', apiKey]);
    this.ws.binaryType = 'arraybuffer';

    this.ws.onopen = () => {
      this.options.onStatusChange?.('connected');
      this.clearKeepAlive();
      this.keepAliveTimer = window.setInterval(() => {
        if (this.ws?.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: 'KeepAlive' }));
        }
      }, 8000);
    };

    this.ws.onmessage = (event) => {
      try {
        const data = JSON.parse(String(event.data));
        if (data.type !== 'Results') return;

        const alt = data.channel?.alternatives?.[0];
        const transcript: string = alt?.transcript ?? '';
        if (!transcript.trim()) return;

        const detectedLanguage: string | undefined =
          data.channel?.detected_language ?? alt?.languages?.[0];

        this.options.onTranscript({
          text: transcript.trim(),
          isFinal: Boolean(data.is_final),
          speechFinal: Boolean(data.speech_final),
          detectedLanguage,
        });
      } catch {
        // Ignore non-JSON control messages
      }
    };

    this.ws.onerror = () => {
      this.options.onStatusChange?.('error');
      this.options.onError?.(
        new Error('Deepgram connection hiccup. Reconnecting automatically...')
      );
    };

    this.ws.onclose = () => {
      this.clearKeepAlive();
      this.options.onStatusChange?.('closed');
      if (this.shouldReconnect) {
        this.reconnectTimer = window.setTimeout(() => {
          if (this.shouldReconnect) this.openSocket();
        }, 1500);
      }
    };
  }

  sendAudio(pcm16: Int16Array): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(pcm16.buffer);
    }
  }

  close(): void {
    this.shouldReconnect = false;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.clearKeepAlive();
    if (this.ws) {
      if (this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'CloseStream' }));
      }
      this.ws.close();
      this.ws = null;
    }
  }

  private clearKeepAlive(): void {
    if (this.keepAliveTimer !== null) {
      window.clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
    }
  }
}

export async function transcribeGroqWhisper(
  wavBlob: Blob,
  apiKey: string,
  sourceLanguage: string
): Promise<{ text: string; detectedLanguage?: string }> {
  if (!apiKey) {
    throw new Error('Groq API key is missing.');
  }

  const form = new FormData();
  form.append('file', wavBlob, 'audio.wav');
  form.append('model', 'whisper-large-v3-turbo');
  form.append('response_format', 'verbose_json');
  if (sourceLanguage !== 'auto' && sourceLanguage.trim()) {
    form.append('language', sourceLanguage.trim());
  }

  const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
    body: form,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`Groq Whisper error (${res.status}): ${errText}`);
  }

  const json = (await res.json()) as { text?: string; language?: string };
  return {
    text: (json.text ?? '').trim(),
    detectedLanguage: json.language,
  };
}
