import { CakeSlice, SlidersHorizontal } from 'lucide-react';
import { Input } from '@components/ui/Input';

export interface InitialCakeSize { name: string; servings: string; price: string }
export const initialCakeSizes = (): InitialCakeSize[] => [
  { name: 'Pequeña', servings: '8', price: '' },
  { name: 'Mediana', servings: '14', price: '' },
  { name: 'Grande', servings: '26', price: '' },
];
export const cakeSizeError = (rows: InitialCakeSize[]) => {
  if (rows.some(row => row.name.trim().length < 2 || row.name.trim().length > 80)) return 'Completa el nombre de cada tamaño (2 a 80 caracteres).';
  if (rows.some(row => !Number.isInteger(Number(row.servings)) || Number(row.servings) < 1 || Number(row.servings) > 500)) return 'Indica entre 1 y 500 porciones para cada tamaño.';
  if (new Set(rows.map(row => Number(row.servings))).size !== rows.length || new Set(rows.map(row => row.name.trim().toLocaleLowerCase())).size !== rows.length) return 'Usa nombres y cantidades de porciones diferentes para cada tamaño.';
  if (rows.some(row => !row.price.trim() || !Number.isFinite(Number(row.price)) || Number(row.price) <= 0)) return 'Completa un precio mayor que cero para los tres tamaños.';
  return undefined;
};

export const CakeInitialPresentations = ({ sizes, onChange, quoteEnabled, onQuoteChange, madeToOrder, error }: {
  sizes: InitialCakeSize[]; onChange: (sizes: InitialCakeSize[]) => void;
  quoteEnabled: boolean; onQuoteChange: (enabled: boolean) => void; madeToOrder: boolean; error?: string;
}) => <div className="space-y-3">
  <p className="text-sm leading-6 text-ink-muted">Estos tamaños aparecerán en la tienda. Puedes ajustar sus nombres, porciones y precios para esta torta.</p>
  <div className="grid gap-4 lg:grid-cols-2">
    {sizes.map((size, index) => <fieldset key={index} className="min-w-0 rounded-card border border-line bg-surface-muted/40 p-4">
      <legend className="px-1 text-sm font-bold text-ink">Tamaño {index + 1}</legend>
      <CakeSlice aria-hidden="true" className="mb-4 size-6 text-brand-700" />
      <div className="space-y-4">
        <Input label="Nombre del tamaño" value={size.name} maxLength={80} onChange={event => onChange(sizes.map((row, i) => i === index ? { ...row, name: event.target.value } : row))} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Porciones" type="number" min="1" max="500" step="1" value={size.servings} onChange={event => onChange(sizes.map((row, i) => i === index ? { ...row, servings: event.target.value } : row))} />
          <Input label="Precio de venta" type="number" min="0.01" step="0.01" startAdornment="S/" value={size.price} error={error && !(Number(size.price) > 0) ? 'Completa el precio.' : undefined} onChange={event => onChange(sizes.map((row, i) => i === index ? { ...row, price: event.target.value } : row))} />
        </div>
      </div>
    </fieldset>)}
    {madeToOrder && <div className="flex min-w-0 flex-col justify-between gap-4 rounded-card border border-line bg-white p-5">
      <SlidersHorizontal aria-hidden="true" className="size-6 text-brand-700" />
      <div><h4 className="text-base font-bold text-ink">Personalizado</h4><p className="mt-2 border-t border-line pt-3 text-sm font-semibold text-ink">A medida · Cotizar</p><p className="mt-2 text-xs leading-5 text-ink-muted">El cliente podrá indicar porciones, sabor, relleno, diseño y fecha. Recibirá una cotización para esta torta antes de comprar.</p></div>
      <label className="flex items-start gap-2 text-sm text-ink"><input className="mt-1" type="checkbox" checked={quoteEnabled} onChange={event => onQuoteChange(event.target.checked)} />Ofrecer Personalizado por cotización</label>
    </div>}
  </div>
  {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  <p className="text-xs leading-5 text-ink-muted">Los precios corresponden a una torta entera de cada tamaño. La caja de transporte no cambia el formato de venta.</p>
</div>;
