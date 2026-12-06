import { ListToolbar, ListToolbarSelect } from '@components/ui/ListToolbar';
import { useCallback, useEffect, useState } from 'react';
import { Menu, MenuItem, Tooltip } from '@mui/material';
import { Activity, Archive, BarChart3, Calculator, ChevronDown, MoreHorizontal, Pencil, Plus, SlidersHorizontal, Ticket } from 'lucide-react';
import toast from '@components/mui/MuiToast';
import { Badge } from '@components/ui/Badge';
import { Button } from '@components/ui/Button';
import { Input } from '@components/ui/Input';
import { Select, SelectOption } from '@components/ui/Select';
import { Checkbox } from '@components/ui/Checkbox';
import { Modal } from '@components/ui/Modal';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { Card } from '@components/ui/Card';
import { FormSection } from '@components/ui/FormSection';
import { ResponsiveSectionNav } from '@components/ui/ResponsiveSectionNav';
import { EmptyState } from '@components/common/EmptyState';
import { ModuleLoader, TableLoader } from '@components/common/PageLoader';
import { AdminPageHeader } from '@features/admin/components/AdminPageHeader';
import { LoadError } from '@components/common/LoadError';
import { getApiErrorMessage } from '@services/api/client';
import { cn } from '@lib/cn';
import { formatCurrency, formatDateOnly } from '@lib/format';
import { StatusBadge } from '@components/ui/StatusBadge';
import { commercialApi, type AdminCoupon, type AdminCouponRedemption, type CouponPreview } from '../services/commercialAdmin.service';

const TYPES = [
  { value: 'PERCENT', label: 'Porcentaje (%)' },
  { value: 'FIXED', label: 'Importe fijo (S/)' },
  { value: 'FREE_DELIVERY', label: 'Delivery gratis' },
];

const EMPTY = {
  code: '',
  description: '',
  discountType: 'PERCENT',
  value: '10',
  minOrderAmount: '30',
  maxDiscountAmount: '',
  validFrom: '',
  validUntil: '',
  usageLimit: '',
  usageLimitPerUser: '1',
  stackMode: 'STACKABLE',
  budgetAmount: '',
  branchIds: '',
  productIds: '',
  paymentMethods: '',
  deliveryTypes: '',
  firstOrderOnly: false,
};

const parseIds = (value: string): number[] => value.split(',').map((item) => Number(item.trim())).filter((item) => Number.isInteger(item) && item > 0);

/**
 * VIGENCIA Y TOPE DE CANJES (F19)
 * ---------------------------------------------------------------------------
 * El backend acepta `validUntil` y `usageLimit` desde el primer dia y el motor de
 * cupones los respeta, pero el formulario no los exponia: todo cupon creado desde
 * el panel nacia ETERNO e ILIMITADO mientras la tabla prometia "Usos x/y" y una
 * columna "Vence" que siempre decia "Sin vencimiento".
 *
 * El campo es una fecha suelta y el cupon deja de aceptarse al TERMINAR ese dia,
 * que es lo que entiende quien escribe "vence el 31 de diciembre". La conversion
 * se hace aqui, en hora local, y viaja en ISO: dejar que el servidor interprete
 * "2026-12-31" lo colocaria a medianoche UTC, o sea el 30 a las 19:00 en Lima.
 */
const toIsoEndOfDay = (value: string): string | null =>
  value ? new Date(`${value}T23:59:59`).toISOString() : null;

/** ISO -> AAAA-MM-DD en hora local (`toISOString` daria el dia anterior en Lima). */
const toDateInput = (value: string | null): string => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

type CouponSection = 'coupons' | 'simulation' | 'summary';
type CouponStatusFilter = 'ALL' | AdminCoupon['status'];

const statusMap = {
  ACTIVE: { label: 'Activo', variant: 'brand' },
  SCHEDULED: { label: 'Programado', variant: 'warning' },
  PAUSED: { label: 'Pausado', variant: 'neutral' },
  EXPIRED: { label: 'Vencido', variant: 'danger' },
  EXHAUSTED: { label: 'Agotado', variant: 'danger' },
  ARCHIVED: { label: 'Archivado', variant: 'neutral' },
} as const;

const describeBenefit = (coupon: AdminCoupon) => {
  if (coupon.discountType === 'FREE_DELIVERY') return 'Delivery gratis';
  return coupon.discountType === 'PERCENT' ? `${coupon.value}% de descuento` : formatCurrency(coupon.value);
};

/** Cupones (RN-010, RN-011). Apagar uno no borra los canjes ya hechos. */
const CouponsPage = () => {
  const confirm = useConfirm();
  const [coupons, setCoupons] = useState<AdminCoupon[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState<AdminCoupon | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  /** Clave de la fila en curso: sin ella el segundo toque repetia la llamada. */
  const [busy, setBusy] = useState<string | null>(null);
  const [section, setSection] = useState<CouponSection>('coupons');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [couponMenu, setCouponMenu] = useState<{ coupon: AdminCoupon; anchor: HTMLElement } | null>(null);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<CouponStatusFilter>('ALL');
  const [previewForm, setPreviewForm] = useState<{ code: string; subtotal: string; deliveryType: 'DELIVERY' | 'PICKUP' | 'DINE_IN'; paymentMethod: 'ONLINE' | 'YAPE' | 'PLIN' | 'CASH' }>({ code: '', subtotal: '100', deliveryType: 'DELIVERY', paymentMethod: 'ONLINE' });
  const [preview, setPreview] = useState<CouponPreview | null>(null);
  const [metricsCoupon, setMetricsCoupon] = useState<AdminCoupon | null>(null);
  const [metrics, setMetrics] = useState<{ reserved: number; confirmed: number; released: number; discountConfirmed: number; budgetAmount: number | null; budgetUsed: number; budgetRemaining: number | null; grossSales: number; averageOrderValue: number } | null>(null);
  const [redemptions, setRedemptions] = useState<AdminCouponRedemption[]>([]);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      setCoupons(await commercialApi.coupons());
    } catch (error) {
      // Sin esto, un fallo de red dejaba la tabla vacia y sin una sola palabra.
      setLoadError(getApiErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async () => {
    if (!form.code || !form.description) {
      toast.error('Completa el codigo y la descripcion');
      return;
    }
    if (form.validUntil && new Date(`${form.validUntil}T23:59:59`).getTime() < Date.now()) {
      toast.error('La fecha de vencimiento ya pasó');
      return;
    }

    setIsSaving(true);
    try {
      await commercialApi.createCoupon({
        code: form.code,
        description: form.description,
        discountType: form.discountType,
        value: Number(form.value),
        minOrderAmount: Number(form.minOrderAmount),
        maxDiscountAmount: form.maxDiscountAmount ? Number(form.maxDiscountAmount) : null,
        validFrom: form.validFrom ? new Date(`${form.validFrom}T00:00:00`).toISOString() : null,
        validUntil: toIsoEndOfDay(form.validUntil),
        usageLimit: form.usageLimit ? Number(form.usageLimit) : null,
        usageLimitPerUser: Number(form.usageLimitPerUser),
        stackMode: form.stackMode as AdminCoupon['stackMode'],
        budgetAmount: form.budgetAmount ? Number(form.budgetAmount) : null,
        rules: {
          branchIds: parseIds(form.branchIds),
          productIds: parseIds(form.productIds),
          paymentMethods: form.paymentMethods.split(',').map((item) => item.trim().toUpperCase()).filter(Boolean),
          deliveryTypes: form.deliveryTypes.split(',').map((item) => item.trim().toUpperCase()).filter(Boolean),
          firstOrderOnly: form.firstOrderOnly,
        },
      });

      toast.success('Cupon creado');
      setIsCreating(false);
      setForm(EMPTY);
      await load();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  const handleEdit = async () => {
    if (!editing) return;
    if (editing.description.trim().length < 3) {
      toast.error('Escribe la descripcion del cupon');
      return;
    }
    if (editing.usageLimit !== null && editing.usageLimit < editing.usedCount) {
      toast.error(`Ese cupón ya se usó ${editing.usedCount} veces: el tope no puede ser menor`);
      return;
    }

    setIsSaving(true);
    try {
      await commercialApi.updateCoupon(editing.id, {
        description: editing.description.trim(),
        validUntil: editing.validUntil,
        validFrom: editing.validFrom,
        value: editing.value,
        minOrderAmount: editing.minOrderAmount,
        maxDiscountAmount: editing.maxDiscountAmount,
        usageLimit: editing.usageLimit,
        stackMode: editing.stackMode,
        budgetAmount: editing.budgetAmount,
        expectedVersion: editing.version,
        rules: editing.rules,
      });
      toast.success('Cupon actualizado');
      setEditing(null);
      await load();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  const handleArchive = async (coupon: AdminCoupon) => {
    const { confirmed } = await confirm({
      title: `Archivar ${coupon.code}`,
      message: 'Se dejará de aceptar y conservará todo su historial. Esta acción no se puede revertir desde el panel.',
      confirmLabel: 'Archivar cupón',
      tone: 'danger',
    });
    if (!confirmed) return;
    setBusy(`archive-${coupon.id}`);
    try {
      await commercialApi.archiveCoupon(coupon.id, coupon.version);
      toast.success('Cupón archivado');
      await load();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const handlePreview = async () => {
    if (!previewForm.code.trim() || Number(previewForm.subtotal) < 0) {
      toast.error('Indica un código y un subtotal válido');
      return;
    }
    try {
      setPreview(await commercialApi.previewCoupon({ code: previewForm.code, subtotal: Number(previewForm.subtotal), deliveryType: previewForm.deliveryType, paymentMethod: previewForm.paymentMethod }));
    } catch (error) {
      setPreview(null);
      toast.error(getApiErrorMessage(error));
    }
  };

  const handleMetrics = async (coupon: AdminCoupon) => {
    setMetricsCoupon(coupon);
    setMetrics(null);
    setRedemptions([]);
    try {
      const [nextMetrics, nextRedemptions] = await Promise.all([commercialApi.couponMetrics(coupon.id), commercialApi.couponRedemptions(coupon.id)]);
      setMetrics(nextMetrics);
      setRedemptions(nextRedemptions);
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    }
  };

  const handleToggle = async (coupon: AdminCoupon) => {
    if (coupon.isActive) {
      const { confirmed } = await confirm({
        title: `Apagar ${coupon.code}`,
        message:
          'Deja de aceptarse en el acto, también en los carritos que ya lo tienen puesto. Los canjes hechos no se borran y puedes volver a activarlo.',
        confirmLabel: 'Apagar cupón',
        tone: 'danger',
      });
      if (!confirmed) return;
    }

    setBusy(`toggle-${coupon.id}`);
    try {
      await commercialApi.toggleCoupon(coupon.id, !coupon.isActive);
      toast.success(coupon.isActive ? 'Cupon apagado' : 'Cupon activado');
      await load();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  if (isLoading) return <ModuleLoader />;

  const term = query.trim().toLocaleLowerCase('es');
  const hasFilters = Boolean(term) || statusFilter !== 'ALL';
  const activeCount = coupons.filter((coupon) => coupon.status === 'ACTIVE').length;
  const visibleCoupons = coupons
    .filter((coupon) =>
      (statusFilter === 'ALL' || coupon.status === statusFilter) &&
      `${coupon.code} ${coupon.description}`.toLocaleLowerCase('es').includes(term),
    )
    .sort((first, second) => Number(second.status === 'ACTIVE') - Number(first.status === 'ACTIVE'));
  const clearFilters = () => {
    setQuery('');
    setStatusFilter('ALL');
  };

  return (
    <div className="grid min-w-0 gap-4">
      <AdminPageHeader className="mb-0" eyebrow="Promociones" title="Cupones" icon={Ticket} />

      <ResponsiveSectionNav
        variant="sidebar"
        label="Sección de cupones"
        navigationLabel="Secciones de cupones"
        value={section}
        groups={[
          { label: 'Promociones', items: [
            { value: 'coupons', label: 'Cupones', icon: Ticket },
            { value: 'simulation', label: 'Simular cupón', icon: Calculator },
          ] },
          { label: 'Seguimiento', items: [{ value: 'summary', label: 'Resumen', icon: BarChart3 }] },
        ]}
        onChange={(value) => {
          setSection(value as CouponSection);
          if (value === 'simulation') setPreview(null);
        }}
      >
        <div className="@container grid min-w-0 gap-4">
          {loadError && coupons.length > 0 && section !== 'simulation' && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-red-200 bg-red-50/60 px-3 py-2 text-sm text-red-800">
              <span className="min-w-0 wrap-anywhere">No pudimos actualizar la lista: {loadError}</span>
              <Button size="sm" variant="outline" onClick={() => void load()}>Reintentar</Button>
            </div>
          )}

          {section === 'coupons' && (
            <FormSection
              title="Campañas"
              icon={Ticket}
              density="compact"
              headingLevel={2}
              className="min-w-0 p-3.5 [&>[data-ui-form-section-header]]:mb-3"
            >
              <div className="mb-3 flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  aria-expanded={filtersOpen}
                  aria-controls="coupon-filters"
                  className="flex min-h-11 min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-field border border-line bg-surface px-2.5 py-2 text-left hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-brand-600"
                  onClick={() => setFiltersOpen((current) => !current)}
                >
                  <span className="flex items-center gap-1.5 text-sm font-semibold">
                    <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0 text-brand-700" />
                    <span className="hidden min-[400px]:inline">Buscar y filtrar</span>
                    <span className="min-[400px]:hidden">Filtros</span>
                  </span>
                  <span className="flex items-center gap-1">
                    {!loadError && (hasFilters ? (
                      <Badge variant="brand">{visibleCoupons.length} {visibleCoupons.length === 1 ? 'resultado' : 'resultados'}</Badge>
                    ) : (
                      <Badge variant={activeCount ? 'success' : 'neutral'}>{activeCount} {activeCount === 1 ? 'activo' : 'activos'}</Badge>
                    ))}
                    <ChevronDown aria-hidden="true" className={cn('size-4 shrink-0 text-ink-muted', filtersOpen && 'rotate-180')} />
                  </span>
                </button>
                <Tooltip title="Nuevo cupón">
                  <Button
                    size="sm"
                    aria-label="Nuevo cupón"
                    onClick={() => setIsCreating(true)}
                    sx={{ minWidth: 44, minHeight: 44, gap: 1 }}
                  >
                    <Plus aria-hidden="true" className="size-4" />
                    <span className="hidden min-[460px]:inline">Nuevo cupón</span>
                  </Button>
                </Tooltip>
              </div>

              <div id="coupon-filters" hidden={!filtersOpen} className="mb-3">
                <ListToolbar
                  className="shadow-none"
                  ariaLabel="Buscar y filtrar cupones"
                  search={{ label: 'Buscar campaña', placeholder: 'Código o descripción', value: query, onChange: setQuery }}
                  results={`${visibleCoupons.length} de ${coupons.length} cupones`}
                  onReset={hasFilters ? clearFilters : undefined}
                >
                  <ListToolbarSelect<CouponStatusFilter>
                    label="Estado"
                    value={statusFilter}
                    onChange={(value) => setStatusFilter(value as CouponStatusFilter)}
                    options={[
                      { value: 'ALL', label: 'Todos' },
                      ...Object.entries(statusMap).map(([value, option]) => ({ value: value as AdminCoupon['status'], label: `${option.label}s` })),
                    ]}
                  />
                </ListToolbar>
              </div>

              {loadError && coupons.length === 0 ? (
                <LoadError title="No pudimos cargar los cupones" message={loadError} onRetry={() => void load()} />
              ) : visibleCoupons.length === 0 ? (
                <EmptyState
                  variant="inset"
                  icon={hasFilters ? SlidersHorizontal : Ticket}
                  title={coupons.length ? 'Ningún cupón coincide' : 'Todavía no hay cupones'}
                  description={coupons.length ? 'Ajusta la búsqueda o el estado para ver otras campañas.' : 'Crea tu primera campaña con «Nuevo cupón».'}
                  action={hasFilters ? <Button size="sm" variant="outline" onClick={clearFilters}>Quitar filtros</Button> : undefined}
                />
              ) : (
                <div role="list" aria-label="Listado de cupones" className="grid gap-3 @min-[480px]:grid-cols-2 @min-[850px]:grid-cols-3">
                  {visibleCoupons.map((coupon) => {
                    const usagePercent = coupon.usageLimit ? Math.min(100, Math.round((coupon.usedCount / coupon.usageLimit) * 100)) : 0;
                    const acting = busy === `toggle-${coupon.id}` || busy === `archive-${coupon.id}`;
                    return (
                      <Card
                        key={coupon.id}
                        role="listitem"
                        shadow="none"
                        className={cn('flex min-w-0 flex-col gap-2.5 p-3 @min-[580px]:p-4', coupon.status === 'ACTIVE' && 'border-brand-200')}
                      >
                        <div className="min-w-0">
                          <div className="flex min-w-0 flex-wrap items-center justify-between gap-1.5">
                            <h3 className="min-w-0 font-mono text-sm font-extrabold wrap-anywhere text-ink sm:text-base">{coupon.code}</h3>
                            <StatusBadge status={coupon.status} map={statusMap} />
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-xs wrap-anywhere text-ink-muted">{coupon.description}</p>
                        </div>

                        <div className="rounded-field bg-brand-50/60 px-2.5 py-2">
                          <p className="text-base font-extrabold wrap-anywhere tabular-nums text-brand-900 @min-[580px]:text-lg">{describeBenefit(coupon)}</p>
                          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-muted">
                            <span className="wrap-anywhere">Compra mínima {formatCurrency(coupon.minOrderAmount)}</span>
                            {coupon.discountType === 'PERCENT' && coupon.maxDiscountAmount !== null && (
                              <span className="wrap-anywhere">Tope {formatCurrency(coupon.maxDiscountAmount)}</span>
                            )}
                          </div>
                        </div>

                        <div className="grid gap-1 text-xs text-ink-muted">
                          <p className="wrap-anywhere">
                            {coupon.usedCount} {coupon.usedCount === 1 ? 'canje confirmado' : 'canjes confirmados'}
                            {' · '}{coupon.usageLimit === null ? 'Sin tope total' : `Límite ${coupon.usageLimit}`}
                          </p>
                          {coupon.usageLimit !== null && (
                            <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-pill bg-surface-muted">
                              <div className={cn('h-full rounded-pill', coupon.status === 'EXHAUSTED' ? 'bg-red-500' : 'bg-brand-600')} style={{ width: `${usagePercent}%` }} />
                            </div>
                          )}
                        </div>

                        <details className="group text-xs text-ink-muted">
                          <summary className="inline-flex cursor-pointer items-center gap-1 rounded-field font-semibold text-brand-800 focus-visible:outline-2 focus-visible:outline-brand-600 [&::-webkit-details-marker]:hidden">
                            Vigencia y límites
                            <ChevronDown aria-hidden="true" className="size-3.5 group-open:rotate-180" />
                          </summary>
                          <dl className="mt-2 grid gap-2 rounded-field bg-surface-muted px-2.5 py-2">
                            <div>
                              <dt className="font-semibold text-ink">Vigencia</dt>
                              <dd>{coupon.validFrom ? `Desde ${formatDateOnly(coupon.validFrom)}` : 'Desde ahora'}{coupon.validUntil ? ` · hasta ${formatDateOnly(coupon.validUntil)}` : ' · sin vencimiento'}</dd>
                            </div>
                            <div>
                              <dt className="font-semibold text-ink">Por cliente</dt>
                              <dd>Máx. {coupon.usageLimitPerUser} {coupon.usageLimitPerUser === 1 ? 'uso' : 'usos'}</dd>
                            </div>
                            {coupon.budgetAmount !== null && (
                              <div>
                                <dt className="font-semibold text-ink">Presupuesto utilizado</dt>
                                <dd className="wrap-anywhere">{formatCurrency(coupon.budgetUsed)} de {formatCurrency(coupon.budgetAmount)}</dd>
                              </div>
                            )}
                          </dl>
                        </details>

                        <div className="mt-auto flex flex-wrap items-center justify-between gap-1.5 border-t border-line pt-2">
                          <Button
                            size="sm"
                            variant="outline"
                            leftIcon={<Pencil className="size-3.5" />}
                            onClick={() => setEditing(coupon)}
                            sx={{ minHeight: 44 }}
                          >
                            Editar campaña
                          </Button>
                          <Tooltip title="Más acciones">
                            <span className="inline-flex">
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label={`Más acciones para ${coupon.code}`}
                                aria-haspopup="menu"
                                aria-expanded={couponMenu?.coupon.id === coupon.id}
                                onClick={(event) => setCouponMenu({ coupon, anchor: event.currentTarget })}
                                isLoading={acting}
                                sx={{ minWidth: 44, minHeight: 44, p: 0, '& .MuiButton-startIcon': { m: 0 } }}
                              >
                                {!acting && <MoreHorizontal aria-hidden="true" className="size-5" />}
                              </Button>
                            </span>
                          </Tooltip>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              )}
            </FormSection>
          )}

          {section === 'simulation' && (
            <FormSection
              title="Simular cupón"
              icon={Calculator}
              description="Usa la misma validación que el checkout antes de publicar una campaña."
              density="compact"
              headingLevel={2}
              className="min-w-0"
            >
              <div className="grid max-w-xl gap-3">
                <div className="grid gap-3 @min-[480px]:grid-cols-2">
                  <Input label="Código" value={previewForm.code} onChange={(event) => setPreviewForm((current) => ({ ...current, code: event.target.value.toUpperCase() }))} placeholder="VERANO20" />
                  <Input label="Subtotal del carrito" type="number" min="0" value={previewForm.subtotal} onChange={(event) => setPreviewForm((current) => ({ ...current, subtotal: event.target.value }))} />
                  <Select id="preview-delivery-type" label="Tipo de entrega" value={previewForm.deliveryType} onChange={(event) => setPreviewForm((current) => ({ ...current, deliveryType: event.target.value as typeof current.deliveryType }))}>
                    <SelectOption value="DELIVERY">Delivery</SelectOption>
                    <SelectOption value="PICKUP">Recojo</SelectOption>
                    <SelectOption value="DINE_IN">Salón</SelectOption>
                  </Select>
                  <Select id="preview-payment-method" label="Medio de pago" value={previewForm.paymentMethod} onChange={(event) => setPreviewForm((current) => ({ ...current, paymentMethod: event.target.value as typeof current.paymentMethod }))}>
                    <SelectOption value="ONLINE">Pasarela</SelectOption>
                    <SelectOption value="YAPE">Yape</SelectOption>
                    <SelectOption value="PLIN">Plin</SelectOption>
                    <SelectOption value="CASH">Efectivo</SelectOption>
                  </Select>
                </div>
                <Button className="justify-self-start" onClick={() => void handlePreview()}>Calcular</Button>
                {preview && (
                  <div className="rounded-card border border-brand-200 bg-brand-50/60 p-3.5 text-sm wrap-anywhere">
                    <p className="font-extrabold text-brand-900">{preview.code} · {preview.description}</p>
                    <p className="mt-1 font-semibold text-brand-900">{preview.freeDelivery ? 'Delivery gratis' : `Descuento de ${formatCurrency(preview.amount)}`}</p>
                    <p className="mt-1 text-xs text-ink-muted">Cupón {preview.stackMode === 'EXCLUSIVE' ? 'exclusivo' : 'combinable'} · Impacto presupuestal de {formatCurrency(preview.budgetImpact)}</p>
                  </div>
                )}
              </div>
            </FormSection>
          )}

          {section === 'summary' && (
            <FormSection title="Resumen de promociones" icon={BarChart3} density="compact" headingLevel={2} className="min-w-0">
              {loadError && coupons.length === 0 ? (
                <LoadError title="No pudimos cargar el resumen" message={loadError} onRetry={() => void load()} />
              ) : (
                <>
                  <dl className="grid grid-cols-2 gap-2 @min-[720px]:grid-cols-4">
                    {[
                      { label: 'Campañas', value: coupons.length },
                      { label: 'Activos', value: activeCount },
                      { label: 'Canjes confirmados', value: coupons.reduce((total, coupon) => total + coupon.usedCount, 0) },
                      { label: 'Vencidos o agotados', value: coupons.filter((coupon) => coupon.status === 'EXPIRED' || coupon.status === 'EXHAUSTED').length },
                    ].map(({ label, value }) => (
                      <div key={label} className="rounded-card border border-line bg-surface p-3">
                        <dt className="text-xs font-semibold text-ink-muted">{label}</dt>
                        <dd className="mt-1 text-xl font-extrabold tabular-nums text-ink">{value}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="mt-3 text-sm text-ink-muted">El cupón se reserva al crear el pedido y se consume al confirmar el pago.</p>
                  <p className="mt-2 text-sm text-ink-muted">
                    La base de la comisión de plataforma es la venta neta de productos después del descuento.
                  </p>
                </>
              )}
            </FormSection>
          )}
        </div>
      </ResponsiveSectionNav>

      <Menu
        anchorEl={couponMenu?.anchor ?? null}
        open={Boolean(couponMenu)}
        onClose={() => setCouponMenu(null)}
        slotProps={{ list: { 'aria-label': 'Acciones del cupón' } }}
      >
        {couponMenu && [
          <MenuItem key="metrics" sx={{ minHeight: 44, gap: 1.5 }} onClick={() => {
            setCouponMenu(null);
            void handleMetrics(couponMenu.coupon);
          }}>
            <Activity aria-hidden="true" className="size-4" /> Métricas
          </MenuItem>,
          ...(couponMenu.coupon.status !== 'ARCHIVED' ? [
            <MenuItem key="toggle" disabled={busy !== null} sx={{ minHeight: 44 }} onClick={() => {
              setCouponMenu(null);
              void handleToggle(couponMenu.coupon);
            }}>
              {couponMenu.coupon.isActive ? 'Pausar' : 'Activar'}
            </MenuItem>,
            <MenuItem key="archive" disabled={busy !== null} sx={{ minHeight: 44, gap: 1.5, color: 'error.dark' }} onClick={() => {
              setCouponMenu(null);
              void handleArchive(couponMenu.coupon);
            }}>
              <Archive aria-hidden="true" className="size-4" /> Archivar
            </MenuItem>,
          ] : []),
        ]}
      </Menu>

      <Modal
        isOpen={isCreating}
        onClose={() => setIsCreating(false)}
        title="Nuevo cupón"
        description="El código se guarda en mayúsculas."
        icon={Ticket}
        eyebrow="Promociones"
        disableBackdropClose
      >
        <div className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Código"
              value={form.code}
              onChange={(e) => setForm((c) => ({ ...c, code: e.target.value.toUpperCase() }))}
              placeholder="VERANO20"
            />

              <Select
                id="type"
                label="Tipo"
                value={form.discountType}
                onChange={(e) => setForm((c) => ({ ...c, discountType: e.target.value }))}
              >
                {TYPES.map((type) => (
                  <SelectOption key={type.value} value={type.value}>
                    {type.label}
                  </SelectOption>
                ))}
              </Select>
          </div>

          <Input
            label="Descripción"
            value={form.description}
            onChange={(e) => setForm((c) => ({ ...c, description: e.target.value }))}
            placeholder="20% de descuento de verano"
          />

          <div className="grid gap-3 sm:grid-cols-3">
            {form.discountType !== 'FREE_DELIVERY' && (
              <Input
                label={form.discountType === 'PERCENT' ? 'Porcentaje' : 'Importe'}
                type="number"
                value={form.value}
                onChange={(e) => setForm((c) => ({ ...c, value: e.target.value }))}
              />
            )}

            <Input
              label="Pedido minimo"
              type="number"
              value={form.minOrderAmount}
              onChange={(e) => setForm((c) => ({ ...c, minOrderAmount: e.target.value }))}
            />

            {form.discountType === 'PERCENT' && (
              <Input
                label="Tope del descuento"
                type="number"
                value={form.maxDiscountAmount}
                onChange={(e) => setForm((c) => ({ ...c, maxDiscountAmount: e.target.value }))}
                placeholder="15"
              />
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Input
              label="Vigente desde"
              type="date"
              value={form.validFrom}
              onChange={(e) => setForm((c) => ({ ...c, validFrom: e.target.value }))}
              hint="Permite programar la campaña."
            />
            <Input
              label="Vence el"
              type="date"
              min={toDateInput(new Date().toISOString())}
              value={form.validUntil}
              onChange={(e) => setForm((c) => ({ ...c, validUntil: e.target.value }))}
              hint="Deja de aceptarse al terminar ese día. Vacío = sin vencimiento."
            />
            <Input
              label="Usos totales máximos"
              type="number"
              min="1"
              value={form.usageLimit}
              onChange={(e) => setForm((c) => ({ ...c, usageLimit: e.target.value }))}
              placeholder="Sin tope"
              hint="Canjes de toda la campaña."
            />
            <Input
              label="Usos por cliente"
              type="number"
              min="1"
              value={form.usageLimitPerUser}
              onChange={(e) => setForm((c) => ({ ...c, usageLimitPerUser: e.target.value }))}
              hint="Veces que lo puede usar la misma persona."
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Select id="coupon-stack-mode" label="Combinación" value={form.stackMode} onChange={(e) => setForm((c) => ({ ...c, stackMode: e.target.value }))}>
              <SelectOption value="STACKABLE">Compatible con beneficios</SelectOption>
              <SelectOption value="EXCLUSIVE">Exclusivo: reemplaza beneficios</SelectOption>
            </Select>
            <Input
              label="Presupuesto de descuentos"
              type="number"
              min="0"
              value={form.budgetAmount}
              onChange={(e) => setForm((c) => ({ ...c, budgetAmount: e.target.value }))}
              placeholder="Sin presupuesto"
              hint="Se consume al confirmar pagos."
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Sucursales permitidas" value={form.branchIds} onChange={(e) => setForm((c) => ({ ...c, branchIds: e.target.value }))} placeholder="IDs separados por coma" hint="Vacío = todas las sucursales." />
            <Input label="Productos permitidos" value={form.productIds} onChange={(e) => setForm((c) => ({ ...c, productIds: e.target.value }))} placeholder="IDs separados por coma" hint="Vacío = todos los productos." />
          </div>
          <Input label="Medios de pago permitidos" value={form.paymentMethods} onChange={(e) => setForm((c) => ({ ...c, paymentMethods: e.target.value }))} placeholder="ONLINE, YAPE, PLIN" hint="Vacío = todos los medios habilitados." />
          <Input label="Tipos de entrega permitidos" value={form.deliveryTypes} onChange={(e) => setForm((c) => ({ ...c, deliveryTypes: e.target.value }))} placeholder="DELIVERY, PICKUP" hint="Vacío = delivery, recojo y salón." />
          <Checkbox label="Solo primer pedido del cliente" checked={form.firstOrderOnly} onChange={(e) => setForm((c) => ({ ...c, firstOrderOnly: e.target.checked }))} />

          <Button className="w-full" isLoading={isSaving} onClick={handleCreate}>
            Crear cupon
          </Button>
        </div>
      </Modal>

      {/* Edicion: el codigo y el tipo NO se tocan. Un cupon ya repartido que
          cambiara de porcentaje a importe fijo valdria otra cosa para quien lo
          tiene guardado; para eso esta crear uno nuevo. */}
      <Modal
        isOpen={editing !== null}
        onClose={() => setEditing(null)}
        title={`Editar ${editing?.code ?? ''}`}
        description="Ajusta la vigencia, el tope de canjes y los importes. El código y el tipo no cambian."
        icon={Ticket}
        eyebrow="Promociones"
        disableBackdropClose
      >
        {editing && (
          <div className="grid gap-3">
            <Input
              label="Descripcion"
              value={editing.description}
              onChange={(e) => setEditing((c) => (c ? { ...c, description: e.target.value } : c))}
            />

            <div className="grid gap-3 sm:grid-cols-3">
              {editing.discountType !== 'FREE_DELIVERY' && (
                <Input
                  label={editing.discountType === 'PERCENT' ? 'Porcentaje' : 'Importe'}
                  type="number"
                  min="0"
                  value={editing.value}
                  onChange={(e) =>
                    setEditing((c) => (c ? { ...c, value: Number(e.target.value) } : c))
                  }
                />
              )}
              <Input
                label="Pedido minimo"
                type="number"
                min="0"
                value={editing.minOrderAmount}
                onChange={(e) =>
                  setEditing((c) => (c ? { ...c, minOrderAmount: Number(e.target.value) } : c))
                }
              />
              {editing.discountType === 'PERCENT' && (
                <Input
                  label="Tope del descuento"
                  type="number"
                  min="0"
                  value={editing.maxDiscountAmount ?? ''}
                  onChange={(e) =>
                    setEditing((c) =>
                      c
                        ? { ...c, maxDiscountAmount: e.target.value ? Number(e.target.value) : null }
                        : c,
                    )
                  }
                  placeholder="Sin tope"
                />
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Vigente desde"
                type="date"
                value={toDateInput(editing.validFrom)}
                onChange={(e) => setEditing((c) => (c ? { ...c, validFrom: e.target.value ? new Date(`${e.target.value}T00:00:00`).toISOString() : null } : c))}
                hint="Puedes programar o adelantar la campaña."
              />
              <Input
                label="Vence el"
                type="date"
                value={toDateInput(editing.validUntil)}
                onChange={(e) =>
                  setEditing((c) => (c ? { ...c, validUntil: toIsoEndOfDay(e.target.value) } : c))
                }
                hint="Vacío = sin vencimiento."
              />
              <Input
                label="Usos totales máximos"
                type="number"
                min={editing.usedCount || 1}
                value={editing.usageLimit ?? ''}
                onChange={(e) =>
                  setEditing((c) =>
                    c ? { ...c, usageLimit: e.target.value ? Number(e.target.value) : null } : c,
                  )
                }
                placeholder="Sin tope"
                hint={`Ya se canjeó ${editing.usedCount} ${editing.usedCount === 1 ? 'vez' : 'veces'}.`}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Select id="editing-coupon-stack-mode" label="Combinación" value={editing.stackMode} onChange={(e) => setEditing((c) => (c ? { ...c, stackMode: e.target.value as AdminCoupon['stackMode'] } : c))}>
                <SelectOption value="STACKABLE">Compatible con beneficios</SelectOption>
                <SelectOption value="EXCLUSIVE">Exclusivo: reemplaza beneficios</SelectOption>
              </Select>
              <Input
                label="Presupuesto de descuentos"
                type="number"
                min="0"
                value={editing.budgetAmount ?? ''}
                onChange={(e) => setEditing((c) => (c ? { ...c, budgetAmount: e.target.value ? Number(e.target.value) : null } : c))}
                hint={`Consumido: ${formatCurrency(editing.budgetUsed)}.`}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Input label="Sucursales permitidas" value={(editing.rules.branchIds ?? []).join(', ')} onChange={(e) => setEditing((c) => (c ? { ...c, rules: { ...c.rules, branchIds: parseIds(e.target.value) } } : c))} placeholder="IDs separados por coma" />
              <Input label="Productos permitidos" value={(editing.rules.productIds ?? []).join(', ')} onChange={(e) => setEditing((c) => (c ? { ...c, rules: { ...c.rules, productIds: parseIds(e.target.value) } } : c))} placeholder="IDs separados por coma" />
            </div>
            <Input label="Medios de pago permitidos" value={(editing.rules.paymentMethods ?? []).join(', ')} onChange={(e) => setEditing((c) => (c ? { ...c, rules: { ...c.rules, paymentMethods: e.target.value.split(',').map((item) => item.trim().toUpperCase()).filter(Boolean) } } : c))} placeholder="ONLINE, YAPE, PLIN" />
            <Input label="Tipos de entrega permitidos" value={(editing.rules.deliveryTypes ?? []).join(', ')} onChange={(e) => setEditing((c) => (c ? { ...c, rules: { ...c.rules, deliveryTypes: e.target.value.split(',').map((item) => item.trim().toUpperCase()).filter(Boolean) } } : c))} placeholder="DELIVERY, PICKUP" />
            <Checkbox label="Solo primer pedido del cliente" checked={Boolean(editing.rules.firstOrderOnly)} onChange={(e) => setEditing((c) => (c ? { ...c, rules: { ...c.rules, firstOrderOnly: e.target.checked } } : c))} />

            <Button className="w-full" isLoading={isSaving} onClick={() => void handleEdit()}>
              Guardar cambios
            </Button>
          </div>
        )}
      </Modal>

      <Modal
        isOpen={metricsCoupon !== null}
        onClose={() => { setMetricsCoupon(null); setMetrics(null); setRedemptions([]); }}
        title={`Métricas ${metricsCoupon?.code ?? ''}`}
        description="Canjes y presupuesto de la campaña."
        icon={Activity}
        eyebrow="Control comercial"
      >
        {metrics ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-card border border-line bg-surface-muted p-4"><p className="text-xs text-ink-muted">Reservados</p><p className="mt-1 text-2xl font-black">{metrics.reserved}</p></div>
            <div className="rounded-card border border-line bg-surface-muted p-4"><p className="text-xs text-ink-muted">Confirmados</p><p className="mt-1 text-2xl font-black">{metrics.confirmed}</p></div>
            <div className="rounded-card border border-line bg-surface-muted p-4"><p className="text-xs text-ink-muted">Liberados</p><p className="mt-1 text-2xl font-black">{metrics.released}</p></div>
            <div className="rounded-card border border-brand-200 bg-brand-50/60 p-4"><p className="text-xs text-brand-800">Descuento confirmado</p><p className="mt-1 text-2xl font-black text-brand-900">{formatCurrency(metrics.discountConfirmed)}</p></div>
            <div className="rounded-card border border-line bg-surface-muted p-4"><p className="text-xs text-ink-muted">Ventas atribuidas</p><p className="mt-1 text-2xl font-black">{formatCurrency(metrics.grossSales)}</p></div>
            <div className="rounded-card border border-line bg-surface-muted p-4"><p className="text-xs text-ink-muted">Ticket promedio</p><p className="mt-1 text-2xl font-black">{formatCurrency(metrics.averageOrderValue)}</p></div>
            {metrics.budgetAmount !== null && <div className="sm:col-span-2 rounded-card border border-line bg-surface-muted p-4 text-sm">Presupuesto restante: <strong>{formatCurrency(metrics.budgetRemaining ?? 0)}</strong></div>}
            <div className="sm:col-span-2 overflow-hidden rounded-card border border-line">
              <div className="border-b border-line bg-surface-muted px-4 py-3 text-xs font-black uppercase tracking-wide text-ink-muted">Últimos canjes</div>
              {redemptions.slice(0, 10).map((redemption) => (
                <div key={redemption.id} className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 text-sm last:border-b-0">
                  <span className="font-semibold">{redemption.order?.orderNumber ?? 'Pedido pendiente'}</span>
                  <span className="text-ink-muted">{redemption.status} · {formatCurrency(redemption.amount)}</span>
                </div>
              ))}
              {redemptions.length === 0 && <p className="px-4 py-4 text-sm text-ink-muted">Todavía no hay canjes registrados.</p>}
            </div>
          </div>
        ) : <TableLoader />}
      </Modal>
    </div>
  );
};

export default CouponsPage;
