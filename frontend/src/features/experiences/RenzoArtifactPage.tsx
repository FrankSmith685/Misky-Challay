import { Share2 } from 'lucide-react';
import { useParams } from 'react-router-dom';
import RenzoArtifactApp from './renzo-artifact/App';
import './renzo-artifact/index.css';

export default function RenzoArtifactPage() {
  const { slug = 'renzo' } = useParams();
  return (
    <section aria-label="Artefacto web de Renzo">
      <div className="mx-auto w-full max-w-[96rem]">
        <div className="overflow-hidden rounded-card border border-line shadow-e3">
          <RenzoArtifactApp slug={slug} />
        </div>
        <p className="mt-3 flex items-center justify-center gap-2 text-center text-xs text-ink-muted">
          <Share2 size={13} aria-hidden="true" />
          Esta es una experiencia web de prueba; el QR abre esta misma página desde un dominio público.
        </p>
      </div>
    </section>
  );
}
