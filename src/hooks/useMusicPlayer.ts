import { useCallback, useEffect, useRef, useState } from 'react';

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  artworkUrl: string;
  previewUrl: string;
  durationMs: number;
  spotifyUrl: string;
}

export function useMusicPlayer() {
  const [queue, setQueue] = useState<MusicTrack[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [volume, setVolumeState] = useState(75);
  const [spotifySearchUrl, setSpotifySearchUrl] = useState<string>('');
  const [musicError, setMusicError] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const queueRef = useRef<MusicTrack[]>([]);
  const indexRef = useRef(0);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  useEffect(() => {
    indexRef.current = currentIndex;
  }, [currentIndex]);

  const getAudio = useCallback(() => {
    if (!audioRef.current && typeof window !== 'undefined') {
      const a = new Audio();
      a.volume = 0.75;
      a.onended = () => {
        const nextIdx = indexRef.current + 1;
        if (nextIdx < queueRef.current.length) {
          setCurrentIndex(nextIdx);
          const nextTrack = queueRef.current[nextIdx];
          if (nextTrack?.previewUrl) {
            a.src = nextTrack.previewUrl;
            a.play().catch(() => setIsPlaying(false));
          }
        } else {
          setIsPlaying(false);
        }
      };
      a.onerror = () => {
        setIsPlaying(false);
      };
      audioRef.current = a;
    }
    return audioRef.current;
  }, []);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
      }
    };
  }, []);

  const primeMusic = useCallback(() => {
    getAudio();
  }, [getAudio]);

  const startTrackAt = useCallback(
    async (tracks: MusicTrack[], idx: number) => {
      const target = tracks[idx];
      if (!target?.previewUrl) return false;
      const a = getAudio();
      if (!a) return false;
      a.src = target.previewUrl;
      a.volume = volume / 100;
      try {
        await a.play();
        setIsPlaying(true);
        return true;
      } catch {
        setIsPlaying(false);
        return false;
      }
    },
    [getAudio, volume]
  );

  const resolveMusic = useCallback(
    async (
      query: string,
      autoplay = true
    ): Promise<{ track: MusicTrack | null; spotifySearchUrl: string; error?: string }> => {
      setMusicError(null);
      try {
        const res = await fetch('/api/betty/music', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query }),
        });
        const data = (await res.json()) as {
          tracks?: MusicTrack[];
          spotifySearchUrl?: string;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Music lookup failed.');
        }

        const nextTracks = data.tracks || [];
        const searchLink =
          data.spotifySearchUrl ||
          `https://open.spotify.com/search/${encodeURIComponent(query)}`;
        setSpotifySearchUrl(searchLink);

        if (nextTracks.length === 0) {
          setQueue([]);
          setIsPlaying(false);
          return { track: null, spotifySearchUrl: searchLink };
        }

        queueRef.current = nextTracks;
        indexRef.current = 0;
        setQueue(nextTracks);
        setCurrentIndex(0);

        if (autoplay) {
          await startTrackAt(nextTracks, 0);
        }

        return { track: nextTracks[0], spotifySearchUrl: searchLink };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to load music.';
        setMusicError(msg);
        return {
          track: null,
          spotifySearchUrl: `https://open.spotify.com/search/${encodeURIComponent(query)}`,
          error: msg,
        };
      }
    },
    [startTrackAt]
  );

  const pause = useCallback(() => {
    const a = audioRef.current;
    if (a) a.pause();
    setIsPlaying(false);
  }, []);

  const resume = useCallback(async () => {
    const a = getAudio();
    if (!a) return;
    if (!a.src && queueRef.current[indexRef.current]?.previewUrl) {
      a.src = queueRef.current[indexRef.current].previewUrl;
    }
    try {
      await a.play();
      setIsPlaying(true);
    } catch {
      setIsPlaying(false);
    }
  }, [getAudio]);

  const stop = useCallback(() => {
    const a = audioRef.current;
    if (a) {
      a.pause();
      a.currentTime = 0;
      a.src = '';
    }
    setIsPlaying(false);
    setQueue([]);
    setCurrentIndex(0);
    setSpotifySearchUrl('');
  }, []);

  const next = useCallback(async () => {
    if (queueRef.current.length === 0) return;
    const nextIdx = (indexRef.current + 1) % queueRef.current.length;
    setCurrentIndex(nextIdx);
    await startTrackAt(queueRef.current, nextIdx);
  }, [startTrackAt]);

  const previous = useCallback(async () => {
    if (queueRef.current.length === 0) return;
    const prevIdx =
      (indexRef.current - 1 + queueRef.current.length) % queueRef.current.length;
    setCurrentIndex(prevIdx);
    await startTrackAt(queueRef.current, prevIdx);
  }, [startTrackAt]);

  const setVolume = useCallback((pct: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    setVolumeState(clamped);
    if (audioRef.current) {
      audioRef.current.volume = clamped / 100;
    }
  }, []);

  const currentTrack = queue[currentIndex] || null;

  return {
    queue,
    currentTrack,
    currentIndex,
    isPlaying,
    volume,
    spotifySearchUrl,
    musicError,
    primeMusic,
    resolveMusic,
    startTrackAt,
    pause,
    resume,
    stop,
    next,
    previous,
    setVolume,
  };
}
