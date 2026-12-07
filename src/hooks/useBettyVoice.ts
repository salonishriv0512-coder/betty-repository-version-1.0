import { useCallback, useEffect, useRef, useState } from 'react';
import { synthesizeBettySpeech, transcribeAudioCommand } from '../lib/bettyApi';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  [index: number]: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  results: {
    [index: number]: SpeechRecognitionResultLike;
    length: number;
  };
}
interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  }
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function pickCalmMaleVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  const preferredNames = [
    'daniel',
    'google uk english male',
    'microsoft george',
    'microsoft ryan',
    'microsoft guy',
    'arthur',
    'oliver',
    'alex',
    'aaron',
  ];
  for (const pref of preferredNames) {
    const match = voices.find((v) => v.name.toLowerCase().includes(pref) && v.lang.startsWith('en'));
    if (match) return match;
  }
  return voices.find((v) => v.lang.startsWith('en') && /male|baritone|guy|david|mark/i.test(v.name)) ||
    voices.find((v) => v.lang.startsWith('en')) ||
    null;
}

export function useBettyVoice(voiceRate = 1.0, voiceName = 'Fenrir') {
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [activeTtsModel, setActiveTtsModel] = useState<string>('gemini-3.8-flash-lite-tts');

  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaChunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const playbackTokenRef = useRef<number>(0);

  const stopSpeaking = useCallback(() => {
    playbackTokenRef.current += 1;
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.onended = null;
        sourceNodeRef.current.stop();
        sourceNodeRef.current.disconnect();
      } catch {
        // ignore already stopped
      }
      sourceNodeRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
    setIsSynthesizing(false);
  }, []);

  // Synchronously unlock AudioContext on user gesture so async TTS plays reliably in iframes & mobile
  const primeAudioElement = useCallback(() => {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioCtx();
    }
    const ctx = audioCtxRef.current;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    try {
      const silentBuffer = ctx.createBuffer(1, 1, 24000);
      const silentSource = ctx.createBufferSource();
      silentSource.buffer = silentBuffer;
      silentSource.connect(ctx.destination);
      silentSource.start(0);
    } catch {
      // ignore unlock errors
    }
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
    }
    return () => {
      stopSpeaking();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, [stopSpeaking]);

  const speak = useCallback(
    async (text: string, styleOverride?: string, onFinished?: () => void) => {
      if (!text.trim()) {
        onFinished?.();
        return;
      }
      primeAudioElement();
      stopSpeaking();
      const token = ++playbackTokenRef.current;
      setVoiceError(null);
      setIsSynthesizing(true);

      const finishIfCurrent = () => {
        if (playbackTokenRef.current !== token) return;
        setIsSpeaking(false);
        setIsSynthesizing(false);
        onFinished?.();
      };

      try {
        let res;
        try {
          res = await synthesizeBettySpeech(text, voiceName, styleOverride);
        } catch (firstErr) {
          const msg = firstErr instanceof Error ? firstErr.message : '';
          if (msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('500')) {
            await new Promise((r) => setTimeout(r, 500));
            if (playbackTokenRef.current !== token) return;
            res = await synthesizeBettySpeech(text, voiceName, styleOverride);
          } else {
            throw firstErr;
          }
        }
        if (playbackTokenRef.current !== token) return;
        setActiveTtsModel(res.modelUsed);

        const bytes = base64ToUint8Array(res.audioBase64);
        const clampedRate = Math.max(0.75, Math.min(1.35, voiceRate));
        const AudioCtx =
          typeof window !== 'undefined'
            ? window.AudioContext ||
              (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
            : undefined;
        if (AudioCtx && !audioCtxRef.current) {
          audioCtxRef.current = new AudioCtx();
        }

        // Always prefer unlocked Web Audio API so Fenrir neural voice plays reliably in iframes & mobile browsers
        if (audioCtxRef.current) {
          try {
            if (audioCtxRef.current.state === 'suspended') {
              await audioCtxRef.current.resume();
            }
            const arrayBuf = bytes.buffer.slice(
              bytes.byteOffset,
              bytes.byteOffset + bytes.byteLength
            ) as ArrayBuffer;
            const decoded = await audioCtxRef.current.decodeAudioData(arrayBuf);
            if (playbackTokenRef.current !== token) return;
            const source = audioCtxRef.current.createBufferSource();
            source.buffer = decoded;
            if (Math.abs(clampedRate - 1) >= 0.06) {
              source.playbackRate.value = clampedRate;
            }
            source.connect(audioCtxRef.current.destination);
            sourceNodeRef.current = source;

            setIsSynthesizing(false);
            setIsSpeaking(true);
            source.onended = () => {
              if (sourceNodeRef.current === source) {
                sourceNodeRef.current = null;
              }
              finishIfCurrent();
            };
            source.start(0);
            return;
          } catch {
            // Fall through to HTMLAudioElement if Web Audio decode fails
          }
        }

        const blob = new Blob([bytes.buffer as ArrayBuffer], { type: res.mimeType || 'audio/wav' });
        const url = URL.createObjectURL(blob);
        blobUrlRef.current = url;

        const audio = audioRef.current || new Audio();
        audioRef.current = audio;
        audio.src = url;
        audio.preservesPitch = true;
        audio.playbackRate = clampedRate;

        audio.onplay = () => {
          if (playbackTokenRef.current !== token) return;
          setIsSynthesizing(false);
          setIsSpeaking(true);
        };
        audio.onended = () => {
          if (blobUrlRef.current) {
            URL.revokeObjectURL(blobUrlRef.current);
            blobUrlRef.current = null;
          }
          finishIfCurrent();
        };
        audio.onerror = () => {
          setIsSpeaking(false);
          setIsSynthesizing(false);
          setVoiceError('Audio playback failed. Click Listen to retry.');
        };
        await audio.play();
      } catch (err) {
        if (playbackTokenRef.current !== token) return;
        setIsSynthesizing(false);
        const rawMsg = err instanceof Error ? err.message : 'TTS playback unavailable';
        const isQuota =
          rawMsg.includes('429') ||
          rawMsg.includes('RESOURCE_EXHAUSTED') ||
          rawMsg.toLowerCase().includes('quota');

        if (isQuota) {
          setActiveTtsModel('system-voice');
          setVoiceError(null);
        } else {
          setVoiceError(rawMsg);
        }

        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          window.speechSynthesis.cancel();
          const utterance = new SpeechSynthesisUtterance(text);
          const maleVoice = pickCalmMaleVoice();
          if (maleVoice) utterance.voice = maleVoice;
          utterance.rate = Math.max(0.85, Math.min(1.15, voiceRate));
          utterance.pitch = 0.88;
          utterance.onstart = () => {
            if (playbackTokenRef.current === token) setIsSpeaking(true);
          };
          utterance.onend = () => {
            finishIfCurrent();
          };
          utterance.onerror = () => {
            if (playbackTokenRef.current === token) setIsSpeaking(false);
          };
          window.speechSynthesis.speak(utterance);
        } else {
          finishIfCurrent();
        }
      }
    },
    [primeAudioElement, stopSpeaking, voiceName, voiceRate]
  );

  const startListening = useCallback(
    async (onTranscript: (transcript: string) => void) => {
      setVoiceError(null);
      primeAudioElement();

      const SpeechRec =
        typeof window !== 'undefined'
          ? window.SpeechRecognition || window.webkitSpeechRecognition
          : undefined;

      if (SpeechRec) {
        try {
          const rec = new SpeechRec();
          recognitionRef.current = rec;
          rec.lang = 'en-US';
          rec.interimResults = false;
          rec.maxAlternatives = 1;
          setIsListening(true);

          rec.onresult = (event) => {
            const transcript = event.results?.[0]?.[0]?.transcript?.trim() || '';
            setIsListening(false);
            if (transcript) {
              onTranscript(transcript);
            }
          };
          rec.onerror = (event) => {
            setIsListening(false);
            if (event.error !== 'no-speech' && event.error !== 'aborted') {
              setVoiceError(`Voice recognition error: ${event.error}`);
            }
          };
          rec.onend = () => {
            setIsListening(false);
          };
          rec.start();
          return;
        } catch {
          setIsListening(false);
        }
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        setVoiceError('Microphone capture is not supported in this browser.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const recorder = new MediaRecorder(stream);
        mediaRecorderRef.current = recorder;
        mediaChunksRef.current = [];
        setIsListening(true);

        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) mediaChunksRef.current.push(e.data);
        };

        recorder.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          setIsListening(false);
          const blob = new Blob(mediaChunksRef.current, {
            type: recorder.mimeType || 'audio/webm',
          });
          if (blob.size < 200) return;
          setIsTranscribing(true);
          try {
            const reader = new FileReader();
            const base64: string = await new Promise((resolve, reject) => {
              reader.onloadend = () => {
                const res = String(reader.result || '');
                resolve(res.split(',')[1] || '');
              };
              reader.onerror = reject;
              reader.readAsDataURL(blob);
            });
            const { transcript } = await transcribeAudioCommand(
              base64,
              recorder.mimeType || 'audio/webm'
            );
            if (transcript) onTranscript(transcript);
          } catch (err) {
            setVoiceError(err instanceof Error ? err.message : 'Transcription failed.');
          } finally {
            setIsTranscribing(false);
          }
        };

        recorder.start();
      } catch (err) {
        setIsListening(false);
        setVoiceError(
          err instanceof Error ? err.message : 'Microphone permission was denied.'
        );
      }
    },
    [primeAudioElement]
  );

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
    setIsListening(false);
  }, []);

  return {
    isListening,
    isTranscribing,
    isSpeaking,
    isSynthesizing,
    voiceError,
    activeTtsModel,
    primeAudioElement,
    speak,
    stopSpeaking,
    startListening,
    stopListening,
  };
}
