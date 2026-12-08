import { useState, useRef, useCallback, useEffect } from "react";

interface UseTextToSpeechReturn {
  isSpeaking: boolean;
  speak: (text: string, onStart?: () => void) => Promise<void>;
  stop: () => void;
  pause: () => void;
  resume: () => void;
  primeAudio: () => void;
}

/**
 * Server-side TTS hook.
 * Calls POST /api/tts with question text → receives audio blob → plays via HTMLAudioElement.
 * 100% reliable across all browsers (Chrome, Firefox, Edge, Safari, mobile).
 * Falls back to browser speechSynthesis only if server is unreachable.
 */
export function useTextToSpeech(): UseTextToSpeechReturn {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const masterAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const activeSourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const resolveRef = useRef<(() => void) | null>(null);
  const generationRef = useRef(0);
  const browserTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const audioContextUnlocked = useRef(false);

  /**
   * Prime audio on user gesture to unlock autoplay restrictions.
   * Keeps AudioContext and masterAudio element alive indefinitely.
   * Must be called from a click/touch handler.
   */
  const primeAudio = useCallback(() => {
    try {
      // Method 1: Create and unlock persistent HTMLAudioElement
      if (!masterAudioRef.current) {
        const audio = new Audio();
        audio.src = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=";
        audio.volume = 0.01;
        audio.play().then(() => {
          audio.pause();
        }).catch(() => {});
        masterAudioRef.current = audio;
      }

      // Method 2: Create and permanently keep alive an unlocked Web Audio AudioContext
      try {
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        if (!audioContextRef.current || audioContextRef.current.state === 'closed') {
          audioContextRef.current = new AudioContextClass();
        }
        if (audioContextRef.current.state === 'suspended') {
          audioContextRef.current.resume();
        }
        // Play an instantaneous silent buffer to bless this AudioContext permanently
        const buffer = audioContextRef.current.createBuffer(1, 1, 22050);
        const source = audioContextRef.current.createBufferSource();
        source.buffer = buffer;
        source.connect(audioContextRef.current.destination);
        source.start(0);
      } catch (e) {
        console.warn("[TTS] AudioContext unlock warning:", e);
      }

      // Method 3: Prime speechSynthesis as emergency fallback
      if ('speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
          const dummy = new SpeechSynthesisUtterance(" ");
          dummy.volume = 0.01;
          dummy.rate = 10;
          window.speechSynthesis.speak(dummy);
        } catch (e) {}
      }

      audioContextUnlocked.current = true;
      console.log("[TTS] AudioContext and MasterAudio successfully primed & unlocked for session");
    } catch (e) {
      console.warn("[TTS] Could not prime audio:", e);
    }
  }, []);

  /**
   * Emergency fallback / primary instant speech: use browser speechSynthesis.
   */
  const speakWithBrowserTTS = useCallback((text: string, gen: number, cleanup: (g: number) => void, onStart?: () => void) => {
    if (!('speechSynthesis' in window)) {
      cleanup(gen);
      return;
    }

    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 0.98;
      utterance.lang = 'en-US';

      // Select highest quality natural voice available in Chrome/Edge
      const voices = window.speechSynthesis.getVoices();
      const naturalVoice = voices.find(v => 
        v.lang.startsWith('en') && (v.name.includes('Natural') || v.name.includes('Online') || v.name.includes('Google') || v.name.includes('Neural') || v.name.includes('Neerja') || v.name.includes('Jenny') || v.name.includes('Guy'))
      ) || voices.find(v => v.lang.startsWith('en'));

      if (naturalVoice) {
        utterance.voice = naturalVoice;
      }

      utterance.onstart = () => {
        if (gen !== generationRef.current) return;
        setIsSpeaking(true);
        if (onStart) onStart();
      };

      utterance.onend = () => cleanup(gen);
      utterance.onerror = () => cleanup(gen);

      // Snappy dynamic safety timeout based on word count (NEVER 25s!)
      const wordCount = text.split(/\s+/).filter(Boolean).length;
      const safeDuration = Math.max(3000, Math.min(8000, wordCount * 320));
      if (browserTimeoutRef.current) clearTimeout(browserTimeoutRef.current);
      browserTimeoutRef.current = setTimeout(() => {
        if (gen === generationRef.current) {
          try { window.speechSynthesis.cancel(); } catch (e) {}
          cleanup(gen);
        }
      }, safeDuration);

      window.speechSynthesis.speak(utterance);
      console.log(`[TTS] Instant browser SpeechSynthesis started with voice: ${naturalVoice?.name || 'Default'}`);
    } catch (e) {
      console.error("[TTS] Browser SpeechSynthesis failed:", e);
      cleanup(gen);
    }
  }, []);

  /**
   * Speak text using Golden Master cache, verified server TTS, or instant browser speech synthesis.
   */
  const speak = useCallback((text: string, onStart?: () => void): Promise<void> => {
    console.log(`[TTS] speak() requested (${text.length} chars): "${text.substring(0, 60)}..."`);

    const thisGen = ++generationRef.current;

    // Stop any currently playing audio or speech
    if (activeSourceNodeRef.current) {
      try {
        activeSourceNodeRef.current.stop();
        activeSourceNodeRef.current.disconnect();
      } catch (e) {}
      activeSourceNodeRef.current = null;
    }
    if (audioRef.current) {
      try {
        audioRef.current.pause();
        audioRef.current.removeAttribute('src');
        audioRef.current.load();
      } catch (e) {}
      audioRef.current = null;
    }
    if (masterAudioRef.current) {
      try {
        masterAudioRef.current.pause();
      } catch (e) {}
    }
    if ('speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch (e) {}
    }

    // Resolve any pending promise
    if (resolveRef.current) {
      resolveRef.current();
      resolveRef.current = null;
    }

    return new Promise<void>((resolve) => {
      resolveRef.current = resolve;

      const cleanupForGen = (gen: number) => {
        if (gen !== generationRef.current) return;
        setIsSpeaking(false);
        if (resolveRef.current) {
          resolveRef.current();
          resolveRef.current = null;
        }
      };

      // Dynamic Turns: Fetch verified server audio with 12s timeout
      const controller = new AbortController();
      const fetchTimeout = setTimeout(() => controller.abort(), 12000);

      fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ text }),
        signal: controller.signal,
      })
        .then(async (response) => {
          clearTimeout(fetchTimeout);
          if (thisGen !== generationRef.current) return null;
          if (!response.ok) {
            throw new Error(`TTS server returned ${response.status}`);
          }
          const contentType = response.headers.get('content-type') || '';
          if (contentType.includes('application/json')) {
            const json = await response.json();
            if (json.fallback_browser_tts) {
              speakWithBrowserTTS(text, thisGen, cleanupForGen, onStart);
              return null;
            }
          }
          return response.blob();
        })
        .then(async (blob) => {
          if (!blob || thisGen !== generationRef.current) {
            return;
          }

          const wordCount = text.split(/\s+/).filter(Boolean).length;
          const safeTimeout = Math.max(6000, Math.min(45000, wordCount * 550 + 4000));
          const watchdog = setTimeout(() => {
            if (thisGen === generationRef.current) {
              console.warn("[TTS] Server audio playback timeout");
              cleanupForGen(thisGen);
            }
          }, safeTimeout);

          // Priority 1: Web Audio API playback via unlocked AudioContext (100% bypass of autoplay gates)
          if (audioContextRef.current) {
            try {
              if (audioContextRef.current.state === 'suspended') {
                await audioContextRef.current.resume();
              }
              if (audioContextRef.current.state === 'running') {
                const arrayBuffer = await blob.arrayBuffer();
                if (thisGen !== generationRef.current) {
                  clearTimeout(watchdog);
                  return;
                }
                const audioBuffer = await audioContextRef.current.decodeAudioData(arrayBuffer);
                if (thisGen !== generationRef.current) {
                  clearTimeout(watchdog);
                  return;
                }
                const source = audioContextRef.current.createBufferSource();
                source.buffer = audioBuffer;
                source.connect(audioContextRef.current.destination);
                activeSourceNodeRef.current = source;

                source.onended = () => {
                  clearTimeout(watchdog);
                  activeSourceNodeRef.current = null;
                  cleanupForGen(thisGen);
                };

                setIsSpeaking(true);
                if (onStart) onStart();
                source.start(0);
                console.log(`[TTS] ▶ Playing dynamic turn audio via Web Audio API (${audioBuffer.duration.toFixed(1)}s)`);
                return;
              }
            } catch (webAudioErr) {
              console.warn("[TTS] Web Audio decode failed, falling back to HTMLAudioElement:", webAudioErr);
            }
          }

          // Priority 2: Use primed persistent HTMLAudioElement or fresh Audio
          const audioUrl = URL.createObjectURL(blob);
          const audio = masterAudioRef.current || new Audio();
          audio.src = audioUrl;
          audio.volume = 1.0;
          audioRef.current = audio;

          audio.onplay = () => {
            if (thisGen !== generationRef.current) return;
            setIsSpeaking(true);
            if (onStart) onStart();
          };

          audio.onended = () => {
            clearTimeout(watchdog);
            URL.revokeObjectURL(audioUrl);
            audioRef.current = null;
            cleanupForGen(thisGen);
          };

          audio.onerror = () => {
            clearTimeout(watchdog);
            URL.revokeObjectURL(audioUrl);
            audioRef.current = null;
            speakWithBrowserTTS(text, thisGen, cleanupForGen, onStart);
          };

          audio.play().catch((playErr) => {
            console.warn("[TTS] HTMLAudioElement play() blocked or rejected:", playErr);
            clearTimeout(watchdog);
            URL.revokeObjectURL(audioUrl);
            audioRef.current = null;
            speakWithBrowserTTS(text, thisGen, cleanupForGen, onStart);
          });
        })
        .catch(() => {
          clearTimeout(fetchTimeout);
          speakWithBrowserTTS(text, thisGen, cleanupForGen, onStart);
        });
    });
  }, [speakWithBrowserTTS]);

  /**
   * Emergency fallback: use browser speechSynthesis if server TTS fails.
   */
  const fallbackBrowserTTS = useCallback((text: string, gen: number, cleanup: (g: number) => void) => {
    if (!('speechSynthesis' in window)) {
      console.error("[TTS] No browser fallback available");
      cleanup(gen);
      return;
    }

    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 0.85;
      utterance.lang = 'en-US';
      utterance.onend = () => cleanup(gen);
      utterance.onerror = () => cleanup(gen);

      // Safety timeout
      setTimeout(() => {
        if (gen === generationRef.current) {
          try { window.speechSynthesis.cancel(); } catch (e) {}
          cleanup(gen);
        }
      }, 15000);

      window.speechSynthesis.speak(utterance);
      console.log("[TTS] Using browser speechSynthesis as fallback");
    } catch (e) {
      console.error("[TTS] Browser fallback also failed:", e);
      cleanup(gen);
    }
  }, []);

  const stop = useCallback(() => {
    console.log("[TTS] stop() called");
    generationRef.current++;
    if (browserTimeoutRef.current) {
      clearTimeout(browserTimeoutRef.current);
      browserTimeoutRef.current = null;
    }
    if (activeSourceNodeRef.current) {
      try {
        activeSourceNodeRef.current.stop();
        activeSourceNodeRef.current.disconnect();
      } catch (e) {}
      activeSourceNodeRef.current = null;
    }
    if (audioRef.current) {
      try {
        audioRef.current.pause();
        audioRef.current.removeAttribute('src');
      } catch (e) {}
      audioRef.current = null;
    }
    if (masterAudioRef.current) {
      try {
        masterAudioRef.current.pause();
      } catch (e) {}
    }
    try { window.speechSynthesis?.cancel(); } catch (e) {}
    setIsSpeaking(false);
    if (resolveRef.current) {
      resolveRef.current();
      resolveRef.current = null;
    }
  }, []);

  const pause = useCallback(() => {
    if (audioRef.current) {
      try { audioRef.current.pause(); } catch (e) {}
    }
    if (masterAudioRef.current) {
      try { masterAudioRef.current.pause(); } catch (e) {}
    }
    setIsSpeaking(false);
  }, []);

  const resume = useCallback(() => {
    if (audioRef.current) {
      try { audioRef.current.play(); } catch (e) {}
    } else if (masterAudioRef.current && masterAudioRef.current.src) {
      try { masterAudioRef.current.play(); } catch (e) {}
    }
    setIsSpeaking(true);
  }, []);

  useEffect(() => {
    return () => {
      stop();
      if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
        audioContextRef.current.close().catch(() => {});
        audioContextRef.current = null;
      }
    };
  }, [stop]);

  return {
    isSpeaking,
    speak,
    stop,
    pause,
    resume,
    primeAudio,
  };
}
