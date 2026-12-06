import axios from 'axios';
import { useAppSelector } from '@app/hooks';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Armchair, Banknote, CalendarDays, ChefHat, CirclePlus, Clock3, Copy,
  Minus, Plus, Printer, QrCode, ReceiptText, Users,
} from 'lucide-react';
import toast from '@components/mui/MuiToast';
import { AdminHeaderRefreshButton } from '@features/admin/components/AdminHeaderControls';
import { AdminPageHeader } from '@features/admin/components/AdminPageHeader';
import { AdminRecordBack, AdminRecordList } from '@features/admin/components/AdminRecordList';
import { focusAdminRecordView } from '@features/admin/utils/focusAdminRecordView';
import { ModuleLoader, TableLoader } from '@components/common/PageLoader';
import { LoadError } from '@components/common/LoadError';
import { Badge } from '@components/ui/Badge';
import { Button } from '@components/ui/Button';
import { Card } from '@components/ui/Card';
import { FormSection } from '@components/ui/FormSection';
import { Input } from '@components/ui/Input';
import { ListToolbar } from '@components/ui/ListToolbar';
import { Modal } from '@components/ui/Modal';
import { ResponsiveSectionNav } from '@components/ui/ResponsiveSectionNav';
import { Select, SelectOption } from '@components/ui/Select';
import { formatCurrency, formatRelative } from '@lib/format';
import { cn } from '@lib/cn';
import { getApiErrorMessage } from '@services/api/client';
import { useReceiptSettings } from '@services/businessInfo';
import { usePermissions } from '@hooks/usePermissions';
import { PERM } from '@constants/permissions';
import { BranchSelector } from '../components/BranchSelector';
import { OperationsMetricStrip } from '../components/OperationsMetricStrip';
import { useActiveBranch } from '../hooks/useActiveBranch';
import { usePolling } from '../hooks/usePolling';
import { adminApi } from '../services/admin.service';
import type { DiningOffering, DiningPaymentMethod, DiningProduct, DiningTableRow } from '../types';
import { printDiningReceipt, printPrebill, printTableQrCard } from '../utils/diningPrint';

const STATUS_LABEL: Record<string, { label: string; variant: 'warning' | 'brand' | 'success' }> = {
  CONFIRMED: { label: 'En cola', variant: 'warning' },
  PREPARING: { label: 'En preparación', variant: 'brand' },
  READY: { label: 'Lista para servir y cobrar', variant: 'success' },
};
const PAYMENT_LABEL: Record<DiningPaymentMethod, string> = { cash: 'Efectivo', card: 'Tarjeta / POS', yape: 'Yape', plin: 'Plin' };
const WEEKDAYS = [
  { short: 'D', name: 'Domingo' }, { short: 'L', name: 'Lunes' }, { short: 'M', name: 'Martes' },
  { short: 'X', name: 'Miércoles' }, { short: 'J', name: 'Jueves' }, { short: 'V', name: 'Viernes' },
  { short: 'S', name: 'Sábado' },
];
const EMPTY_OFFERING = { productKey: '', name: '', price: '', weekdays: [1, 2, 3, 4, 5], startsAt: '11:00', endsAt: '16:00', dailyLimit: '' };
const offeringStatus = (row: DiningOffering) => row.activeNow ? 'Disponible ahora' : row.isActive ? 'Fuera de horario' : 'Pausado';
const offeringBadge = (row: DiningOffering) => (
  <Badge variant={row.activeNow ? 'success' : row.isActive ? 'warning' : 'neutral'}>{offeringStatus(row)}</Badge>
);
const offeringSchedule = (row: DiningOffering) => `${row.startsAt}–${row.endsAt} · ${row.weekdays.map((day) => WEEKDAYS[day]?.short).join(' ')}`;
type DiningSection = 'tables' | 'offerings';
type TableFilter = 'all' | 'available' | 'occupied' | 'ready';
interface CartLine extends DiningProduct { quantity: number }
interface PaymentPart { method: DiningPaymentMethod; amount: string }
interface CommandAttempt { key: string; table: DiningTableRow; cart: CartLine[]; guestName: string; notes: string }

const Amount = ({ value }: { value: number }) => (
  <span className="whitespace-nowrap tabular-nums">{formatCurrency(value)}</span>
);

const DiningPage = () => {
  const userId = useAppSelector((state) => state.auth.user?.id);
  const confirm = useConfirm();
  const receiptSettings = useReceiptSettings();
  const fiscalEnabled = receiptSettings.mode !== 'INTERNAL_ONLY';
  const { branchId, branches, setBranchId, isLoadingBranches, branchesError, reloadBranches } = useActiveBranch();
  const { can } = usePermissions();
  const canOperate = can(PERM.DINING_OPERATE);
  const fetcher = useCallback((signal: AbortSignal) => branchId ? adminApi.diningTables(branchId, signal) : Promise.resolve([]), [branchId]);
  const { data, error, isLoading, refresh } = usePolling<DiningTableRow[]>(fetcher, 10000);
  const [section, setSection] = useState<DiningSection>('tables');
  const [tableFilter, setTableFilter] = useState<TableFilter>('all');
  const [selectedTable, setSelectedTable] = useState<DiningTableRow | null>(null);
  const [commandView, setCommandView] = useState<'catalog' | 'cart'>('catalog');
  const commandStart = useRef<HTMLDivElement>(null);
  const [catalog, setCatalog] = useState<DiningProduct[]>([]);
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [guestName, setGuestName] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [pendingCommand, setPendingCommand] = useState(false);
  const commandAttempt = useRef<CommandAttempt | null>(null);
  const attemptStorage = `dulceflow:dining-attempt:${userId}:${branchId}`;
  const currentBranch = useRef(branchId); currentBranch.current = branchId;
  const changeBranch = async (next: number) => {
    if (saving || pendingCommand) { toast.error('Recupera primero la comanda pendiente.'); return; }
    if ((cart.length || closing) && !(await confirm({ title: 'Cambiar de sucursal', message: 'Se descartará el borrador de esta sucursal.', confirmLabel: 'Descartar y cambiar' })).confirmed) return;
    setBranchId(next);
  };
  const [tableModal, setTableModal] = useState(false);
  const [newTable, setNewTable] = useState({ code: '', area: 'Salón principal', capacity: '2' });
  const [closing, setClosing] = useState<DiningTableRow | null>(null);
  const [payments, setPayments] = useState<PaymentPart[]>([{ method: 'cash', amount: '' }]);
  const [documentType, setDocumentType] = useState<'BOLETA' | 'FACTURA'>('BOLETA');
  const [billing, setBilling] = useState({ docType: 'DNI' as 'DNI' | 'RUC' | 'CE', number: '', name: '', address: '' });
  const [qrTable, setQrTable] = useState<DiningTableRow | null>(null);
  const [qrImage, setQrImage] = useState('');
  const [offerings, setOfferings] = useState<DiningOffering[]>([]);
  const [offeringsLoading, setOfferingsLoading] = useState(false);
  const [offeringsError, setOfferingsError] = useState<string | null>(null);
  const [offering, setOffering] = useState(EMPTY_OFFERING);
  const [offeringView, setOfferingView] = useState<number | 'new' | null>(null);
  const [offeringSearch, setOfferingSearch] = useState('');
  const offeringListHeading = useRef<HTMLHeadingElement>(null);
  const offeringRecord = useRef<HTMLDivElement>(null);
  const selectedOffering = offerings.find(({ id }) => id === offeringView);
  const openOffering = (id: number | 'new') => {
    setOfferingView(id);
    focusAdminRecordView(offeringRecord);
  };
  const returnToOfferings = () => {
    setOfferingView(null);
    focusAdminRecordView(offeringListHeading);
  };

  useEffect(() => {
    setSelectedTable(null); setCart([]); setClosing(null); setQrTable(null); setCatalog([]); setOfferings([]); setCatalogLoading(false);
    setSection('tables'); setTableFilter('all'); setTableModal(false); setCatalogError(null);
    setOffering(EMPTY_OFFERING); setOfferingsLoading(false); setOfferingsError(null); setOfferingView(null);
    commandAttempt.current = null; setPendingCommand(false);
    try {
      const stored = sessionStorage.getItem(attemptStorage);
      if (stored) { const restored = JSON.parse(stored) as CommandAttempt;
        if (typeof restored.key !== 'string' || !restored.table?.id || !Array.isArray(restored.cart) || !restored.cart.length) throw new Error('Comanda inválida');
        setCommandView('cart');
        commandAttempt.current = restored; setPendingCommand(true); setSelectedTable(restored.table); setCart(restored.cart); setGuestName(restored.guestName); setNotes(restored.notes);
      }
    } catch { toast.error('No se pudo recuperar la comanda pendiente. Revisa las mesas antes de enviar otra.'); setPendingCommand(true); }
  }, [branchId, attemptStorage]);

  const activeBranch = branches.find((branch) => branch.id === branchId);
  const loadCatalog = async () => {
    if (!branchId || catalogLoading) return;
    setCatalogLoading(true);
    setCatalogError(null);
    const source = branchId;
    try { const rows = await adminApi.diningCatalog(branchId); if (currentBranch.current === source) setCatalog(rows); }
    catch (loadError) { if (currentBranch.current === source) setCatalogError(getApiErrorMessage(loadError)); }
    finally { if (currentBranch.current === source) setCatalogLoading(false); }
  };

  const openOrderModal = (table: DiningTableRow) => {
    if (pendingCommand || saving) return;
    setSelectedTable(table); setCart([]); setGuestName(''); setNotes(''); setCatalogQuery('');
    setCommandView('catalog');
    void loadCatalog();
  };

  const changeQuantity = (product: DiningProduct, delta: number) => {
    if (pendingCommand || saving) return;
    setCart((current) => {
      const existing = current.find((line) => line.productId === product.productId && line.variantId === product.variantId);
      const quantity = (existing?.quantity ?? 0) + delta;
      if (quantity <= 0) return current.filter((line) => line !== existing);
      if (existing) return current.map((line) => line === existing ? { ...line, quantity: Math.min(20, quantity) } : line);
      return [...current, { ...product, quantity: 1 }];
    });
  };

  const cartTotal = useMemo(() => cart.reduce((total, line) => total + line.price * line.quantity, 0), [cart]);
  const cartUnits = useMemo(() => cart.reduce((total, line) => total + line.quantity, 0), [cart]);
  const visibleCatalog = useMemo(() => {
    const query = catalogQuery.trim().toLocaleLowerCase('es');
    return query ? catalog.filter((product) => `${product.name} ${product.variantName}`.toLocaleLowerCase('es').includes(query)) : catalog;
  }, [catalog, catalogQuery]);

  const submitCommand = async () => {
    if (!canOperate || saving || !branchId || !selectedTable || !cart.length || (pendingCommand && !commandAttempt.current)) return;
    const attempt = commandAttempt.current ?? { key: crypto.randomUUID(), table: selectedTable, cart, guestName, notes };
    commandAttempt.current = attempt;
    setSaving(true);
    const items = attempt.cart.map((line) => ({ productId: line.productId, variantId: line.variantId, offeringId: line.offering?.id, quantity: line.quantity }));
    try {
      sessionStorage.setItem(attemptStorage, JSON.stringify(attempt)); setPendingCommand(true);
      if (attempt.table.command) await adminApi.addDiningCommandItems(attempt.table.command.orderNumber, branchId, items, attempt.key);
      else await adminApi.openDiningCommand({ branchId, tableId: attempt.table.id, guestName: attempt.guestName.trim() || undefined, notes: attempt.notes.trim() || undefined, items, idempotencyKey: attempt.key });
      sessionStorage.removeItem(attemptStorage); commandAttempt.current = null; setPendingCommand(false);
      toast.success('Comanda registrada y enviada a cocina'); setSelectedTable(null); setCart([]); refresh();
    } catch (cause) {
      if (axios.isAxiosError(cause) && cause.response && cause.response.status < 500) { sessionStorage.removeItem(attemptStorage); commandAttempt.current = null; setPendingCommand(false); }
      toast.error(getApiErrorMessage(cause));
    } finally { setSaving(false); }
  };

  const submitTable = async () => {
    if (!canOperate || saving || !branchId) return;
    setSaving(true);
    try {
      await adminApi.createDiningTable({ branchId, code: newTable.code, area: newTable.area, capacity: Number(newTable.capacity) });
      toast.success('Mesa creada con enlace QR propio'); setTableModal(false); setNewTable({ code: '', area: 'Salón principal', capacity: '2' }); refresh();
    } catch (submitError) { toast.error(getApiErrorMessage(submitError)); }
    finally { setSaving(false); }
  };

  const openClose = (table: DiningTableRow) => {
    setClosing(table); setPayments([{ method: 'cash', amount: String(table.command?.total ?? '') }]);
    setDocumentType('BOLETA'); setBilling({ docType: 'DNI', number: '', name: '', address: '' });
  };

  const closeCommand = async () => {
    if (!canOperate || saving || !branchId || !closing?.command) return;
    setSaving(true);
    try {
      const receipt = await adminApi.closeDiningCommand(closing.command.orderNumber, {
        branchId,
        payments: payments.map((part) => ({ method: part.method, amount: Number(part.amount) })),
        documentType: fiscalEnabled ? documentType : 'BOLETA',
        billingDocType: fiscalEnabled && billing.number ? (documentType === 'FACTURA' ? 'RUC' : billing.docType) : null,
        billingDocNumber: fiscalEnabled ? billing.number || null : null,
        billingName: fiscalEnabled ? billing.name || null : null,
        billingAddress: fiscalEnabled ? billing.address || null : null,
      });
      toast.success(`${closing.code} cobrada y disponible`); setClosing(null); refresh();
      printDiningReceipt(receipt, !fiscalEnabled);
    } catch (closeError) { toast.error(getApiErrorMessage(closeError)); }
    finally { setSaving(false); }
  };

  const loadOfferings = async () => {
    if (!branchId || offeringsLoading) return;
    setOfferingsLoading(true);
    setOfferingsError(null);
    try {
      const rows = await adminApi.diningOfferings(branchId);
      if (currentBranch.current === branchId) setOfferings(rows);
    } catch (loadError) {
      if (currentBranch.current === branchId) setOfferingsError(getApiErrorMessage(loadError));
    } finally {
      if (currentBranch.current === branchId) setOfferingsLoading(false);
    }
  };

  const submitOffering = async () => {
    if (!canOperate || saving || !branchId) return;
    const [productId, variantId] = offering.productKey.split(':').map(Number);
    if (!productId || !variantId || !offering.name.trim() || !Number(offering.price)) return;
    setSaving(true);
    try {
      await adminApi.createDiningOffering({ branchId, productId, variantId, name: offering.name, price: Number(offering.price), weekdays: offering.weekdays, startsAt: offering.startsAt, endsAt: offering.endsAt, dailyLimit: offering.dailyLimit ? Number(offering.dailyLimit) : null });
      setOfferings(await adminApi.diningOfferings(branchId)); setCatalog(await adminApi.diningCatalog(branchId));
      setOffering(EMPTY_OFFERING);
      returnToOfferings();
      toast.success('Menú publicado para el horario indicado');
    } catch (submitError) { toast.error(getApiErrorMessage(submitError)); }
    finally { setSaving(false); }
  };

  const toggleOffering = async (row: DiningOffering) => {
    if (!canOperate || saving || !branchId) return;
    setSaving(true);
    try { await adminApi.updateDiningOffering(row.id, { branchId, isActive: !row.isActive }); setOfferings(await adminApi.diningOfferings(branchId)); toast.success(row.isActive ? 'Menú pausado' : 'Menú activado'); }
    catch (updateError) { toast.error(getApiErrorMessage(updateError)); }
    finally { setSaving(false); }
  };

  const qrUrl = qrTable ? `${window.location.origin}/mesa/${qrTable.qrToken}` : '';
  useEffect(() => {
    setQrImage('');
    if (!qrUrl) return;
    let active = true;
    void QRCode.toDataURL(qrUrl, { width: 420, margin: 2, color: { dark: '#003a60', light: '#ffffff' } })
      .then((image) => { if (active) setQrImage(image); })
      .catch(() => { if (active) toast.error('No se pudo generar el QR'); });
    return () => { active = false; };
  }, [qrUrl]);

  const updateQr = async (change: { enabled?: boolean; regenerate?: boolean }) => {
    if (!canOperate || saving || !qrTable || !branchId) return;
    setSaving(true);
    try {
      await adminApi.updateDiningTableQr(qrTable.id, { branchId, ...change });
      toast.success(change.regenerate ? 'Enlace renovado' : change.enabled ? 'QR activado' : 'QR desactivado');
      setQrTable(null);
      refresh();
    } catch (cause) {
      toast.error(getApiErrorMessage(cause));
    } finally {
      setSaving(false);
    }
  };
  const paidTotal = payments.reduce((sum, part) => sum + (Number(part.amount) || 0), 0);
  const payDifference = (closing?.command?.total ?? 0) - paidTotal;

  const showSection = (next: string) => {
    if (next === 'offerings' && canOperate) {
      setSection('offerings');
      void loadCatalog();
      void loadOfferings();
    } else {
      setSection('tables');
    }
  };

  const toggleCommandView = () => {
    setCommandView(commandView === 'catalog' ? 'cart' : 'catalog');
    requestAnimationFrame(() => commandStart.current?.scrollIntoView({ block: 'start' }));
  };

  if (isLoadingBranches) return <ModuleLoader />;

  const tables = data ?? [];
  const occupied = tables.filter((table) => table.status === 'OCCUPIED');
  const ready = occupied.filter((table) => table.command?.status === 'READY');
  const visibleTables = {
    all: tables,
    available: tables.filter((table) => table.status === 'AVAILABLE'),
    occupied,
    ready,
  }[tableFilter];
  const currentSection = canOperate ? section : 'tables';
  const locked = saving || pendingCommand;
  const sections = [{
    label: 'Salón',
    items: [
      { value: 'tables', label: 'Mesas', icon: Armchair },
      ...(canOperate ? [{ value: 'offerings', label: 'Menús del día', icon: CalendarDays }] : []),
    ],
  }];
  const refreshLabel = currentSection === 'tables' ? 'Actualizar mesas' : 'Actualizar menús';
  const header = (
    <AdminPageHeader
      className="mb-0"
      eyebrow="Atención en restaurante"
      title="Salón y comandas"
      icon={Armchair}
      action={
        <AdminHeaderRefreshButton
          label={refreshLabel}
          isLoading={currentSection === 'tables' ? isLoading : offeringsLoading}
          disabled={!branchId || locked || Boolean(branchesError)}
          onClick={() => {
            if (currentSection === 'tables') refresh();
            else {
              void loadOfferings();
              void loadCatalog();
            }
          }}
        />
      }
      scope={
        <BranchSelector
          fullWidth
          value={branchId}
          branches={branches}
          disabled={locked}
          onChange={(next) => void changeBranch(next)}
          hasError={Boolean(branchesError)}
        />
      }
    />
  );

  return (
    <div className="grid min-w-0 gap-4">
      {header}
      {branchesError ? (
        <LoadError title="No pudimos cargar las sucursales" message={branchesError} onRetry={() => void reloadBranches()} />
      ) : !branchId ? (
        <p className="rounded-card border border-line bg-surface p-4 text-sm text-ink-muted">Selecciona una sucursal para consultar sus mesas.</p>
      ) : (
        <ResponsiveSectionNav
          variant="sidebar"
          label="Sección del salón"
          navigationLabel="Secciones del salón"
          value={currentSection}
          groups={sections}
          onChange={showSection}
        >
          {currentSection === 'tables' ? (
            <div className="@container grid min-w-0 gap-4">
              {data && (
                <OperationsMetricStrip
                  className="grid grid-cols-2 gap-2 overflow-visible pb-0 @min-[660px]:grid-cols-4 [&>div]:min-w-0 [&>div]:px-2"
                  ariaLabel="Estado del salón"
                  metrics={[
                    { label: 'Mesas', value: tables.length, icon: Armchair },
                    { label: 'Disponibles', value: tables.length - occupied.length, icon: CirclePlus, tone: 'brand' },
                    { label: 'Ocupadas', value: occupied.length, icon: Users, tone: occupied.length ? 'accent' : 'neutral' },
                    { label: 'Por cobrar', value: ready.length, icon: Banknote, tone: ready.length ? 'accent' : 'neutral' },
                  ]}
                />
              )}
              {error && <LoadError title="No pudimos actualizar las mesas" message={error} onRetry={refresh} />}
              <FormSection title="Mesas" icon={Armchair} density="compact" headingLevel={2}>
                {(tables.length > 0 || canOperate) && (
                  <div className="mb-4 grid items-end gap-3 @min-[430px]:flex @min-[430px]:justify-between">
                    {tables.length > 0 && (
                      <div className="w-full min-w-0 @min-[430px]:max-w-56">
                        <Select label="Estado de mesa" value={tableFilter} onChange={(event) => setTableFilter(event.target.value as TableFilter)}>
                          <SelectOption value="all">Todas las mesas</SelectOption>
                          <SelectOption value="available">Disponibles</SelectOption>
                          <SelectOption value="occupied">Ocupadas</SelectOption>
                          <SelectOption value="ready">Por cobrar</SelectOption>
                        </Select>
                      </div>
                    )}
                    {canOperate && (
                      <Button disabled={locked} leftIcon={<Plus aria-hidden="true" className="size-4" />} onClick={() => setTableModal(true)}>
                        Agregar mesa
                      </Button>
                    )}
                  </div>
                )}
                {isLoading && !data ? (
                  <TableLoader message="Cargando mesas" label="Cargando mesas" />
                ) : visibleTables.length ? (
                  <div className="grid items-start gap-3 @min-[560px]:grid-cols-2 @min-[850px]:grid-cols-3">
                    {visibleTables.map((table) => {
                      const command = table.command;
                      const status = table.status === 'AVAILABLE'
                        ? { label: 'Disponible', variant: 'success' as const }
                        : command ? STATUS_LABEL[command.status] ?? { label: command.status, variant: 'brand' as const }
                          : { label: 'Ocupada', variant: 'warning' as const };
                      const isReady = command?.status === 'READY';
                      return (
                        <Card
                          key={table.id}
                          shadow="none"
                          className={cn('grid min-w-0 gap-3 p-3.5', isReady && 'border-brand-300')}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
                            <div className="min-w-0">
                              <h3 className="text-base font-extrabold wrap-anywhere">{table.code}</h3>
                              <p className="text-xs wrap-anywhere text-ink-muted">{table.area} · {table.capacity} personas</p>
                            </div>
                            <Badge variant={status.variant}>{status.label}</Badge>
                          </div>
                          {command && (
                            <>
                              <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
                                <div className="min-w-0 text-sm">
                                  <p className="font-bold wrap-anywhere">{command.guestName || command.orderNumber}</p>
                                  <p className="text-xs text-ink-muted">
                                    {command.guestName && `${command.orderNumber} · `}
                                    {command.waiterName && `${command.waiterName} · `}{formatRelative(new Date(command.openedAt))}
                                  </p>
                                </div>
                                <strong className="text-base text-brand-800"><Amount value={command.total} /></strong>
                              </div>
                              <ul aria-label="Productos de la comanda" className="grid gap-1 rounded-card bg-surface-muted px-3 py-2">
                                {command.items.map((item) => (
                                  <li key={item.id} className="flex flex-wrap justify-between gap-x-3 text-sm">
                                    <span className="min-w-0 wrap-anywhere">{item.quantity} × {item.name}</span>
                                    <strong><Amount value={item.total} /></strong>
                                  </li>
                                ))}
                              </ul>
                            </>
                          )}
                          <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                            {command && (
                              <Button size="sm" variant="outline" leftIcon={<Printer aria-hidden="true" className="size-4" />} onClick={() => printPrebill(table, activeBranch?.name ?? 'Misky Challay')}>
                                Precuenta
                              </Button>
                            )}
                            {canOperate && (isReady ? (
                              <Button size="sm" disabled={locked} leftIcon={<Banknote aria-hidden="true" className="size-4" />} onClick={() => openClose(table)}>Cobrar</Button>
                            ) : command?.canAddItems || !command ? (
                              <Button size="sm" disabled={locked} leftIcon={<ReceiptText aria-hidden="true" className="size-4" />} onClick={() => openOrderModal(table)}>
                                {command ? 'Agregar productos' : 'Abrir comanda'}
                              </Button>
                            ) : (
                              <Button size="sm" variant="outline" disabled leftIcon={<Clock3 aria-hidden="true" className="size-4" />}>En cocina</Button>
                            ))}
                            <Button size="sm" variant="ghost" aria-label={`QR de ${table.code}`} leftIcon={<QrCode aria-hidden="true" className="size-4" />} onClick={() => setQrTable(table)}>
                              QR
                            </Button>
                          </div>
                        </Card>
                      );
                    })}
                  </div>
                ) : data && (
                  <p className="rounded-card border border-line bg-surface-muted p-4 text-sm text-ink-muted">
                    {tables.length ? 'No hay mesas con este estado.' : 'Aún no hay mesas registradas en esta sucursal.'}
                  </p>
                )}
              </FormSection>
            </div>
          ) : (
            <div className="@container min-w-0">
              {offeringsError && <LoadError title="No pudimos cargar los menús" message={offeringsError} onRetry={() => void loadOfferings()} />}
              {offeringView === null ? (
                <AdminRecordList
                  title="Menús del día"
                  icon={CalendarDays}
                  singular="menú"
                  plural="menús"
                  createLabel="Nueva programación"
                  onCreate={canOperate ? () => openOffering('new') : undefined}
                  headingRef={offeringListHeading}
                  search={offeringSearch}
                  onSearch={setOfferingSearch}
                  busy={locked || offeringsLoading}
                  items={offerings.map((row) => ({
                    id: row.id,
                    name: row.name,
                    description: offeringSchedule(row),
                    searchText: offeringStatus(row),
                    icon: CalendarDays,
                    summary: <><strong className="text-xs text-ink"><Amount value={row.price} /></strong>{offeringBadge(row)}</>,
                    onOpen: () => openOffering(row.id),
                  }))}
                />
              ) : (
                <div ref={offeringRecord} tabIndex={-1} role="region" aria-label="Ficha de menú" className="grid min-w-0 grid-cols-1 gap-3 focus:outline-none">
                  <AdminRecordBack disabled={locked} onClick={returnToOfferings}>Volver a menús</AdminRecordBack>
                  {offeringView === 'new' ? (
                  <FormSection title="Nueva programación" icon={CirclePlus} density="compact" headingLevel={2}>
                    {catalogError && <LoadError title="No pudimos cargar los platos" message={catalogError} onRetry={() => void loadCatalog()} />}
                    <div className="grid min-w-0 gap-3">
                      <Select
                        label="Producto"
                        wrapValue
                        disabled={locked || catalogLoading || catalog.length === 0}
                        value={offering.productKey}
                        onChange={(event) => {
                          const product = catalog.find((row) => `${row.productId}:${row.variantId}` === event.target.value);
                          setOffering((value) => ({ ...value, productKey: event.target.value, name: product?.name ?? '', price: product ? String(product.price) : '' }));
                        }}
                      >
                        <SelectOption value="">{catalogLoading ? 'Cargando platos…' : 'Selecciona un plato'}</SelectOption>
                        {catalog.map((product) => <SelectOption key={`${product.productId}:${product.variantId}`} value={`${product.productId}:${product.variantId}`}>{product.name}{product.variantName && ` · ${product.variantName}`} · {formatCurrency(product.price)}</SelectOption>)}
                      </Select>
                      <Input label="Nombre visible" disabled={locked} value={offering.name} onChange={(event) => setOffering((value) => ({ ...value, name: event.target.value }))} />
                      <div className="grid min-w-0 gap-3 min-[400px]:grid-cols-2">
                        <Input label="Precio salón" disabled={locked} type="number" min="0.01" step="0.01" value={offering.price} onChange={(event) => setOffering((value) => ({ ...value, price: event.target.value }))} />
                        <Input label="Porciones (opcional)" disabled={locked} type="number" min="1" value={offering.dailyLimit} onChange={(event) => setOffering((value) => ({ ...value, dailyLimit: event.target.value }))} placeholder="Sin límite" />
                        <Input label="Desde" disabled={locked} type="time" value={offering.startsAt} onChange={(event) => setOffering((value) => ({ ...value, startsAt: event.target.value }))} />
                        <Input label="Hasta" disabled={locked} type="time" value={offering.endsAt} onChange={(event) => setOffering((value) => ({ ...value, endsAt: event.target.value }))} />
                      </div>
                      <fieldset disabled={locked}>
                        <legend className="mb-2 text-sm font-semibold">Días disponibles</legend>
                        <div className="flex flex-wrap gap-1.5">
                          {WEEKDAYS.map(({ short, name }, day) => {
                            const selected = offering.weekdays.includes(day);
                            return (
                              <Button
                                key={name}
                                size="sm"
                                aria-label={name}
                                aria-pressed={selected}
                                variant={selected ? 'primary' : 'outline'}
                                sx={{ minWidth: 42, minHeight: 44, px: 0 }}
                                onClick={() => setOffering((value) => ({ ...value, weekdays: selected ? value.weekdays.filter((valueIndex) => valueIndex !== day) : [...value.weekdays, day] }))}
                              >
                                {short}
                              </Button>
                            );
                          })}
                        </div>
                      </fieldset>
                      <Button className="justify-self-start" isLoading={saving} disabled={locked || !offering.productKey || !offering.name.trim() || !Number(offering.price) || !offering.weekdays.length} onClick={() => void submitOffering()}>
                        Programar menú
                      </Button>
                    </div>
                  </FormSection>
                  ) : selectedOffering ? (
                    <FormSection title={selectedOffering.name} icon={CalendarDays} density="compact" headingLevel={2} description={offeringSchedule(selectedOffering)}>
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-sm text-brand-800"><Amount value={selectedOffering.price} /></strong>
                        {offeringBadge(selectedOffering)}
                        {selectedOffering.remaining !== null && <Badge variant={selectedOffering.remaining <= 3 ? 'danger' : 'neutral'}>{selectedOffering.remaining} porciones</Badge>}
                      </div>
                      <Button className="mt-3" size="sm" variant="outline" disabled={locked} onClick={() => void toggleOffering(selectedOffering)}>
                        {selectedOffering.isActive ? 'Pausar' : 'Activar'}
                      </Button>
                    </FormSection>
                  ) : (
                    <p role="status" className="rounded-card border border-line bg-surface p-4 text-sm text-ink-muted">El menú ya no está disponible en esta sucursal.</p>
                  )}
                </div>
              )}
            </div>
          )}
        </ResponsiveSectionNav>
      )}

      <Modal
        isOpen={selectedTable !== null}
        onClose={() => { if (!locked) setSelectedTable(null); }}
        title={`${selectedTable?.command ? 'Agregar a' : 'Nueva comanda'} · ${selectedTable?.code ?? ''}`}
        description={selectedTable?.command ? undefined : `Se enviará a la cocina de ${activeBranch?.name ?? 'este local'}.`}
        icon={ChefHat}
        eyebrow="Toma de pedido"
        maxWidth="xl"
        density="compact"
        contentLayout="sections"
        disableBackdropClose
        actions={
          <>
            <div role="status" className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 text-sm">
              <span className="text-ink-muted">{cartUnits} {cartUnits === 1 ? 'plato' : 'platos'}</span>
              <strong className="text-base text-brand-800"><Amount value={cartTotal} /></strong>
            </div>
            <Button className="hidden! lg:inline-flex!" disabled={locked} variant="outline" onClick={() => setSelectedTable(null)}>Cancelar</Button>
            <Button className="lg:hidden!" variant="outline" onClick={toggleCommandView}>
              {commandView === 'catalog' ? 'Ver comanda' : 'Ver carta'}
            </Button>
            <Button
              className="max-lg:basis-full"
              isLoading={saving}
              disabled={!canOperate || !cart.length || (pendingCommand && !commandAttempt.current)}
              onClick={() => void submitCommand()}
            >
              {pendingCommand ? 'Recuperar comanda pendiente' : selectedTable?.command ? 'Agregar a la comanda' : 'Enviar a cocina'}
            </Button>
          </>
        }
      >
        <div ref={commandStart} data-ui-field-layout="stacked" className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className={cn('min-w-0 lg:block', commandView !== 'catalog' && 'hidden')}>
            <FormSection title="Carta del salón" icon={ChefHat} density="compact">
              <ListToolbar
                className="mb-3 rounded-none border-0 bg-transparent p-0 shadow-none sm:p-0"
                ariaLabel="Buscar productos de la carta del salón"
                search={{ label: 'Buscar plato', placeholder: 'Nombre o presentación', value: catalogQuery, onChange: setCatalogQuery }}
                onReset={catalogQuery ? () => setCatalogQuery('') : undefined}
                results={catalogQuery ? `${visibleCatalog.length} ${visibleCatalog.length === 1 ? 'resultado' : 'resultados'}` : undefined}
              />
              {catalogError ? (
                <LoadError title="No pudimos cargar la carta" message={catalogError} onRetry={() => void loadCatalog()} />
              ) : catalogLoading ? (
                <TableLoader message="Cargando carta" label="Cargando carta" />
              ) : visibleCatalog.length ? (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {visibleCatalog.map((product) => {
                    const quantity = cart.find((item) => item.productId === product.productId && item.variantId === product.variantId)?.quantity ?? 0;
                    return (
                      <button
                        type="button"
                        key={`${product.productId}-${product.variantId}`}
                        aria-label={`Agregar ${product.name}${product.variantName ? ` · ${product.variantName}` : ''}`}
                        disabled={locked || !product.isAvailable || quantity >= 20}
                        onClick={() => changeQuantity(product, 1)}
                        className={cn(
                          'group grid min-w-0 grid-cols-[4.25rem_minmax(0,1fr)] overflow-hidden rounded-card border bg-surface text-left transition hover:border-brand-300 focus-visible:outline-2 focus-visible:outline-brand-600 disabled:opacity-60 sm:flex sm:flex-col',
                          quantity ? 'border-brand-400 ring-1 ring-brand-200' : 'border-line',
                        )}
                      >
                        <div className="min-h-18 w-full overflow-hidden bg-brand-50 sm:aspect-[16/9]">
                          {product.imageUrl ? (
                            <img src={product.imageUrl} alt="" loading="lazy" className="size-full object-cover" />
                          ) : (
                            <span className="grid size-full place-items-center"><ChefHat aria-hidden="true" className="size-6 text-brand-500" /></span>
                          )}
                        </div>
                        <div className="grid min-w-0 flex-1 content-start gap-1 p-3">
                          <strong className="text-sm wrap-anywhere">{product.name}</strong>
                          {product.variantName && <p className="text-xs wrap-anywhere text-ink-muted">{product.variantName}</p>}
                          {product.offering && <p className="text-xs font-semibold text-brand-800">Menú del día{product.offering.remaining !== null && ` · ${product.offering.remaining} disp.`}</p>}
                          <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-sm">
                            <strong className="text-brand-800"><Amount value={product.price} /></strong>
                            {quantity > 0 && <Badge variant="brand">{quantity} en comanda</Badge>}
                            {quantity === 0 && product.isAvailable && (
                              <span className="grid size-7 place-items-center rounded-field bg-brand-50 text-brand-700">
                                <Plus aria-hidden="true" className="size-4" />
                              </span>
                            )}
                            {!product.isAvailable && <span className="text-xs text-ink-muted">No disponible</span>}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="rounded-card border border-line bg-surface-muted p-4 text-sm text-ink-muted">
                  {catalogQuery ? 'No hay platos con esa búsqueda.' : 'Esta sucursal no tiene platos en la carta.'}
                </p>
              )}
            </FormSection>
          </div>

          <div className={cn('min-w-0 lg:sticky lg:top-0 lg:block', commandView !== 'cart' && 'hidden')}>
            <FormSection title="Comanda actual" icon={ReceiptText} density="compact">
              {pendingCommand && <p role="status" className="mb-3 rounded-card bg-amber-50 p-3 text-sm text-amber-900">El resultado está pendiente. Recupera la misma comanda para confirmar el envío.</p>}
              {!selectedTable?.command && (
                <div className="mb-4 grid gap-3">
                  <Input label="Cliente (opcional)" disabled={locked} value={guestName} onChange={(event) => setGuestName(event.target.value)} />
                  <Input label="Nota para cocina (opcional)" disabled={locked} value={notes} onChange={(event) => setNotes(event.target.value)} />
                </div>
              )}
              {cart.length ? (
                <ul className="grid gap-2 lg:max-h-[36dvh] lg:overflow-y-auto">
                  {cart.map((line) => (
                    <li key={`${line.productId}-${line.variantId}`} className="rounded-card border border-line p-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                        <strong className="min-w-0 text-sm wrap-anywhere">{line.name}</strong>
                        <strong className="text-sm text-brand-800"><Amount value={line.price * line.quantity} /></strong>
                      </div>
                      {line.variantName && <p className="text-xs wrap-anywhere text-ink-muted">{line.variantName}</p>}
                      <div className="mt-2 inline-flex items-center rounded-field border border-line">
                        <button
                          type="button"
                          aria-label={`Quitar una unidad de ${line.name}`}
                          className="grid size-11 place-items-center disabled:opacity-45"
                          disabled={locked}
                          onClick={() => changeQuantity(line, -1)}
                        >
                          <Minus aria-hidden="true" className="size-4" />
                        </button>
                        <span className="min-w-6 text-center text-sm font-bold tabular-nums">{line.quantity}</span>
                        <button
                          type="button"
                          aria-label={`Agregar una unidad de ${line.name}`}
                          className="grid size-11 place-items-center disabled:opacity-45"
                          disabled={locked || line.quantity >= 20}
                          onClick={() => changeQuantity(line, 1)}
                        >
                          <Plus aria-hidden="true" className="size-4" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-card border border-line bg-surface-muted p-4 text-sm text-ink-muted">Elige un plato de la carta para comenzar.</p>
              )}
            </FormSection>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={tableModal}
        onClose={() => { if (!saving) setTableModal(false); }}
        title="Agregar mesa"
        description={`Se creará en ${activeBranch?.name ?? 'esta sucursal'}.`}
        icon={Armchair}
        density="compact"
        contentLayout="sections"
        actions={
          <>
            <Button variant="outline" disabled={saving} onClick={() => setTableModal(false)}>Cancelar</Button>
            <Button isLoading={saving} disabled={!newTable.code.trim()} onClick={() => void submitTable()}>Crear mesa</Button>
          </>
        }
      >
        <div data-ui-field-layout="stacked">
          <FormSection title="Datos de la mesa" icon={Armchair} density="compact">
            <div className="grid gap-3 sm:grid-cols-2">
              <Input label="Código" disabled={saving} value={newTable.code} onChange={(event) => setNewTable((value) => ({ ...value, code: event.target.value }))} placeholder="Mesa 01" />
              <Input label="Zona" disabled={saving} value={newTable.area} onChange={(event) => setNewTable((value) => ({ ...value, area: event.target.value }))} />
              <Input label="Capacidad" disabled={saving} type="number" min="1" max="20" value={newTable.capacity} onChange={(event) => setNewTable((value) => ({ ...value, capacity: event.target.value }))} />
            </div>
          </FormSection>
        </div>
      </Modal>

      <Modal
        isOpen={closing !== null}
        onClose={() => { if (!saving) setClosing(null); }}
        title={`Cobrar ${closing?.code ?? ''}`}
        icon={Banknote}
        eyebrow="Caja de salón"
        maxWidth="md"
        density="compact"
        contentLayout="sections"
        disableBackdropClose
        actions={
          <>
            <Button variant="outline" disabled={saving} onClick={() => setClosing(null)}>Volver</Button>
            <Button isLoading={saving} disabled={Math.abs(payDifference) > 0.01} onClick={() => void closeCommand()} sx={{ columnGap: 0.75 }}>
              Cobrar <Amount value={closing?.command?.total ?? 0} />
            </Button>
          </>
        }
      >
        <div data-ui-field-layout="stacked" className="grid min-w-0 items-start gap-4 md:grid-cols-2">
          <FormSection title="Medios de pago" icon={Banknote} density="compact">
            <div className="grid min-w-0 gap-3">
              {payments.map((part, index) => (
                <div key={index} className="grid min-w-0 gap-3 rounded-card border border-line bg-surface-muted p-3 min-[400px]:grid-cols-2">
                  <Select
                    label={`Medio de pago ${index + 1}`}
                    disabled={saving}
                    value={part.method}
                    onChange={(event) => setPayments((value) => value.map((row, rowIndex) => rowIndex === index ? { ...row, method: event.target.value as DiningPaymentMethod } : row))}
                  >
                    {Object.entries(PAYMENT_LABEL).map(([value, label]) => <SelectOption key={value} value={value}>{label}</SelectOption>)}
                  </Select>
                  <Input
                    label={`Monto ${index + 1}`}
                    disabled={saving}
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={part.amount}
                    onChange={(event) => setPayments((value) => value.map((row, rowIndex) => rowIndex === index ? { ...row, amount: event.target.value } : row))}
                  />
                  {payments.length > 1 && (
                    <Button className="justify-self-end min-[400px]:col-span-2" size="sm" variant="ghost" disabled={saving} aria-label={`Quitar pago ${index + 1}`} onClick={() => setPayments((value) => value.filter((_, rowIndex) => rowIndex !== index))}>
                      Quitar pago
                    </Button>
                  )}
                </div>
              ))}
              {payments.length < 3 && (
                <Button className="justify-self-start" size="sm" variant="outline" disabled={saving} leftIcon={<Plus aria-hidden="true" className="size-4" />} onClick={() => setPayments((value) => [...value, { method: value.some((part) => part.method === 'yape') ? 'card' : 'yape', amount: '' }])}>
                  Dividir cuenta
                </Button>
              )}
            </div>
            <dl className={cn('mt-4 grid gap-1 rounded-card p-3 text-sm', Math.abs(payDifference) <= 0.01 ? 'bg-brand-50 text-brand-800' : 'bg-amber-50 text-amber-900')}>
              <div className="flex flex-wrap justify-between gap-x-2"><dt>Total</dt><dd className="font-bold"><Amount value={closing?.command?.total ?? 0} /></dd></div>
              <div className="flex flex-wrap justify-between gap-x-2"><dt>Registrado</dt><dd className="font-bold"><Amount value={paidTotal} /></dd></div>
              {Math.abs(payDifference) > 0.01 && (
                <div className="flex flex-wrap justify-between gap-x-2 border-t border-current/20 pt-2">
                  <dt>{payDifference > 0 ? 'Falta' : 'Excede'}</dt><dd className="font-bold"><Amount value={Math.abs(payDifference)} /></dd>
                </div>
              )}
            </dl>
          </FormSection>
          <FormSection title={fiscalEnabled ? 'Comprobante' : 'Ticket interno'} icon={ReceiptText} density="compact">
            {fiscalEnabled ? (
              <div className="grid gap-3">
                <Select
                  label="Tipo de comprobante"
                  value={documentType}
                  disabled={saving}
                  onChange={(event) => {
                    const type = event.target.value as 'BOLETA' | 'FACTURA';
                    setDocumentType(type);
                    setBilling((value) => ({ ...value, docType: type === 'FACTURA' ? 'RUC' : 'DNI' }));
                  }}
                >
                  <SelectOption value="BOLETA">Boleta</SelectOption>
                  <SelectOption value="FACTURA">Factura</SelectOption>
                </Select>
                <Input disabled={saving} label={documentType === 'FACTURA' ? 'RUC' : 'DNI o CE (opcional)'} value={billing.number} onChange={(event) => setBilling((value) => ({ ...value, number: event.target.value }))} />
                <Input disabled={saving} label={documentType === 'FACTURA' ? 'Razón social' : 'Nombre (opcional)'} value={billing.name} onChange={(event) => setBilling((value) => ({ ...value, name: event.target.value }))} />
                {documentType === 'FACTURA' && <Input disabled={saving} label="Domicilio fiscal" value={billing.address} onChange={(event) => setBilling((value) => ({ ...value, address: event.target.value }))} />}
              </div>
            ) : (
              <p className="text-sm text-ink-muted">Al cobrar se imprime un ticket con el detalle de la comanda para uso interno.</p>
            )}
          </FormSection>
        </div>
      </Modal>

      <Modal
        isOpen={qrTable !== null}
        onClose={() => { if (!saving) setQrTable(null); }}
        title={`QR · ${qrTable?.code ?? ''}`}
        icon={QrCode}
        density="compact"
        contentLayout="sections"
        actions={<Button variant="outline" disabled={saving} onClick={() => setQrTable(null)}>Cerrar</Button>}
      >
        <FormSection title="Carta digital" icon={QrCode} density="compact">
          <div className="rounded-card border border-line bg-surface-muted p-3 text-center">
            {qrImage && <img src={qrImage} alt={`QR de ${qrTable?.code ?? 'mesa'}`} className="mx-auto aspect-square w-48 max-w-full rounded-card bg-white p-2" />}
            <p className="mt-2 text-xs wrap-anywhere text-ink-muted">{qrUrl}</p>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="outline" leftIcon={<Copy aria-hidden="true" className="size-4" />} onClick={() => void navigator.clipboard.writeText(qrUrl).then(() => toast.success('Enlace copiado')).catch(() => toast.error('No se pudo copiar el enlace'))}>
              Copiar enlace
            </Button>
            {qrTable && <Button variant="outline" disabled={!qrImage} leftIcon={<Printer aria-hidden="true" className="size-4" />} onClick={() => printTableQrCard(qrTable, activeBranch?.name ?? 'Misky Challay', qrUrl, qrImage)}>Imprimir cartel</Button>}
          </div>
          {canOperate && qrTable && branchId && (
            <div className="mt-4 grid gap-2 border-t border-line pt-3">
              <p className="text-xs text-ink-muted">Si renuevas el enlace, los carteles impresos con el QR anterior dejarán de funcionar.</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="ghost" disabled={locked} onClick={() => void updateQr({ enabled: !qrTable.qrEnabled })}>
                  {qrTable.qrEnabled ? 'Desactivar QR' : 'Activar QR'}
                </Button>
                <Button size="sm" variant="ghost" disabled={locked} onClick={() => void updateQr({ regenerate: true })}>Renovar enlace</Button>
              </div>
            </div>
          )}
        </FormSection>
      </Modal>
    </div>
  );
};

export default DiningPage;
