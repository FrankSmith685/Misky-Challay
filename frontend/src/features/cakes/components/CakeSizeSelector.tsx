import { Check, Package } from 'lucide-react';
import { Input } from '@components/ui/Input';
import { formatCurrency } from '@lib/format';
import { saleContentLabel, isGroupedSaleFormat } from '@features/catalog/salePresentation';
import type { ProductDetail } from '@features/catalog/types';
import type { CakeCustomServings, CakeSizeGuide } from '../cakes.service';
import { CakeCustomServingsChoice } from './CakeCustomServingsChoice';
import { CakeSizeIllustration } from './CakeSizeIllustration';

export const cakeSizeName = (name: string) =>
  name.replace(/\s*[·–-]\s*\d+(?:\s*[–-]\s*\d+)?\s*porciones.*$/i, '').trim();

/** Reserves the same card space while the saved size selection is restored. */
export const CakeSizeSelectorSkeleton = ({ count = 3, wideColumns = false }: { count?: number; wideColumns?: boolean }) => (
  <div role="status" aria-label="Cargando tamaños" aria-busy="true" className={`grid grid-cols-2 gap-3 sm:gap-4 ${wideColumns ? 'lg:grid-cols-3' : ''}`}>
    <span className="sr-only">Cargando tamaños y tu selección guardada…</span>
    {Array.from({ length: count }, (_, index) => (
      <div key={index} aria-hidden="true" className="cake-size-card animate-pulse border-line bg-surface-muted/60">
        <span className="flex w-full items-start justify-between gap-2">
          <span className="cake-size-art bg-surface-muted" />
          <span className="size-5 rounded-full bg-surface-muted" />
        </span>
        <span className="mt-2 block h-4 w-3/5 rounded bg-surface-muted sm:mt-3" />
        <span className="mt-2 block h-3 w-2/5 rounded bg-surface-muted" />
        <span className="mt-auto w-full border-t border-line pt-2.5 sm:pt-3">
          <span className="block h-5 w-1/2 rounded bg-surface-muted" />
          <span className="mt-2 block h-3 w-4/5 rounded bg-surface-muted" />
        </span>
      </div>
    ))}
  </div>
);

export const CakeSizeSelector = ({
  variants,
  variantId,
  rule,
  sizeGuides,
  quoteRange,
  customSelected,
  customServings,
  customValid,
  customLabel,
  onVariantChange,
  onCustomSelect,
  onServingsChange,
  onRequestQuote,
  isCake = true,
  wideColumns = false,
}: {
  isCake?: boolean;
  wideColumns?: boolean;
  variants: ProductDetail['variants'];
  variantId: number | null;
  rule?: CakeCustomServings | null;
  sizeGuides?: CakeSizeGuide[];
  quoteRange?: { min: number; max: number };
  customSelected: boolean;
  customServings: string;
  customValid: boolean;
  customLabel?: string;
  onVariantChange: (id: number) => void;
  onCustomSelect: () => void;
  onServingsChange: (value: string) => void;
  onRequestQuote: () => void;
}) => {
  const customBase = variants.find((variant) => variant.id === rule?.baseVariantId);
  const startingPrice =
    rule?.enabled && customBase?.servingSize
      ? customBase.basePrice +
        (rule.minServings - Number(customBase.servingSize)) * rule.pricePerExtraServing
      : undefined;
  const count = Number(customServings);
  const standardGuide = customSelected && Number.isSafeInteger(count)
    ? sizeGuides?.find((guide) => count >= guide.minServings && count <= guide.maxServings)
    : undefined;
  const standardVariant = standardGuide ? variants.find((variant) => variant.id === standardGuide.variantId) : undefined;
  const servingsError =
    customSelected && !customValid && rule?.enabled
      ? !customServings.trim()
        ? 'Ingresa cuántas porciones necesitas.'
        : count > rule.maxServings
          ? `El límite es de ${rule.maxServings} porciones. Reduce la cantidad para continuar.`
          : !Number.isSafeInteger(count)
            ? 'Ingresa un número entero de porciones.'
            : standardVariant
              ? `Esta cantidad corresponde a ${cakeSizeName(standardVariant.name)}. Selecciona ese tamaño.`
              : `Ingresa al menos ${rule.minServings} porciones para esta opción.`
      : undefined;
  return (
    <>
      <div
        className={`grid grid-cols-2 gap-3 sm:gap-4 ${wideColumns && variants.length >= 3 ? 'lg:grid-cols-3' : ''}`}
        role="radiogroup"
        aria-label={isCake ? 'Tamaño de la torta' : 'Presentación del producto'}
      >
        {variants.map((variant, index) => {
          const selected = !customSelected && variantId === variant.id;
          const rawGuide = sizeGuides?.find((entry) => entry.variantId === variant.id);
          const guide = rawGuide && (rawGuide.minServings !== rawGuide.maxServings || rawGuide.diameterCm !== null) ? rawGuide : undefined;
          return (
            <button
              key={variant.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onVariantChange(variant.id)}
              className="cake-size-card"
            >
              <span className="flex w-full items-start justify-between gap-2">
                <span className="cake-size-art">
                  {isCake ? (
                    <CakeSizeIllustration
                      size={
                        variants.length === 1
                          ? 'medium'
                          : index === 0
                            ? 'small'
                            : index === variants.length - 1
                              ? 'large'
                              : 'medium'
                      }
                    />
                  ) : (
                    <Package className="size-6" strokeWidth={1.5} />
                  )}
                </span>
                <span className="cake-choice-mark">
                  {selected && <Check className="size-3.5" strokeWidth={3} />}
                </span>
              </span>
              <span className="mt-2 block text-sm font-bold leading-5 text-ink sm:mt-3 sm:text-base">
                {guide?.diameterCm
                  ? `${guide.diameterCm} cm`
                  : isCake
                    ? cakeSizeName(variant.name)
                    : variant.name}
              </span>
              {guide?.diameterCm && (
                <span className="mt-0.5 block text-label-xs leading-4 text-ink-muted sm:text-label">
                  {cakeSizeName(variant.name)}
                </span>
              )}
              <span className="mt-auto w-full border-t border-line pt-2.5 sm:pt-3">
                <span className="flex items-baseline gap-1">
                  {isGroupedSaleFormat(variant.saleFormat) ? <span className="text-sm font-semibold text-ink">{saleContentLabel(variant)}</span> : <>
                  <span className="cake-size-value cake-price text-title-sm font-semibold leading-none text-ink sm:text-2xl">
                    {guide
                      ? `${guide.minServings}–${guide.maxServings}`
                      : variant.servingSize || '—'}
                  </span>
                  <span className="text-label-xs text-ink-muted sm:text-label">
                    {variant.servingUnit ?? 'porciones'}
                  </span>
                  </>}
                </span>
                <span className="mt-1 flex items-baseline justify-between gap-2">
                  <span className="text-label-xs text-ink-muted">Desde</span>
                  <span className="cake-size-price cake-price text-sm font-bold whitespace-nowrap text-ink">
                    {formatCurrency(variant.basePrice)}
                  </span>
                </span>
              </span>
            </button>
          );
        })}
        {rule && (
          <CakeCustomServingsChoice
            rule={rule}
            selected={customSelected}
            startingPrice={startingPrice}
            label={customLabel}
            className={variants.length > 2 && variants.length % 2 === 0 ? 'col-span-2' : undefined}
            onSelect={rule.enabled ? onCustomSelect : onRequestQuote}
          />
        )}
      </div>
      {quoteRange && (
        <div className="mt-3">
          <CakeCustomServingsChoice
            rule={null}
            quoteRange={quoteRange}
            selected={false}
            onSelect={onRequestQuote}
          />
        </div>
      )}
      {customSelected && rule?.enabled && (
        <div className="cake-custom-servings-panel mt-5 p-4 sm:p-5">
          <div className="grid gap-4 sm:grid-cols-[1fr_180px] sm:items-center">
            <div>
              <h3 className="text-sm font-semibold text-ink">Otra cantidad de porciones</h3>
              <p className="mt-1 text-sm leading-6 text-ink-muted">
                Los tamaños estándar llegan hasta {rule.minServings - 1} porciones. Cada porción adicional
                a la presentación base suma {formatCurrency(rule.pricePerExtraServing)} y el precio se actualiza con la cantidad que elijas.
              </p>
            </div>
            <Input
              id="custom-cake-servings"
              label="Número de porciones"
              type="number"
              min={rule.minServings}
              step={1}
              inputMode="numeric"
              value={customServings}
              onChange={(event) => onServingsChange(event.target.value)}
              error={servingsError}
            />
          </div>
        </div>
      )}
    </>
  );
};
