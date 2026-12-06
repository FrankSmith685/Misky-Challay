import { useCallback, useEffect, useRef, useState } from 'react';
import { Menu, MenuItem, Tooltip } from '@mui/material';
import { BarChart3, ChevronDown, Gift, MoreHorizontal, Pencil, Plus, RotateCcw, SlidersHorizontal, Wallet } from 'lucide-react';
import toast from '@components/mui/MuiToast';
import { Card } from '@components/ui/Card';
import { Badge } from '@components/ui/Badge';
import { Button } from '@components/ui/Button';
import { Input } from '@components/ui/Input';
import { Select, SelectOption } from '@components/ui/Select';
import { Modal } from '@components/ui/Modal';
import { FormGrid, FormSection } from '@components/ui/FormSection';
import { ListToolbar, ListToolbarSelect } from '@components/ui/ListToolbar';
import { ResponsiveSectionNav } from '@components/ui/ResponsiveSectionNav';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { EmptyState } from '@components/common/EmptyState';
import { ModuleLoader } from '@components/common/PageLoader';
import { AdminPageHeader } from '@features/admin/components/AdminPageHeader';
import { LoadError } from '@components/common/LoadError';
import { getApiErrorMessage } from '@services/api/client';
import { formatCurrency } from '@lib/format';
import { cn } from '@lib/cn';
import { usePermissions } from '@hooks/usePermissions';
import { PERM } from '@constants/permissions';
import { StatusBadge, activeStateMap } from '@components/ui/StatusBadge';
import {
  commercialApi,
  type AdminPlan,
  type AdminPlanBenefit,
} from '../services/commercialAdmin.service';

const EMPTY = { code: '', name: '', description: '', price: '', grantedCredit: '', validityDays: '30' };
const EMPTY_BENEFIT = {
  type: 'DISCOUNT_PERCENT' as AdminPlanBenefit['type'],
  value: '5',
  maxAmountPerOrder: '10',
  description: '',
};

/** Los tres importes que se teclean en la tarjeta: lo unico que hay que proteger. */
type PlanAmounts = Pick<AdminPlan, 'price' | 'grantedCredit' | 'validityDays'>;
type RechargeSection = 'plans' | 'summary';
type PlanStatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE';

const planStatus = activeStateMap('Activo', 'Apagado');

const amountsOf = (plan: AdminPlan): PlanAmounts => ({
  price: plan.price,
  grantedCredit: plan.grantedCredit,
  validityDays: plan.validityDays,
});

const sameAmounts = (a: PlanAmounts, b: PlanAmounts): boolean =>
  a.price === b.price && a.grantedCredit === b.grantedCredit && a.validityDays === b.validityDays;

/**
 * MEZCLA EN VEZ DE REEMPLAZO (F20)
 * ---------------------------------------------------------------------------
 * `run()` termina siempre en `load()`, y `load()` reemplazaba el array entero: al
 * guardar UN plan —o al apagar otro, o al guardar un beneficio— se perdian sin
 * aviso los importes tecleados en todas las demas tarjetas, con un toast verde en
 * pantalla diciendo que todo habia ido bien.
 *
 * Se conserva lo local SOLO donde difiere de lo que el servidor habia mandado la
 * vez anterior: asi lo que si se guardo se refresca con el valor real (incluidas
 * las correcciones del servidor) y lo que sigue a medio teclear sobrevive.
 */
const mergePlans = (fresh: AdminPlan[], local: AdminPlan[], previous: AdminPlan[]): AdminPlan[] =>
  fresh.map((plan) => {
    const edited = local.find((entry) => entry.id === plan.id);
    const server = previous.find((entry) => entry.id === plan.id);
    return edited && server && !sameAmounts(amountsOf(edited), amountsOf(server))
      ? { ...plan, ...amountsOf(edited) }
      : plan;
  });

/**
 * Planes y beneficios.
 * Cambiar un plan NO afecta a quien ya lo compro: las activaciones guardan un
 * snapshot del precio, el saldo y la vigencia. Los BENEFICIOS son la excepcion:
 * se leen en vivo al cotizar, asi que quitar uno se nota en el acto.
 */
const PlansAdminPage = () => {
  const confirm = useConfirm();
  const { can } = usePermissions();
  /* La ruta esta abierta a plan.read (Soporte consulta los planes al atender por
   * telefono). Sin plan.manage no se pinta ni una escritura: antes esta pantalla
   * no comprobaba ningun permiso y ofrecia botones que solo devolvian 403. */
  const canManage = can(PERM.PLAN_MANAGE);

  const [plans, setPlans] = useState<AdminPlan[]>([]);
  /** Ultima respuesta del servidor: la referencia contra la que se calcula lo sucio. */
  const serverPlans = useRef<AdminPlan[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState<AdminPlan | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [section, setSection] = useState<RechargeSection>('plans');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<PlanStatusFilter>('ALL');
  const [planMenu, setPlanMenu] = useState<{ plan: AdminPlan; anchor: HTMLElement } | null>(null);

  const [benefit, setBenefit] = useState(EMPTY_BENEFIT);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const fresh = await commercialApi.plans();
      const previous = serverPlans.current;
      setPlans((current) => mergePlans(fresh, current, previous));
      serverPlans.current = fresh;
    } catch (error) {
      setLoadError(getApiErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (key: string, action: () => Promise<void>, message: string) => {
    setBusy(key);
    try {
      await action();
      toast.success(message);
      await load();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const patchPlan = (planId: number, patch: Partial<AdminPlan>) => {
    setPlans((current) =>
      current.map((plan) => (plan.id === planId ? { ...plan, ...patch } : plan)),
    );
  };

  const serverPlan = (planId: number) => serverPlans.current.find((entry) => entry.id === planId);

  const isDirty = (plan: AdminPlan): boolean => {
    const server = serverPlan(plan.id);
    return server ? !sameAmounts(amountsOf(plan), amountsOf(server)) : false;
  };

  const openBenefit = (plan: AdminPlan, entry?: AdminPlanBenefit) => {
    setEditing(plan);
    setBenefit(
      entry
        ? {
            type: entry.type,
            value: String(entry.value),
            maxAmountPerOrder: String(entry.maxAmountPerOrder ?? ''),
            description: entry.description,
          }
        : EMPTY_BENEFIT,
    );
  };

  /**
   * Quitar un beneficio NO es como bajar un precio: el precio, el saldo y la
   * vigencia quedaron congelados en la compra, pero los beneficios se consultan
   * al cotizar cada pedido. Por eso la pregunta dice a cuanta gente afecta HOY.
   */
  const removeBenefit = async (plan: AdminPlan, entry: AdminPlanBenefit) => {
    const subscribers = plan.activeSubscribers ?? 0;
    const { confirmed } = await confirm({
      title: 'Quitar este beneficio',
      message:
        `«${entry.description}» dejará de aplicarse de inmediato`
        + (subscribers > 0
          ? `, incluso a ${subscribers} cliente${subscribers === 1 ? '' : 's'} con ${plan.name} vigente: los beneficios se leen en vivo, no se congelan al comprar.`
          : '. Ningún cliente tiene este plan vigente ahora mismo.')
        + ' Se apaga, no se borra: puedes volver a activarlo cuando quieras.',
      confirmLabel: 'Quitar beneficio',
      tone: 'danger',
    });
    if (!confirmed) return;

    await run(
      `ben-${entry.id}`,
      () => commercialApi.removePlanBenefit(plan.id, entry.id),
      'Beneficio quitado',
    );
  };

  if (isLoading) return <ModuleLoader />;

  const term = query.trim().toLocaleLowerCase('es');
  const hasFilters = Boolean(term) || statusFilter !== 'ALL';
  const activeCount = plans.filter((plan) => plan.isActive).length;
  const visiblePlans = plans
    .filter((plan) =>
      (statusFilter === 'ALL' || plan.isActive === (statusFilter === 'ACTIVE')) &&
      `${plan.name} ${plan.code}`.toLocaleLowerCase('es').includes(term),
    )
    .sort((first, second) => Number(second.isActive) - Number(first.isActive));
  const clearFilters = () => {
    setQuery('');
    setStatusFilter('ALL');
  };

  return (
    <div className="grid min-w-0 gap-4">
      <AdminPageHeader className="mb-0" eyebrow="Fidelización" title="Recargas anteriores" icon={Wallet} />

      <ResponsiveSectionNav
        variant="sidebar"
        label="Sección de recargas"
        navigationLabel="Secciones de recargas"
        value={section}
        groups={[
          { label: 'Fidelización', items: [{ value: 'plans', label: 'Planes de recarga', icon: Wallet }] },
          { label: 'Seguimiento', items: [{ value: 'summary', label: 'Resumen', icon: BarChart3 }] },
        ]}
        onChange={(value) => setSection(value as RechargeSection)}
      >
        <div className="@container grid min-w-0 gap-4">
          {loadError && plans.length > 0 && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-red-200 bg-red-50/60 px-3 py-2 text-sm text-red-800">
              <span className="min-w-0 wrap-anywhere">No pudimos actualizar los planes: {loadError}</span>
              <Button size="sm" variant="outline" onClick={() => void load()}>Reintentar</Button>
            </div>
          )}

          {section === 'plans' ? (
            <FormSection
              title="Planes de recarga"
              icon={Wallet}
              density="compact"
              headingLevel={2}
              className="min-w-0 p-3.5 [&>[data-ui-form-section-header]]:mb-3"
            >
              <div className="mb-3 flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  aria-expanded={filtersOpen}
                  aria-controls="recharge-plan-filters"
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
                      <Badge variant="brand">{visiblePlans.length} {visiblePlans.length === 1 ? 'resultado' : 'resultados'}</Badge>
                    ) : (
                      <Badge variant={activeCount ? 'success' : 'neutral'}>{activeCount} {activeCount === 1 ? 'activo' : 'activos'}</Badge>
                    ))}
                    <ChevronDown aria-hidden="true" className={cn('size-4 shrink-0 text-ink-muted', filtersOpen && 'rotate-180')} />
                  </span>
                </button>
                {canManage && (
                  <Tooltip title="Nuevo plan">
                    <Button
                      size="sm"
                      aria-label="Nuevo plan"
                      onClick={() => setIsCreating(true)}
                      sx={{ minWidth: 44, minHeight: 44, gap: 1 }}
                    >
                      <Plus aria-hidden="true" className="size-4" />
                      <span className="hidden min-[460px]:inline">Nuevo plan</span>
                    </Button>
                  </Tooltip>
                )}
              </div>

              <div id="recharge-plan-filters" hidden={!filtersOpen} className="mb-3">
                <ListToolbar
                  className="shadow-none"
                  ariaLabel="Buscar y filtrar planes de recarga"
                  search={{ label: 'Buscar plan', placeholder: 'Nombre o código', value: query, onChange: setQuery }}
                  results={`${visiblePlans.length} de ${plans.length} planes`}
                  onReset={hasFilters ? clearFilters : undefined}
                >
                  <ListToolbarSelect<PlanStatusFilter>
                    label="Estado"
                    value={statusFilter}
                    onChange={(value) => setStatusFilter(value as PlanStatusFilter)}
                    options={[
                      { value: 'ALL', label: 'Todos' },
                      { value: 'ACTIVE', label: 'Activos' },
                      { value: 'INACTIVE', label: 'Apagados' },
                    ]}
                  />
                </ListToolbar>
              </div>

              {loadError && plans.length === 0 ? (
                <LoadError title="No pudimos cargar los planes de recarga" message={loadError} onRetry={() => void load()} />
              ) : visiblePlans.length === 0 ? (
                <EmptyState
                  variant="inset"
                  icon={hasFilters ? SlidersHorizontal : Wallet}
                  title={plans.length ? 'Ningún plan coincide' : 'Todavía no hay planes de recarga'}
                  description={plans.length ? 'Ajusta la búsqueda o el estado para ver otros planes.' : undefined}
                  action={hasFilters ? <Button size="sm" variant="outline" onClick={clearFilters}>Quitar filtros</Button> : undefined}
                />
              ) : (
                <div role="list" aria-label="Listado de planes de recarga" className="grid gap-3 @min-[550px]:grid-cols-2 @min-[930px]:grid-cols-3">
                  {visiblePlans.map((plan) => {
                    const dirty = isDirty(plan);
                    const server = serverPlan(plan.id);
                    const bonus = Math.max(0, plan.grantedCredit - plan.price);
                    const bonusPercent = plan.price > 0 ? Math.round((bonus / plan.price) * 100) : 0;
                    const activeBenefits = plan.benefits.filter((entry) => entry.isActive !== false).length;
                    const toggling = busy === `toggle-${plan.id}`;

                    return (
                      <Card
                        key={plan.id}
                        role="listitem"
                        shadow="none"
                        className={cn('flex min-w-0 flex-col gap-2.5 p-3 @min-[580px]:p-4', plan.isActive && 'border-brand-200')}
                      >
                        <div className="min-w-0">
                          <div className="flex min-w-0 flex-wrap items-center justify-between gap-1.5">
                            <h3 className="min-w-0 text-sm font-extrabold wrap-anywhere text-ink sm:text-base">{plan.name}</h3>
                            <div className="flex flex-wrap items-center gap-1">
                              {dirty && <Badge variant="warning">Sin guardar</Badge>}
                              <StatusBadge status={String(plan.isActive)} map={planStatus} />
                            </div>
                          </div>
                          <p className="mt-0.5 text-xs wrap-anywhere text-ink-muted">
                            {plan.code}
                            {plan.activeSubscribers !== undefined && ` · ${plan.activeSubscribers} cliente${plan.activeSubscribers === 1 ? ' vigente' : 's vigentes'}`}
                          </p>
                        </div>

                        <div className="rounded-field bg-brand-50/60 px-2.5 py-2">
                          <dl className="grid grid-cols-2 gap-2">
                            <div className="min-w-0">
                              <dt className="text-xs text-ink-muted">Precio</dt>
                              <dd className="text-sm font-extrabold wrap-anywhere tabular-nums text-ink @min-[580px]:text-base">{formatCurrency(plan.price)}</dd>
                            </div>
                            <div className="min-w-0">
                              <dt className="text-xs text-ink-muted">Saldo otorgado</dt>
                              <dd className="text-sm font-extrabold wrap-anywhere tabular-nums text-brand-900 @min-[580px]:text-base">{formatCurrency(plan.grantedCredit)}</dd>
                            </div>
                          </dl>
                          <p className="mt-1 text-xs wrap-anywhere text-ink-muted">
                            Bonificación {formatCurrency(bonus)} ({bonusPercent}%) · Bono y beneficios por {plan.validityDays} días
                          </p>
                        </div>

                        {plan.benefits.length ? (
                          <details className="group text-xs text-ink-muted">
                            <summary className="flex min-h-8 cursor-pointer list-none items-center gap-1.5 rounded-field font-semibold text-brand-800 focus-visible:outline-2 focus-visible:outline-brand-600 [&::-webkit-details-marker]:hidden">
                              <Gift aria-hidden="true" className="size-3.5 shrink-0" />
                              Beneficios
                              <Badge variant="neutral">{activeBenefits} {activeBenefits === 1 ? 'activo' : 'activos'}</Badge>
                              <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 group-open:rotate-180" />
                            </summary>
                            <ul className="mt-2 grid gap-2">
                              {plan.benefits.map((entry) => {
                                const off = entry.isActive === false;

                                return (
                                  <li
                                    key={entry.id}
                                    className="flex min-w-0 flex-wrap items-center justify-between gap-1 rounded-field bg-surface-muted px-2 py-1 text-xs text-ink-muted"
                                  >
                                    <span className={cn('flex min-w-0 items-start gap-1 wrap-anywhere', off && 'line-through opacity-70')}>
                                      <Gift className={cn('mt-0.5 size-3 shrink-0', off ? 'text-ink-muted' : 'text-brand-600')} />
                                      {entry.description}
                                    </span>

                                    {canManage && (
                                      off ? (
                                        /* Apagado, no borrado: la fila sigue ahi y el backend la
                                           reactiva al volver a guardarla (indice unico plan+tipo). */
                                        <Button
                                          size="sm"
                                          variant="ghost"
                                          isLoading={busy === `ben-${entry.id}`}
                                          disabled={busy !== null}
                                          onClick={() =>
                                            void run(
                                              `ben-${entry.id}`,
                                              () =>
                                                commercialApi.setPlanBenefit(plan.id, {
                                                  type: entry.type,
                                                  value: entry.value,
                                                  maxAmountPerOrder: entry.maxAmountPerOrder,
                                                  description: entry.description,
                                                }),
                                              'Beneficio activado',
                                            )
                                          }
                                        >
                                          Activar
                                        </Button>
                                      ) : (
                                        <span className="flex shrink-0 items-center">
                                          <Button
                                            size="sm"
                                            variant="ghost"
                                            aria-label={`Editar ${entry.description}`}
                                            sx={{ minWidth: 44, minHeight: 44, p: 0 }}
                                            onClick={() => openBenefit(plan, entry)}
                                          >
                                            <Pencil className="size-3.5" />
                                          </Button>
                                          <Button
                                            size="sm"
                                            variant="ghost"
                                            isLoading={busy === `ben-${entry.id}`}
                                            disabled={busy !== null}
                                            onClick={() => void removeBenefit(plan, entry)}
                                          >
                                            Quitar
                                          </Button>
                                        </span>
                                      )
                                    )}
                                  </li>
                                );
                              })}
                            </ul>
                          </details>
                        ) : (
                          <p className="text-xs text-ink-muted">Sin beneficios configurados</p>
                        )}

                        {canManage && (
                          <div className="mt-auto flex flex-wrap items-start justify-between gap-1.5 border-t border-line pt-2">
                            <details className="group min-w-0 flex-1">
                              <summary className="box-border inline-flex min-h-[44px] cursor-pointer list-none items-center gap-1.5 rounded-field border border-line px-2.5 text-sm font-bold text-ink hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-brand-600 [&::-webkit-details-marker]:hidden">
                                <Pencil aria-hidden="true" className="size-3.5 shrink-0" />
                                Editar importes
                                <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 group-open:rotate-180" />
                              </summary>
                              <div className="mt-2 grid min-w-0 gap-2.5 rounded-field bg-surface-muted/50 p-2.5">
                                <FormGrid minColumnWidth={128} maxColumns={3}>
                                  <Input
                                    label="Precio"
                                    type="number"
                                    step="10"
                                    value={plan.price}
                                    onChange={(event) => patchPlan(plan.id, { price: Number(event.target.value) })}
                                  />
                                  <Input
                                    label="Saldo"
                                    type="number"
                                    step="10"
                                    value={plan.grantedCredit}
                                    onChange={(event) => patchPlan(plan.id, { grantedCredit: Number(event.target.value) })}
                                  />
                                  <Input
                                    label="Días bono/beneficios"
                                    type="number"
                                    value={plan.validityDays}
                                    onChange={(event) => patchPlan(plan.id, { validityDays: Number(event.target.value) })}
                                  />
                                </FormGrid>
                                <div className="flex flex-wrap gap-1.5">
                                  <Button
                                    size="sm"
                                    disabled={!dirty || busy !== null}
                                    isLoading={busy === `plan-${plan.id}`}
                                    onClick={() => void run(
                                      `plan-${plan.id}`,
                                      () => commercialApi.updatePlan(plan.id, amountsOf(plan)),
                                      'Plan actualizado',
                                    )}
                                  >
                                    {dirty ? 'Guardar' : 'Guardado'}
                                  </Button>
                                  {dirty && server && (
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      aria-label={`Descartar los cambios de ${plan.name}`}
                                      onClick={() => patchPlan(plan.id, amountsOf(server))}
                                      sx={{ minWidth: 44, p: 0 }}
                                    >
                                      <RotateCcw aria-hidden="true" className="size-4" />
                                    </Button>
                                  )}
                                </div>
                              </div>
                            </details>
                            <Tooltip title="Más acciones">
                              <span className="inline-flex">
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  aria-label={`Más acciones para ${plan.name}`}
                                  aria-haspopup="menu"
                                  aria-expanded={planMenu?.plan.id === plan.id}
                                  isLoading={toggling}
                                  onClick={(event) => setPlanMenu({ plan, anchor: event.currentTarget })}
                                  sx={{ minWidth: 44, minHeight: 44, p: 0, '& .MuiButton-startIcon': { m: 0 } }}
                                >
                                  {!toggling && <MoreHorizontal aria-hidden="true" className="size-5" />}
                                </Button>
                              </span>
                            </Tooltip>
                          </div>
                        )}
                      </Card>
                    );
                  })}
                </div>
              )}
            </FormSection>
          ) : (
            <FormSection title="Resumen de recargas" icon={BarChart3} density="compact" headingLevel={2} className="min-w-0">
              {loadError && plans.length === 0 ? (
                <LoadError title="No pudimos cargar el resumen" message={loadError} onRetry={() => void load()} />
              ) : (
                <>
                  <dl className="grid grid-cols-2 gap-2 @min-[720px]:grid-cols-4">
                    {[
                      { label: 'Planes', value: plans.length },
                      { label: 'Activos', value: activeCount },
                      { label: 'Clientes vigentes', value: plans.reduce((total, plan) => total + (plan.activeSubscribers ?? 0), 0) },
                      { label: 'Beneficios activos', value: plans.reduce((total, plan) => total + plan.benefits.filter((entry) => entry.isActive !== false).length, 0) },
                    ].map(({ label, value }) => (
                      <div key={label} className="rounded-card border border-line bg-surface p-3">
                        <dt className="text-xs font-semibold text-ink-muted">{label}</dt>
                        <dd className="mt-1 text-xl font-extrabold tabular-nums text-ink">{value}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="mt-3 text-sm text-ink-muted">La bonificación es la diferencia entre el saldo otorgado y el precio del plan.</p>
                </>
              )}
            </FormSection>
          )}
        </div>
      </ResponsiveSectionNav>

      <Menu
        anchorEl={planMenu?.anchor ?? null}
        open={canManage && Boolean(planMenu)}
        onClose={() => setPlanMenu(null)}
        slotProps={{ list: { 'aria-label': 'Acciones del plan' } }}
      >
        {canManage && planMenu && [
          <MenuItem key="add" sx={{ minHeight: 44, gap: 1.5 }} onClick={() => {
            setPlanMenu(null);
            openBenefit(planMenu.plan);
          }}>
            <Gift aria-hidden="true" className="size-4" /> Añadir beneficio
          </MenuItem>,
          <MenuItem key="toggle" disabled={busy !== null} sx={{ minHeight: 44 }} onClick={() => {
            const { plan } = planMenu;
            setPlanMenu(null);
            void run(
              `toggle-${plan.id}`,
              () => commercialApi.updatePlan(plan.id, { isActive: !plan.isActive }),
              plan.isActive ? 'Plan apagado' : 'Plan activado',
            );
          }}>
            {planMenu.plan.isActive ? 'Apagar' : 'Activar'}
          </MenuItem>,
        ]}
      </Menu>

      {/* Crear plan */}
      <Modal
        isOpen={isCreating}
        onClose={() => setIsCreating(false)}
        title="Nuevo plan"
        description="El saldo otorgado no puede ser menor que el precio."
        icon={Wallet}
        eyebrow="Fidelización"
        disableBackdropClose
      >
        <div className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Código"
              value={form.code}
              onChange={(e) => setForm((c) => ({ ...c, code: e.target.value.toUpperCase() }))}
              placeholder="TRIMESTRAL"
            />
            <Input
              label="Nombre"
              value={form.name}
              onChange={(e) => setForm((c) => ({ ...c, name: e.target.value }))}
              placeholder="Plan Trimestral"
            />
          </div>

          <Input
            label="Descripción"
            value={form.description}
            onChange={(e) => setForm((c) => ({ ...c, description: e.target.value }))}
          />

          <div className="grid gap-3 sm:grid-cols-3">
            <Input
              label="Precio"
              type="number"
              value={form.price}
              onChange={(e) => setForm((c) => ({ ...c, price: e.target.value }))}
              placeholder="900"
            />
            <Input
              label="Saldo otorgado"
              type="number"
              value={form.grantedCredit}
              onChange={(e) => setForm((c) => ({ ...c, grantedCredit: e.target.value }))}
              placeholder="1100"
            />
            <Input
              label="Vigencia bono/beneficios (días)"
              type="number"
              value={form.validityDays}
              onChange={(e) => setForm((c) => ({ ...c, validityDays: e.target.value }))}
            />
          </div>

          <Button
            className="w-full"
            isLoading={busy === 'new-plan'}
            onClick={() =>
              void run(
                'new-plan',
                async () => {
                  await commercialApi.createPlan({
                    code: form.code,
                    name: form.name,
                    description: form.description || undefined,
                    price: Number(form.price),
                    grantedCredit: Number(form.grantedCredit),
                    validityDays: Number(form.validityDays),
                  });
                  setIsCreating(false);
                  setForm(EMPTY);
                },
                'Plan creado',
              )
            }
          >
            Crear plan
          </Button>
        </div>
      </Modal>

      {/* Beneficio */}
      <Modal
        isOpen={editing !== null}
        onClose={() => setEditing(null)}
        title={`Beneficio de ${editing?.name ?? ''}`}
        description="Se aplica en cada pedido mientras el plan esté vigente, y se lee en vivo: el cambio se nota de inmediato."
        icon={Gift}
        eyebrow="Fidelización"
        disableBackdropClose
      >
        <div className="grid gap-3">
            <Select
              id="btype"
              label="Tipo"
              value={benefit.type}
              onChange={(e) =>
                setBenefit((c) => ({
                  ...c,
                  type: e.target.value as AdminPlanBenefit['type'],
                }))
              }
            >
              <SelectOption value="DISCOUNT_PERCENT">Descuento en cada pedido</SelectOption>
              <SelectOption value="FREE_DELIVERY">Delivery gratis</SelectOption>
            </Select>

            {/* Un plan admite un solo beneficio por tipo (indice unico plan+tipo):
                guardar sobre uno existente lo reescribe, no crea otro. */}
            {editing?.benefits.some((entry) => entry.type === benefit.type) && (
              <p className="rounded-card border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                {editing.name} ya tiene un beneficio de este tipo: al guardar se reemplaza
                {(editing.activeSubscribers ?? 0) > 0
                  ? ` para ${editing.activeSubscribers} cliente${editing.activeSubscribers === 1 ? '' : 's'} con el plan vigente.`
                  : '.'}
              </p>
            )}

          {benefit.type === 'DISCOUNT_PERCENT' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Porcentaje"
                type="number"
                value={benefit.value}
                onChange={(e) => setBenefit((c) => ({ ...c, value: e.target.value }))}
              />
              <Input
                label="Tope por pedido"
                type="number"
                value={benefit.maxAmountPerOrder}
                onChange={(e) => setBenefit((c) => ({ ...c, maxAmountPerOrder: e.target.value }))}
              />
            </div>
          )}

          <Input
            label="Descripción (la ve el cliente)"
            value={benefit.description}
            onChange={(e) => setBenefit((c) => ({ ...c, description: e.target.value }))}
            placeholder="5% de descuento en cada pedido"
          />

          <Button
            className="w-full"
            isLoading={busy === 'benefit'}
            onClick={() => {
              if (!editing || benefit.description.length < 3) {
                toast.error('Escribe la descripción del beneficio');
                return;
              }

              void run(
                'benefit',
                async () => {
                  await commercialApi.setPlanBenefit(editing.id, {
                    type: benefit.type,
                    value: benefit.type === 'FREE_DELIVERY' ? 0 : Number(benefit.value),
                    maxAmountPerOrder:
                      benefit.type === 'FREE_DELIVERY' ? null : Number(benefit.maxAmountPerOrder),
                    description: benefit.description,
                  });
                  setEditing(null);
                },
                'Beneficio guardado',
              );
            }}
          >
            Guardar beneficio
          </Button>
        </div>
      </Modal>
    </div>
  );
};

export default PlansAdminPage;
