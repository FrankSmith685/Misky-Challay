import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AudioLines, Check, Copy, Heart, Pause, Play, RotateCcw, Share2, Volume2, VolumeX } from 'lucide-react';
import { experiencesApi, publicArtifactAssetUrl } from '../experiences.service';
import { AUDIO_TEMPLATE, mergeAudioTemplate, type AudioRuntimeTemplate } from './data/template';

const formatTime = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

export default function AudioArtifactApp({ slug = AUDIO_TEMPLATE.slug }: { slug?: string }) {
  const [searchParams] = useSearchParams();
  const [template, setTemplate] = useState<AudioRuntimeTemplate>(() => ({ ...AUDIO_TEMPLATE, slug }));
  const [unavailable, setUnavailable] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(AUDIO_TEMPLATE.duration);
  const [copied, setCopied] = useState(false);
  const [cardOpen, setCardOpen] = useState(searchParams.get('vista') === 'tarjeta');
  const mediaRef = useRef<HTMLMediaElement | null>(null);

  useEffect(() => {
    setCardOpen(searchParams.get('vista') === 'tarjeta' && template.features.directCardOnQr);
  }, [searchParams, template.features.directCardOnQr]);

  useEffect(() => {
    let active = true;
    setUnavailable(false);
    setTemplate({ ...AUDIO_TEMPLATE, slug });
    void experiencesApi.artifact(slug).then((response) => {
      if (active && response.artifact) setTemplate(mergeAudioTemplate(slug, response.artifact));
    }).catch(() => {
      // The built-in demo remains available when the local API is not running.
      if (active && slug !== AUDIO_TEMPLATE.slug) setUnavailable(true);
    });
    return () => { active = false; };
  }, [slug]);

  const isVideoArtifact = template.kind === 'VIDEO' || template.kind === 'VIDEO_AUDIO';
  const source = useMemo(() => {
    if (isVideoArtifact) {
      return template.videoAssetId
        ? publicArtifactAssetUrl(slug, template.videoAssetId)
        : template.videoUrl ?? (slug === AUDIO_TEMPLATE.slug ? AUDIO_TEMPLATE.videoUrl : '');
    }
    return template.audioAssetId
      ? publicArtifactAssetUrl(slug, template.audioAssetId)
      : template.audioUrl ?? (slug === AUDIO_TEMPLATE.slug ? AUDIO_TEMPLATE.audioUrl : '');
  }, [isVideoArtifact, slug, template.audioAssetId, template.audioUrl, template.videoAssetId, template.videoUrl]);

  useEffect(() => {
    const media = mediaRef.current;
    if (!media) return;
    media.pause();
    media.currentTime = 0;
    setCurrentTime(0);
    setPlaying(false);
    setDuration(template.duration);
    media.load();
  }, [source, template.duration]);

  const togglePlay = async () => {
    const media = mediaRef.current;
    if (!media) return;
    if (playing) {
      media.pause();
      setPlaying(false);
      return;
    }
    if (media.ended || media.currentTime >= media.duration) media.currentTime = 0;
    try {
      await media.play();
      setPlaying(true);
    } catch {
      setPlaying(false);
    }
  };

  const seek = (value: number) => {
    const media = mediaRef.current;
    if (!media) return;
    media.currentTime = Math.max(0, Math.min(duration, value));
    setCurrentTime(media.currentTime);
  };

  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: template.hero.headline, text: template.card.message, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Closing the native share sheet is not an error for the visitor.
    }
  };

  if (unavailable) {
    return <div className="audio-artifact-empty"><AudioLines size={30} /><h1>Audio no disponible</h1><p>Esta plantilla todavía no está publicada.</p></div>;
  }

  return (
    <div className="audio-artifact">
      {isVideoArtifact ? (
        <div className="audio-artifact__video-stage">
          <video
            ref={mediaRef as RefObject<HTMLVideoElement>}
            src={source || undefined}
            poster="/experiences/audio/patricia-cover.jpg"
            playsInline
            preload="metadata"
            className="audio-artifact__video"
            aria-label="Video sorpresa con audio"
            onLoadedMetadata={(event) => setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : template.duration)}
            onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => { setPlaying(false); setCurrentTime(duration); }}
          />
        </div>
      ) : (
        <audio
          ref={mediaRef as RefObject<HTMLAudioElement>}
          src={source || undefined}
          preload="metadata"
          onLoadedMetadata={(event) => setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : template.duration)}
          onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => { setPlaying(false); setCurrentTime(duration); }}
        />
      )}

      <header className="audio-artifact__hero">
        <div className="audio-artifact__brand" aria-label="Misky Challay">
          <img src="/brand/misky-challay-wordmark.png" alt="Misky Challay" />
        </div>
        <span className="audio-artifact__eyebrow"><AudioLines size={15} /> {template.hero.eyebrow}</span>
        <h1>{template.hero.headline}</h1>
        <p className="audio-artifact__greeting">{template.hero.greeting}</p>
        <p className="audio-artifact__description">{template.hero.description}</p>
      </header>

      <main className="audio-artifact__content">
        <section className="audio-artifact__player" aria-label="Reproductor de audio">
          <div className="audio-artifact__cover">
            <img src="/experiences/audio/patricia-cover.jpg" alt="Torta de celebración Misky Challay" />
            <span className="audio-artifact__cover-badge"><Heart size={14} fill="currentColor" /> Para Patricia</span>
          </div>
          <div className="audio-artifact__player-body">
            <div className="audio-artifact__track-heading"><span>{isVideoArtifact ? 'Video y audio sorpresa' : 'Mensaje de voz'}</span><strong>{formatTime(duration)}</strong></div>
            <div className="audio-artifact__wave" aria-hidden="true">{Array.from({ length: 44 }, (_, index) => <i key={index} style={{ height: `${24 + ((index * 17) % 42)}%` }} />)}</div>
            <input aria-label="Progreso del audio" type="range" min={0} max={Math.max(duration, 1)} step={0.1} value={Math.min(currentTime, duration)} onChange={(event) => seek(Number(event.target.value))} />
            <div className="audio-artifact__time"><span>{formatTime(currentTime)}</span><span>{formatTime(duration)}</span></div>
            <div className="audio-artifact__controls">
              <button type="button" aria-label="Reiniciar audio" onClick={() => seek(0)}><RotateCcw size={18} /></button>
              <button type="button" className="audio-artifact__play" aria-label={playing ? 'Pausar audio' : 'Reproducir audio'} onClick={() => void togglePlay()}>{playing ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}</button>
              <button type="button" aria-label={muted ? 'Activar sonido' : 'Silenciar audio'} onClick={() => { const media = mediaRef.current; if (!media) return; media.muted = !muted; setMuted(media.muted); }}>{muted ? <VolumeX size={18} /> : <Volume2 size={18} />}</button>
              <button type="button" aria-label="Compartir audio" onClick={() => void share()}>{copied ? <Check size={18} /> : <Share2 size={18} />}</button>
            </div>
          </div>
        </section>

        <section className="audio-artifact__dedication">
          <span className="audio-artifact__eyebrow">{template.dedication.eyebrow}</span>
          <h2>{template.dedication.headline}</h2>
          <p>{template.dedication.body}</p>
        </section>

        <section className="audio-artifact__card">
          <div><span className="audio-artifact__eyebrow">Tarjeta con QR</span><h2>{template.card.headline}</h2><p>{template.card.message}</p><strong>{template.card.signature}</strong></div>
          <button type="button" onClick={() => setCardOpen((value) => !value)}>{cardOpen ? 'Ocultar tarjeta' : 'Ver tarjeta'} <span>→</span></button>
        </section>
        {cardOpen && <div className="audio-artifact__card-preview"><p>{template.card.message}</p><strong>{template.card.signature}</strong></div>}
      </main>

      <footer className="audio-artifact__footer"><span>Misky Challay · Un detalle para recordar</span><button type="button" onClick={() => void share()}>{copied ? <Check size={14} /> : <Copy size={14} />} Compartir enlace</button></footer>
    </div>
  );
}

