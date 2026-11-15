import { useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, Check, Copy, Pause, Play, RotateCcw, Share2, Volume2, VolumeX } from 'lucide-react';
import './audio-artifact/index.css';
import { experiencesApi, publicArtifactAssetUrl } from './experiences.service';

const TRACKS = [
  { id: 'confi-01', title: 'Audio de la confi 1', source: '/experiences/audio/confi-01.mp3' },
  { id: 'confi-02', title: 'Audio de la confi 2', source: '/experiences/audio/confi-02.mp3' },
];
const formatTime = (seconds: number) => !Number.isFinite(seconds) || seconds < 0 ? '0:00' : `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

function ConfiAudioArtifactApp({ tracks }: { tracks: typeof TRACKS }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [trackIndex, setTrackIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [copied, setCopied] = useState(false);
  const track = tracks[trackIndex] ?? tracks[0];
  const progress = useMemo(() => Math.min(currentTime, duration || 1), [currentTime, duration]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    audio.currentTime = 0;
    setCurrentTime(0);
    setPlaying(false);
    setDuration(0);
    audio.load();
  }, [track.source]);

  const selectTrack = (index: number) => setTrackIndex(index);
  const togglePlay = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) { audio.pause(); setPlaying(false); return; }
    if (audio.ended) audio.currentTime = 0;
    try { await audio.play(); setPlaying(true); } catch { setPlaying(false); }
  };
  const seek = (value: number) => { const audio = audioRef.current; if (!audio) return; audio.currentTime = value; setCurrentTime(value); };
  const share = async () => {
    const url = window.location.href;
    try { if (navigator.share) { await navigator.share({ title: 'Audios de la confi', url }); return; } await navigator.clipboard.writeText(url); setCopied(true); window.setTimeout(() => setCopied(false), 2200); } catch { /* cerrar compartir no es un error */ }
  };

  return (
    <div className="audio-artifact">
      <audio ref={audioRef} src={track.source} preload="metadata" onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)} onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); setCurrentTime(duration); }} />
      <header className="audio-artifact__hero">
        <div className="audio-artifact__brand" aria-label="Misky Challay">
          <img src="/brand/misky-challay-wordmark.png" alt="Misky Challay" />
        </div>
        <span className="audio-artifact__eyebrow"><AudioLines size={15} /> Misky Challay · Experiencia QR</span>
        <h1>Audios de la confi</h1>
        <p className="audio-artifact__greeting">Dos mensajes para escuchar desde tu celular</p>
        <p className="audio-artifact__description">Selecciona una pista, toca reproducir y comparte este enlace con quien necesite escucharlos.</p>
      </header>
      <main className="audio-artifact__content">
        <section className="audio-artifact__player" aria-label="Reproductor de audios de la confi">
          <div className="audio-artifact__cover"><img src="/experiences/audio/patricia-cover.jpg" alt="Misky Challay" /><span className="audio-artifact__cover-badge"><AudioLines size={14} /> Audios</span></div>
          <div className="audio-artifact__player-body">
            <div className="audio-artifact__track-heading"><span>{track.title}</span><strong>{formatTime(duration)}</strong></div>
            <div className="audio-artifact__wave" aria-hidden="true">{Array.from({ length: 44 }, (_, index) => <i key={index} style={{ height: `${24 + ((index * 17) % 42)}%` }} />)}</div>
            <input aria-label="Progreso del audio" type="range" min={0} max={Math.max(duration, 1)} step={0.1} value={progress} onChange={(e) => seek(Number(e.target.value))} />
            <div className="audio-artifact__time"><span>{formatTime(currentTime)}</span><span>{formatTime(duration)}</span></div>
            <div className="audio-artifact__controls"><button type="button" aria-label="Reiniciar audio" onClick={() => seek(0)}><RotateCcw size={18} /></button><button type="button" className="audio-artifact__play" aria-label={playing ? 'Pausar audio' : 'Reproducir audio'} onClick={() => void togglePlay()}>{playing ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}</button><button type="button" aria-label={muted ? 'Activar sonido' : 'Silenciar audio'} onClick={() => { const audio = audioRef.current; if (!audio) return; audio.muted = !muted; setMuted(audio.muted); }}>{muted ? <VolumeX size={18} /> : <Volume2 size={18} />}</button><button type="button" aria-label="Compartir audios" onClick={() => void share()}>{copied ? <Check size={18} /> : <Share2 size={18} />}</button></div>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">{tracks.map((item, index) => <button key={item.id} type="button" onClick={() => selectTrack(index)} className={`rounded-field border px-3 py-2 text-left text-xs font-semibold transition ${index === trackIndex ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-line bg-white text-ink-muted hover:border-brand-300'}`}><span className="block">{item.title}</span><span className="mt-1 block text-[11px] font-normal">Toca para seleccionar</span></button>)}</div>
          </div>
        </section>
        <section className="audio-artifact__dedication"><span className="audio-artifact__eyebrow">Acceso directo con QR</span><h2>Escucha ambos audios sin buscar en la web.</h2><p>Comparte el código QR para que la persona pueda abrir esta lista directamente desde su teléfono.</p></section>
      </main>
      <footer className="audio-artifact__footer"><span>Misky Challay · Audios de la confi</span><button type="button" onClick={() => void share()}>{copied ? <Check size={14} /> : <Copy size={14} />} Compartir enlace</button></footer>
    </div>
  );
}

export default function ConfiAudioArtifactPage() {
  const [tracks, setTracks] = useState(TRACKS);
  useEffect(() => {
    let active = true;
    void Promise.all(['audio-abril', 'audio-gian-franco'].map((slug) => experiencesApi.artifact(slug)))
      .then((responses) => {
        if (!active) return;
        setTracks(responses.map((response, index) => {
          const artifact = response.artifact;
          const fallback = TRACKS[index];
          return {
            id: fallback.id,
            title: artifact?.recipient ? `Audio para ${artifact.recipient}` : fallback.title,
            source: artifact?.audioAssetId ? publicArtifactAssetUrl(response.template.slug ?? (index === 0 ? 'audio-abril' : 'audio-gian-franco'), artifact.audioAssetId) : artifact?.audioUrl || fallback.source,
          };
        }));
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);
  return <section aria-label="Audios de la confi"><ConfiAudioArtifactApp tracks={tracks} /></section>;
}

