import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Menu, MenuItem } from '@mui/material';
import { BookOpen, ExternalLink, MoreHorizontal, PackageCheck, Settings2 } from 'lucide-react';
import { Badge } from '@components/ui/Badge';
import { Button } from '@components/ui/Button';
import { Card } from '@components/ui/Card';
import { EmptyState } from '@components/common/EmptyState';
import { ListToolbar, ListToolbarFilterGroup, ListToolbarSelect } from '@components/ui/ListToolbar';
import { Table, Tbody, Td, Th, Thead, Tr } from '@components/ui/Table';
import { formatCurrency } from '@lib/format';
import { productHref } from '@features/catalog/pastry';
import { Pagination } from '@components/ui/Pagination';
import { ROUTES } from '@constants/routes';
import type { CakeConfiguration } from '../cakes.service';
import { CakeCreator } from './CakeCreator';

type VisibilityFilter = 'all' | 'visible' | 'pending';
type ModeFilter = 'all' | CakeConfiguration['profile']['saleMode'];
type SortOrder = 'name' | 'nameDesc' | 'pending';

type PreparationFilter = 'all' | CakeConfiguration['product']['preparationMode'];
const MODE_LABELS: Record<CakeConfiguration['profile']['saleMode'], string> = {
  STANDARD: 'Sin personalización', SEMI_CUSTOM: 'Personalizable', ADVANCED: 'Diseño especial',
};

const isVisible = (entry: CakeConfiguration) => entry.product.status === 'ACTIVE'
  && entry.profile.isActive;

const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es');


const ProductActions = ({ entry, canEditRules, canOpenCatalog, onRecipes }: {
  entry: CakeConfiguration;
  canEditRules: boolean;
  canOpenCatalog: boolean;
  onRecipes: (productId: number, panel?: 'recipe' | 'timings') => void;
}) => {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const ready = entry.product.preparationMode === 'READY_STOCK';
  const hasMenu = canEditRules || canOpenCatalog || isVisible(entry);
  return <div className="flex flex-wrap items-center gap-2 lg:justify-end">
    {canEditRules && <Button size="sm" variant="outline" leftIcon={ready ? <PackageCheck className="size-4" /> : <BookOpen className="size-4" />} onClick={() => onRecipes(entry.product.id, 'recipe')}>{ready ? 'Existencias' : 'Receta'}</Button>}
    {hasMenu && <>
      <Button size="sm" variant="ghost" aria-label={`Más acciones de ${entry.product.name}`} aria-haspopup="menu" aria-expanded={Boolean(anchor)} onClick={(event) => setAnchor(event.currentTarget)}><MoreHorizontal className="size-5" /></Button>
      <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)} slotProps={{ list: { 'aria-label': `Acciones de ${entry.product.name}` } }}>
        {canEditRules && <MenuItem onClick={() => { setAnchor(null); onRecipes(entry.product.id, 'timings'); }}><Settings2 className="mr-2 size-4" />Tiempos y reglas</MenuItem>}
        {canEditRules && entry.profile.saleMode === 'SEMI_CUSTOM' && <MenuItem component={Link} to={`${ROUTES.adminBuilder}?productId=${entry.product.id}`} onClick={() => setAnchor(null)}>Opciones de personalización</MenuItem>}
        {canOpenCatalog && <MenuItem component={Link} to={`${ROUTES.adminCatalog}?producto=${entry.product.id}`} onClick={() => setAnchor(null)}>Ficha en Catálogo</MenuItem>}
        {isVisible(entry) && <MenuItem component={Link} to={productHref({ ...entry.product, cakeSaleMode: entry.profile.saleMode })} onClick={() => setAnchor(null)}><ExternalLink className="mr-2 size-4" />Ver en la web</MenuItem>}
      </Menu>
    </>}
  </div>;
};

const Publication = ({ entry }: { entry: CakeConfiguration }) => (
  <div className="space-y-1.5">
    <Badge variant={isVisible(entry) ? 'success' : 'warning'}>{isVisible(entry) ? 'Visible en la web' : 'Pendiente'}</Badge>
    <p className="text-xs text-ink-muted">{entry.product.status === 'DRAFT' ? 'Borrador' : entry.product.status === 'INACTIVE' ? 'Producto inactivo' : entry.profile.isActive ? 'Perfil activo' : 'Perfil inactivo'}</p>
    {!entry.profile.isActive && entry.product.status !== 'ACTIVE' && <p className="text-xs text-amber-800">Perfil inactivo</p>}
  </div>
);

const Preparation = ({ entry }: { entry: CakeConfiguration }) => (
  <div className="space-y-1.5">
    <p className="font-semibold text-ink">{entry.product.preparationMode === 'READY_STOCK' ? 'Producto preparado' : 'Por encargo'}</p>
    <p className="text-xs text-ink-muted">{entry.product.preparationMode === 'READY_STOCK' ? 'Venta según existencias' : `${entry.profile.minLeadHours} h de anticipación`}</p>
    <p className="text-xs text-ink-muted">{MODE_LABELS[entry.profile.saleMode]}</p>
  </div>
);

const Presentations = ({ entry }: { entry: CakeConfiguration }) => {
  const active = entry.variants.filter((variant) => variant.isActive);
  const price = active.length ? Math.min(...active.map((variant) => Number(variant.basePrice))) : null;
  return <div className="space-y-1.5">
    <p className="font-bold tabular-nums text-ink">{price === null ? 'Sin presentación activa' : `${active.length > 1 ? 'Desde ' : ''}${formatCurrency(price)}`}</p>
    <p className="text-xs text-ink-muted">{entry.variants.length} {entry.variants.length === 1 ? 'presentación' : 'presentaciones'} · {active.length} {active.length === 1 ? 'activa' : 'activas'}</p>
    {entry.options.length > 0 && <p className="text-xs text-ink-muted">{entry.options.length} opciones de personalización</p>}
  </div>;
};

export const CakeOverview = ({ config, canCreate, canEditRules, canOpenCatalog, onCreated, onRecipes }: {
  config: CakeConfiguration[];
  canCreate: boolean;
  canEditRules: boolean;
  canOpenCatalog: boolean;
  onCreated: () => Promise<void>;
  onRecipes: (productId: number, panel?: 'recipe' | 'timings') => void;
}) => {
  const [query, setQuery] = useState('');
  const [visibility, setVisibility] = useState<VisibilityFilter>('all');
  const [mode, setMode] = useState<ModeFilter>('all');
  const [sortOrder, setSortOrder] = useState<SortOrder>('name');
  const [preparation, setPreparation] = useState<PreparationFilter>('all');
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  const listTopRef = useRef<HTMLDivElement>(null);
  const visibleCount = config.filter(isVisible).length;
  const filtered = useMemo(() => {
    const term = normalize(query.trim());
    return config.filter((entry) => {
      if (visibility === 'visible' && !isVisible(entry)) return false;
      if (visibility === 'pending' && isVisible(entry)) return false;
      if (preparation !== 'all' && entry.product.preparationMode !== preparation) return false;
      if (mode !== 'all' && entry.profile.saleMode !== mode) return false;
      return !term || normalize(`${entry.product.name} ${entry.product.slug} ${entry.product.category?.name ?? ''}`).includes(term);
    }).sort((a, b) => {
      if (sortOrder === 'pending' && isVisible(a) !== isVisible(b)) return isVisible(a) ? 1 : -1;
      const byName = a.product.name.localeCompare(b.product.name, 'es', { sensitivity: 'base' });
      return sortOrder === 'nameDesc' ? -byName : byName;
    });
  }, [config, mode, preparation, query, sortOrder, visibility]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const start = (currentPage - 1) * pageSize;
  const pageItems = filtered.slice(start, start + pageSize);
  const reset = () => { setQuery(''); setVisibility('all'); setMode('all'); setPreparation('all'); setSortOrder('name'); setPage(1); };
  const hasFilters = Boolean(query || visibility !== 'all' || mode !== 'all' || preparation !== 'all' || sortOrder !== 'name');
  const changePage = (value: number) => { setPage(value); listTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const actions = (entry: CakeConfiguration) => <ProductActions entry={entry} canEditRules={canEditRules} canOpenCatalog={canOpenCatalog} onRecipes={onRecipes} />;
  const empty = <EmptyState variant="inset" icon={PackageCheck} title={config.length ? 'No hay productos con estos filtros' : 'Todavía no hay productos configurados'} description={config.length ? 'Prueba otro nombre o limpia los filtros para ver todos los productos.' : 'Crea un producto en Catálogo o completa una torta para configurar su preparación.'} action={hasFilters ? <Button variant="outline" onClick={reset}>Limpiar filtros</Button> : undefined} />;

  return (
    <section className="min-w-0 space-y-5" aria-label="Productos y preparación">
      {canCreate && <CakeCreator onCreated={onCreated} />}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-ink">Productos configurados</h2>
          <p className="mt-1 text-sm text-ink-muted">Revisa cómo se vende y prepara cada producto. La publicación se gestiona en Catálogo.</p>
        </div>
        {canOpenCatalog && <Button className="w-full sm:w-auto" size="sm" variant="outline" component={Link} to={ROUTES.adminCatalog}>Abrir Catálogo</Button>}
      </div>
      <div className="grid gap-3 sm:grid-cols-3" role="group" aria-label="Resumen de productos">
        <Card shadow="none" className="border-line p-4 sm:p-5"><p className="text-xs font-bold uppercase tracking-wide text-ink-muted">Productos configurados</p><p className="mt-1 text-2xl font-black text-ink">{config.length}</p><p className="mt-1 text-xs text-ink-muted">Con perfil y reglas de preparación.</p></Card>
        <Card shadow="none" className="border-green-200 bg-green-50/50 p-4 sm:p-5"><p className="text-xs font-bold uppercase tracking-wide text-green-800">Visibles en la web</p><p className="mt-1 text-2xl font-black text-green-900">{visibleCount}</p><p className="mt-1 text-xs text-green-800/80">La venta depende de su disponibilidad.</p></Card>
        <Card shadow="none" className="border-amber-200 bg-amber-50/50 p-4 sm:p-5"><p className="text-xs font-bold uppercase tracking-wide text-amber-800">Pendientes</p><p className="mt-1 text-2xl font-black text-amber-900">{config.length - visibleCount}</p><p className="mt-1 text-xs text-amber-800/80">Revisa lo que falta antes de publicar.</p></Card>
      </div>
      <div ref={listTopRef} className="scroll-mt-5">
        <ListToolbar
          ariaLabel="Buscar y filtrar productos y preparación"
          search={{ label: 'Buscar producto', placeholder: 'Nombre, categoría o enlace', value: query, onChange: (value) => { setQuery(value); setPage(1); } }}
          results={filtered.length ? `Mostrando ${start + 1}–${Math.min(start + pageSize, filtered.length)} de ${filtered.length} productos` : 'No hay productos con estos filtros'}
          hint={hasFilters ? `${config.length} productos configurados en total. Combina los filtros para encontrar lo que necesitas.` : 'Combina publicación, preparación y modo de venta para encontrar lo que necesitas.'}
          onReset={hasFilters ? reset : undefined}
          filters={<>
            <ListToolbarFilterGroup<VisibilityFilter> label="Publicación" ariaLabel="Filtrar productos por publicación" value={visibility} onChange={(value) => { setVisibility(value); setPage(1); }} options={[{ value: 'all', label: 'Todos' }, { value: 'visible', label: 'Visibles en la web' }, { value: 'pending', label: 'Pendientes' }]} />
            <ListToolbarFilterGroup<PreparationFilter> label="Preparación" ariaLabel="Filtrar productos por preparación" value={preparation} onChange={(value) => { setPreparation(value); setPage(1); }} options={[{ value: 'all', label: 'Todas' }, { value: 'MADE_TO_ORDER', label: 'Por encargo' }, { value: 'READY_STOCK', label: 'Producto preparado' }]} />
            <ListToolbarFilterGroup<ModeFilter> label="Modo de venta" ariaLabel="Filtrar productos por modo de venta" value={mode} onChange={(value) => { setMode(value); setPage(1); }} options={[{ value: 'all', label: 'Todos' }, ...Object.entries(MODE_LABELS).map(([value, label]) => ({ value: value as ModeFilter, label }))]} />
          </>}
        >
          <ListToolbarSelect<SortOrder> label="Ordenar por" value={sortOrder} onChange={(value) => { setSortOrder(value as SortOrder); setPage(1); }} options={[{ value: 'name', label: 'Nombre: A a Z' }, { value: 'nameDesc', label: 'Nombre: Z a A' }, { value: 'pending', label: 'Pendientes primero' }]} />
          <ListToolbarSelect<number> label="Por página" ariaLabel="Productos por página" className="sm:max-w-40 sm:flex-[1_1_8rem]" value={pageSize} onChange={(value) => { setPageSize(Number(value)); setPage(1); }} options={[10, 25, 50].map((value) => ({ value, label: `${value} productos` }))} />
        </ListToolbar>
      </div>
      <div className="hidden lg:block">
        <Table caption="Productos configurados y su preparación" className="min-w-[920px]">
          <Thead><Tr><Th>Producto</Th><Th>Publicación</Th><Th>Venta y preparación</Th><Th>Presentaciones y precio</Th><Th align="right">Acciones</Th></Tr></Thead>
          <Tbody>
            {pageItems.map((entry) => <Tr key={entry.product.id}>
              <Td className="min-w-52 max-w-80 align-top"><div className="flex gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-card bg-brand-50 text-brand-700"><PackageCheck className="size-5" /></span><div className="min-w-0"><p className="break-words font-bold leading-6 text-ink">{entry.product.name}</p><p className="mt-1 text-xs text-ink-muted">{entry.product.category?.name ?? 'Sin categoría'}</p><p className="mt-1 break-all text-label text-ink-muted">{entry.product.slug}</p></div></div></Td>
              <Td className="align-top"><Publication entry={entry} /></Td>
              <Td className="align-top"><Preparation entry={entry} /></Td>
              <Td className="align-top"><Presentations entry={entry} /></Td>
              <Td className="align-top">{actions(entry)}</Td>
            </Tr>)}
            {!pageItems.length && <Tr><Td colSpan={5}>{empty}</Td></Tr>}
          </Tbody>
        </Table>
      </div>
      <div className="space-y-3 lg:hidden" aria-label="Productos configurados">
        {pageItems.map((entry) => <Card key={entry.product.id} className="min-w-0 p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1 basis-40"><h3 className="break-words font-bold leading-6 text-ink">{entry.product.name}</h3><p className="mt-1 text-xs text-ink-muted">{entry.product.category?.name ?? 'Sin categoría'}</p></div><Publication entry={entry} /></div>
          <dl className="mt-4 grid gap-4 border-t border-line pt-4 sm:grid-cols-2"><div><dt className="mb-2 text-xs font-semibold text-ink-muted">Venta y preparación</dt><dd><Preparation entry={entry} /></dd></div><div><dt className="mb-2 text-xs font-semibold text-ink-muted">Presentaciones y precio</dt><dd><Presentations entry={entry} /></dd></div></dl>
          <div className="mt-4 border-t border-line pt-3">{actions(entry)}</div>
        </Card>)}
        {!pageItems.length && empty}
      </div>
      {pageCount > 1 && <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-surface p-4"><p className="text-sm text-ink-muted">Página {currentPage} de {pageCount}</p><Pagination page={currentPage} totalPages={pageCount} onChange={changePage} /></div>}
    </section>
  );
};
