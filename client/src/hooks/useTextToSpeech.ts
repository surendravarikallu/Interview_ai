import { useState, useRef, useCallback, useEffect } from "react";
import { maxSpeechMs, splitForSpeech } from "@/lib/speech-text";

interface UseTextToSpeechReturn {
  isSpeaking: boolean;
  /** Resolves when the text has been spoken, stopped, or replaced by newer speech. */
  speak: (text: string) => Promise<void>;
  stop: () => void;
  /** Must be called from a click or touch handler, so the browser allows sound later. */
  primeAudio: () => void;
}

/** Slightly longer than the server's own limit, so its "use the browser voice" answer still arrives. */
const TTS_REQUEST_TIMEOUT_MS = 12000;
const MAX_CACHED_CLIPS = 4;
const SILENT_WAV = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=";

/**
 * Speaks interview questions with the server voice (POST /api/tts), or the browser voice when that fails.
 * Every request gets an AbortSignal; stopping or replacing speech aborts it, and nothing belonging to an
 * aborted request may make a sound afterwards.
 */
export function useTextToSpeech(): UseTextToSpeechReturn {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const currentRef = useRef<AbortController | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioElementRef = useRef<HTMLAudioElement | null>(null);
  const clipCacheRef = useRef<Map<string, Blob>>(new Map());

  const primeAudio = useCallback(() => {
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!audioContextRef.current || audioContextRef.current.state === "closed") {
        audioContextRef.current = new AudioContextClass();
      }
      void audioContextRef.current.resume().catch(() => {});
    } catch (error) {
      console.warn("[TTS] Web Audio is unavailable:", error);
    }
    if (!audioElementRef.current) {
      const audio = new Audio(SILENT_WAV);
      audioElementRef.current = audio;
      audio.play().catch(() => {});
    }
    if ("speechSynthesis" in window) {
      window.speechSynthesis.getVoices(); // starts loading the voice list, which is empty on first use
      const silent = new SpeechSynthesisUtterance(" ");
      silent.volume = 0;
      window.speechSynthesis.speak(silent);
    }
  }, []);

  const fetchClip = useCallback(async (text: string, signal: AbortSignal): Promise<Blob | null> => {
    const cache = clipCacheRef.current;
    const cached = cache.get(text);
    if (cached) return cached;

    const request = new AbortController();
    const abort = () => request.abort();
    signal.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(abort, TTS_REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ text }),
        signal: request.signal,
      });
      if (!response.ok || !(response.headers.get("content-type") || "").startsWith("audio/")) return null;
      const clip = await response.blob();
      cache.set(text, clip);
      if (cache.size > MAX_CACHED_CLIPS) cache.delete(cache.keys().next().value!);
      return clip;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    }
  }, []);

  /** Returns true when the clip played (or was stopped), false when another method should be tried. */
  const playWithWebAudio = useCallback(async (clip: Blob, signal: AbortSignal): Promise<boolean> => {
    const context = audioContextRef.current;
    if (!context || context.state === "closed") return false;
    try {
      if (context.state !== "running") {
        await Promise.race([context.resume(), new Promise((resolve) => setTimeout(resolve, 1200))]);
      }
      // Cast: TypeScript keeps the earlier narrowing although resume() changes the state
      if ((context.state as AudioContextState) !== "running") return false;
      const buffer = await context.decodeAudioData(await clip.arrayBuffer());
      if (signal.aborted) return true;

      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      setIsSpeaking(true);
      await waitForEnd(signal, buffer.duration * 1000 + 3000, (done) => {
        source.onended = done;
        source.start();
        return () => {
          source.onended = null;
          try { source.stop(); } catch { /* already ended */ }
          source.disconnect();
        };
      });
      return true;
    } catch (error) {
      console.warn("[TTS] Web Audio playback failed:", error);
      return signal.aborted;
    }
  }, []);

  const playWithElement = useCallback(async (clip: Blob, text: string, signal: AbortSignal): Promise<boolean> => {
    const audio = (audioElementRef.current ??= new Audio());
    const url = URL.createObjectURL(clip);
    let played = true;
    try {
      await waitForEnd(signal, maxSpeechMs(text), (done) => {
        const fail = () => {
          played = false;
          done();
        };
        audio.onended = done;
        audio.onerror = fail;
        audio.src = url;
        audio.play().then(() => { if (!signal.aborted) setIsSpeaking(true); }, fail);
        return () => {
          audio.onended = null;
          audio.onerror = null;
          audio.pause();
        };
      });
    } finally {
      URL.revokeObjectURL(url);
    }
    return played || signal.aborted;
  }, []);

  const playWithBrowserVoice = useCallback(async (text: string, signal: AbortSignal): Promise<void> => {
    if (!("speechSynthesis" in window)) return;
    const synth = window.speechSynthesis;
    const english = synth.getVoices().filter((voice) => voice.lang.startsWith("en"));
    const voice = english.find((v) => /Natural|Online|Google|Neural/.test(v.name)) || english[0];

    synth.cancel();
    for (const part of splitForSpeech(text)) {
      if (signal.aborted) return;
      let failed = false;
      await waitForEnd(signal, maxSpeechMs(part), (done) => {
        const utterance = new SpeechSynthesisUtterance(part);
        utterance.lang = voice?.lang || "en-US";
        if (voice) utterance.voice = voice;
        utterance.onstart = () => { if (!signal.aborted) setIsSpeaking(true); };
        utterance.onend = done;
        utterance.onerror = () => {
          failed = true;
          done();
        };
        synth.speak(utterance);
        return (finished) => {
          utterance.onstart = utterance.onend = utterance.onerror = null;
          if (!finished) synth.cancel();
        };
      });
      if (failed) return;
    }
  }, []);

  const stop = useCallback(() => {
    currentRef.current?.abort();
    currentRef.current = null;
    setIsSpeaking(false);
  }, []);

  const speak = useCallback(async (text: string): Promise<void> => {
    stop();
    if (!text.trim()) return;
    const controller = new AbortController();
    const { signal } = controller;
    currentRef.current = controller;
    try {
      const clip = await fetchClip(text, signal);
      if (signal.aborted) return;
      if (clip) {
        if (await playWithWebAudio(clip, signal)) return;
        if (await playWithElement(clip, text, signal)) return;
      }
      await playWithBrowserVoice(text, signal);
    } catch (error) {
      console.warn("[TTS] Could not speak the question:", error);
    } finally {
      if (currentRef.current === controller) {
        currentRef.current = null;
        setIsSpeaking(false);
      }
    }
  }, [fetchClip, playWithBrowserVoice, playWithElement, playWithWebAudio, stop]);

  useEffect(() => {
    return () => {
      stop();
      const context = audioContextRef.current;
      audioContextRef.current = null;
      if (context && context.state !== "closed") context.close().catch(() => {});
    };
  }, [stop]);

  return { isSpeaking, speak, stop, primeAudio };
}

/**
 * Runs `start` and waits until it calls `done`, the signal aborts, or `limitMs` passes.
 * The clean-up returned by `start` always runs, and is told whether playback finished by itself.
 */
function waitForEnd(
  signal: AbortSignal,
  limitMs: number,
  start: (done: () => void) => (finished: boolean) => void,
): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    let cleanup: ((finished: boolean) => void) | null = null;
    let settled = false;
    const settle = (finished: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      cleanup?.(finished);
      resolve();
    };
    const onAbort = () => settle(false);
    const timer = setTimeout(() => settle(false), limitMs);
    signal.addEventListener("abort", onAbort, { once: true });
    cleanup = start(() => settle(true));
    if (settled) cleanup(true);
  });
}
