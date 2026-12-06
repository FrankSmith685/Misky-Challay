import { useState } from 'react';
import { ArrowRight, CheckCircle2, PackagePlus, PackageSearch, Search } from 'lucide-react';
import { EmptyState } from '@components/common/EmptyState';
import { Button } from '@components/ui/Button';
import { Input } from '@components/ui/Input';
import { Modal } from '@components/ui/Modal';
import { Pagination } from '@components/ui/Pagination';
import { cn } from '@lib/cn';
import type { RecipeInventoryItem } from '../cakes.service';
import { RecipeInventoryImage } from './RecipeInventoryImage';

interface Props {
  items: RecipeInventoryItem[];
  usedIds: number[];
  currentId?: number | '';
  replacing: boolean;
  finishedProduct: boolean;
  presentation: string;
  onSelect: (ids: number[]) => void;
  onClose: () => void;
  onCreate?: () => void;
}

const PAGE_SIZE = 8;
const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es');

/** Selección temporal: solo modifica la receta cuando se confirma o se elige un reemplazo. */
export const RecipeInventoryPicker = ({ items, usedIds, currentId, replacing, finishedProduct, presentation, onSelect, onClose, onCreate }: Props) => {
  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const available = items.filter(item => (item.itemType ?? 'INGREDIENT') === (finishedProduct ? 'FINISHED_PRODUCT' : 'INGREDIENT'))
    .sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
  const [page, setPage] = useState(() => replacing ? Math.floor(Math.max(0, available.findIndex(item => item.id === currentId)) / PAGE_SIZE) + 1 : 1);
  const matches = available.filter(item => normalize(`${item.name} ${item.code ?? ''} ${item.unit}`).includes(normalize(query.trim())));
  const totalPages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const start = (currentPage - 1) * PAGE_SIZE;
  const pageItems = matches.slice(start, start + PAGE_SIZE);
  const noun = finishedProduct ? 'productos terminados' : 'insumos';
  const singular = finishedProduct ? 'producto terminado' : 'insumo';

  return <Modal isOpen onClose={onClose} maxWidth="md" icon={PackageSearch} eyebrow="Inventario"
    title={replacing ? (finishedProduct ? 'Cambiar producto terminado' : 'Elegir insumo de receta') : `Agregar ${noun}`}
    description={`${presentation}. ${replacing ? 'Conservarás la cantidad y el porcentaje de pérdida prevista (merma). Revisa la cantidad si eliges otra unidad.' : 'Selecciona uno o varios artículos y luego completa sus cantidades en la receta.'}`}
    actions={<>
      {onCreate && <Button variant="ghost" leftIcon={<PackagePlus className="size-4" />} onClick={onCreate} sx={{ mr: { sm: 'auto' } }}>{finishedProduct ? 'Crear producto terminado' : 'Crear insumo'}</Button>}
      <Button variant="outline" onClick={onClose}>Cancelar</Button>
      {!replacing && <Button disabled={!selectedIds.length} onClick={() => onSelect(selectedIds)}>{`Agregar${selectedIds.length ? ` ${selectedIds.length}` : ''} ${selectedIds.length === 1 ? (finishedProduct ? 'producto' : 'insumo') : noun}`}</Button>}
    </>}
  >
    <Input type="search" label={finishedProduct ? 'Buscar producto terminado' : 'Buscar insumo'} placeholder="Nombre, código o unidad" value={query} onChange={event => { setQuery(event.target.value); setPage(1); }} startAdornment={<Search className="size-[18px]" />} autoFocus shrinkLabel />
    {matches.length > 0 ? <>
      <ul className="mt-4 grid min-w-0 gap-2 sm:grid-cols-2" aria-label={finishedProduct ? 'Productos terminados de Inventario' : 'Insumos de Inventario'}>
        {pageItems.map(item => {
          const used = usedIds.includes(item.id);
          const current = replacing && currentId === item.id;
          const checked = selectedIds.includes(item.id);
          const className = cn('flex h-full min-h-[92px] w-full min-w-0 items-center gap-3 rounded-card border p-3 text-left transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-600',
            used && !current ? 'border-line bg-surface-muted/60 text-ink-muted' : checked || current ? 'cursor-pointer border-brand-600 bg-brand-50' : 'cursor-pointer border-line bg-surface hover:border-brand-300 hover:bg-brand-50/60');
          const content = <>
            <RecipeInventoryImage imageUrl={item.imageUrl} className="size-14" />
            <span className="min-w-0 flex-1">
              <span className="block break-words text-sm font-bold leading-5 text-ink">{item.name}</span>
              <span className="mt-1 block text-xs leading-5 text-ink-muted">Unidad: {item.unit}{item.code ? ` · ${item.code}` : ''}</span>
              {used || current ? <span className="block text-xs font-semibold leading-5 text-brand-700">{current ? (finishedProduct ? 'Producto actual' : 'Insumo actual') : 'Ya en la receta'}</span> : null}
            </span>
          </>;
          return <li key={item.id} className="min-w-0">
            {replacing ? <button type="button" className={cn(className, 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:cursor-not-allowed')} disabled={used && !current} aria-label={`Usar ${item.name}`} aria-pressed={current} onClick={() => onSelect([item.id])}>
              {content}{current ? <CheckCircle2 aria-hidden="true" className="size-5 shrink-0 text-brand-700" /> : <ArrowRight aria-hidden="true" className="size-4 shrink-0" />}
            </button> : <label className={className}>
              {content}<input type="checkbox" aria-label={`Seleccionar ${item.name}`} checked={checked || used} disabled={used} className="size-[18px] shrink-0 accent-brand-600" onChange={event => setSelectedIds(ids => event.target.checked ? [...ids, item.id] : ids.filter(id => id !== item.id))} />
            </label>}
          </li>;
        })}
      </ul>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
        <p role="status" className="text-xs text-ink-muted">Mostrando {start + 1}–{Math.min(start + PAGE_SIZE, matches.length)} de {matches.length} {matches.length === 1 ? singular : noun}</p>
        <Pagination page={currentPage} totalPages={totalPages} onChange={setPage} visiblePages={3} />
      </div>
    </> : <EmptyState variant="inset" className="mt-4 py-6" icon={PackageSearch} title={query.trim() ? 'No hay coincidencias' : `No hay ${noun} disponibles`} description={query.trim() ? 'Prueba otro nombre, código o unidad.' : 'Los artículos activos de Inventario aparecerán aquí.'} action={query.trim() ? <Button variant="outline" size="sm" onClick={() => { setQuery(''); setPage(1); }}>Limpiar búsqueda</Button> : undefined} />}
    {!replacing && selectedIds.length > 0 && <p role="status" className="mt-3 text-sm font-semibold text-brand-700">{selectedIds.length} {selectedIds.length === 1 ? 'artículo seleccionado' : 'artículos seleccionados'}. Completa sus cantidades después de agregarlos.</p>}
  </Modal>;
};
