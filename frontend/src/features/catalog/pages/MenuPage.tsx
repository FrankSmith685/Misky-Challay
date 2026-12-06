import { useLiveRefresh } from '@services/realtime';
import { ResponsiveImage } from '@components/common/ResponsiveImage';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import {
  CakeSlice,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  Search,
  SearchX,
  SlidersHorizontal,
} from 'lucide-react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { ROUTES } from '@constants/routes';
import { useAppState } from '@context/AppStateContext';
import { Button } from '@components/ui/Button';
import { Input } from '@components/ui/Input';
import { Select, SelectOption } from '@components/ui/Select';
import { EmptyState } from '@components/common/EmptyState';
import { getApiErrorMessage } from '@services/api/client';
import { MenuHero } from '../components/MenuHero';
import { ProductCard } from '../components/ProductCard';
import { ProductGridSkeleton } from '../components/ProductCardSkeleton';
import { catalogApi } from '../services/catalog.service';
import { categoryImage } from '../categoryImage';
import type { Category, Product } from '../types';
import { isCakeConfigurator, type ProductFamily } from '../pastry';

type Collection = 'ALL' | 'CAKE' | 'CUSTOM' | '24H' | 'DESSERT' | 'NOUGAT' | 'BITES' | 'STANDARD';
type FamilyKey = 'ALL' | ProductFamily;
type SortMode = 'FEATURED' | 'BEST_SELLERS' | 'PRICE' | 'PRICE_DESC';

const COLLECTION_IDS: Collection[] = ['ALL', 'CAKE', 'CUSTOM', '24H', 'DESSERT', 'NOUGAT', 'BITES', 'STANDARD'];

const categoryTile = 'group relative flex h-[68px] w-[106px] shrink-0 flex-col items-center justify-center gap-1 overflow-hidden rounded-xl border px-1.5 text-center transition focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500 sm:h-20 sm:max-w-60 sm:flex-[1_0_8rem]';
const activeCategoryTile = 'border-brand-800 bg-brand-800 text-white shadow-[0_7px_16px_rgba(31,72,111,0.2)]';
const inactiveCategoryTile = 'border-brand-100 bg-white/90 text-ink hover:border-brand-300';

const FAMILY_LABELS: Record<FamilyKey, string> = {
  ALL: 'Todo el menú',
  CAKE: 'Tortas',
  DESSERT: 'Postres',
  NOUGAT: 'Turrones',
  BITES: 'Bocaditos',
};

const FAMILY_DESCRIPTIONS: Record<FamilyKey, string> = {
  ALL: 'Explora el catálogo completo y encuentra algo para cada celebración.',
  CAKE: 'Tortas clásicas y personalizables para celebrar sin complicarte.',
  DESSERT: 'Porciones dulces para disfrutar hoy o acompañar una reunión.',
  NOUGAT: 'Elige entre nuestros turrones y sus distintas presentaciones.',
  BITES: 'Bocaditos listos para compartir en reuniones y celebraciones.',
};

const matchesCollection = (product: Product, collection: Collection) => {
  if (product.cakeSaleMode === 'ADVANCED') return false;
  const family = product.family ?? 'CAKE';
  if (collection === 'CUSTOM') return isCakeConfigurator(product);
  if (collection === '24H') return product.categorySlug === 'tortas-24-horas';
  if (collection === 'STANDARD') return !isCakeConfigurator(product);
  if (collection === 'CAKE') return family === 'CAKE';
  if (collection === 'ALL') return true;
  return family === collection;
};

const familyForCollection = (collection: Collection): FamilyKey => {
  if (collection === 'DESSERT' || collection === 'NOUGAT' || collection === 'BITES') return collection;
  if (collection === 'CUSTOM' || collection === '24H' || collection === 'STANDARD' || collection === 'CAKE') return 'CAKE';
  return 'ALL';
};

const searchable = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es-PE');

const descendantIds = (categoryId: number, categories: Category[]) => {
  const ids = new Set<number>([categoryId]);
  let changed = true;
  while (changed) {
    changed = false;
    categories.forEach((category) => {
      if (category.parentId !== null && ids.has(category.parentId) && !ids.has(category.id)) {
        ids.add(category.id);
        changed = true;
      }
    });
  }
  return ids;
};

const MenuPage = () => {
  const { branchId } = useAppState();
  const [params, setParams] = useSearchParams();
  const requestedMode = params.get('modo');
  const requestedCollectionRaw = params.get('coleccion');
  const requestedCollection = requestedCollectionRaw as Collection | null;
  const businessRedirect = requestedCollectionRaw === 'DESIGNS' || requestedMode === 'ADVANCED';
  const collection: Collection = requestedCollection && COLLECTION_IDS.includes(requestedCollection)
    ? requestedCollection
    : ['CUSTOM', 'SEMI_CUSTOM'].includes(requestedMode ?? '') ? 'CUSTOM'
      : requestedMode === 'STANDARD' ? 'STANDARD' : 'ALL';
  const activeFamily = familyForCollection(collection);
  const categoryId = Number(params.get('categoria')) || null;
  const preparation = params.get('preparacion') ?? '';
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortMode>('FEATURED');
  const [filtersOpen, setFiltersOpen] = useState(Boolean(categoryId || preparation));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(12);
  const loadSequence = useRef(0);
  const hasProductsRef = useRef(false);
  const categoryScrollRef = useRef<HTMLDivElement>(null);
  const [canScrollCategoriesBack, setCanScrollCategoriesBack] = useState(false);
  const [canScrollCategoriesForward, setCanScrollCategoriesForward] = useState(false);

  const loadCatalog = useCallback(async (background = false) => {
    const request = ++loadSequence.current;
    let retryScheduled = false;
    let attempts = 0;
    if (!background || !hasProductsRef.current) setLoading(true);
    setError('');

    const load = async (): Promise<void> => {
      try {
        const [rows, groups] = await Promise.all([
          catalogApi.getProducts({ branchId, sort: 'BEST_SELLERS' }),
          catalogApi.getCategories(),
        ]);
        if (request !== loadSequence.current) return;
        setProducts(rows);
        setCategories(groups);
        hasProductsRef.current = rows.length > 0;
      } catch (cause) {
        if (request !== loadSequence.current) return;
        if (axios.isAxiosError(cause) && cause.response?.status === 503 && attempts++ < 30) {
          retryScheduled = true;
          setTimeout(() => { retryScheduled = false; void load(); }, 2000);
          return;
        }
        setError(getApiErrorMessage(cause));
      } finally {
        if (!retryScheduled && request === loadSequence.current) {
          setLoading(false);
        }
      }
    };

    await load();
  }, [branchId]);

  // Los cambios llegan por SSE. Evita un sondeo visible cada 30 s en el catálogo público.
  useLiveRefresh(['catalog', 'inventory'], () => loadCatalog(true), { enabled: !businessRedirect, intervalMs: 0 });

  const updateFilter = (name: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value); else next.delete(name);
    setParams(next);
  };

  const chooseCategory = (id: number | null) => {
    const next = new URLSearchParams(params);
    next.delete('modo');
    next.delete('coleccion');
    if (id === null) next.delete('categoria');
    else next.set('categoria', String(id));
    setParams(next);
  };

  const clearFilters = () => {
    const next = new URLSearchParams();
    if (collection !== 'ALL') next.set('coleccion', collection);
    setParams(next);
    setSearch('');
  };

  useEffect(() => {
    if (!businessRedirect) void loadCatalog();
    return () => { loadSequence.current += 1; };
  }, [businessRedirect, loadCatalog]);

  const scopedProducts = useMemo(
    () => products.filter((product) => matchesCollection(product, collection)),
    [products, collection],
  );

  const availableProductCount = useMemo(
    () => scopedProducts.filter((product) => product.isAvailable).length,
    [scopedProducts],
  );

  const categoryCounts = useMemo(() => {
    const counts = new Map<number, number>();
    categories.forEach((category) => {
      const scope = descendantIds(category.id, categories);
      counts.set(category.id, scopedProducts.filter((product) => scope.has(product.categoryId)).length);
    });
    return counts;
  }, [categories, scopedProducts]);

  const categoryRoots = useMemo(() => categories
    .filter((category) => category.parentId === null && (categoryCounts.get(category.id) ?? 0) > 0)
    .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name, 'es')), [categories, categoryCounts]);
  const categoryRootKey = useMemo(() => categoryRoots.map((category) => category.id).join(','), [categoryRoots]);

  const activeRootId = useMemo(() => {
    if (categoryId) return categoryRoots.find((category) => descendantIds(category.id, categories).has(categoryId))?.id ?? categoryId;
    if (collection === 'ALL') return null;
    return categoryRoots.find((category) => scopedProducts.some((product) => descendantIds(category.id, categories).has(product.categoryId)))?.id ?? null;
  }, [categories, categoryId, categoryRoots, collection, scopedProducts]);

  const categoryOptions = useMemo(() => {
    const options = categoryId
      ? categories.filter((category) => category.parentId === categoryId && (categoryCounts.get(category.id) ?? 0) > 0)
      : activeFamily !== 'ALL'
        ? categories.filter((category) => (categoryCounts.get(category.id) ?? 0) > 0 && !categories.some((child) => child.parentId === category.id && (categoryCounts.get(child.id) ?? 0) > 0))
        : [];
    return options.sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name, 'es'));
  }, [activeFamily, categoryId, categories, categoryCounts]);

  const categoryFilterOptions = useMemo(() => categories
    .filter((category) => (categoryCounts.get(category.id) ?? 0) > 0)
    .filter((category) => !categories.some((child) => child.parentId === category.id && (categoryCounts.get(child.id) ?? 0) > 0))
    .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name, 'es')), [categories, categoryCounts]);

  const categorySelectValue = categoryId !== null && categoryFilterOptions.some((category) => category.id === categoryId)
    ? String(categoryId)
    : '';

  const categoryScope = useMemo(
    () => (categoryId ? descendantIds(categoryId, categories) : null),
    [categoryId, categories],
  );

  const updateCategoryScroll = useCallback(() => {
    const strip = categoryScrollRef.current;
    if (!strip) return;
    setCanScrollCategoriesBack(strip.scrollLeft > 2);
    setCanScrollCategoriesForward(strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 2);
  }, []);

  const scrollCategories = (direction: -1 | 1) => {
    const strip = categoryScrollRef.current;
    if (!strip) return;
    strip.scrollBy({ left: direction * strip.clientWidth * 0.85, behavior: 'smooth' });
  };

  useEffect(() => {
    const strip = categoryScrollRef.current;
    if (!strip) return undefined;
    strip.scrollLeft = 0;
    updateCategoryScroll();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updateCategoryScroll);
    observer?.observe(strip);
    return () => observer?.disconnect();
  }, [businessRedirect, categoryRootKey, updateCategoryScroll]);

  const visible = useMemo(() => products
    .filter((product) => matchesCollection(product, collection))
    .filter((product) => (!categoryScope || categoryScope.has(product.categoryId)))
    .filter((product) => (!preparation || product.preparationMode === preparation))
    .filter((product) => searchable(`${product.name} ${product.description ?? ''}`).includes(searchable(search.trim())))
    .sort((left, right) => {
      if (sort === 'PRICE') return left.priceFrom - right.priceFrom;
      if (sort === 'PRICE_DESC') return right.priceFrom - left.priceFrom;
      if (sort === 'BEST_SELLERS') return (right.salesCount ?? 0) - (left.salesCount ?? 0) || Number(right.isFeatured) - Number(left.isFeatured);
      return Number(right.isFeatured) - Number(left.isFeatured) || (right.salesCount ?? 0) - (left.salesCount ?? 0) || left.name.localeCompare(right.name, 'es');
    }), [products, collection, categoryScope, preparation, search, sort]);

  useEffect(() => {
    setVisibleLimit(12);
  }, [collection, categoryId, preparation, search, sort]);

  const visibleProducts = visible.slice(0, visibleLimit);

  const selectedCategory = categories.find((category) => category.id === categoryId);
  const hasFilters = collection !== 'ALL' || categoryId !== null || preparation !== '' || search !== '';
  const resultCount = visible.length;
  const extraFilterCount = Number(categoryId !== null) + Number(preparation !== '');
  const sectionLabel = selectedCategory?.name ?? FAMILY_LABELS[activeFamily];

  if (businessRedirect) return <Navigate to={ROUTES.business} replace />;

  return (
    <div id="menu-page">
      <MenuHero customView={collection === 'CUSTOM'} />

      <div id="catalogo" className="container-shell scroll-mt-28 py-5 sm:py-6 lg:py-8">
        <nav aria-labelledby="catalog-categories-title" className="border-y border-line bg-white py-3 sm:rounded-card sm:border sm:px-4 sm:py-4">
          <div className="flex items-end justify-between gap-3 px-1 sm:px-0">
            <div>
              <p className="text-label-xs font-black uppercase tracking-[.16em] text-brand-700">Explora el menú</p>
              <h2 id="catalog-categories-title" className="mt-1 text-lg font-black tracking-[-.03em] text-ink sm:text-xl">Categorías</h2>
            </div>
            <span className="shrink-0 rounded-full border border-brand-100 bg-white/85 px-2.5 py-1 text-label font-bold text-brand-700 shadow-sm">
              {loading ? '...' : `${availableProductCount} opciones`}
            </span>
          </div>

          <div className="relative mt-3">
            {canScrollCategoriesBack && (
              <button
                type="button"
                onClick={() => scrollCategories(-1)}
                className="absolute left-2 top-1/2 z-10 grid size-8 -translate-y-1/2 place-items-center rounded-full border border-brand-200 bg-white/95 text-brand-800 shadow-e2 transition hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
                aria-label="Ver categorías anteriores"
              >
                <ChevronLeft className="size-5" aria-hidden="true" />
              </button>
            )}

            <div ref={categoryScrollRef} onScroll={updateCategoryScroll} className="flex gap-2 overflow-x-auto pb-1 sm:gap-3">
              <button
                type="button"
                aria-pressed={activeRootId === null}
                onClick={() => chooseCategory(null)}
                className={`${categoryTile} ${activeRootId === null ? activeCategoryTile : inactiveCategoryTile}`}
              >
                <span className={`grid size-7 place-items-center rounded-full border-2 border-white/80 shadow-sm sm:size-8 ${activeRootId === null ? 'bg-white/15 text-accent-200' : 'bg-brand-50 text-brand-700'}`}>
                  <LayoutGrid className="size-4" aria-hidden="true" />
                </span>
                <span className="text-label font-black leading-none">Todo</span>
                <span className={`text-micro leading-none ${activeRootId === null ? 'text-brand-100' : 'text-ink-muted'}`}>{products.length} productos</span>
              </button>
              {categoryRoots.map((category) => {
                const active = activeRootId === category.id;
                const count = categoryCounts.get(category.id) ?? 0;
                const image = categoryImage(category);
                return (
                  <button
                    key={category.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => chooseCategory(active ? null : category.id)}
                    className={`${categoryTile} ${active ? activeCategoryTile : inactiveCategoryTile}`}
                  >
                    {image && <ResponsiveImage src={image} alt="" sizes="32px" variant="thumbnail" loading="lazy" className="size-7 rounded-full border-2 border-white/80 object-cover shadow-sm transition duration-300 group-hover:scale-105 sm:size-8" />}
                    <span className="line-clamp-2 max-w-full text-label font-black leading-[1.05]">{category.name}</span>
                    <span className={`text-micro leading-none ${active ? 'text-brand-100' : 'text-ink-muted'}`}>{count} producto{count === 1 ? '' : 's'}</span>
                  </button>
                );
              })}
            </div>

            {canScrollCategoriesForward && (
              <button
                type="button"
                onClick={() => scrollCategories(1)}
                className="absolute right-2 top-1/2 z-10 grid size-8 -translate-y-1/2 place-items-center rounded-full border border-brand-200 bg-white/95 text-brand-800 shadow-e2 transition hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
                aria-label="Ver más categorías"
              >
                <ChevronRight className="size-5" aria-hidden="true" />
              </button>
            )}
          </div>
        </nav>

        <section className="relative z-20 mt-4 rounded-card border border-line bg-white shadow-e2" aria-label="Buscar y filtrar productos">
          <div className="p-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Input
                type="search"
                aria-label="Buscar producto"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar productos"
                startAdornment={<Search className="size-4.5 text-ink-muted" />}
                className="w-full min-w-0 sm:flex-1"
              />
              <div className="flex w-full items-center gap-2 sm:w-auto sm:shrink-0">
                <Button
                  variant={filtersOpen ? 'primary' : 'outline'}
                  aria-expanded={filtersOpen}
                  aria-controls="catalog-extra-filters"
                  onClick={() => setFiltersOpen((open) => !open)}
                  leftIcon={<SlidersHorizontal className="size-4" />}
                  className="min-w-0 flex-1 sm:flex-none"
                  sx={{ minHeight: 44 }}
                >
                  Filtros{extraFilterCount > 0 ? ` (${extraFilterCount})` : ''}<ChevronDown className={`ml-1 size-4 transition-transform ${filtersOpen ? 'rotate-180' : ''}`} />
                </Button>
                {hasFilters && <button type="button" onClick={clearFilters} className="inline-flex min-h-11 w-24 shrink-0 items-center justify-center whitespace-nowrap rounded-field border border-transparent px-3 text-sm font-bold text-brand-700 transition hover:border-brand-200 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 sm:w-auto">Limpiar</button>}
              </div>
            </div>

            {categoryOptions.length > 0 && (
              <div className="mt-6 border-t border-line pt-5">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <p className="text-label font-black uppercase tracking-[.14em] text-brand-700">Tipos de {(selectedCategory?.name ?? FAMILY_LABELS[activeFamily]).toLocaleLowerCase('es-PE')}</p>
                    <p className="mt-1 hidden text-sm text-ink-muted sm:block">Selecciona una subcategoría para ver solo esos productos.</p>
                  </div>
                  {selectedCategory && <span className="text-xs font-bold text-brand-700">Viendo: {selectedCategory.name}</span>}
                </div>
                <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
                  {categoryOptions.map((category) => {
                    const active = categoryId === category.id;
                    const count = categoryCounts.get(category.id) ?? 0;
                    return (
                      <button
                        key={category.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => chooseCategory(active ? null : category.id)}
                        className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full border px-3.5 text-sm font-bold transition ${active ? 'border-brand-700 bg-brand-700 text-white' : 'border-line bg-white text-ink hover:border-brand-400 hover:bg-brand-50'}`}
                      >
                        {category.name}<span className={`rounded-full px-1.5 py-0.5 text-label-xs ${active ? 'bg-white/15 text-white' : 'bg-brand-50 text-brand-700'}`}>{count}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div id="catalog-extra-filters" hidden={!filtersOpen}>
              <div className="mt-4 border-t border-line pt-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <p className="text-sm font-bold text-ink">Ajusta tu búsqueda</p>
                  {extraFilterCount > 0 && <span className="text-xs font-semibold text-brand-700">{extraFilterCount} activo{extraFilterCount === 1 ? '' : 's'}</span>}
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <Select label="Tipo de producto" value={categorySelectValue} onChange={(event) => updateFilter('categoria', event.target.value)}>
                    <SelectOption value="">Todos los tipos</SelectOption>
                    {categoryFilterOptions.map((category) => <SelectOption key={category.id} value={String(category.id)}>{category.name}</SelectOption>)}
                  </Select>
                  <Select label="Preparación" value={preparation} onChange={(event) => updateFilter('preparacion', event.target.value)}>
                    <SelectOption value="">Todas</SelectOption>
                    <SelectOption value="MADE_TO_ORDER">Por encargo</SelectOption>
                    <SelectOption value="READY_STOCK">Producto preparado</SelectOption>
                  </Select>
                </div>
              </div>
            </div>
          </div>
        </section>

        {collection === '24H' && <p role="note" className="mt-5 rounded-xl border border-accent-200 bg-accent-50 px-4 py-3 text-sm leading-6 text-accent-900">Esta colección incluye tortas por pedido y tortas ya preparadas. Consulta en cada producto su anticipación y las existencias del taller.</p>}

        <div className="mb-4 mt-5 flex flex-col gap-3 border-b border-line pb-4 sm:mb-6 sm:mt-7 sm:gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-label font-black uppercase tracking-[.14em] text-brand-700">{sectionLabel}</p>
            <h2 className="mt-1.5 text-2xl font-black tracking-tight text-ink" aria-live="polite">
              {loading && !products.length ? 'Preparando algo especial…' : error && !products.length ? 'Explora nuestros productos' : `${resultCount} producto${resultCount === 1 ? '' : 's'} para elegir`}
            </h2>
            <p className="mt-1 hidden text-sm text-ink-muted sm:block">{selectedCategory?.description ?? FAMILY_DESCRIPTIONS[activeFamily]}</p>
          </div>
          <div className="w-full sm:w-56">
            <Select label="Ordenar" size="small" value={sort} onChange={(event) => setSort(event.target.value as SortMode)}>
              <SelectOption value="FEATURED">Recomendados</SelectOption>
              <SelectOption value="BEST_SELLERS">Más vendidos</SelectOption>
              <SelectOption value="PRICE">Menor precio</SelectOption>
              <SelectOption value="PRICE_DESC">Mayor precio</SelectOption>
            </Select>
          </div>
        </div>

        {error && products.length === 0 ? (
          <div role="alert" className="rounded-xl bg-red-50 p-4 text-red-800">
            <p>{error}</p>
            <Button className="mt-3" size="sm" variant="outline" onClick={() => void loadCatalog()}>Reintentar</Button>
          </div>
        ) : loading && products.length === 0 ? (
          <div role="status" aria-label="Cargando el catálogo"><ProductGridSkeleton count={6} /></div>
        ) : resultCount ? (
          <>
            <div className={`grid gap-5 md:grid-cols-2 ${resultCount < 3 ? 'xl:grid-cols-2' : 'xl:grid-cols-3'} xl:gap-6`}>
              {visibleProducts.map((product, index) => <ProductCard key={product.id} product={product} priority={index === 0} />)}
            </div>
            {visible.length > visibleProducts.length && (
              <div className="mt-8 flex justify-center">
                <Button variant="outline" onClick={() => setVisibleLimit((limit) => limit + 12)}>
                  Ver {Math.min(12, visible.length - visibleProducts.length)} productos más
                </Button>
              </div>
            )}
          </>
        ) : error ? (
          <div role="status" className="rounded-xl border border-accent-200 bg-accent-50 p-4 text-sm leading-6 text-accent-900">
            No pudimos actualizar la disponibilidad. Mostramos la última información cargada.
            <button type="button" className="ml-2 font-bold underline underline-offset-2" onClick={() => void loadCatalog(true)}>Reintentar</button>
          </div>
        ) : (
          <EmptyState
            icon={hasFilters ? SearchX : CakeSlice}
            title={hasFilters ? 'No hay productos con esta selección' : 'Estamos preparando nuestro catálogo'}
            description={hasFilters ? 'Prueba otro tipo, cambia de familia o limpia los filtros para explorar lo disponible.' : 'Los productos aparecerán aquí cuando estén publicados y listos para recibir pedidos.'}
            action={hasFilters ? <Button variant="outline" onClick={clearFilters}>Ver todo el menú</Button> : undefined}
          />
        )}
      </div>
    </div>
  );
};

export default MenuPage;
