import { Table, Tbody, Td, Th, Thead, Tr } from '@components/ui/Table';
import { useEffect, useState } from 'react';
import Tooltip from '@mui/material/Tooltip';
import { BarChart3, ChevronDown, RefreshCw, SlidersHorizontal, UserRound, UserRoundX } from 'lucide-react';
import toast from '@components/mui/MuiToast';
import { ListToolbar, ListToolbarFilterGroup } from '@components/ui/ListToolbar';
import { Card } from '@components/ui/Card';
import { Badge } from '@components/ui/Badge';
import { Button } from '@components/ui/Button';
import { AdminPageHeader } from '@features/admin/components/AdminPageHeader';
import { ModuleLoader } from '@components/common/PageLoader';
import { LoadError } from '@components/common/LoadError';
import { EmptyState } from '@components/common/EmptyState';
import { StatusBadge } from '@components/ui/StatusBadge';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { formatCurrency, formatDate } from '@lib/format';
import { cn } from '@lib/cn';
import { getApiErrorMessage } from '@services/api/client';
import { useDebounce } from '@hooks/useDebounce';
import { usePermissions } from '@hooks/usePermissions';
import { PERM } from '@constants/permissions';
import { accessApi, type CustomerRow } from '../services/access.service';

const CUSTOMER_STATUS = {
  ACTIVE: { label: 'Activo', variant: 'brand' },
  BLOCKED: { label: 'Bloqueado', variant: 'danger' },
  PENDING: { label: 'Pendiente', variant: 'warning' },
  DELETED: { label: 'Eliminado', variant: 'neutral' },
} as const;

const fullName = (customer: CustomerRow): string =>
  [customer.firstName, customer.lastName].filter(Boolean).join(' ') || customer.email || `Cliente #${customer.id}`;

const isActiveCustomer = (customer: CustomerRow) => customer.status === 'ACTIVE';

const CustomersPage = () => {
  const { can } = usePermissions();
  const canManage = can(PERM.CUSTOMER_MANAGE);
  const confirm = useConfirm();
  const [rows, setRows] = useState<CustomerRow[]>([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [revision, setRevision] = useState(0);
  const query = search.trim();
  const debouncedSearch = useDebounce(query, 250);
  const isUpdating = loading || query !== debouncedSearch;
  const filtersActive = Boolean(query || status);

  const clearFilters = () => {
    setSearch('');
    setStatus('');
  };
  const refresh = () => {
    setLoading(true);
    setRevision((current) => current + 1);
  };

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const customers = await accessApi.customers({ search: debouncedSearch || undefined, status: status || undefined }, signal);
        if (!signal.aborted) setRows(customers);
      } catch (cause) {
        if (!signal.aborted) setError(getApiErrorMessage(cause));
      } finally {
        if (!signal.aborted) {
          setLoading(false);
          setHasLoaded(true);
        }
      }
    };
    void load();
    return () => controller.abort();
  }, [debouncedSearch, revision, status]);

  const toggleStatus = async (customer: CustomerRow) => {
    const next = isActiveCustomer(customer) ? 'BLOCKED' : 'ACTIVE';
    const result = await confirm({
      title: next === 'BLOCKED' ? `¿Bloquear a ${fullName(customer)}?` : `¿Reactivar a ${fullName(customer)}?`,
      message: next === 'BLOCKED' ? 'Se revocarán sus sesiones y no podrá iniciar nuevos pedidos hasta reactivarlo.' : 'El cliente podrá volver a iniciar sesión y comprar.',
      confirmLabel: next === 'BLOCKED' ? 'Bloquear cliente' : 'Reactivar cliente',
      tone: next === 'BLOCKED' ? 'danger' : 'default',
    });
    if (!result.confirmed) return;
    setBusyId(customer.id);
    try {
      await accessApi.setCustomerStatus(customer.id, next, customer.version, next === 'BLOCKED' ? 'Bloqueo solicitado desde Clientes' : 'Reactivación solicitada desde Clientes');
      toast.success(next === 'BLOCKED' ? 'Cliente bloqueado' : 'Cliente reactivado');
      refresh();
    } catch (cause) {
      toast.error(getApiErrorMessage(cause));
    } finally {
      setBusyId(null);
    }
  };

  if (loading && !hasLoaded) return <ModuleLoader />;

  const activeCount = rows.filter(isActiveCustomer).length;
  const blockedCount = rows.filter((customer) => customer.status === 'BLOCKED').length;
  const mobileRows = [...rows].sort((first, second) => Number(isActiveCustomer(second)) - Number(isActiveCustomer(first)));

  const statusAction = (customer: CustomerRow) => {
    if (!canManage) return null;
    const active = isActiveCustomer(customer);

    return (
      <Button
        size="sm"
        variant="ghost"
        className={active ? 'text-red-700' : 'text-brand-700'}
        disabled={isUpdating || busyId !== null}
        isLoading={busyId === customer.id}
        leftIcon={active ? <UserRoundX aria-hidden="true" className="size-4" /> : <UserRound aria-hidden="true" className="size-4" />}
        onClick={() => void toggleStatus(customer)}
        sx={{ minHeight: 44 }}
      >
        {active ? 'Bloquear' : 'Reactivar'}
      </Button>
    );
  };

  return (
    <div className="@container grid min-w-0 gap-3 sm:gap-4">
      <AdminPageHeader className="mb-0" eyebrow="Gobierno y CRM" title="Clientes" icon={UserRound} />

      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
        <details className="group min-w-0 rounded-card border border-line bg-surface">
          <summary className="flex box-border min-h-[44px] cursor-pointer list-none flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-card px-2.5 py-2 focus-visible:outline-2 focus-visible:outline-brand-600 [&::-webkit-details-marker]:hidden">
            <span className="flex min-w-0 items-center gap-1.5 text-sm font-bold text-ink">
              <BarChart3 aria-hidden="true" className="size-4 shrink-0 text-brand-700" />
              <span>Resumen<span className="sr-only min-[360px]:not-sr-only"> de clientes</span></span>
            </span>
            <span className="flex min-w-0 flex-wrap items-center gap-1.5">
              {isUpdating ? (
                <Badge role="status" variant="neutral">Actualizando</Badge>
              ) : !error && (
                <Badge variant={activeCount > 0 ? 'brand' : 'neutral'}>{activeCount} {activeCount === 1 ? 'activo' : 'activos'}</Badge>
              )}
              <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-ink-muted group-open:rotate-180" />
            </span>
          </summary>
          {error ? (
            <p className="border-t border-line p-3 text-xs text-ink-muted">El resumen se mostrará cuando se cargue la consulta.</p>
          ) : (
            <dl className="grid min-w-0 grid-cols-2 gap-2 border-t border-line p-3 @min-[560px]:grid-cols-3" aria-label="Indicadores de la consulta">
              <div className="rounded-field bg-surface-muted p-2.5">
                <dt className="text-xs font-semibold text-ink-muted">Resultados</dt>
                <dd className="mt-1 text-lg font-extrabold tabular-nums text-ink">{rows.length}</dd>
              </div>
              <div className="rounded-field bg-brand-50 p-2.5">
                <dt className="text-xs font-semibold text-brand-800">Activos</dt>
                <dd className="mt-1 text-lg font-extrabold tabular-nums text-brand-800">{activeCount}</dd>
              </div>
              <div className={cn('col-span-2 rounded-field p-2.5 @min-[560px]:col-span-1', blockedCount ? 'bg-red-50 text-red-800' : 'bg-surface-muted text-ink')}>
                <dt className="text-xs font-semibold">Bloqueados</dt>
                <dd className="mt-1 text-lg font-extrabold tabular-nums">{blockedCount}</dd>
              </div>
            </dl>
          )}
        </details>

        <Tooltip title="Actualizar" disableInteractive>
          <span className="inline-flex">
            <Button
              aria-label="Actualizar"
              size="sm"
              variant="outline"
              isLoading={loading}
              disabled={isUpdating || busyId !== null}
              onClick={refresh}
              sx={{ minWidth: 44, minHeight: 44, gap: 1 }}
            >
              <RefreshCw aria-hidden="true" className="size-4" />
              <span className="hidden min-[480px]:inline">Actualizar</span>
            </Button>
          </span>
        </Tooltip>
      </div>

      <ListToolbar
        compact
        ariaLabel="Buscar y filtrar clientes"
        search={{ label: 'Buscar cliente', placeholder: 'Buscar cliente', value: search, onChange: setSearch }}
        hint={filtersOpen ? 'Busca por nombre o correo.' : undefined}
        results={filtersOpen && !error ? isUpdating ? 'Actualizando clientes…' : `${rows.length} ${rows.length === 1 ? 'cliente' : 'clientes'} con estos filtros` : undefined}
        onReset={filtersOpen && filtersActive ? clearFilters : undefined}
        filters={filtersOpen ? (
          <div id="customer-filters" className="min-w-0">
            <ListToolbarFilterGroup
              label="Estado"
              ariaLabel="Filtrar clientes por estado"
              value={status}
              onChange={setStatus}
              options={[{ value: '', label: 'Todos' }, { value: 'ACTIVE', label: 'Activos' }, { value: 'BLOCKED', label: 'Bloqueados' }]}
            />
          </div>
        ) : undefined}
      >
        <Button size="sm" variant="outline" leftIcon={<SlidersHorizontal aria-hidden="true" className="size-4" />}
          aria-expanded={filtersOpen}
          aria-controls={filtersOpen ? 'customer-filters' : undefined}
          onClick={() => setFiltersOpen((current) => !current)}
          sx={{ minHeight: 44 }}
        >
          Filtros{status && <Badge variant="brand" className="ml-1" aria-label="1 filtro activo">1</Badge>}
        </Button>
      </ListToolbar>

      {error ? (
        <LoadError title="No pudimos cargar los clientes" message={error} onRetry={refresh} />
      ) : rows.length === 0 ? (
        isUpdating ? (
          <div className="rounded-card border border-line bg-surface p-4 text-sm text-ink-muted" role="status">
            Actualizando clientes…
          </div>
        ) : (
          <EmptyState
            variant="inset"
            icon={UserRound}
            title={filtersActive ? 'Ningún cliente coincide' : 'Todavía no hay clientes registrados'}
            action={filtersActive ? <Button size="sm" variant="outline" onClick={clearFilters}>Quitar filtros</Button> : undefined}
          />
        )
      ) : (
        <>
          <div className="hidden overflow-x-auto rounded-card border border-line bg-surface shadow-e1 @min-[860px]:block" aria-busy={isUpdating}>
            <Table framed={false} className="w-full min-w-[820px] text-sm">
              <caption className="sr-only">Clientes registrados y su actividad de compra</caption>
              <Thead className="border-b border-line bg-surface-muted text-left text-xs uppercase tracking-wide text-ink-muted">
                <Tr>
                  <Th scope="col" className="p-3">Cliente</Th>
                  <Th scope="col" className="p-3">Estado</Th>
                  <Th scope="col" className="p-3">Pedidos</Th>
                  <Th scope="col" className="p-3">Total comprado</Th>
                  <Th scope="col" className="p-3">Último pedido</Th>
                  {canManage && <Th scope="col" className="p-3 text-right">Acciones</Th>}
                </Tr>
              </Thead>
              <Tbody>
                {rows.map((customer) => (
                  <Tr key={customer.id} className="border-b border-line last:border-0">
                    <Td className="p-3">
                      <p className="font-semibold wrap-anywhere text-ink">{fullName(customer)}</p>
                      <p className="text-xs wrap-anywhere text-ink-muted">{customer.email ?? 'Sin correo'}{customer.phone ? ` · ${customer.phone}` : ''}</p>
                      <p className="mt-1 text-xs text-ink-muted">Registro {formatDate(customer.createdAt)}</p>
                    </Td>
                    <Td className="p-3"><StatusBadge status={customer.status} map={CUSTOMER_STATUS} /></Td>
                    <Td className="p-3 font-semibold tabular-nums text-ink">{customer.orderCount}</Td>
                    <Td className="p-3 font-semibold wrap-anywhere tabular-nums text-ink">{formatCurrency(customer.totalSpent)}</Td>
                    <Td className="p-3 text-xs text-ink-muted">{customer.lastOrderAt ? formatDate(customer.lastOrderAt) : 'Sin pedidos'}</Td>
                    {canManage && <Td className="p-3 text-right">{statusAction(customer)}</Td>}
                  </Tr>
                ))}
              </Tbody>
            </Table>
          </div>

          <div role="list" aria-label="Listado de clientes" aria-busy={isUpdating} className="grid min-w-0 gap-3 @min-[860px]:hidden">
            {mobileRows.map((customer) => (
              <Card key={customer.id} role="listitem" shadow="none" className={cn('min-w-0 p-3', isActiveCustomer(customer) && 'border-brand-200')}>
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <h2 className="min-w-0 text-sm font-extrabold wrap-anywhere text-ink">{fullName(customer)}</h2>
                  <StatusBadge status={customer.status} map={CUSTOMER_STATUS} />
                </div>
                <p className="mt-0.5 text-xs wrap-anywhere text-ink-muted">{customer.email ?? 'Sin correo'}{customer.phone ? ` · ${customer.phone}` : ''}</p>
                <dl className="mt-2 grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-x-2 gap-y-1.5 rounded-field bg-brand-50/60 px-2.5 py-2 text-xs">
                  <div className="min-w-0">
                    <dt className="text-ink-muted">Pedidos</dt>
                    <dd className="text-sm font-extrabold tabular-nums text-ink">{customer.orderCount}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-ink-muted">Total comprado</dt>
                    <dd className="text-sm font-extrabold wrap-anywhere tabular-nums text-ink">{formatCurrency(customer.totalSpent)}</dd>
                  </div>
                  <div className="col-span-2 flex min-w-0 flex-wrap gap-x-1.5 text-ink-muted">
                    <dt>Último pedido</dt>
                    <dd className="wrap-anywhere">{customer.lastOrderAt ? formatDate(customer.lastOrderAt) : 'Sin pedidos'}</dd>
                  </div>
                </dl>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-line pt-2">
                  <p className="min-w-0 text-xs wrap-anywhere text-ink-muted">Registro {formatDate(customer.createdAt)}</p>
                  {statusAction(customer)}
                </div>
              </Card>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

export default CustomersPage;
