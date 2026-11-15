import { Share2 } from 'lucide-react';
import { useParams } from 'react-router-dom';
import AudioArtifactApp from './audio-artifact/AudioArtifactApp';
import './audio-artifact/index.css';

export default function AudioArtifactPage() {
  const { slug = 'audio-patricia' } = useParams();
  return (
    <section className="w-full" aria-label="Artefacto audiovisual con QR">
      <div className="mx-auto w-full max-w-[100rem]">
        <AudioArtifactApp slug={slug} />
        <p className="flex items-center justify-center gap-2 px-4 py-3 text-center text-xs text-ink-muted"><Share2 size={13} aria-hidden="true" /> Experiencia directa desde un enlace QR.</p>
      </div>
    </section>
  );
}

