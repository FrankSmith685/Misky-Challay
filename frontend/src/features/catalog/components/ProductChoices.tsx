import { useEffect, useState } from 'react';
import { builderApi } from '@features/builder/services/builder.service';
import type { BuilderGroup, QuoteResult } from '@features/builder/types';
import { Input } from '@components/ui/Input';
import { Button } from '@components/ui/Button';
import { formatCurrency } from '@lib/format';
import { getApiErrorMessage } from '@services/api/client';

export interface ProductChoiceState { source: string; quote: QuoteResult | null }
export function ProductChoices({ productId, variantId, branchId, quantity, initialSelections, onChange }: { productId: number; variantId: number; branchId: number | null; quantity: number; initialSelections?: Array<{ optionId: number; quantity: number }>; onChange: (value: ProductChoiceState) => void }) {
  const source = `${productId}:${variantId}:${branchId}:${quantity}`;
  const [groups, setGroups] = useState<BuilderGroup[]>([]);
  const [selections, setSelections] = useState<Record<number, number>>({});
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [retry, setRetry] = useState(0);
  const [quoteRetry, setQuoteRetry] = useState(0);
  const [error, setError] = useState('');
  const [quoting, setQuoting] = useState(false);
  useEffect(() => {
    let active = true;
    setLoading(true); setLoaded(false); setError(''); setSelections({}); setGroups([]);
    builderApi.getConfig(productId, branchId).then(config => { if (active) {
      const availableGroups = config.groups.filter(group => group.variantId === null || group.variantId === variantId);
      const optionIds = new Set(availableGroups.flatMap(group => group.options.map(option => option.id)));
      setGroups(availableGroups);
      setSelections(Object.fromEntries((initialSelections ?? []).filter(line => optionIds.has(line.optionId)).map(line => [line.optionId, line.quantity])));
      setLoaded(true);
    } }).catch(cause => { if (active) setError(getApiErrorMessage(cause)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [productId, variantId, branchId, retry, initialSelections]);
  useEffect(() => {
    onChange({ source, quote: null });
    setQuoting(false);
    if (loading || !loaded) return;
    const valid = groups.every(group => { const count = group.options.reduce((sum, option) => sum + (selections[option.id] ?? 0), 0); return count >= group.minSelection && count <= group.maxSelection; });
    if (!valid) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setQuoting(true); setError('');
      builderApi.quote({ productId, variantId, branchId, quantity, selections: Object.entries(selections).filter(([, count]) => count > 0).map(([id, count]) => ({ optionId: Number(id), quantity: count })) }, controller.signal)
        .then(quote => { if (!controller.signal.aborted) onChange({ source, quote }); })
        .catch(cause => { if (!controller.signal.aborted) setError(getApiErrorMessage(cause)); })
        .finally(() => { if (!controller.signal.aborted) setQuoting(false); });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [groups, selections, loading, loaded, productId, variantId, branchId, quantity, source, quoteRetry, onChange]);
  return <section className="mt-6 grid min-w-0 gap-4" aria-label="Opciones del producto">
    {loading && <p className="text-sm text-ink-muted">Cargando opciones disponibles…</p>}
    {error && <p role="alert" className="rounded-card bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {!loading && !loaded && <Button size="sm" variant="outline" className="justify-self-start" onClick={() => setRetry(current => current + 1)}>Reintentar opciones</Button>}
    {loaded && error && <Button size="sm" variant="outline" className="justify-self-start" onClick={() => setQuoteRetry(current => current + 1)}>Reintentar precio</Button>}
    {groups.map(group => {
      const used = group.options.reduce((sum, option) => sum + (selections[option.id] ?? 0), 0);
      return <fieldset key={group.id} className="min-w-0 rounded-card border border-line bg-white p-4">
        <legend className="px-1 font-bold text-ink">{group.name}</legend>
        <p className="mb-3 text-sm text-ink-muted">{group.minSelection === group.maxSelection ? `Elige exactamente ${group.maxSelection}` : `Elige entre ${group.minSelection} y ${group.maxSelection}`} · seleccionadas {used}</p>
        <div className="grid gap-3">{group.options.map(option => {
          const count = selections[option.id] ?? 0;
          return <div key={option.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-field border border-line p-3">
            <div className="min-w-0"><p className="break-words text-sm font-bold text-ink">{option.name}</p><p className="text-xs text-ink-muted">{option.isAvailable ? option.priceDelta ? `+ ${formatCurrency(option.priceDelta)} por elección` : 'Incluido' : 'Agotado en este taller'}</p></div>
            {group.maxSelection === 1 ? <Button size="sm" variant={count ? 'primary' : 'outline'} disabled={!option.isAvailable} aria-pressed={count > 0} onClick={() => setSelections(current => ({ ...current, ...Object.fromEntries(group.options.map(entry => [entry.id, 0])), [option.id]: count && group.minSelection === 0 ? 0 : 1 }))}>{count ? 'Elegido' : 'Elegir'}</Button>
              : <Input className="max-w-32" label="Cantidad" aria-label={`Cantidad de ${option.name}`} shrinkLabel type="number" min="0" max={Math.min(option.maxPerItem, group.maxSelection - used + count)} step="1" disabled={!option.isAvailable} value={count} onChange={event => { const next = Math.max(0, Math.min(Math.trunc(Number(event.target.value) || 0), option.maxPerItem, group.maxSelection - used + count)); setSelections(current => ({ ...current, [option.id]: next })); }} />}
          </div>;
        })}</div>
        {used < group.minSelection && <p className="mt-3 text-sm font-semibold text-brand-800">Faltan {group.minSelection - used} elecciones para completar este grupo.</p>}
      </fieldset>;
    })}
    {quoting && <p role="status" className="text-sm text-ink-muted">Comprobando selección y precio…</p>}
  </section>;
}
