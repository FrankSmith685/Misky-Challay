import { ChevronDown, Sparkles, Trash2 } from 'lucide-react';
import { QuantityStepper } from '@components/ui/QuantityStepper';
import { ResponsiveImage } from '@components/common/ResponsiveImage';
import { formatCurrency } from '@lib/format';
import type { CartItem } from '@/types/domain';
import { cleanCakeText } from '@features/cakes/utils/cakeText';
import { CART_ITEM_THUMBNAIL_SIZES, compactCartVariantName } from '@features/cart/utils/cartPresentation';

type ReferenceImage = {
  src: string;
  label: string;
  alt: string;
};

export function CheckoutItems({
  items,
  disabled,
  onQuantity,
  onRemove,
}: {
  items: CartItem[];
  disabled: boolean;
  onQuantity: (id: string, quantity: number) => void;
  onRemove: (id: string) => void;
}) {
  return (
    <ul className="min-w-0 divide-y divide-line" aria-label="Productos del pedido">
      {items.map((item) => {
        const specialInstructions = cleanCakeText(
          item.specialInstructions?.replace(/^(Descripción del diseño|Indicaciones): /, ''),
          true,
        );
        const approvedDesign = cleanCakeText(item.approvedDesignSummary, true);
        const inscription = cleanCakeText(item.designDetails?.inscription);
        const occasion = cleanCakeText(item.designDetails?.occasion);
        const finish = cleanCakeText(item.designDetails?.finish);
        const selectionSummary = item.selections.map((choice) => choice.optionName).join(', ');
        const detailLines = [specialInstructions, approvedDesign, inscription, occasion, finish].filter(Boolean);
        const referenceImages: ReferenceImage[] = [
          item.referenceDataUrl
            ? { src: item.referenceDataUrl, label: 'Foto subida', alt: 'Referencia de la torta' }
            : null,
          item.cakeAiProposal?.dataUrl || item.archivedAiProposalDataUrl
            ? {
                src: item.cakeAiProposal?.dataUrl ?? item.archivedAiProposalDataUrl!,
                label: 'Propuesta con IA',
                alt: 'Propuesta de diseño',
              }
            : null,
        ].filter((image): image is ReferenceImage => image !== null);
        const hasPersonalization = detailLines.length > 0 || referenceImages.length > 0;

        return (
          <li
            key={item.id}
            className="grid min-w-0 grid-cols-[72px_minmax(0,1fr)] gap-x-3 gap-y-2 py-4 first:pt-0 sm:grid-cols-[80px_minmax(0,1fr)]"
          >
            <ResponsiveImage
              src={item.imageUrl || '/images/cakes/custom.svg'}
              sizes={CART_ITEM_THUMBNAIL_SIZES}
              variant="thumbnail"
              alt=""
              className="row-span-3 size-[72px] rounded-card bg-surface-muted object-cover sm:size-20"
            />
            <div className="min-w-0">
              <p className="line-clamp-2 text-[15px] font-bold leading-5 text-ink" title={item.name}>
                {item.name}
              </p>
              <p className="mt-1 break-words text-xs leading-5 text-ink-muted">
                {compactCartVariantName(item.variantName)}
              </p>
              {item.selections.length > 0 && (
                <p className="mt-1 text-xs font-semibold text-brand-700">
                  Personalizada · {item.selections.length} opciones
                </p>
              )}
            </div>
            <span className="col-start-2 text-[16px] font-bold tabular-nums text-brand-800">
              {formatCurrency(item.lineTotal)}
            </span>
            <div className="col-start-2 flex flex-wrap items-center justify-between gap-2">
              {item.designQuoteId ? (
                <span className="text-xs text-ink-muted">Cantidad: {item.quantity}</span>
              ) : (
                <QuantityStepper
                  size="touch"
                  value={item.quantity}
                  onChange={(quantity) => onQuantity(item.id, quantity)}
                  max={20}
                  disabled={disabled}
                  ariaLabel={item.name}
                />
              )}
              <button
                type="button"
                disabled={disabled}
                onClick={() => onRemove(item.id)}
                aria-label={`Quitar ${item.name}`}
                className="grid size-11 place-items-center rounded-lg text-ink-muted hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
              >
                <Trash2 className="size-4" />
              </button>
            </div>
            {hasPersonalization && (
              <details className="group col-span-2 rounded-field border border-line bg-surface-muted/45 text-xs text-ink-muted">
                <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 px-3 font-bold text-brand-800 [&::-webkit-details-marker]:hidden">
                  <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                    <Sparkles className="size-3.5 shrink-0 text-brand-600" />
                    <span className="truncate">Ver personalización</span>
                  </span>
                  <ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180" />
                </summary>
                <div className="grid gap-3 border-t border-line px-3 py-3">
                  {selectionSummary && (
                    <section className="rounded-card border border-line bg-white p-3" aria-label="Opciones elegidas">
                      <h3 className="text-xs font-bold text-ink">Opciones elegidas</h3>
                      <p className="mt-1 text-xs leading-5 text-ink-muted">{selectionSummary}</p>
                    </section>
                  )}
                  {detailLines.length > 0 && (
                    <section className="rounded-card border border-line bg-white p-3" aria-label="Indicaciones de la torta">
                      <h3 className="text-xs font-bold text-ink">Indicaciones</h3>
                      <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-5 text-ink-muted">
                        {detailLines.join('\n')}
                      </p>
                    </section>
                  )}
                  {referenceImages.length > 0 && (
                    <section className="rounded-card border border-line bg-white p-3" aria-label="Referencias visuales">
                      <h3 className="text-xs font-bold text-ink">Referencias visuales</h3>
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        {referenceImages.map((image) => (
                          <figure key={image.label} className="overflow-hidden rounded-card border border-line bg-surface-muted/40">
                            <img src={image.src} alt={image.alt} className="aspect-[4/3] w-full object-cover" />
                            <figcaption className="px-2 py-1.5 text-[10px] font-semibold text-ink-muted">{image.label}</figcaption>
                          </figure>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              </details>
            )}
          </li>
        );
      })}
    </ul>
  );
}
