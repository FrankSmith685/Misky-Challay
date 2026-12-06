import { useState } from 'react';
import { Download, Image as ImageIcon, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { CakeCompositionIllustration, type CakeIllustrationExtra } from './CakeCompositionIllustration';

export interface CakeVisualPreviewProps {
  flavor: string;
  filling: string;
  addons: string;
  description?: string;
  sizeLabel: string;
  servings?: number | null;
  diameterCm?: number | null;
  servingsLabel?: string | null;
  extras?: CakeIllustrationExtra[];
  illustrationOnly?: boolean;
  referenceDataUrl?: string | null;
  generatedDataUrl?: string | null;
  generating?: boolean;
  canGenerate?: boolean;
  generationError?: string;
  onGenerate?: () => void;
  onSignIn?: () => void;
  quotaMessage?: string;
  phase?: 'incomplete' | 'idle' | 'waiting' | 'generating' | 'ready' | 'error' | 'unavailable';
  finishingPrevious?: boolean;
  proposalOutdated?: boolean;
}

export const CakeVisualPreview = ({ flavor, filling, addons, description = '', sizeLabel, servings, diameterCm, servingsLabel, extras = [], illustrationOnly = false, referenceDataUrl, generatedDataUrl, generating, canGenerate = true, generationError, onGenerate, onSignIn, quotaMessage, phase, finishingPrevious = false, proposalOutdated = false }: CakeVisualPreviewProps) => {
  const [referenceView, setReferenceView] = useState<string | null>(null);
  const comparing = Boolean(!illustrationOnly && referenceDataUrl && referenceView === referenceDataUrl);
  const showGenerated = Boolean(!illustrationOnly && generatedDataUrl);
  const presentation = servingsLabel ? `${sizeLabel} · ${servingsLabel}` : sizeLabel;
  const selectedExtras = extras.map(({ name, quantity }) => quantity > 1 ? `${name} ×${quantity}` : name).join(', ');
  const brief = description.trim();
  const status = generationError || (phase === 'unavailable' ? 'La IA no está disponible ahora. La ilustración sigue tus elecciones.' : finishingPrevious ? 'La propuesta anterior sigue en proceso. Puedes seguir eligiendo y actualizarla cuando termine.' : generating ? phase === 'waiting' ? 'Preparando tu propuesta…' : brief ? 'La IA está incorporando tu descripción y tu combinación al diseño…' : referenceDataUrl ? 'La IA está adaptando tu referencia a la combinación…' : 'La IA está creando tu propuesta…' : generatedDataUrl ? brief ? 'Propuesta con IA basada en tus opciones y tu descripción; el acabado se confirma contigo.' : 'Propuesta con IA según tus elecciones; el acabado se confirma contigo.' : !flavor || !filling ? 'Elige bizcocho y relleno. Verás aquí cómo cambia tu combinación.' : proposalOutdated ? 'Cambiaste tus opciones o tu descripción. Pulsa Actualizar propuesta con IA para incluir los cambios.' : brief ? 'La IA usará tu descripción, tu foto y tus opciones al pulsar Generar propuesta con IA.' : 'La ilustración cambia al instante. Genera tu propuesta con IA cuando termines de elegir.');
  return <section className="mt-4 overflow-hidden rounded-xl border border-line bg-white" aria-label="Vista previa de tu torta" data-preview-phase={illustrationOnly ? 'illustration' : phase ?? (generatedDataUrl ? 'ready' : 'incomplete')}>
    <div className="flex items-center justify-between gap-2 px-3.5 py-3"><div><h3 className="text-xs font-bold text-ink">Así va tu torta</h3><p className="mt-0.5 text-label-xs text-ink-muted">Tu combinación, paso a paso</p></div><span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2 py-1 text-label-xs font-semibold text-brand-700"><Sparkles className="size-3" />{showGenerated ? 'Con IA' : 'Vista en vivo'}</span></div>
    {!illustrationOnly && referenceDataUrl && <div className="flex gap-1 border-t border-line px-3 py-2" aria-label="Comparar propuesta y referencia">{[false, true].map((photo) => <button key={String(photo)} type="button" aria-pressed={comparing === photo} onClick={() => setReferenceView(photo ? referenceDataUrl : null)} className={`min-h-8 rounded-card px-3 text-label font-semibold ${comparing === photo ? 'bg-brand-50 text-brand-800' : 'text-ink-muted hover:bg-surface-muted'}`}>{photo ? 'Tu referencia' : 'Tu propuesta'}</button>)}</div>}
    <div className="relative overflow-hidden bg-[#f7f3ed]">
      {comparing ? <img src={referenceDataUrl!} alt="Foto original que guía el estilo de tu propuesta" className="aspect-[3/2] w-full object-contain p-3" /> : showGenerated ? <img src={generatedDataUrl!} alt={`Propuesta con IA: bizcocho de ${flavor}, relleno de ${filling}${addons ? ` y complementos ${addons}` : ''}${brief ? `. Diseño solicitado: ${brief}` : ''}`} className="aspect-[3/2] w-full object-contain" /> : (
        <CakeCompositionIllustration
          flavor={flavor}
          filling={filling}
          sizeLabel={presentation}
          servings={servings}
          diameterCm={diameterCm}
          description={description}
          extras={extras}
        />
      )}
      <span className={`absolute rounded-full bg-white/95 px-2 py-1 text-label-xs font-medium text-ink-muted shadow-sm ${illustrationOnly ? 'left-2 top-2' : 'bottom-2 right-2'}`}>
        {illustrationOnly ? 'Ilustración referencial' : comparing ? 'Referencia original' : showGenerated ? 'Propuesta con IA · ilustrativa' : 'Ilustración de tu combinación'}
      </span>
    </div>
    {illustrationOnly ? (
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 px-3.5 py-3 text-label leading-4" aria-live="polite">
        <div className="col-span-2 flex flex-wrap gap-x-2"><dt className="font-semibold text-ink">Tamaño</dt><dd className="text-ink-muted">{presentation}</dd></div>
        <div className="min-w-0"><dt className="font-semibold text-ink">Bizcocho</dt><dd className="mt-0.5 break-words text-ink-muted">{flavor || 'Por elegir'}</dd></div>
        <div className="min-w-0"><dt className="font-semibold text-ink">Relleno</dt><dd className="mt-0.5 break-words text-ink-muted">{filling || 'Por elegir'}</dd></div>
        {selectedExtras && <div className="col-span-2 min-w-0"><dt className="font-semibold text-ink">Complementos</dt><dd className="mt-0.5 break-words text-ink-muted">{selectedExtras}</dd></div>}
      </dl>
    ) : (
      <div className="space-y-1 px-3.5 py-3 text-label leading-4 text-ink-muted"><p className="sr-only">Tamaño: {sizeLabel}</p><p><span className="font-semibold text-ink">Bizcocho:</span> {flavor || 'Por elegir'}</p><p><span className="font-semibold text-ink">Relleno:</span> {filling || 'Por elegir'}</p>{addons && <p className="line-clamp-2"><span className="font-semibold text-ink">Complementos aparte:</span> {addons}</p>}{brief && <p className="line-clamp-2"><span className="font-semibold text-ink">Tu diseño:</span> {brief}</p>}{referenceDataUrl && <p className="flex items-center gap-1 pt-1 text-label-xs text-brand-700"><ImageIcon className="size-3 shrink-0" />{brief ? 'Tu descripción personaliza el diseño de la foto.' : 'Tu foto guía la forma y la decoración.'}</p>}</div>
    )}
    {!illustrationOnly && <div className="border-t border-line bg-surface-muted/40 px-3.5 py-3">
      <p role="status" aria-live="polite" className={`flex items-start gap-2 text-label-xs leading-4 ${generationError ? 'text-amber-800' : 'text-ink-muted'}`}>{(generating || finishingPrevious) && <Loader2 className="mt-0.5 size-3 shrink-0 animate-spin text-brand-700" />}<span>{status}</span></p>
      {quotaMessage && <p className="mt-2 text-label-xs text-ink-muted">{quotaMessage}</p>}
      {onGenerate && <div className="mt-2 flex gap-2"><button type="button" disabled={!onSignIn && (generating || finishingPrevious || !canGenerate || Boolean(generatedDataUrl))} onClick={onSignIn ?? onGenerate} className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-card border border-brand-200 bg-white px-2 text-label font-semibold text-brand-800 disabled:opacity-50">{generating || finishingPrevious ? <Loader2 className="size-3.5 animate-spin" /> : proposalOutdated || generationError ? <RefreshCw className="size-3.5" /> : <Sparkles className="size-3.5" />}{onSignIn ? 'Ingresar para generar' : finishingPrevious ? 'Terminando propuesta anterior…' : generating ? 'Generando propuesta…' : generationError || phase === 'unavailable' ? 'Reintentar con IA' : generatedDataUrl ? 'Propuesta actualizada' : proposalOutdated ? 'Actualizar propuesta con IA' : 'Generar propuesta con IA'}</button>{generatedDataUrl && <a href={generatedDataUrl} download={`mi-torta-propuesta.${generatedDataUrl.startsWith('data:image/jpeg') ? 'jpg' : generatedDataUrl.startsWith('data:image/webp') ? 'webp' : 'png'}`} aria-label="Guardar propuesta como imagen" className="inline-flex min-h-10 items-center justify-center rounded-card border border-line bg-white px-2 text-ink-muted"><Download className="size-3.5" /></a>}</div>}
    </div>}
  </section>;
};
