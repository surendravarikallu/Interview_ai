/**
 * Cluster-safe accumulator for real-time interview metrics:
 * Facial Emotion & Composure, Communication Quality, and Voice Dynamics.
 * Mirrors every score in both L1 RAM and Redis lists (2h TTL) so PM2 cluster workers share state.
 */

import {
  appendMetricListScore,
  readMetricListScores,
  clearMetricListScores,
} from "./redis";

export interface SessionMetrics {
  emotionScores: number[];
  confidenceScores: number[];
  communicationScores: number[];
  voiceScores: number[];
}

const metricsStore = new Map<string, SessionMetrics>();
const MAX_LOCAL_SESSIONS = 1000;

export function getOrCreateSessionMetrics(interviewId: string): SessionMetrics {
  let m = metricsStore.get(interviewId);
  if (!m) {
    if (metricsStore.size >= MAX_LOCAL_SESSIONS) {
      const oldestKey = metricsStore.keys().next().value;
      if (oldestKey) metricsStore.delete(oldestKey);
    }
    m = {
      emotionScores: [],
      confidenceScores: [],
      communicationScores: [],
      voiceScores: [],
    };
    metricsStore.set(interviewId, m);
  }
  return m;
}

export function recordEmotionScore(interviewId: string, score: number, confidence?: number) {
  if (typeof score !== 'number' || isNaN(score)) return;
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const m = getOrCreateSessionMetrics(interviewId);
  m.emotionScores.push(clamped);
  void appendMetricListScore(interviewId, "emotion", clamped);
  if (typeof confidence === 'number' && !isNaN(confidence)) {
    const clampedConf = Math.max(0, Math.min(100, Math.round(confidence)));
    m.confidenceScores.push(clampedConf);
    void appendMetricListScore(interviewId, "confidence", clampedConf);
  }
}

export function recordCommunicationScore(interviewId: string, score: number) {
  if (typeof score !== 'number' || isNaN(score)) return;
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const m = getOrCreateSessionMetrics(interviewId);
  m.communicationScores.push(clamped);
  void appendMetricListScore(interviewId, "communication", clamped);
}

export function recordVoiceScore(interviewId: string, score: number) {
  if (typeof score !== 'number' || isNaN(score)) return;
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const m = getOrCreateSessionMetrics(interviewId);
  m.voiceScores.push(clamped);
  void appendMetricListScore(interviewId, "voice", clamped);
}

export function getSessionMetrics(interviewId: string): SessionMetrics | undefined {
  return metricsStore.get(interviewId);
}

export async function getSessionMetricsAsync(interviewId: string): Promise<SessionMetrics | undefined> {
  const fromRedis = await readMetricListScores(interviewId);
  const local = metricsStore.get(interviewId);
  if (fromRedis) {
    const merged: SessionMetrics = {
      emotionScores: fromRedis.emotionScores.length >= (local?.emotionScores.length ?? 0)
        ? fromRedis.emotionScores
        : (local?.emotionScores || []),
      confidenceScores: fromRedis.confidenceScores.length >= (local?.confidenceScores.length ?? 0)
        ? fromRedis.confidenceScores
        : (local?.confidenceScores || []),
      communicationScores: fromRedis.communicationScores.length >= (local?.communicationScores.length ?? 0)
        ? fromRedis.communicationScores
        : (local?.communicationScores || []),
      voiceScores: fromRedis.voiceScores.length >= (local?.voiceScores.length ?? 0)
        ? fromRedis.voiceScores
        : (local?.voiceScores || []),
    };
    const totalCount =
      merged.emotionScores.length +
      merged.confidenceScores.length +
      merged.communicationScores.length +
      merged.voiceScores.length;
    if (totalCount > 0) return merged;
  }
  return local;
}

export function clearSessionMetrics(interviewId: string) {
  metricsStore.delete(interviewId);
  void clearMetricListScores(interviewId);
}
