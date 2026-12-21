import { AppSettings, MaxLengthOption, ReplyMode, TranscriptEntry } from '../../shared/types';

export const REPLY_SYSTEM_PROMPT =
  'You help me reply in a live conversation or job interview. Using the transcript, my profile/CV background, and my instruction, write the reply I should say next. Rules: Provide a natural, complete, and confident spoken answer suitable for an interview or professional discussion. Not overly robotic or formal, no lists or bullet points, no meta-explanations. Match my chosen tone, reply language, and requested depth. If the other person asked a question (like introducing myself, technical questions, or project experience), answer it directly and convincingly using my background. Output only the spoken reply.';

const TONE_GUIDANCE: Record<ReplyMode, string> = {
  short: 'Tone: Concise and direct, but complete.',
  casual: 'Tone: Casual, warm, relaxed everyday conversational speech.',
  polite: 'Tone: Professional, polite, friendly, and respectful.',
  custom: 'Tone: Follow the user custom instruction closely.',
};

const LENGTH_GUIDANCE: Record<MaxLengthOption, string> = {
  short: 'Length: 2 to 3 sentences (concise).',
  standard: 'Length: 3 to 5 well-formed spoken sentences (natural interview answer depth).',
  detailed: 'Length: Comprehensive interview answer (4 to 6 detailed sentences covering context, actions, and results).',
};

export function buildReplyUserPrompt(
  transcript: TranscriptEntry[],
  settings: Pick<AppSettings, 'replyMode' | 'replyLanguage' | 'maxLength' | 'customInstruction' | 'resumeContext'>
): string {
  const recent = transcript.slice(-40);
  const transcriptBlock = recent
    .map((entry) => {
      const line = entry.translatedText || entry.originalText;
      return `Other person: ${line}`;
    })
    .join('\n');

  const instruction = settings.customInstruction.trim() || 'None provided.';
  const resume = settings.resumeContext?.trim() || 'No specific CV/resume profile uploaded.';

  return [
    `My Background / CV / Experience:`,
    resume,
    '',
    `${TONE_GUIDANCE[settings.replyMode]}`,
    `${LENGTH_GUIDANCE[settings.maxLength]}`,
    `Reply language: ${settings.replyLanguage}`,
    `Additional instruction: ${instruction}`,
    '',
    'Recent conversation:',
    transcriptBlock || '(No speech captured yet)',
    '',
    'Write what I should say next:',
  ].join('\n');
}

const GEMINI_FALLBACK_MODELS = [
  'gemini-flash-lite-latest',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
];

async function callGemini(
  apiKey: string,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  maxOutputTokens = 220
): Promise<string> {
  if (!apiKey) throw new Error('Gemini API key is missing.');

  const primary =
    !model || model === 'gemini-2.5-flash' ? 'gemini-flash-lite-latest' : model;
  const candidates = [primary, ...GEMINI_FALLBACK_MODELS.filter((m) => m !== primary)];

  const payload = JSON.stringify({
    system_instruction: {
      parts: [{ text: systemPrompt }],
    },
    contents: [
      {
        role: 'user',
        parts: [{ text: userPrompt }],
      },
    ],
    generationConfig: {
      maxOutputTokens,
      temperature: 0.6,
    },
  });

  let lastRes: Response | null = null;
  for (const candidateModel of candidates) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      candidateModel
    )}:generateContent`;

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: payload,
    });

    if (res.ok) {
      lastRes = res;
      break;
    }

    lastRes = res;
    if (res.status !== 503 && res.status !== 429 && res.status !== 404) {
      break;
    }
  }

  const res = lastRes!;

  if (!res.ok) {
    const detail = await res.text().catch(() => res.statusText);
    throw new Error(`Gemini error (${res.status}): ${detail}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };

  return (
    data.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? '')
      .join('')
      .trim() ?? ''
  );
}

async function callClaude(
  apiKey: string,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  maxTokens = 220
): Promise<string> {
  if (!apiKey) throw new Error('Anthropic API key is missing.');

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: model || 'claude-3-5-haiku-latest',
      max_tokens: maxTokens,
      system: systemPrompt,
      messages: [{ role: 'user', content: userPrompt }],
      temperature: 0.6,
    }),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => res.statusText);
    throw new Error(`Claude error (${res.status}): ${detail}`);
  }

  const data = (await res.json()) as {
    content?: Array<{ type: string; text?: string }>;
  };

  return (
    data.content
      ?.filter((b) => b.type === 'text')
      .map((b) => b.text ?? '')
      .join('')
      .trim() ?? ''
  );
}

async function runLlm(
  settings: AppSettings,
  systemPrompt: string,
  userPrompt: string,
  maxTokens = 220
): Promise<string> {
  if (settings.llmProvider === 'claude') {
    return callClaude(
      settings.anthropicApiKey,
      settings.claudeModel,
      systemPrompt,
      userPrompt,
      maxTokens
    );
  }
  return callGemini(
    settings.geminiApiKey,
    settings.geminiModel,
    systemPrompt,
    userPrompt,
    maxTokens
  );
}

const LANGUAGE_NAME_TO_CODE: Record<string, string> = {
  english: 'en',
  bengali: 'bn',
  hindi: 'hi',
  spanish: 'es',
  french: 'fr',
  german: 'de',
  arabic: 'ar',
  portuguese: 'pt',
  japanese: 'ja',
  korean: 'ko',
  chinese: 'zh',
};

export function isSameLanguage(
  detectedCode: string | undefined,
  targetLanguage: string
): boolean {
  if (!detectedCode) return false;
  const normalizedTarget = targetLanguage.trim().toLowerCase();
  const targetCode = LANGUAGE_NAME_TO_CODE[normalizedTarget] ?? normalizedTarget;
  return detectedCode.toLowerCase().startsWith(targetCode);
}

export async function translateUtterance(
  text: string,
  detectedLanguage: string | undefined,
  settings: AppSettings
): Promise<string> {
  if (!text.trim()) return '';
  if (isSameLanguage(detectedLanguage, settings.targetLanguage)) {
    return text;
  }
  // If target is English and text is already plain Latin/ASCII, skip redundant LLM translation call
  if (
    !detectedLanguage &&
    settings.targetLanguage.trim().toLowerCase() === 'english' &&
    /^[\x00-\x7F\u2000-\u206F]+$/.test(text)
  ) {
    return text;
  }

  const systemPrompt = `You are a fast, accurate live call translator. Translate the speaker's words naturally into ${settings.targetLanguage}. Output only the translation, nothing else.`;
  return runLlm(settings, systemPrompt, text, 180);
}

export async function generateSuggestedReply(
  transcript: TranscriptEntry[],
  settings: AppSettings
): Promise<string> {
  const userPrompt = buildReplyUserPrompt(transcript, settings);
  const tokenCap = settings.maxLength === 'detailed' ? 450 : settings.maxLength === 'standard' ? 320 : 180;
  return runLlm(settings, REPLY_SYSTEM_PROMPT, userPrompt, tokenCap);
}

export async function generateCallSummary(
  transcript: TranscriptEntry[],
  settings: AppSettings
): Promise<string> {
  if (transcript.length === 0) return 'No conversation captured yet.';
  const lines = transcript
    .map((t) => `- ${t.translatedText || t.originalText}`)
    .join('\n');

  const systemPrompt = `Summarize this live call transcript concisely in ${settings.targetLanguage}. Include: 1) Key topics, 2) Questions asked, 3) Next steps. Keep it brief.`;
  return runLlm(settings, systemPrompt, lines, 380);
}
