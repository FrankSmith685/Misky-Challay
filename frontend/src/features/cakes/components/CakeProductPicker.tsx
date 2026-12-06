import { useEffect, useState } from 'react';
import { BookOpen, CheckCircle2, ChevronRight, PackageCheck, RotateCcw, SearchX } from 'lucide-react';
import { EmptyState } from '@components/common/EmptyState';
import { ListToolbar, ListToolbarSelect } from '@components/ui/ListToolbar';
import { Button } from '@components/ui/Button';
import { Card } from '@components/ui/Card';
import { Pagination } from '@components/ui/Pagination';
import { cn } from '@lib/cn';
import type { CakeConfiguration } from '../cakes.service';

const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es');
type SortOrder = 'name' | 'nameDesc';

export const CakeProductPicker = ({ products, selectedId, onSelect }: {
  products: CakeConfiguration[];
  selectedId: number | null;
  onSelect: (id: number) => void;
}) => {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(8);
  const [sortOrder, setSortOrder] = useState<SortOrder>('name');
  const orderedProducts = [...products].sort((a, b) => (sortOrder === 'name' ? 1 : -1) * a.product.name.localeCompare(b.product.name, 'es', { sensitivity: 'base' }));
  const matches = orderedProducts.filter((entry) => normalize(`${entry.product.name} ${entry.product.category?.name ?? ''} ${entry.product.slug}`).includes(normalize(query.trim())));
  const totalPages = Math.max(1, Math.ceil(matches.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const start = (currentPage - 1) * pageSize;
  const pageItems = matches.slice(start, start + pageSize);
  const hasFilters = Boolean(query.trim() || sortOrder !== 'name');
  const resetFilters = () => { setQuery(''); setSortOrder('name'); setPage(1); };
  useEffect(() => { if (page > totalPages) setPage(totalPages); }, [page, totalPages]);

  return <Card className="p-4 sm:p-5">
    <div className="min-w-0"><h2 className="text-base font-extrabold text-ink">Elige un producto</h2><p className="mt-1 text-sm text-ink-muted">Busca el producto cuya receta o reglas quieres configurar.</p></div>
    <div className="mt-4 border-t border-line pt-4">
      {products.length === 0 ? <p className="text-sm text-ink-muted">No hay productos configurados. Crea uno desde Catálogo.</p> : <>
        <ListToolbar ariaLabel="Buscar productos para configurar su preparación" className="border-0 bg-transparent p-0 shadow-none sm:p-0"
          search={{ label: 'Buscar producto', placeholder: 'Nombre, categoría o enlace', value: query, onChange: (value) => { setQuery(value); setPage(1); } }}>
          <ListToolbarSelect<SortOrder> label="Ordenar por" value={sortOrder} onChange={value => { setSortOrder(value as SortOrder); setPage(1); }} options={[{ value: 'name', label: 'Nombre: A a Z' }, { value: 'nameDesc', label: 'Nombre: Z a A' }]} />
          <ListToolbarSelect<number> label="Por página" ariaLabel="Productos por página" value={pageSize} onChange={(value) => { setPageSize(Number(value)); setPage(1); }} options={[8, 16, 32].map((value) => ({ value, label: `${value} productos` }))} className="sm:max-w-40" />
        </ListToolbar>
        {matches.length > 0 ? <>
          <ul className="mt-4 min-w-0 divide-y divide-line rounded-field border border-line" aria-label="Productos disponibles para preparar">
            {pageItems.map(entry => {
              const isSelected = entry.product.id === selectedId;
              const ready = entry.product.preparationMode === 'READY_STOCK';
              const Icon = ready ? PackageCheck : BookOpen;
              return <li key={entry.product.id} className="min-w-0">
                <button type="button" aria-label={`Seleccionar ${entry.product.name}`} aria-pressed={isSelected}
                  onClick={() => onSelect(entry.product.id)}
                  className={cn('flex min-h-16 w-full min-w-0 items-center gap-3 rounded-field px-3 py-2.5 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600', isSelected ? 'bg-brand-50' : 'hover:bg-brand-50')}>
                  <span className="grid size-9 shrink-0 place-items-center rounded-card bg-brand-50 text-brand-700"><Icon className="size-[18px]" aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-[14px] font-bold leading-5 text-ink">{entry.product.name}</span>
                    <span className="mt-1 block break-words text-[12px] leading-5 text-ink-muted">{entry.product.category?.name ?? 'Sin categoría'} · {ready ? 'Producto preparado' : 'Por encargo'}</span>
                  </span>
                  {isSelected ? <CheckCircle2 className="size-[18px] shrink-0 text-brand-700" aria-hidden="true" /> : <ChevronRight className="size-4 shrink-0 text-brand-700" aria-hidden="true" />}
                </button>
              </li>;
            })}
          </ul>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              <p role="status" aria-live="polite" className="text-[13px] leading-5 text-ink-muted">Mostrando {start + 1}–{Math.min(start + pageSize, matches.length)} de {matches.length} {matches.length === 1 ? 'producto' : 'productos'}</p>
              {hasFilters && <Button size="sm" variant="ghost" leftIcon={<RotateCcw className="size-4" />} onClick={resetFilters}>Limpiar filtros</Button>}
            </div>
            <Pagination page={currentPage} totalPages={totalPages} onChange={setPage} visiblePages={3} />
          </div>
        </> : <EmptyState className="mt-4 py-6" variant="inset" icon={SearchX} title="No hay productos con estos filtros" description="Prueba otro nombre o categoría para encontrar el producto." action={<Button size="sm" variant="outline" onClick={resetFilters}>Limpiar filtros</Button>} />}
      </>}
    </div>
  </Card>;
};
