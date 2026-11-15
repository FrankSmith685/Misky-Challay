import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Pause, Play, RotateCcw, Share2, Volume2, VolumeX } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { experiencesApi, publicArtifactAssetUrl, type ExperienceArtifactConfig } from './experiences.service';
import './audio-artifact/named-player.css';

const LOGO_SRC = '/brand/misky-challay-wordmark.png';
const WAVEFORM_BARS = [0.34, 0.58, 0.82, 0.46, 0.92, 0.65, 0.42, 0.78, 0.95, 0.54, 0.71, 0.88, 0.48, 0.63, 0.9, 0.52, 0.76, 0.44, 0.84, 0.6, 0.38, 0.69, 0.5, 0.36];
type AudioEntry = {
  name: string;
  source: string;
  eyebrow: string;
  headline: string;
  description: string;
};
const AUDIO_ENTRIES: Record<'abril' | 'gian-franco', AudioEntry> = {
  abril: {
    name: 'Abril',
    source: '/experiences/audio/confi-02.mp3',
    eyebrow: 'Misky Challay · Mensaje privado',
    headline: 'Abril, este es tu momento',
    description: 'Una canción especial preparada para celebrar contigo y guardar este recuerdo.',
  },
  'gian-franco': {
    name: 'Gian Franco',
    source: '/experiences/audio/confi-01.mp3',
    eyebrow: 'Misky Challay · Mensaje privado',
    headline: 'Gian Franco, este es tu momento',
    description: 'Una canción especial preparada para celebrar contigo y guardar este recuerdo.',
  },
};
type AudioKey = keyof typeof AUDIO_ENTRIES;
type RuntimeAudioEntry = AudioEntry & { config?: ExperienceArtifactConfig | null };

const formatTime = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
};

const INTRO_DURATION_MS = 2300;

function NamedAudioLoading({ entry, onComplete }: { entry: RuntimeAudioEntry; onComplete: () => void }) {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    let frameId: number;
    const startedAt = performance.now();
    const tick = (now: number) => {
      const ratio = Math.min((now - startedAt) / INTRO_DURATION_MS, 1);
      setProgress(1 - Math.pow(1 - ratio, 3));
      if (ratio < 1) frameId = requestAnimationFrame(tick);
      else onComplete();
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [onComplete]);

  return (
    <div className="named-audio-loading">
      <audio src={entry.source} preload="auto" aria-hidden="true" />
      <div className="named-audio-loading__content">
        <img src={LOGO_SRC} alt="Misky Challay" className="named-audio-loading__logo" />
        <div className="named-audio-loading__bar" role="progressbar" aria-label="Cargando audio" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}><span style={{ transform: `scaleX(${progress})` }} /></div>
        <p>Preparando el audio para {entry.name}…</p>
        <button type="button" className="named-audio-loading__continue" onClick={onComplete}><span>Ir al reproductor</span><ArrowRight size={16} /></button>
      </div>
    </div>
  );
}

function NamedAudioPlayer({ entry }: { entry: RuntimeAudioEntry }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [hasEnded, setHasEnded] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [logoError, setLogoError] = useState(false);
  const [shareState, setShareState] = useState<'idle' | 'shared' | 'copied' | 'error'>('idle');
  const shareResetRef = useRef<number | null>(null);
  const progressRatio = duration > 0 ? Math.min(currentTime / duration, 1) : 0;

  useEffect(() => () => {
    if (shareResetRef.current !== null) window.clearTimeout(shareResetRef.current);
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    audio.currentTime = 0;
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
    setHasEnded(false);
    setAudioError(null);
    audio.load();
  }, [entry.source]);

  const togglePlay = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;
    setAudioError(null);
    if (audio.paused) {
      try {
        if (hasEnded) {
          audio.currentTime = 0;
          setHasEnded(false);
        }
        await audio.play();
        setIsPlaying(true);
      } catch {
        setAudioError('No se pudo iniciar la reproducción. Toca nuevamente el botón Play.');
        setIsPlaying(false);
      }
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  }, [hasEnded]);

  const handleRestart = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = 0;
    setCurrentTime(0);
    setHasEnded(false);
    setAudioError(null);
    try {
      await audio.play();
      setIsPlaying(true);
    } catch {
      setIsPlaying(false);
    }
  }, []);

  const handleSeek = (value: number) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(value)) return;
    audio.currentTime = value;
    setCurrentTime(value);
    if (hasEnded && value < (audio.duration || 0)) setHasEnded(false);
  };

  const toggleMute = () => {
    const audio = audioRef.current;
    if (!audio) return;
    const nextMuted = !audio.muted;
    audio.muted = nextMuted;
    setIsMuted(nextMuted);
  };

  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: `Audio para ${entry.name}`, url });
        setShareState('shared');
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(url);
        setShareState('copied');
      } else {
        setShareState('error');
      }
    } catch {
      setShareState('idle');
    }
    if (shareResetRef.current !== null) window.clearTimeout(shareResetRef.current);
    shareResetRef.current = window.setTimeout(() => setShareState('idle'), 2400);
  };

  const shareLabel = shareState === 'shared' ? 'Enlace compartido' : shareState === 'copied' ? 'Enlace copiado' : shareState === 'error' ? 'Copia el enlace del navegador' : 'Compartir audio';
  return (
    <div className="named-audio-player">
      <audio ref={audioRef} src={entry.source} preload="metadata" onLoadedMetadata={(event) => setDuration(event.currentTarget.duration || 0)} onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)} onEnded={() => { setIsPlaying(false); setHasEnded(true); }} onPause={() => setIsPlaying(false)} onPlay={() => setIsPlaying(true)} onError={() => { setIsPlaying(false); setAudioError('No se pudo cargar el archivo de audio.'); }} />
      <main className="named-audio-player__main"><div className="named-audio-player__grid">
        <div className="named-audio-player__disc-column"><div className="named-audio-player__disc-wrap"><div className={`named-audio-player__disc ${isPlaying ? 'is-playing' : ''}`}><div className="named-audio-player__disc-groove named-audio-player__disc-groove--one" /><div className="named-audio-player__disc-groove named-audio-player__disc-groove--two" /><div className="named-audio-player__disc-groove named-audio-player__disc-groove--three" /><div className="named-audio-player__disc-label">{!logoError ? <img src={LOGO_SRC} alt="Emblema Misky Challay" onError={() => setLogoError(true)} /> : <span>Misky Challay</span>}</div></div></div></div>
        <div className="named-audio-player__details"><div className="named-audio-player__meta"><span>{entry.eyebrow}</span></div><h1>{entry.headline}</h1><p className="named-audio-player__description">{entry.description}</p>
          <div className="named-audio-player__wave" aria-hidden="true">{WAVEFORM_BARS.map((baseHeight, index) => { const passed = index / WAVEFORM_BARS.length <= progressRatio; return <span key={index} className={passed ? 'is-passed' : ''} style={{ transform: `scaleY(${isPlaying ? 0.6 + Math.abs(Math.sin(index * 0.55)) * baseHeight * 0.4 : Math.max(0.18, baseHeight * 0.45)})` }} />; })}</div>
          <div className="named-audio-player__scrubber"><div className="named-audio-player__track"><div style={{ transform: `scaleX(${progressRatio})` }} /></div><input aria-label="Progreso del audio" type="range" min={0} max={duration || 0} step={0.1} value={currentTime} onChange={(event) => handleSeek(Number(event.target.value))} /></div><div className="named-audio-player__timestamps"><span>{formatTime(currentTime)}</span><span>{duration > 0 ? formatTime(duration) : '0:00'}</span></div>
          {audioError && <p className="named-audio-player__error" role="alert">{audioError}</p>}
          <div className="named-audio-player__controls">
            <button type="button" className="named-audio-player__control" onClick={() => void handleRestart()} aria-label="Reiniciar audio" title="Reiniciar"><RotateCcw size={19} /></button>
            <button type="button" className="named-audio-player__play" onClick={() => void togglePlay()} aria-label={isPlaying ? 'Pausar audio' : 'Reproducir audio'} aria-pressed={isPlaying}>{isPlaying ? <Pause size={30} fill="currentColor" /> : <Play size={30} fill="currentColor" />}</button>
            <button type="button" className={`named-audio-player__control ${isMuted ? 'is-active' : ''}`} onClick={toggleMute} aria-label={isMuted ? 'Activar sonido' : 'Silenciar audio'} aria-pressed={isMuted} title={isMuted ? 'Activar sonido' : 'Silenciar audio'}>{isMuted ? <VolumeX size={19} /> : <Volume2 size={19} />}</button>
            <button type="button" className={`named-audio-player__control ${shareState !== 'idle' ? 'is-active' : ''}`} onClick={() => void share()} aria-label={shareLabel} title={shareLabel}><span className="named-audio-player__share-icon">{shareState === 'shared' || shareState === 'copied' ? <Check size={19} /> : <Share2 size={19} />}</span></button>
          </div>
          <p className="named-audio-player__cue" aria-live="polite">{shareState === 'copied' ? 'Enlace copiado al portapapeles' : shareState === 'shared' ? 'Enlace compartido' : shareState === 'error' ? 'No se pudo copiar; usa la dirección del navegador' : isPlaying ? 'Reproduciendo · Toca para pausar' : hasEnded ? 'Audio finalizado · Toca Play para volver a escuchar' : 'Toca Play para escuchar el audio'}</p>
        </div>
      </div></main>
      <footer className="named-audio-player__footer">Misky Challay · Pasteler-IA Artesanal</footer>
    </div>
  );
}

export default function NamedConfiAudioArtifactPage() {
  const { person } = useParams();
  const routePerson = person ?? (window.location.pathname.includes('gian-franco') ? 'gian-franco' : 'abril');
  const slug = routePerson === 'gian-franco' ? 'audio-gian-franco' : 'audio-abril';
  const fallback = AUDIO_ENTRIES[routePerson as AudioKey] ?? AUDIO_ENTRIES.abril;
  const [remote, setRemote] = useState<ExperienceArtifactConfig | null>(null);
  const [loadingDone, setLoadingDone] = useState(false);
  const finishLoading = useCallback(() => setLoadingDone(true), []);
  useEffect(() => {
    let active = true;
    setLoadingDone(false);
    setRemote(null);
    void experiencesApi.artifact(slug).then((response) => {
      if (active && response.artifact) setRemote(response.artifact);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [slug]);
  const entry: RuntimeAudioEntry = {
    ...fallback,
    ...(remote ? {
      config: remote,
      name: remote.recipient || fallback.name,
      source: remote.audioAssetId ? publicArtifactAssetUrl(slug, remote.audioAssetId) : remote.audioUrl || fallback.source,
      eyebrow: remote.hero.eyebrow,
      headline: remote.hero.headline,
      description: remote.hero.description,
    } : { config: null }),
  };
  return <section className="flex min-h-[100dvh] w-full items-center justify-center p-3 sm:p-6 lg:p-8" aria-label={`Audio para ${entry.name}`}><div className="w-full max-w-[100rem]">{loadingDone ? <NamedAudioPlayer entry={entry} /> : <NamedAudioLoading entry={entry} onComplete={finishLoading} />}</div></section>;
}
