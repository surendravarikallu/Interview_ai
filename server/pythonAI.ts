/**
 * Python AI Service Client
 * Communicates with FastAPI service running on port 8000
 */

import { markAiKeyCooldown, isAiKeyInCooldown } from "./redis";

const PYTHON_AI_SERVICE_URL = process.env.PYTHON_AI_SERVICE_URL || 'http://localhost:8060';
const PYTHON_AI_STANDBY_URL = process.env.PYTHON_AI_STANDBY_URL || 'http://127.0.0.1:8061';
const AI_SERVICE_API_KEY = process.env.AI_SERVICE_API_KEY || '';

const _unhealthyPythonUntil = new Map<string, number>();
let _pythonRoundRobinIdx = 0;
let _cachedHealth: { ok: boolean; expiresAt: number } | null = null;
let _inflightHealthProbe: Promise<boolean> | null = null;

export async function isPythonServiceHealthyCached(timeoutMs: number = 1200): Promise<boolean> {
  const now = Date.now();
  if (_cachedHealth && _cachedHealth.expiresAt > now) {
    return _cachedHealth.ok;
  }
  if (_inflightHealthProbe) {
    return _inflightHealthProbe;
  }
  _inflightHealthProbe = (async () => {
    const candidates = getPythonServiceCandidates();
    for (const base of candidates) {
      try {
        const res = await fetch(`${base.replace(/\/$/, '')}/health`, {
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (res.ok) {
          _cachedHealth = { ok: true, expiresAt: Date.now() + 15_000 };
          return true;
        }
      } catch {}
    }
    _cachedHealth = { ok: false, expiresAt: Date.now() + 5_000 };
    return false;
  })().finally(() => {
    _inflightHealthProbe = null;
  });
  return _inflightHealthProbe;
}

function bufferToBlob(data: Buffer, type: string): Blob {
  return new Blob([new Uint8Array(data)], { type });
}

function getPythonServiceCandidates(): string[] {
  const configured = (process.env.PYTHON_AI_SERVICE_URLS || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  const unique = Array.from(new Set([PYTHON_AI_SERVICE_URL, ...configured, PYTHON_AI_STANDBY_URL].filter(Boolean)));
  const now = Date.now();
  const healthy = unique.filter((u) => (_unhealthyPythonUntil.get(u.replace(/\/$/, '')) || 0) <= now);
  const pool = healthy.length > 0 ? healthy : unique;
  if (pool.length <= 1) return pool;
  const start = _pythonRoundRobinIdx % pool.length;
  _pythonRoundRobinIdx = (_pythonRoundRobinIdx + 1) % pool.length;
  return [...pool.slice(start), ...pool.slice(0, start)];
}

function sanitizeGeneratedQuestion(question?: string | null): string | null {
  if (!question) return null;

  let cleaned = question
    .replace(/^(sure|certainly|absolutely|okay|yes|alright)[,!.\s]+/gi, '')
    .replace(/^(well)[,!\s]+/gi, '')
    .replace(/^(here('?s| is|'re)\b[^:]*:)/gi, '')
    .replace(/^(additionally|furthermore|moreover)[,!\s]+/gi, '')
    .replace(/\bthe interviewer is looking for[^.]*\./gi, '')
    .replace(/^(here's|here is|this is)\s+(a|an|the)\s+(technical|hr|behavioral|interview)\s+question[:\s]*/gi, '')
    .replace(/\bgood luck!?\s*$/gi, '')
    .replace(/(?:^|\s)note:\s.*$/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length < 10) return null;

  // Preserve technical tokens like Node.js, e.g., i.e. when splitting sentences
  const sentences = cleaned
    .split(/(?<!\b(?:e\.g|i\.e|vs|etc|Node|Next|Express|React|Vue|Angular|ASP|Dr|Mr|Ms))(?<=[?!]|\.(?!\s*[a-z0-9]))\s+/i)
    .map(s => s.trim())
    .filter(s => s.length > 8);

  if (sentences.length === 0) return cleaned;

  const qIdx = sentences.findIndex(s => s.endsWith('?') && s.length > 15);
  if (qIdx >= 0) {
    // Include up to 1 concise setup sentence before the question if brief
    if (qIdx > 0 && sentences[qIdx - 1].length <= 160 && !sentences[qIdx].includes(sentences[qIdx - 1])) {
      return `${sentences[qIdx - 1]} ${sentences[qIdx]}`.trim();
    }
    return sentences[qIdx].trim();
  }

  return sentences[0]?.trim() || cleaned;
}

async function callPythonService(
  endpoint: string,
  method: 'GET' | 'POST',
  body?: any,
  file?: { data: Buffer; filename: string; contentType: string },
  timeoutMs: number = 60000
): Promise<any> {
  const baseUrls = getPythonServiceCandidates();

  const buildRequestOptions = (): RequestInit => {
    const options: RequestInit = { method, headers: {} };
    if (AI_SERVICE_API_KEY) {
      (options.headers as Record<string, string>)['X-API-Key'] = AI_SERVICE_API_KEY;
    }
    if (file) {
      // @ts-ignore - FormData is available in Node.js 18+
      const formData = new FormData();
      const blob = bufferToBlob(file.data, file.contentType);
      formData.append('file', blob, file.filename);
      if (body && body.transcript) {
        formData.append('transcript', body.transcript);
      }
      options.body = formData;
    } else if (body) {
      (options.headers as Record<string, string>)['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
    return options;
  };

  for (let i = 0; i < baseUrls.length; i++) {
    const baseUrl = baseUrls[i].replace(/\/$/, '');
    const url = `${baseUrl}${endpoint}`;
    const hasStandby = i < baseUrls.length - 1;
    // Try primary normally; fail over immediately to blue-green standby only on transport/502/503 error
    const perAttemptTimeout = i === 0 ? timeoutMs : Math.min(timeoutMs, 15000);

    try {
      const response = await fetch(url, {
        ...buildRequestOptions(),
        signal: AbortSignal.timeout(perAttemptTimeout),
      });

      if (!response.ok) {
        if ((response.status === 502 || response.status === 503 || response.status === 504) && hasStandby) {
          _unhealthyPythonUntil.set(baseUrl, Date.now() + 10_000);
          console.warn(`[PythonAI] Upstream ${baseUrl} returned ${response.status}, trying standby...`);
          continue;
        }
        const errorText = await response.text();
        console.error(`Python AI service error: ${response.status} - ${errorText}`);
        console.error(`Failed endpoint: ${url}`);
        return null;
      }

      _cachedHealth = { ok: true, expiresAt: Date.now() + 15_000 };
      return await response.json();
    } catch (error) {
      const isConnectOrTimeoutErr = error instanceof Error && (
        error.name === 'TimeoutError' ||
        error.name === 'AbortError' ||
        error.message.includes('fetch failed') ||
        (error as any)?.cause?.code === 'ECONNREFUSED' ||
        (error as any)?.cause?.code === 'ECONNRESET'
      );
      if (isConnectOrTimeoutErr && hasStandby) {
        _unhealthyPythonUntil.set(baseUrl, Date.now() + 10_000);
        console.warn(`[PythonAI] Upstream ${baseUrl} unavailable/timed out, failing over to standby...`);
        continue;
      }
      console.error(`Error calling Python AI service: ${error}`);
      console.error(`Failed endpoint: ${url}`);
      if (error instanceof Error) {
        console.error(`Error message: ${error.message}`);
      }
      return null;
    }
  }
  return null;
}

export async function parseResume(resumeText: string, timeoutMs: number = 10000) {
  const result = await callPythonService('/api/resume/parse', 'POST', { resume_text: resumeText }, undefined, timeoutMs);
  return result?.data || null;
}

export async function scoreResume(resumeText: string, timeoutMs: number = 6000) {
  const result = await callPythonService('/api/resume/score', 'POST', { resume_text: resumeText }, undefined, timeoutMs);
  return result?.data || null;
}

export async function analyzeResumeWithAI(resumeText: string, jdText?: string, timeoutMs: number = 28000) {
  try {
    const result = await callPythonService('/api/llm/analyze-resume', 'POST', {
      resume_text: resumeText,
      jd_text: jdText || undefined
    }, undefined, timeoutMs);
    return result?.data || null;
  } catch (error) {
    console.error('Error calling analyzeResumeWithAI:', error);
    return null;
  }
}

export async function analyzeResumeJDMatch(resumeText: string, jdText: string) {
  try {
    const result = await callPythonService('/api/llm/analyze-resume-jd-match', 'POST', {
      resume_text: resumeText,
      jd_text: jdText
    });
    return result?.data || null;
  } catch (error) {
    console.error('Error calling analyzeResumeJDMatch:', error);
    return null;
  }
}

export async function extractJDSkills(jdText: string) {
  const result = await callPythonService('/api/jd/extract', 'POST', { jd_text: jdText });
  return result?.data || null;
}

export async function evaluateAnswer(answer: string, question?: string) {
  const result = await callPythonService('/api/answer/evaluate', 'POST', { answer, question });
  return result?.data || null;
}

export async function evaluateCommunication(answer: string, question?: string) {
  const result = await callPythonService('/api/answer/evaluate-communication', 'POST', { answer, question });
  return result?.data || null;
}


export async function analyzePersonality(responses: string[]) {
  const result = await callPythonService('/api/personality/analyze', 'POST', { responses });
  return result?.data || null;
}

export async function analyzeEmotion(imageData: Buffer) {
  const result = await callPythonService('/api/emotion/analyze', 'POST', undefined, {
    data: imageData,
    filename: 'frame.jpg',
    contentType: 'image/jpeg'
  });
  return result?.data || null;
}

export async function analyzeVoice(audioData: Buffer, transcript?: string) {
  const result = await callPythonService('/api/voice/analyze', 'POST', { transcript }, {
    data: audioData,
    filename: 'audio.wav',
    contentType: 'audio/wav'
  });
  return result?.data || null;
}

export async function predictPlacement(features: {
  resumeScore: number;
  jdScore: number;
  technicalScore: number;
  hrScore: number;
  gdScore: number;
  emotionScore: number;
  voiceScore: number;
  personalityIntrovertExtrovert?: number;
  personalityThinkerFeeler?: number;
  personalityLogicalCreative?: number;
}) {
  const result = await callPythonService('/api/placement/predict', 'POST', {
    resume_score: features.resumeScore,
    jd_score: features.jdScore,
    technical_score: features.technicalScore,
    hr_score: features.hrScore,
    gd_score: features.gdScore,
    emotion_score: features.emotionScore,
    voice_score: features.voiceScore,
    personality_introvert_extrovert: features.personalityIntrovertExtrovert || 0,
    personality_thinker_feeler: features.personalityThinkerFeeler || 0,
    personality_logical_creative: features.personalityLogicalCreative || 0,
  });
  return result?.data || null;
}

export async function analyzeSkillGap(resumeText: string, jdText: string) {
  const result = await callPythonService('/api/skill-gap/analyze', 'POST', {
    resume_text: resumeText,
    jd_text: jdText
  });
  return result?.data || null;
}

export async function generateQuestion(
  questionType: string,
  company?: string,
  context?: string,
  difficulty?: 'easy' | 'medium' | 'hard',
  roundType?: string,
  includeTrending?: boolean
) {
  const result = await callPythonService('/api/llm/generate-question', 'POST', {
    question_type: questionType,
    company: company,
    context: context,
    difficulty: difficulty || 'medium',
    round_type: roundType,
    include_trending: includeTrending ?? true
  });
  return sanitizeGeneratedQuestion(result?.question);
}

export async function generateGDTopic() {
  const result = await callPythonService('/api/llm/generate-gd-topic', 'POST', {});
  return result?.topic || null;
}

export async function generateFollowUpQuestion(
  previousQuestion: string,
  answer: string,
  interviewType: string,
  conversationHistory?: Array<{ role: string; content: string }>
) {
  const result = await callPythonService('/api/llm/generate-followup', 'POST', {
    previous_question: previousQuestion,
    answer: answer,
    interview_type: interviewType,
    conversation_history: conversationHistory || []
  });
  return sanitizeGeneratedQuestion(result?.question);
}

/**
 * Server-side Text-to-Speech using NVIDIA NIM / edge-tts.
 * Returns raw audio bytes (WAV or MP3).
 */
export async function textToSpeech(text: string): Promise<Buffer | null> {
  const baseUrls = getPythonServiceCandidates();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (AI_SERVICE_API_KEY) {
    headers['X-API-Key'] = AI_SERVICE_API_KEY;
  }

  for (let i = 0; i < baseUrls.length; i++) {
    const url = `${baseUrls[i].replace(/\/$/, '')}/api/tts`;
    const hasStandby = i < baseUrls.length - 1;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ text }),
        signal: AbortSignal.timeout(10000),
      });

      if (!response.ok) {
        if ((response.status === 502 || response.status === 503 || response.status === 504) && hasStandby) {
          continue;
        }
        console.error(`[TTS] Python TTS error: ${response.status}`);
        return null;
      }

      const ct = (response.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('application/json')) {
        return null;
      }

      const arrayBuffer = await response.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      console.log(`[TTS] Generated audio: ${buffer.length} bytes for text: "${text.substring(0, 40)}..."`);
      return buffer;
    } catch (error) {
      if (hasStandby) {
        console.warn(`[TTS] Upstream ${url} failed, trying standby...`);
        continue;
      }
      console.error(`[TTS] Error calling TTS service:`, error);
      return null;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// High-Concurrency Groq Whisper STT Key Pool & Burst Absorber Queue
// Supports 20+ simultaneous interviews at the exact same second
// ---------------------------------------------------------------------------

interface GroqKeySlot {
  key: string;
  activeCalls: number;
  cooldownUntil: number;
  totalSuccess: number;
  total429: number;
}

class GroqKeyPoolManager {
  private slots: GroqKeySlot[] = [];
  private readonly maxConcurrentPerKey = 2; // Strict cap to prevent 429 concurrency blocks
  private rrIndex = 0;
  private queue: Array<{
    resolve: (slot: GroqKeySlot | null) => void;
    timer: NodeJS.Timeout;
  }> = [];

  constructor() {
    this.refreshKeys();
  }

  public refreshKeys() {
    const keysStr = process.env.GROQ_API_KEYS || process.env.GROQ_API_KEY || '';
    const keys = keysStr.split(',').map(k => k.trim()).filter(Boolean);
    this.slots = keys.map(k => ({
      key: k,
      activeCalls: 0,
      cooldownUntil: 0,
      totalSuccess: 0,
      total429: 0,
    }));
    console.log(`[GroqKeyPool] Initialized with ${this.slots.length} keys (Total concurrent lanes: ${this.slots.length * this.maxConcurrentPerKey})`);
  }

  private getAvailableSlot(excludeKeys?: Set<string>): GroqKeySlot | null {
    if (this.slots.length === 0) return null;
    const now = Date.now();
    let bestSlot: GroqKeySlot | null = null;
    let minCalls = Infinity;

    for (let offset = 0; offset < this.slots.length; offset++) {
      const idx = (this.rrIndex + offset) % this.slots.length;
      const slot = this.slots[idx];
      if (excludeKeys && excludeKeys.has(slot.key)) continue;
      if (slot.cooldownUntil <= now && slot.activeCalls < this.maxConcurrentPerKey) {
        if (slot.activeCalls < minCalls) {
          minCalls = slot.activeCalls;
          bestSlot = slot;
        }
      }
    }
    if (bestSlot) {
      this.rrIndex = (this.slots.indexOf(bestSlot) + 1) % this.slots.length;
    }
    return bestSlot;
  }

  public async acquireSlot(timeoutMs = 3500, excludeKeys?: Set<string>): Promise<GroqKeySlot | null> {
    if (this.slots.length === 0) {
      this.refreshKeys();
    }
    if (this.slots.length === 0) return null;

    // Prefer slots not in shared cluster Redis cooldown first
    const mergedExclude = new Set<string>(excludeKeys || []);
    for (const s of this.slots) {
      if (!mergedExclude.has(s.key) && s.cooldownUntil <= Date.now()) {
        if (await isAiKeyInCooldown("groq_stt", s.key)) {
          s.cooldownUntil = Date.now() + 10000;
          mergedExclude.add(s.key);
        }
      }
    }

    const immediate = this.getAvailableSlot(mergedExclude);
    if (immediate) {
      immediate.activeCalls++;
      return immediate;
    }

    // Wait in FIFO queue for next lane to open up
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        const idx = this.queue.findIndex(item => item.timer === timer);
        if (idx !== -1) {
          this.queue.splice(idx, 1);
        }
        resolve(null);
      }, timeoutMs);

      this.queue.push({
        resolve: (slot: GroqKeySlot | null) => {
          if (slot) slot.activeCalls++;
          resolve(slot);
        },
        timer,
      });
    });
  }

  public releaseSlot(slot: GroqKeySlot, outcome: boolean | 'ok' | 'rate_limit' | 'transient_error' | 'auth_error' = 'ok') {
    slot.activeCalls = Math.max(0, slot.activeCalls - 1);
    const kind = outcome === true ? 'rate_limit' : (outcome === false ? 'ok' : outcome);
    if (kind === 'rate_limit') {
      slot.total429++;
      slot.cooldownUntil = Date.now() + 15000;
      void markAiKeyCooldown("groq_stt", slot.key, 15);
      console.warn(`[GroqKeyPool] Key ${slot.key.slice(0, 10)}... rate limited. Shared cooldown 15s`);
    } else if (kind === 'auth_error') {
      slot.cooldownUntil = Date.now() + 300000;
      void markAiKeyCooldown("groq_stt", slot.key, 300);
      console.warn(`[GroqKeyPool] Key ${slot.key.slice(0, 10)}... auth rejected. Shared cooldown 5m`);
    } else if (kind === 'transient_error') {
      slot.cooldownUntil = Date.now() + 5000;
    } else {
      slot.totalSuccess++;
    }

    // Drain next queued request if lane is available
    if (this.queue.length > 0) {
      const nextSlot = this.getAvailableSlot();
      if (nextSlot) {
        const next = this.queue.shift();
        if (next) {
          clearTimeout(next.timer);
          next.resolve(nextSlot);
        }
      }
    }
  }
}

const groqPool = new GroqKeyPoolManager();

const WHISPER_SILENCE_ARTIFACTS = new Set([
  'thank you',
  'thank you.',
  'thanks',
  'thanks.',
  'thanks for watching',
  'thanks for watching.',
  'thank you for watching',
  'thank you for watching.',
  'you',
  'you.',
  'so',
  'so.',
  'bye',
  'bye.',
  'bye-bye',
  'bye bye',
  '...',
]);

function isWhisperSilenceHallucination(data: any, rawText: string): boolean {
  const normalized = rawText.trim().toLowerCase().replace(/[!?]+$/g, '');
  if (!normalized || normalized.length <= 1) return true;

  const segments = Array.isArray(data?.segments) ? data.segments : [];
  if (segments.length > 0) {
    const allHighNoSpeech = segments.every((s: any) => typeof s?.no_speech_prob === 'number' && s.no_speech_prob > 0.78);
    const allLowLogProb = segments.every((s: any) => typeof s?.avg_logprob === 'number' && s.avg_logprob < -1.25);
    if (allHighNoSpeech && (normalized.length < 40 || allLowLogProb)) {
      return true;
    }
    if (WHISPER_SILENCE_ARTIFACTS.has(normalized)) {
      return segments.some((s: any) => typeof s?.no_speech_prob === 'number' && s.no_speech_prob > 0.25);
    }
    return false;
  }

  return WHISPER_SILENCE_ARTIFACTS.has(normalized);
}

/**
 * Server-side Speech-to-Text using Groq Cloud Whisper with Burst Queue & Multi-Key Failover.
 */
async function transcribeWithGroqDirect(audioData: Buffer, contentType: string): Promise<{ ok: boolean; text: string }> {
  if (!audioData || audioData.length < 256) {
    return { ok: true, text: '' };
  }

  const model = process.env.GROQ_STT_MODEL || 'whisper-large-v3-turbo';
  const triedKeys = new Set<string>();

  for (let attempt = 0; attempt < 3; attempt++) {
    const slot = await groqPool.acquireSlot(2500, triedKeys);
    if (!slot) {
      console.warn(`[STT Direct Groq] No healthy untried keys available (Attempt ${attempt + 1}/3)`);
      break;
    }
    triedKeys.add(slot.key);

    let releaseOutcome: 'ok' | 'rate_limit' | 'transient_error' | 'auth_error' = 'transient_error';
    try {
      let filename = 'recording.webm';
      if (contentType.includes('wav')) filename = 'recording.wav';
      else if (contentType.includes('mp3') || contentType.includes('mpeg')) filename = 'recording.mp3';
      else if (contentType.includes('ogg')) filename = 'recording.ogg';
      else if (contentType.includes('mp4') || contentType.includes('m4a')) filename = 'recording.mp4';

      const blob = bufferToBlob(audioData, contentType || 'audio/webm');
      const formData = new FormData();
      formData.append('file', blob, filename);
      formData.append('model', model);
      formData.append('language', 'en');
      formData.append('response_format', 'verbose_json');

      const response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${slot.key}`
        },
        body: formData,
        signal: AbortSignal.timeout(6000)
      });

      if (response.ok) {
        const data = await response.json() as any;
        const text = (data.text || '').trim();
        releaseOutcome = 'ok';
        groqPool.releaseSlot(slot, 'ok');
        if (!text || isWhisperSilenceHallucination(data, text)) {
          if (text) {
            console.log(`[STT Direct Groq] Filtered silence hallucination: "${text}"`);
          }
          return { ok: true, text: '' };
        }
        return { ok: true, text };
      } else if (response.status === 429) {
        releaseOutcome = 'rate_limit';
        groqPool.releaseSlot(slot, 'rate_limit');
        console.warn(`[STT Direct Groq] Key ${slot.key.slice(0, 8)} hit 429 rate limit. Failing over...`);
      } else if (response.status === 401 || response.status === 403) {
        releaseOutcome = 'auth_error';
        groqPool.releaseSlot(slot, 'auth_error');
        console.warn(`[STT Direct Groq] Key ${slot.key.slice(0, 8)} auth error (${response.status}).`);
      } else if (response.status === 400) {
        const errText = await response.text();
        releaseOutcome = 'ok';
        groqPool.releaseSlot(slot, 'ok');
        console.warn(`[STT Direct Groq] Key ${slot.key.slice(0, 8)} status 400 (skipping retries): ${errText.slice(0, 120)}`);
        return { ok: false, text: '' };
      } else {
        const errText = await response.text();
        groqPool.releaseSlot(slot, 'transient_error');
        console.warn(`[STT Direct Groq] Key ${slot.key.slice(0, 8)} status ${response.status}: ${errText.slice(0, 100)}`);
      }
    } catch (err: any) {
      groqPool.releaseSlot(slot, releaseOutcome);
      console.warn(`[STT Direct Groq] Key ${slot.key.slice(0, 8)} request error: ${err?.message || err}`);
    }
  }

  return { ok: false, text: '' };
}

export async function transcribeAudio(
  audioData: Buffer,
  contentType: string = 'audio/webm',
  clientTranscript?: string
): Promise<string> {
  if (!audioData || audioData.length < 256) {
    return (clientTranscript || '').trim();
  }

  // 1. Primary: Direct Groq Cloud Whisper STT
  const directResult = await transcribeWithGroqDirect(audioData, contentType);
  if (directResult.ok) {
    if (directResult.text.trim().length > 0) {
      return directResult.text.trim();
    }
    // Groq confirmed silence; only return clientTranscript if user spoke clearly via Web Speech
    return (clientTranscript || '').trim();
  }

  // 2. Circuit Breaker: Client Web Speech fallback
  if (clientTranscript && clientTranscript.trim().length > 0) {
    console.log(`[STT] Using client Web Speech transcript fallback (${clientTranscript.length} chars)`);
    return clientTranscript.trim();
  }

  // 3. Secondary Fallback: Python AI Local Faster-Whisper across primary/standby candidates
  console.log(`[STT] Groq Direct unavailable, trying Python AI local fallback for ${audioData.length} bytes...`);
  const baseUrls = getPythonServiceCandidates();
  for (let i = 0; i < baseUrls.length; i++) {
    const url = `${baseUrls[i].replace(/\/$/, '')}/api/transcribe`;
    const hasStandby = i < baseUrls.length - 1;
    try {
      const formData = new FormData();
      const blob = bufferToBlob(audioData, contentType);
      formData.append('file', blob, 'recording.webm');
      formData.append('skip_groq', 'true');

      const headers: Record<string, string> = {};
      if (AI_SERVICE_API_KEY) {
        headers['X-API-Key'] = AI_SERVICE_API_KEY;
      }

      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: formData,
        signal: AbortSignal.timeout(25000),
      });

      if (!response.ok) {
        if ((response.status === 502 || response.status === 503 || response.status === 504) && hasStandby) {
          continue;
        }
        break;
      }

      const data = await response.json() as { success: boolean; text: string };
      const pyText = (data.text || '').trim();
      if (pyText && !isWhisperSilenceHallucination(data, pyText)) {
        return pyText;
      }
      break;
    } catch (error) {
      if (hasStandby) continue;
      console.error(`[STT] Error calling Python STT service:`, error);
    }
  }

  return clientTranscript || '';
}

export async function generateInterviewFeedback(data: {
  studentName: string;
  interviewTypes: string[];
  difficulty: string;
  overallScore: number;
  technicalScore: number;
  communicationScore: number;
  emotionScore: number | null;
  voiceScore: number | null;
  questionsAndAnswers?: Array<{ question: string; answer: string; score?: string }>;
}): Promise<{ feedback: string; improvements: string[] }> {
  try {
    const result = await callPythonService('/api/llm/generate-feedback', 'POST', {
      student_name: data.studentName,
      interview_types: data.interviewTypes,
      difficulty: data.difficulty,
      overall_score: data.overallScore,
      technical_score: data.technicalScore,
      communication_score: data.communicationScore,
      emotion_score: data.emotionScore,
      voice_score: data.voiceScore,
      questions_and_answers: data.questionsAndAnswers || [],
    });
    return {
      feedback: result?.feedback || 'Your interview performance has been evaluated.',
      improvements: result?.improvements || ['Continue practicing to improve your skills.'],
    };
  } catch (error) {
    console.error('[AI Feedback] Error generating feedback:', error);
    return {
      feedback: 'Your interview performance has been evaluated by our AI assessment engine.',
      improvements: ['Continue practicing with mock interviews to improve your skills.'],
    };
  }
}

export interface AgentTopicTurnState {
  currentTopic: string;
  topicTurnCount: number;
  consecutiveStruggles: number;
  topicsCovered: string[];
  recentTurnScores: Array<{ topic: string; score: number; decision: string }>;
}

export interface InterviewJobContext {
  careerApplicationId?: string;
  company?: string;
  targetRole?: string;
  jdSummary?: string;
  matchedKeywords?: string[];
  missingKeywords?: string[];
}

export interface InterviewSessionConfig {
  mode?: 'dynamic_two_way' | 'curriculum';
  targetTurns?: number;
}

export function getInterviewJobFocusSkills(skillGraph: any): string[] {
  const jc = skillGraph && typeof skillGraph === 'object' ? (skillGraph._jobContext as InterviewJobContext | undefined) : undefined;
  if (!jc || typeof jc !== 'object') return [];
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const s of [...(jc.missingKeywords || []), ...(jc.matchedKeywords || [])]) {
    const clean = String(s || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    ordered.push(clean);
    if (ordered.length >= 12) break;
  }
  return ordered;
}

export function isDynamicTwoWayInterview(skillGraph: any): boolean {
  const cfg = skillGraph && typeof skillGraph === 'object' ? (skillGraph._sessionConfig as InterviewSessionConfig | undefined) : undefined;
  return cfg?.mode === 'dynamic_two_way';
}

export function resolveInterviewTargetTurns(
  interview: { simulationMode?: string | null; type?: string | null; types?: any; skillGraph?: any } | null | undefined,
  existingQuestionsCount: number
): number {
  const sg = interview?.skillGraph;
  const cfg = sg && typeof sg === 'object' ? (sg._sessionConfig as InterviewSessionConfig | undefined) : undefined;
  if (typeof cfg?.targetTurns === 'number' && cfg.targetTurns > 0) {
    return cfg.targetTurns;
  }
  const isTest =
    interview?.simulationMode === 'test' ||
    String(interview?.type || '').toLowerCase() === 'test' ||
    (Array.isArray(interview?.types) && interview.types.some((t: any) => String(t).toLowerCase() === 'test'));
  if (existingQuestionsCount > 1) return existingQuestionsCount;
  if (cfg?.mode === 'dynamic_two_way') return isTest ? 8 : 15;
  return existingQuestionsCount > 0 ? existingQuestionsCount : (isTest ? 8 : 15);
}

export function formatInterviewJobContext(skillGraph: any): string {
  const jc = skillGraph && typeof skillGraph === 'object' ? (skillGraph._jobContext as InterviewJobContext | undefined) : undefined;
  if (!jc || typeof jc !== 'object') return "";
  const lines: string[] = [];
  if (jc.targetRole || jc.company) {
    lines.push(`TARGET ROLE: ${jc.targetRole || 'Software Engineer'}${jc.company ? ` at ${jc.company}` : ''}`);
  }
  if (Array.isArray(jc.matchedKeywords) && jc.matchedKeywords.length > 0) {
    lines.push(`JD MATCHED SKILLS (probe depth): ${jc.matchedKeywords.slice(0, 14).join(', ')}`);
  }
  if (Array.isArray(jc.missingKeywords) && jc.missingKeywords.length > 0) {
    lines.push(`JD SKILL GAPS (test fundamentals honestly): ${jc.missingKeywords.slice(0, 10).join(', ')}`);
  }
  if (typeof jc.jdSummary === 'string' && jc.jdSummary.trim()) {
    lines.push(`APPLIED JOB DESCRIPTION:\n${jc.jdSummary.trim().slice(0, 2200)}`);
  }
  return lines.join('\n');
}

export function extractTopicStateFromSkillGraph(skillGraph: any, defaultTopic = "Core Technical Concepts"): AgentTopicTurnState {
  const meta = skillGraph && typeof skillGraph === 'object' ? skillGraph._meta : null;
  return {
    currentTopic: typeof meta?.currentTopic === 'string' && meta.currentTopic.trim() ? meta.currentTopic : defaultTopic,
    topicTurnCount: typeof meta?.topicTurnCount === 'number' && meta.topicTurnCount >= 1 ? meta.topicTurnCount : 1,
    consecutiveStruggles: typeof meta?.consecutiveStruggles === 'number' && meta.consecutiveStruggles >= 0 ? meta.consecutiveStruggles : 0,
    topicsCovered: Array.isArray(meta?.topicsCovered) ? meta.topicsCovered.map(String) : [],
    recentTurnScores: Array.isArray(meta?.recentTurnScores) ? meta.recentTurnScores.slice(-8) : [],
  };
}

export function advanceTopicState(
  prevState: AgentTopicTurnState,
  turnResponse: Pick<AgentInterviewTurnResponse, 'decision' | 'score' | 'next_topic'>,
  candidateAnswer: string
): AgentTopicTurnState {
  const prevTopic = prevState.currentTopic || "Core Technical Concepts";
  const nextTopic = (turnResponse.next_topic || prevTopic).trim();
  const switchedTopic =
    turnResponse.decision === "ADVANCE" ||
    nextTopic.toLowerCase() !== prevTopic.trim().toLowerCase();

  const updatedCovered = [...prevState.topicsCovered];
  if (switchedTopic && prevTopic && !updatedCovered.some(t => t.toLowerCase() === prevTopic.toLowerCase())) {
    updatedCovered.push(prevTopic);
  }

  const trimmed = (candidateAnswer || "").trim().toLowerCase();
  const isStruggleAnswer =
    turnResponse.score < 50 ||
    /\b(don'?t know|dont know|do not know|unable to answer|can'?t answer|cannot answer|skip|move on|next question|no idea)\b/.test(trimmed);

  const recentTurnScores = [
    ...prevState.recentTurnScores,
    { topic: prevTopic, score: turnResponse.score, decision: turnResponse.decision },
  ].slice(-8);

  return {
    currentTopic: nextTopic || prevTopic,
    topicTurnCount: switchedTopic ? 1 : prevState.topicTurnCount + 1,
    consecutiveStruggles: switchedTopic ? 0 : (isStruggleAnswer ? prevState.consecutiveStruggles + 1 : 0),
    topicsCovered: updatedCovered.slice(-20),
    recentTurnScores,
  };
}

function inferConciseTopicLabel(questionText: string, round: string): string {
  const lower = questionText.toLowerCase();
  const rLower = round.toLowerCase();
  if (rLower === 'hr' || rLower === 'behavioral') {
    if (/\b(conflict|disagree|difficult|team)\b/.test(lower)) return 'Conflict & Collaboration';
    if (/\b(lead|initiative|mentor|ownership)\b/.test(lower)) return 'Leadership & Ownership';
    if (/\b(fail|mistake|challenge|weakness|learn)\b/.test(lower)) return 'Resilience & Growth';
    return 'Behavioral & Teamwork';
  }
  if (rLower === 'communication') return 'Communication & Articulation';
  if (/\b(sql|database|dbms|index|acid|normali[sz]|join|transaction|postgres|mysql|mongo)\b/.test(lower)) return 'Databases & SQL';
  if (/\b(oop|class|object|inheritance|polymorphism|encapsulation|abstraction|solid)\b/.test(lower)) return 'Object-Oriented Design';
  if (/\b(process|thread|deadlock|mutex|semaphore|os|operating system|memory|paging)\b/.test(lower)) return 'Operating Systems & Concurrency';
  if (/\b(http|https|tcp|udp|dns|tls|network|socket|cors|rest|graphql|api)\b/.test(lower)) return 'Networking & APIs';
  if (/\b(react|dom|state|hook|frontend|browser|css|javascript|typescript)\b/.test(lower)) return 'Frontend & Web Architecture';
  if (/\b(node|express|async|event loop|backend|microservice|cache|redis|queue)\b/.test(lower)) return 'Backend & Distributed Systems';
  if (/\b(array|tree|graph|sort|search|dynamic programming|hash|complexity|big o|algorithm|data structure)\b/.test(lower)) return 'Data Structures & Algorithms';
  if (/\b(system design|scalab|load balanc|sharding|throughput|latency)\b/.test(lower)) return 'System Design & Scalability';
  if (/\b(auth|jwt|oauth|security|xss|csrf|sql injection|encrypt)\b/.test(lower)) return 'Application Security';
  if (/\b(project|experience|architecture|built|deploy)\b/.test(lower)) return 'Project Architecture';
  const words = questionText.replace(/[?.,!]+/g, '').trim().split(/\s+/).slice(0, 5).join(' ');
  return words ? `Topic: ${words}` : `${round} Concepts`;
}

export function buildRemainingPlannedTopics(
  unansweredRows: Array<{ question?: string | null; round?: string | null }>,
  skipFirst = true
): Array<{ topic: string; round: string; question: string }> {
  const rows = skipFirst ? unansweredRows.slice(1) : unansweredRows;
  const seenLabels = new Set<string>();
  return rows.slice(0, 5).map((q, idx) => {
    const round = String(q.round || 'technical');
    const text = String(q.question || '').trim();
    const baseLabel = inferConciseTopicLabel(text, round);
    const label = seenLabels.has(baseLabel) ? `${baseLabel} (${idx + 1})` : baseLabel;
    seenLabels.add(baseLabel);
    return { topic: label, round, question: text };
  }).filter(item => item.question.length > 0);
}

export interface AgentInterviewTurnPayload {
  interview_id: string;
  candidate_answer: string;
  current_topic?: string;
  interview_type?: string;
  time_elapsed_seconds?: number;
  total_duration_seconds?: number;
  skill_graph?: any;
  conversation_history?: Array<{ interviewer: string; candidate: string }>;
  resume_context?: string;
  job_context?: string;
  job_focus_skills?: string[];
  max_turns?: number;
  topic_turn_count?: number;
  consecutive_struggles?: number;
  topics_covered?: string[];
  recent_turn_scores?: Array<{ topic: string; score: number; decision: string }>;
  remaining_planned_topics?: Array<{ topic: string; round: string; question: string }>;
  interview_types?: string[];
}

export interface AgentInterviewTurnResponse {
  decision: 'PROBE' | 'HINT' | 'ADVANCE' | 'WRAPUP' | 'CONCLUSION';
  reasoning: string;
  score: number;
  evidence_quote: string;
  next_topic: string;
  spoken_question: string;
  is_complete: boolean;
  /** Set when the LLM failed and `score` is only a routing hint, never a grade. */
  evaluation_pending?: boolean;
}

export async function agentInterviewTurn(payload: AgentInterviewTurnPayload): Promise<AgentInterviewTurnResponse | null> {
  try {
    const result = await callPythonService('/api/agent/interview-turn', 'POST', payload, undefined, 18000);
    return result?.data || null;
  } catch (error) {
    console.error('[Agentic Turn] Error calling Python AI agent turn:', error);
    return null;
  }
}

export interface CodeReviewPayload {
  problem_statement: string;
  code: string;
  language?: string;
}

export interface CodeReviewResponse {
  is_correct: boolean;
  syntax_valid: boolean;
  /** null when no AI review took place */
  score: number | null;
  review_unavailable?: boolean;
  summary: string;
  strengths: string[];
  improvements: string[];
  edge_cases: string[];
  hint: string;
  time_complexity?: string;
  space_complexity?: string;
}

const CODE_REVIEW_UNAVAILABLE: CodeReviewResponse = {
  is_correct: false,
  syntax_valid: true,
  score: null,
  review_unavailable: true,
  summary: "AI review is temporarily unavailable, so this code was not scored. Please try again in a moment.",
  strengths: [],
  improvements: [],
  edge_cases: [],
  hint: "",
};

export async function reviewCode(payload: CodeReviewPayload): Promise<CodeReviewResponse> {
  try {
    const result = await callPythonService('/api/code/review', 'POST', payload);
    return result?.data || CODE_REVIEW_UNAVAILABLE;
  } catch (error) {
    console.error('[Code Review] Error calling Python AI code review:', error);
    return CODE_REVIEW_UNAVAILABLE;
  }
}
