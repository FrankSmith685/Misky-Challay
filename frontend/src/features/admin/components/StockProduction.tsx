import { useEffect, useRef, useState } from 'react';
import { Factory, Plus, Trash2 } from 'lucide-react';
import { api, getApiErrorMessage } from '@services/api/client';
import type { ApiSuccess } from '@/types/api';
import { Modal } from '@components/ui/Modal';
import { Button } from '@components/ui/Button';
import { Input } from '@components/ui/Input';
import { Select, SelectOption } from '@components/ui/Select';
import { useConfirm } from '@components/ui/ConfirmDialog';
import toast from '@components/mui/MuiToast';
import type { StockRow } from '../types';

interface Line { inventoryItemId: number; quantity: number; wastePercent: number }
interface Recipe { id: number; outputInventoryItemId: number; yieldQuantity: number; itemsJson: Line[]; version: number }
interface Batch { id: number; outputInventoryItemId: number; outputQuantity: number; createdAt: string }
const pieces = (unit: string) => ['und', 'unidad', 'unidades', 'pza', 'pzas', 'pieza', 'piezas', 'fatia', 'fatias', 'tajada', 'tajadas', 'porciones', 'torta', 'tortas', 'caja', 'cajas', 'pack', 'paquetes', 'bandeja', 'bandejas', 'bolsa', 'bolsas'].includes(unit.trim().toLowerCase());

export function StockProduction({ branchId, stock, onSaved, initialOutputId = 0 }: { branchId: number | null; stock: StockRow[]; onSaved: () => void; initialOutputId?: number }) {
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [outputId, setOutputId] = useState(0);
  const [yieldQuantity, setYield] = useState(1);
  const [lines, setLines] = useState<Line[]>([]);
  const [count, setCount] = useState(1);
  const [reason, setReason] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const requestKey = useRef<string | null>(null);
  const inFlight = useRef(false);
  const recipe = recipes.find(entry => entry.outputInventoryItemId === outputId);
  const output = stock.find(entry => entry.inventoryItemId === outputId);
  const dirty = outputId > 0 && (yieldQuantity !== Number(recipe?.yieldQuantity ?? 1) || JSON.stringify(lines) !== JSON.stringify(recipe?.itemsJson ?? []));
  useEffect(() => { requestKey.current = null; }, [outputId, count, reason, expiresAt, recipe?.version]);
  const load = async () => {
    setLoading(true); setError(''); setLoaded(false);
    try { const { data } = await api.get<ApiSuccess<{ recipes: Recipe[]; batches: Batch[] }>>('/operations/inventory/production', { params: { branchId } }); setRecipes(data.data.recipes); setBatches(data.data.batches); setLoaded(true); return data.data; }
    catch (cause) { setError(getApiErrorMessage(cause)); }
    finally { setLoading(false); }
  };
  const hasInitialOutput = stock.some(item => item.inventoryItemId === initialOutputId && item.itemType === 'FINISHED_PRODUCT');
  useEffect(() => {
    if (!branchId || !initialOutputId || !hasInitialOutput) return;
    let active = true;
    setOpen(true);
    void load().then(data => {
      if (!active || !data) return;
      const saved = data.recipes.find(entry => entry.outputInventoryItemId === initialOutputId);
      setOutputId(initialOutputId); setYield(Number(saved?.yieldQuantity ?? 1)); setLines(saved?.itemsJson ?? []);
    });
    return () => { active = false; };
    // El enlace abre una vez por producto y sucursal; actualizar saldos no reinicia el formulario.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchId, initialOutputId, hasInitialOutput]);
  const choose = async (id: number) => {
    if (dirty && !(await confirm({ title: 'Cambiar producto de producción', message: 'La receta tiene cambios sin guardar.', confirmLabel: 'Descartar cambios', cancelLabel: 'Seguir editando' })).confirmed) return;
    const saved = recipes.find(entry => entry.outputInventoryItemId === id);
    setOutputId(id); setYield(Number(saved?.yieldQuantity ?? 1)); setLines(saved?.itemsJson ?? []); setError('');
  };
  const close = async () => {
    if (busy) return;
    if (dirty && !(await confirm({ title: 'Salir sin guardar la receta de producción', message: 'Los cambios de esta receta todavía no se guardaron.', confirmLabel: 'Descartar cambios', cancelLabel: 'Seguir editando' })).confirmed) return;
    setOpen(false); setOutputId(0); setLines([]);
  };
  const plan = lines.map(line => {
    const item = stock.find(entry => entry.inventoryItemId === line.inventoryItemId);
    const raw = line.quantity * (1 + line.wastePercent / 100) * count;
    const quantity = item && pieces(item.unit) ? Math.ceil(raw - 1e-9) : Math.round(raw * 100) / 100;
    return { ...line, item, consumed: quantity };
  });
  const valid = output && yieldQuantity > 0 && (!pieces(output.unit) || Number.isInteger(yieldQuantity)) && Number.isInteger(count) && count >= 1 && count <= 10000 && plan.length > 0
    && new Set(lines.map(line => line.inventoryItemId)).size === lines.length
    && plan.every(line => line.item && line.inventoryItemId !== outputId && line.quantity > 0 && line.wastePercent >= 0 && line.wastePercent <= 100);
  const enough = plan.every(line => line.item && line.item.available >= line.consumed);
  return <>
    <Button size="sm" variant="outline" disabled={!branchId} leftIcon={<Factory className="size-4" />} onClick={() => { setOpen(true); void load(); }}>Producción y corte</Button>
    {open && <Modal isOpen onClose={() => void close()} title="Producción y corte para inventario" description="Transforma ingredientes o productos enteros en existencias listas para vender. Cada registro descuenta las entradas y registra un lote del resultado." icon={Factory} maxWidth="lg" fullScreenAt="md" contentLayout="sections" disableBackdropClose actions={<><Button variant="outline" disabled={busy} onClick={() => void close()}>Cerrar</Button><Button disabled={busy || loading || !loaded || !recipe || dirty || !valid || !enough || reason.trim().length < 3} isLoading={busy} onClick={async () => {
      if (inFlight.current || !recipe) return;
      const accepted = await confirm({ title: 'Registrar producción', message: `Se descontarán los insumos indicados y se ingresarán ${yieldQuantity * count} ${output?.unit} de ${output?.name}.`, confirmLabel: 'Registrar producción' });
      if (!accepted.confirmed) return;
      inFlight.current = true; setBusy(true); setError('');
      requestKey.current ??= crypto.randomUUID();
      try { await api.post('/operations/inventory/production/batches', { branchId, outputInventoryItemId: outputId, expectedRecipeVersion: recipe.version, batchCount: count, reason, expiresAt: expiresAt || null, idempotencyKey: requestKey.current }); toast.success('Producción registrada. Inventario actualizado.'); requestKey.current = null; setReason(''); await load(); onSaved(); }
      catch (cause) { setError(getApiErrorMessage(cause)); }
      finally { inFlight.current = false; setBusy(false); }
    }}>Registrar producción</Button></>}>
      {error && <p role="alert" className="rounded-card border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {!loading && !loaded && <Button variant="outline" onClick={() => void load()}>Reintentar carga de producción</Button>}
      <fieldset disabled={busy || loading || !loaded} className="m-0 grid min-w-0 gap-4 border-0 p-0">
        <section className="grid gap-4 rounded-card border border-line bg-white p-4">
          <Select label="Producto terminado que se obtiene" value={outputId || ''} onChange={event => void choose(Number(event.target.value))}><SelectOption value="" disabled>Selecciona un producto terminado</SelectOption>{stock.filter(item => item.itemType === 'FINISHED_PRODUCT').map(item => <SelectOption key={item.inventoryItemId} value={item.inventoryItemId}>{item.name} · {item.unit}</SelectOption>)}</Select>
          <p className="text-sm text-ink-muted">Ejemplo de corte: consume 1 keke entero y genera 10 tajadas. Al vender una tajada, se descuenta esa pieza; los ingredientes ya fueron consumidos durante su producción.</p>
          {output && <>
            <Input label={`Rendimiento por receta (${output.unit})`} shrinkLabel type="number" min="0.01" max="100000" step={pieces(output.unit) ? '1' : '0.01'} value={yieldQuantity} onChange={event => setYield(Number(event.target.value))} />
            <h3 className="font-bold text-ink">Insumos o productos que se consumen</h3>
            {lines.map((line, index) => <div key={index} className="grid min-w-0 gap-3 rounded-field border border-line p-3 sm:grid-cols-[minmax(0,1fr)_120px_110px_44px]">
              <Select label={`Insumo o producto ${index + 1}`} value={line.inventoryItemId || ''} onChange={event => setLines(current => current.map((entry, i) => i === index ? { ...entry, inventoryItemId: Number(event.target.value) } : entry))}><SelectOption value="" disabled>Selecciona</SelectOption>{stock.filter(item => item.inventoryItemId !== outputId && !lines.some((entry, i) => i !== index && entry.inventoryItemId === item.inventoryItemId)).map(item => <SelectOption key={item.inventoryItemId} value={item.inventoryItemId}>{item.name} · {item.unit}</SelectOption>)}</Select>
              <Input label={`Cantidad (${plan[index].item?.unit ?? 'unidad'})`} shrinkLabel type="number" min="0.01" step="0.01" value={line.quantity} onChange={event => setLines(current => current.map((entry, i) => i === index ? { ...entry, quantity: Number(event.target.value) } : entry))} />
              <Input label="Merma (%)" shrinkLabel type="number" min="0" max="100" value={line.wastePercent} onChange={event => setLines(current => current.map((entry, i) => i === index ? { ...entry, wastePercent: Number(event.target.value) } : entry))} />
              <Button variant="ghost" aria-label={`Quitar insumo ${index + 1}`} onClick={() => setLines(current => current.filter((_, i) => i !== index))}><Trash2 className="size-4" /></Button>
            </div>)}
            <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" leftIcon={<Plus className="size-4" />} onClick={() => setLines(current => [...current, { inventoryItemId: 0, quantity: 1, wastePercent: 0 }])}>Agregar insumo o producto</Button><Button size="sm" disabled={!valid || !dirty} onClick={async () => {
              setBusy(true); setError('');
              try { const { data } = await api.put<ApiSuccess<Recipe>>(`/operations/inventory/production/recipes/${outputId}`, { branchId, yieldQuantity, items: lines, expectedVersion: recipe?.version }); setRecipes(current => [...current.filter(entry => entry.outputInventoryItemId !== outputId), data.data]); toast.success('Receta de producción guardada'); }
              catch (cause) { setError(getApiErrorMessage(cause)); }
              finally { setBusy(false); }
            }}>Guardar receta de producción</Button></div>
          </>}
        </section>
        {output && <section className="grid gap-4 rounded-card border border-brand-200 bg-brand-50 p-4">
          <h3 className="font-bold text-ink">Registrar el resultado real en esta sucursal</h3>
          <div className="grid gap-4 sm:grid-cols-2"><Input label="Veces que se elaboró la receta" shrinkLabel type="number" min="1" max="10000" step="1" value={count} onChange={event => setCount(Number(event.target.value))} /><Input label="Vencimiento del producto (opcional)" type="date" value={expiresAt} onChange={event => setExpiresAt(event.target.value)} /></div>
          <Input label="Motivo o referencia de producción" value={reason} maxLength={200} onChange={event => setReason(event.target.value)} hint="Ejemplo: horneado de la mañana o corte de keke para vitrina." />
          <p className="text-lg font-black text-brand-900">Entrada: {yieldQuantity * count} {output.unit} de {output.name}</p>
          <ul className="grid gap-1 text-sm">{plan.map((line, index) => <li key={index} className={line.item && line.item.available >= line.consumed ? 'text-ink-muted' : 'font-semibold text-red-800'}>Consumo: {line.consumed} {line.item?.unit} de {line.item?.name ?? 'Selecciona el insumo'} · disponible {line.item?.available ?? 0}</li>)}</ul>
          {dirty && <p role="status" className="text-sm font-semibold text-amber-900">Guarda primero los cambios de la receta de producción.</p>}
          {valid && !enough && <p role="status" className="text-sm font-semibold text-red-800">No alcanzan las existencias disponibles para este registro.</p>}
        </section>}
        {batches.length > 0 && <section className="rounded-card border border-line bg-white p-4"><h3 className="font-bold">Últimas producciones de esta sucursal</h3><ul className="mt-2 grid gap-2 text-sm text-ink-muted">{batches.map(batch => <li key={batch.id}>#{batch.id} · {stock.find(item => item.inventoryItemId === batch.outputInventoryItemId)?.name ?? 'Producto terminado'} · {Number(batch.outputQuantity)} · {new Date(batch.createdAt).toLocaleString('es-PE', { timeZone: 'America/Lima' })}</li>)}</ul></section>}
      </fieldset>
    </Modal>}
  </>;
}
