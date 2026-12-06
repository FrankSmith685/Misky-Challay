import { useEffect, useState } from 'react';
import { Input } from '@components/ui/Input';
import { Select, SelectOption } from '@components/ui/Select';
import { PRESENTATION_UNITS, type ProductFamily } from '@features/catalog/pastry';
import { SALE_FORMATS, SALE_PACKAGES, isGroupedSaleFormat, suggestedSaleFormats, contentUnitLabel, saleContentLabel, type SaleFormat } from '@features/catalog/salePresentation';
import { formatCurrency } from '@lib/format';
import { PRODUCT_PROFILES, PROFILE_KINDS, PRESENTATION_KINDS, profileFor, initialPresentation, presentationContent, presentationError, type ProductProfile, type Presentation } from '@features/catalog/productProfiles';

interface SaleValues {
  name: string;
  price: string | number;
  quantity: string | number;
  unit: string;
  saleFormat?: SaleFormat | null;
  presentationJson?: Presentation | null;
}
interface ProductSaleFieldsProps {
  family: ProductFamily;
  productProfile?: ProductProfile | null;
  value: SaleValues;
  onChange: (patch: Partial<SaleValues>) => void;
  errors?: Partial<Record<'name' | 'price' | 'quantity', string>>;
  disabled?: boolean;
}
const SALE_EXAMPLES: Record<ProductProfile, string> = {
  CAKE: 'Torta de 12 porciones', DESSERT: 'Postre individual', NOUGAT: 'Turrón de 500 g',
  KEKE: 'Keke de naranja entero', BITES: 'Bocadito individual', SLICE: 'Fatia de chocolate',
};

/** La presentación describe el producto; el formato indica cuántas piezas se venden juntas. */
export const ProductSaleFields = ({ family, productProfile, value, onChange, errors = {}, disabled = false }: ProductSaleFieldsProps) => {
  const profile = profileFor({ family, productProfile });
  const presentation = value.presentationJson;
  const packaged = isGroupedSaleFormat(value.saleFormat);
  const packaging = isGroupedSaleFormat(value.saleFormat) ? SALE_PACKAGES[value.saleFormat] : null;
  const container = packaging?.name ?? 'presentación';
  const legacyBoxes = value.unit === 'cajas' && !value.saleFormat;
  const byPortions = family === 'CAKE' && value.unit === 'porciones';
  const measured = presentation?.kind === 'WEIGHT' || presentation?.kind === 'CUP';
  const [otherFormats, setOtherFormats] = useState(false);
  const [contentOpen, setContentOpen] = useState(Number(value.quantity) !== 1 || value.unit !== 'unidades');
  const [detailsOpen, setDetailsOpen] = useState(Boolean(presentation?.flavor || presentation?.diameterCm || !measured && presentation?.netQuantity));
  const suggested = suggestedSaleFormats(profile, presentation?.kind);
  const formats = [...suggested, ...(Object.keys(SALE_FORMATS) as SaleFormat[]).filter(format => !suggested.includes(format))]
    .filter(format => otherFormats || suggested.includes(format) || format === value.saleFormat);
  const editPresentation = (patch: Partial<Presentation>) => {
    const next = { ...(presentation ?? initialPresentation(profile)), ...patch };
    onChange({ presentationJson: next, ...presentationContent(profile, next, value.saleFormat) });
  };
  const changeKind = (kind: Presentation['kind']) => {
    const allowedUnits = kind === 'CUP' ? ['ml', 'l'] : kind === 'WEIGHT' ? ['g', 'kg'] : ['g', 'kg', 'ml', 'l'];
    const keepWeight = presentation?.netUnit && allowedUnits.includes(presentation.netUnit);
    editPresentation({ kind,
      servings: profile === 'CAKE' && ['WHOLE', 'HALF', 'MINI'].includes(kind) ? presentation?.servings ?? null : null,
      diameterCm: null,
      netQuantity: keepWeight ? presentation?.netQuantity : null,
      netUnit: keepWeight ? presentation?.netUnit : null,
    });
  };
  useEffect(() => { setOtherFormats(false); }, [profile]);
  useEffect(() => { if (errors.quantity) setContentOpen(true); }, [errors.quantity]);
  useEffect(() => {
    if (presentation?.flavor || presentation?.diameterCm || !measured && presentation?.netQuantity) setDetailsOpen(true);
  }, [presentation?.flavor, presentation?.diameterCm, presentation?.netQuantity, measured]);

  const quantity = Number(value.quantity);
  const price = Number(value.price);
  const validationError = presentationError(profile, presentation, value.saleFormat);
  const content = saleContentLabel({ saleFormat: value.saleFormat, servingSize: quantity, servingUnit: value.unit, presentationJson: presentation });
  const example = packaged ? `${SALE_FORMATS[value.saleFormat!]} de ${profile === 'BITES' ? '24 bocaditos' : presentation?.kind === 'CUP' ? '6 vasos' : '6 unidades'}` : SALE_EXAMPLES[profile];
  const unitHint = profile === 'CAKE' && (!presentation || ['WHOLE', 'HALF', 'MINI'].includes(presentation.kind))
    ? 'Se vende una torta. La caja de transporte no cambia este formato; las porciones indican su rendimiento.'
    : presentation?.kind === 'WEIGHT' ? 'Se vende una presentación con el peso indicado.' : 'Se vende una pieza o recipiente por compra de esta opción.';
  const weightFields = presentation && <>
    <Input label={presentation.kind === 'CUP' ? `Volumen por vaso (${presentation.netUnit === 'l' ? 'l' : 'ml'})` : packaged ? 'Peso o volumen por pieza' : 'Peso o volumen neto'} shrinkLabel type="number" min="0.01" max="100000" step="0.01"
      value={presentation.netQuantity ?? ''} disabled={disabled} onChange={event => editPresentation({ netQuantity: event.target.value ? Number(event.target.value) : null, netUnit: event.target.value ? presentation.netUnit ?? (presentation.kind === 'CUP' ? 'ml' : 'g') : null })}
      hint={presentation.kind === 'WEIGHT' ? 'Indica el peso real de cada pieza, en gramos o kilogramos.' : presentation.kind === 'CUP' ? 'Volumen de un vaso. La cantidad de vasos se indica por separado.' : 'Opcional. Corresponde a cada pieza, independientemente del rendimiento.'} />
    <Select label="Unidad del peso o volumen" value={presentation.netUnit ?? (presentation.kind === 'CUP' ? 'ml' : 'g')} disabled={disabled || !presentation.netQuantity} onChange={event => editPresentation({ netUnit: event.target.value as Presentation['netUnit'] })}>
      {presentation.kind !== 'CUP' && <SelectOption value="g">Gramos</SelectOption>}
      {presentation.kind !== 'CUP' && <SelectOption value="kg">Kilogramos</SelectOption>}
      {presentation.kind !== 'WEIGHT' && <SelectOption value="ml">Mililitros</SelectOption>}
      {presentation.kind !== 'WEIGHT' && <SelectOption value="l">Litros</SelectOption>}
    </Select>
  </>;

  return <div className="grid min-w-0 gap-4">
    <Input label="¿Qué vas a vender?" shrinkLabel value={value.name} maxLength={80} disabled={disabled} error={errors.name} placeholder={example}
      hint="Describe lo que recibirá el cliente. Este nombre aparecerá en la tienda." onChange={event => onChange({ name: event.target.value })} />
    <div className="grid min-w-0 gap-4 sm:grid-cols-2">
      {presentation && <Select label="Tipo de presentación" value={presentation.kind} disabled={disabled} hint={`Opciones de ${PRODUCT_PROFILES[profile].toLocaleLowerCase('es')}.`} onChange={event => changeKind(event.target.value as Presentation['kind'])}>
        {PROFILE_KINDS[profile].map(kind => <SelectOption key={kind} value={kind}>{PRESENTATION_KINDS[kind]}</SelectOption>)}
      </Select>}
      <div className="min-w-0">
        <Select label="Formato de venta" value={legacyBoxes ? '' : value.saleFormat ?? 'UNIT'} disabled={disabled}
          hint={packaged ? `El precio corresponde a ${packaging!.article} ${container} ${container === 'pack' ? 'completo' : 'completa'}.` : unitHint}
          onChange={event => {
            const saleFormat = event.target.value as SaleFormat;
            const next = presentation ? { ...presentation, unitsPerSale: saleFormat === 'UNIT' ? 1 : presentation.unitsPerSale } : null;
            onChange({ saleFormat, ...(next ? { presentationJson: next, ...presentationContent(profile, next, saleFormat) } : legacyBoxes ? { quantity: '', unit: 'unidades' } : {}) });
          }}>
          {legacyBoxes && <SelectOption value="">Cajas (contenido sin definir)</SelectOption>}
          {formats.map(format => <SelectOption key={format} value={format}>{SALE_FORMATS[format]}</SelectOption>)}
        </Select>
        {suggested.length < Object.keys(SALE_FORMATS).length && <button type="button" disabled={disabled} aria-expanded={otherFormats} onClick={() => setOtherFormats(current => !current)} className="mt-1 text-xs font-semibold text-brand-700 underline underline-offset-4 disabled:opacity-50">
          {otherFormats ? 'Mostrar formatos sugeridos' : 'Ver otros formatos de venta'}
        </button>}
      </div>
    </div>
    {presentation && <div className={`grid min-w-0 gap-4 rounded-field border border-brand-100 bg-brand-50/35 p-3 ${packaged && measured ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
      {packaged && <Input label={`Unidades por ${container}`} shrinkLabel type="number" min="1" max="10000" step="1" disabled={disabled} value={presentation.unitsPerSale}
        onChange={event => editPresentation({ unitsPerSale: Number(event.target.value) })} hint="Cantidad de piezas o recipientes. Una docena son 12; un ciento, 100." />}
      {profile === 'CAKE' && ['WHOLE', 'HALF', 'MINI'].includes(presentation.kind) && <Input className={!packaged ? 'sm:col-span-2' : undefined} label={packaged ? '¿Cuántas porciones rinde cada torta?' : '¿Cuántas porciones rinde?'} shrinkLabel type="number" min="1" max="1000" step="1" disabled={disabled} value={presentation.servings ?? ''} error={errors.quantity}
        onChange={event => editPresentation({ servings: event.target.value ? Number(event.target.value) : null })} hint={packaged ? 'Rendimiento de cada torta, separado del número de tortas que se venden juntas.' : 'Una venta entrega una torta; las porciones indican su rendimiento.'} />}
      {profile === 'KEKE' && presentation.kind === 'WHOLE' && <Input className={!packaged ? 'sm:col-span-2' : undefined} label="Rinde porciones (opcional)" shrinkLabel type="number" min="1" max="1000" step="1" disabled={disabled} value={presentation.servings ?? ''} onChange={event => editPresentation({ servings: event.target.value ? Number(event.target.value) : null })} />}
      {measured && weightFields}
      <details className="min-w-0 sm:col-span-full" open={detailsOpen} onToggle={event => setDetailsOpen(event.currentTarget.open)}>
        <summary className="cursor-pointer text-sm font-semibold text-ink-muted">Más detalles de la presentación (opcional)</summary>
        <div className="mt-4 grid min-w-0 gap-4 sm:grid-cols-2">
          {!measured && weightFields}
          {profile === 'CAKE' && presentation.kind !== 'SLICE' && <Input label="Diámetro único (cm, opcional)" shrinkLabel type="number" min="1" max="200" step="0.5" value={presentation.diameterCm ?? ''} disabled={disabled} onChange={event => {
            const value = event.target.value ? Number(event.target.value) : null;
            editPresentation({ diameterCm: value === null || Number.isFinite(value) ? value : null });
          }} hint="Indica un solo diámetro, por ejemplo 13 cm. Los rangos de porciones se configuran en Tamaños y porciones." />}
          <Input label="Sabor de esta presentación (opcional)" shrinkLabel maxLength={80} value={presentation.flavor} disabled={disabled} onChange={event => editPresentation({ flavor: event.target.value })} hint="Si el cliente puede elegirlo, configúralo en Opciones del cliente." />
        </div>
      </details>
    </div>}
    {validationError && <p role="alert" className="text-sm font-semibold text-red-800">{validationError}</p>}
    <Input label={packaged ? `Precio por ${container}` : 'Precio de venta'} shrinkLabel type="number" min="0.01" step="0.01" value={value.price} disabled={disabled} error={errors.price}
      startAdornment={<span className="text-sm font-semibold text-ink-muted">S/</span>} placeholder="15.00"
      hint={packaged ? `Total que pagará el cliente por ${packaging!.article} ${container}, con IGV.` : 'Total que pagará el cliente por esta opción, con IGV.'} onChange={event => onChange({ price: event.target.value })} />
    {!presentation && <details className="min-w-0 rounded-field border border-line px-3 py-2.5" open={packaged || byPortions || contentOpen} onToggle={event => setContentOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-sm font-semibold text-ink-muted">{packaged ? `Contenido de cada ${container}` : byPortions ? 'Rendimiento de la torta' : 'Peso o cantidad (opcional)'}</summary>
      <div className="mt-4 grid min-w-0 gap-4 sm:grid-cols-2">
        <Input label={packaged ? `Contenido por ${container}` : byPortions ? '¿Cuántas porciones rinde?' : 'Contenido de cada venta'} shrinkLabel type="number" min="0.01" max="100000" step="any" value={value.quantity} disabled={disabled} error={errors.quantity} onChange={event => onChange({ quantity: event.target.value })} />
        {!byPortions && <Select label={packaged ? 'Medida del contenido' : 'Medida'} value={value.unit} disabled={disabled} onChange={event => onChange({ unit: event.target.value })}>
          {Object.entries(PRESENTATION_UNITS).filter(([unit]) => unit !== 'cajas' || legacyBoxes).map(([unit, label]) => <SelectOption key={unit} value={unit}>{label}</SelectOption>)}
        </Select>}
      </div>
    </details>}
    {!presentation && <button type="button" disabled={disabled} className="justify-self-start text-sm font-bold text-brand-700 underline underline-offset-4 disabled:opacity-50" onClick={() => {
      const next = initialPresentation(profile);
      editPresentation({ ...next,
        kind: value.unit === 'porciones' && PROFILE_KINDS[profile].includes('WHOLE') ? 'WHOLE' : ['g', 'kg'].includes(value.unit) && PROFILE_KINDS[profile].includes('WEIGHT') ? 'WEIGHT' : next.kind,
        unitsPerSale: packaged && value.unit === 'unidades' ? Math.max(1, Math.round(quantity || 1)) : 1,
        servings: value.unit === 'porciones' ? quantity || null : next.servings,
        netQuantity: ['g', 'kg', 'ml', 'l'].includes(value.unit) ? quantity || null : null,
        netUnit: ['g', 'kg', 'ml', 'l'].includes(value.unit) ? value.unit as Presentation['netUnit'] : null,
      });
    }}>Detallar presentación de {PRODUCT_PROFILES[profile].toLocaleLowerCase('es')}</button>}
    {legacyBoxes && <p role="note" className="rounded-field bg-amber-50 p-3 text-sm leading-6 text-amber-950">Esta opción registra {value.quantity} cajas por venta. Su contenido interior aún no está definido. Elige «Caja» en Formato de venta e indica cuántas unidades o cuánto peso lleva cada caja.</p>}
    {quantity > 0 && price > 0 && Number.isFinite(quantity) && Number.isFinite(price) && !errors.quantity && !validationError && <div role="note" aria-label="Resumen de la venta" className="min-w-0 rounded-field border border-brand-100 bg-brand-50/60 p-3 text-sm leading-6">
      <p className="font-bold text-ink">{content} — {formatCurrency(price)} por venta.</p>
      {value.unit !== 'porciones' && !legacyBoxes && quantity !== 1 && <p className="text-ink-muted">Precio equivalente: {formatCurrency(price / quantity)} por {contentUnitLabel(value.unit, 1)}.</p>}
    </div>}
  </div>;
};
