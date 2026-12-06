import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { isAxiosError } from 'axios';
import { Link, useSearchParams } from 'react-router-dom';
import Box from '@mui/material/Box';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import { Archive, ArrowLeftRight, Check, ChevronDown, ClipboardList, History, Info, MoreHorizontal, Package, PackagePlus, Pencil, Plus, RefreshCw, RotateCcw, Settings2, SlidersHorizontal, Store, Trash2, TriangleAlert, Wallet } from 'lucide-react';
import toast from '@components/mui/MuiToast';
import { Badge } from '@components/ui/Badge';
import { Card } from '@components/ui/Card';
import { Button } from '@components/ui/Button';
import { FormSection } from '@components/ui/FormSection';
import { ResponsiveSectionNav } from '@components/ui/ResponsiveSectionNav';
import { Tooltip } from '@components/ui/Tooltip';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { ModuleLoader } from '@components/common/PageLoader';
import { AdminHeaderRefreshButton } from '@features/admin/components/AdminHeaderControls';
import { AdminPageHeader } from '@features/admin/components/AdminPageHeader';
import { AdminRecordBack, AdminRecordList } from '@features/admin/components/AdminRecordList';
import { focusAdminRecordView } from '@features/admin/utils/focusAdminRecordView';
import { LoadError } from '@components/common/LoadError';
import { WasteHelp } from '@components/common/WasteHelp';
import { Modal } from '@components/ui/Modal';
import { Input } from '@components/ui/Input';
import { RadioGroup } from '@components/ui/RadioGroup';
import { Textarea } from '@components/ui/Textarea';
import { Pagination } from '@components/ui/Pagination';
import { ListToolbar, ListToolbarFilterGroup, ListToolbarSelect } from '@components/ui/ListToolbar';
import { Select, SelectOption } from '@components/ui/Select';
import { Table, Tbody, Td, Th, Thead, Tr } from '@components/ui/Table';
import { api, getApiErrorMessage } from '@services/api/client';
import { usePermissions } from '@hooks/usePermissions';
import { PERM } from '@constants/permissions';
import { ROUTES } from '@constants/routes';
import { formatCurrency, formatRelative } from '@lib/format';
import { cn } from '@lib/cn';
import type { ApiSuccess } from '@/types/api';
import { adminApi } from '../services/admin.service';
import { usePolling } from '../hooks/usePolling';
import { useActiveBranch } from '../hooks/useActiveBranch';
import { BranchSelector } from '../components/BranchSelector';
import { MediaPicker } from '../components/MediaPicker';
import { InventoryItemCreateModal, createInventoryItemDraft } from '../components/InventoryItemCreateModal';
import { InventoryUnitField, isSuggestedInventoryUnit as isSuggestedUnit } from '../components/InventoryUnitField';
import { StockProduction } from '../components/StockProduction';
import type { InventoryCountRow, InventoryTransferRow, StockMovementRow, StockRow } from '../types';

type MovementType = 'PURCHASE' | 'WASTE' | 'ADJUSTMENT';

const MOVEMENTS: Array<{ value: MovementType; label: string; hint: string }> = [
  { value: 'ADJUSTMENT', label: 'Ajuste por conteo', hint: 'Contaste el stock y necesitas corregir la cantidad registrada.' },
  { value: 'WASTE', label: 'Merma', hint: 'Hay unidades dañadas, vencidas o perdidas que debes descontar.' },
  { value: 'PURCHASE', label: 'Entrada manual', hint: 'Recibiste existencias por un ingreso excepcional.' },
];

type StockTypeFilter = 'ALL' | 'INGREDIENTS' | 'FINISHED';
type StockFilter = 'ALL' | 'ATTENTION' | 'OUT' | 'HEALTHY';
type StockSort = 'PRIORITY' | 'NAME' | 'AVAILABLE' | 'VALUE';
const priority: Record<StockRow['stockStatus'], number> = { OUT: 0, CRITICAL: 1, LOW: 2, HEALTHY: 3 };
const movementLabels: Record<StockMovementRow['type'], string> = {
  PURCHASE: 'Entrada', RESERVE: 'Reserva', RELEASE: 'Liberación',
  CONSUME: 'Consumo', WASTE: 'Merma', ADJUSTMENT: 'Ajuste', TRANSFER_OUT: 'Transferencia salida', TRANSFER_IN: 'Transferencia entrada', PRODUCTION_IN: 'Producción: entrada', PRODUCTION_OUT: 'Producción: consumo',
};

const INVENTORY_PAGE_SIZES = [10, 25, 50] as const;
type InventorySection = 'stock' | 'history' | 'transfers' | 'counts' | 'management';
type GovernanceSection = 'transfers' | 'counts';
const transferStatus = { REQUESTED: 'Solicitada', APPROVED: 'Aprobada', IN_TRANSIT: 'En tránsito', RECEIVED: 'Recibida', CANCELLED: 'Cancelada' };
const countStatus = { OPEN: 'Abierto', SUBMITTED: 'Pendiente de aprobación', APPROVED: 'Aprobado', CANCELLED: 'Cancelado' };

const transferBadge = (transfer: InventoryTransferRow) => (
  <Badge variant={transfer.status === 'RECEIVED' ? 'success' : transfer.status === 'CANCELLED' ? 'danger' : 'warning'}>
    {transferStatus[transfer.status]}
  </Badge>
);
const countBadge = (count: InventoryCountRow) => (
  <Badge variant={count.status === 'APPROVED' ? 'success' : count.status === 'CANCELLED' ? 'danger' : 'warning'}>
    {countStatus[count.status]}
  </Badge>
);

/** Insumo del maestro tal y como lo ve esta cocina. */
interface MasterItem {
  inventoryItemId: number;
  code: string;
  name: string;
  unit: string;
  minLevel: number;
  imageUrl: string | null;
  isActive: boolean;
  isEnabledInBranch: boolean;
}

const inventoryCatalogApi = {
  async list(branchId: number): Promise<MasterItem[]> {
    const { data } = await api.get<ApiSuccess<MasterItem[]>>('/operations/inventory/items', {
      params: { branchId },
    });
    return data.data;
  },

  async enable(input: {
    branchId: number;
    inventoryItemId: number;
    initialStock: number;
  }): Promise<string> {
    const { data } = await api.post<ApiSuccess<unknown>>('/operations/inventory/items/enable', input);
    return data.message;
  },
};

/** Cantidades con dos decimales como mucho: "120" y no "120.00", "95.5" y no "95.50". */
const formatQuantity = (value: number): string => String(Math.round(value * 100) / 100);
const purchaseLink = (row: StockRow, branchId: number): string => `${ROUTES.adminProcurement}?branchId=${branchId}&item=${row.inventoryItemId}&qty=${row.suggestedPurchase}`;
const validDecimal = (raw: string, places: number, max: number): boolean => {
  const value = Number(raw);
  const factor = 10 ** places;
  return raw.trim() !== '' && Number.isFinite(value) && value >= 0 && value <= max
    && Math.abs(value * factor - Math.round(value * factor)) < 0.000001;
};

type MovementAssessment =
  | { state: 'empty' }
  | { state: 'invalid'; message: string }
  | { state: 'valid'; quantity: number; effect: number; nextOnHand: number; nextAvailable: number };

/** La misma regla alimenta la vista previa y el envío: nunca prometemos un saldo que no enviaríamos. */
const assessMovement = (row: StockRow, type: MovementType, rawAmount: string): MovementAssessment => {
  if (rawAmount.trim() === '') return { state: 'empty' };
  const value = Number(rawAmount);
  if (!Number.isFinite(value) || value > 9_999_999_999.99 || Math.abs(value * 100 - Math.round(value * 100)) > 0.000001) {
    return { state: 'invalid', message: 'Ingresa un número con máximo dos decimales.' };
  }
  if (value < 0 || (type !== 'ADJUSTMENT' && value === 0)) {
    return { state: 'invalid', message: type === 'ADJUSTMENT' ? 'El conteo no puede ser negativo.' : 'La cantidad debe ser mayor que cero.' };
  }
  const quantity = type === 'ADJUSTMENT' ? Math.round((value - row.onHand) * 100) / 100 : value;
  if (type === 'ADJUSTMENT' && quantity === 0) return { state: 'invalid', message: 'El conteo coincide con el sistema; no hay diferencia que registrar.' };
  const effect = type === 'WASTE' ? -quantity : quantity;
  const nextOnHand = Math.round((row.onHand + effect) * 100) / 100;
  const nextAvailable = Math.round((nextOnHand - row.reserved) * 100) / 100;
  if (nextOnHand > 9_999_999_999.99) return { state: 'invalid', message: 'El saldo final supera el máximo permitido.' };
  if (nextAvailable < 0) {
    return { state: 'invalid', message: `Hay ${formatQuantity(row.reserved)} ${row.unit} reservados para pedidos. La cantidad registrada no puede quedar por debajo de esa reserva.` };
  }
  return { state: 'valid', quantity, effect, nextOnHand, nextAvailable };
};

const EffectNote = ({ children }: { children: ReactNode }) => (
  <div className="flex gap-3 rounded-card border border-brand-100 bg-brand-50/75 p-3 text-sm leading-6 text-brand-900">
    <Info className="mt-1 size-4 shrink-0" aria-hidden="true" />
    <div><p className="font-bold">Qué hará el sistema</p><div className="mt-0.5 text-xs leading-5">{children}</div></div>
  </div>
);


const STOCK_STATUS = {
  OUT: { label: 'Agotado', badge: 'danger' as const, bar: 'bg-red-600' },
  CRITICAL: { label: 'Crítico', badge: 'danger' as const, bar: 'bg-red-500' },
  LOW: { label: 'Stock bajo', badge: 'warning' as const, bar: 'bg-amber-500' },
  HEALTHY: { label: 'Sin alerta', badge: 'success' as const, bar: 'bg-brand-500' },
};

/**
 * Inventario por sucursal.
 * Si un insumo llega a cero, las opciones del constructor que lo usan se marcan
 * agotadas solas y dejan de ofrecerse (RN-005 + RN-016).
 */
const InventoryPage = () => {
  const [searchParams] = useSearchParams();
  const linkedProductId = Number(searchParams.get('producto'));
  const catalogContext = searchParams.get('desde') === 'catalogo' && Number.isSafeInteger(linkedProductId) && linkedProductId > 0 && searchParams.get('nombre')?.trim()
    ? { productId: linkedProductId, name: searchParams.get('nombre')!.trim().slice(0, 80), unit: searchParams.get('unidad')?.trim().slice(0, 10) || 'und' }
    : null;
  const [selected, setSelected] = useState<StockRow | null>(null);
  const [type, setType] = useState<MovementType>('ADJUSTMENT');
  /** Cantidad del movimiento; con "Ajuste por conteo" es el stock real contado. */
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [stockQuery, setStockQuery] = useState(catalogContext?.name ?? '');
  const [filtersOpen, setFiltersOpen] = useState(Boolean(catalogContext));
  const [filter, setFilter] = useState<StockFilter>('ALL');
  const [typeFilter, setTypeFilter] = useState<StockTypeFilter>('ALL');
  const [sort, setSort] = useState<StockSort>('PRIORITY');
  const [inventoryPage, setInventoryPage] = useState(1);
  const [inventoryPageSize, setInventoryPageSize] = useState<number>(10);
  const [tab, setTab] = useState<InventorySection>('stock');
  const stockSection = useRef<HTMLDivElement>(null);
  const [movements, setMovements] = useState<StockMovementRow[]>([]);
  const [movementError, setMovementError] = useState('');
  const [movementLoading, setMovementLoading] = useState(false);
  const movementRequestId = useRef(0);
  const [historyItemId, setHistoryItemId] = useState<number | null>(null);
  const [historyType, setHistoryType] = useState('');
  const [historyFrom, setHistoryFrom] = useState('');
  const [historyTo, setHistoryTo] = useState('');
  const [editing, setEditing] = useState<StockRow | null>(null);
  const [actionRow, setActionRow] = useState<StockRow | null>(null);
  const [actionAnchor, setActionAnchor] = useState<HTMLElement | null>(null);
  const [editForm, setEditForm] = useState({ name: '', itemType: 'INGREDIENT' as 'INGREDIENT' | 'FINISHED_PRODUCT', unit: '', imageUrl: '', unitCost: '', minLevel: '' });
  const [editCustomUnit, setEditCustomUnit] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [newItem, setNewItem] = useState(() => createInventoryItemDraft());
  const [enableOpen, setEnableOpen] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [masterItems, setMasterItems] = useState<MasterItem[] | null>(null);
  const [masterError, setMasterError] = useState<string | null>(null);
  const [enablingId, setEnablingId] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [transfers, setTransfers] = useState<InventoryTransferRow[]>([]);
  const [counts, setCounts] = useState<InventoryCountRow[]>([]);
  const [governanceLoading, setGovernanceLoading] = useState(false);
  const [governanceSaving, setGovernanceSaving] = useState(false);
  const [governanceError, setGovernanceError] = useState('');
  const [loadedGovernanceScope, setLoadedGovernanceScope] = useState('');
  const [governanceView, setGovernanceView] = useState<{ scope: string; id: number | 'new' } | null>(null);
  const [transferSearch, setTransferSearch] = useState('');
  const [countSearch, setCountSearch] = useState('');
  const [pendingCountWrites, setPendingCountWrites] = useState(0);
  const countWrites = useRef(Promise.resolve());
  const governanceRequest = useRef(0);
  const governanceListHeading = useRef<HTMLHeadingElement>(null);
  const governanceRecord = useRef<HTMLDivElement>(null);
  const [transferForm, setTransferForm] = useState({ sourceBranchId: '', destinationBranchId: '', inventoryItemId: '', quantity: '', notes: '' });
  const [countName, setCountName] = useState('Conteo físico');
  const [countBranchId, setCountBranchId] = useState('');
  const { can, isSuperAdmin } = usePermissions();
  const {
    branchId, branches, setBranchId, setGlobalScope, isLoadingBranches, branchesError, reloadBranches,
  } = useActiveBranch({ allowAll: isSuperAdmin });
  const confirm = useConfirm();

  const canManage = can(PERM.INVENTORY_MANAGE);
  const canProcure = can(PERM.PROCUREMENT_MANAGE);
  const governanceScope = `${tab}:${branchId ?? 'all'}`;
  const governanceEditor = governanceView?.scope === governanceScope ? governanceView.id : null;
  const governanceLocked = governanceSaving || pendingCountWrites > 0;
  const invalidateGovernanceRead = () => {
    governanceRequest.current += 1;
    setGovernanceLoading(false);
  };
  const openGovernanceRecord = (id: number | 'new') => {
    setGovernanceView({ scope: governanceScope, id });
    focusAdminRecordView(governanceRecord);
  };
  const returnToGovernanceList = () => {
    setGovernanceView(null);
    focusAdminRecordView(governanceListHeading);
  };

  const fetcher = useCallback(
    (signal: AbortSignal): Promise<StockRow[]> =>
      adminApi.stock(branchId ?? undefined, signal),
    [branchId],
  );
  const { data, error, isLoading, lastSuccessAt, isStale, refresh } = usePolling<StockRow[]>(fetcher, 15000);

  const loadMovements = useCallback(async () => {
    const requestId = ++movementRequestId.current;
    setMovementLoading(true); setMovementError('');
    try {
      const rows = await adminApi.stockMovements(branchId ?? undefined, historyItemId ?? undefined, { limit: 1000, type: historyType || undefined, from: historyFrom || undefined, to: historyTo || undefined });
      if (requestId === movementRequestId.current) setMovements(rows);
    } catch (cause) {
      if (requestId === movementRequestId.current) setMovementError(getApiErrorMessage(cause));
    } finally {
      if (requestId === movementRequestId.current) setMovementLoading(false);
    }
  }, [branchId, historyItemId, historyType, historyFrom, historyTo]);

  useEffect(() => { if (tab === 'history') void loadMovements(); }, [tab, loadMovements]);
  useEffect(() => { setHistoryItemId(null); }, [branchId]);

  const loadGovernance = useCallback(async () => {
    if (tab !== 'transfers' && tab !== 'counts') return;
    const request = ++governanceRequest.current;
    setGovernanceLoading(true);
    setGovernanceError('');
    try {
      if (tab === 'transfers') {
        const rows = await adminApi.inventoryTransfers(branchId ?? undefined);
        if (request === governanceRequest.current) setTransfers(rows);
      } else {
        const rows = await adminApi.inventoryCounts(branchId ?? undefined);
        if (request === governanceRequest.current) setCounts(rows);
      }
      if (request === governanceRequest.current) setLoadedGovernanceScope(governanceScope);
    } catch (cause) {
      if (request === governanceRequest.current) setGovernanceError(getApiErrorMessage(cause));
    } finally {
      if (request === governanceRequest.current) setGovernanceLoading(false);
    }
  }, [tab, branchId, governanceScope]);
  useEffect(() => {
    void loadGovernance();
    return () => { governanceRequest.current += 1; };
  }, [loadGovernance]);

  const submitTransfer = async () => {
    if (!canManage || governanceLocked) return;
    const source = Number(transferForm.sourceBranchId); const destination = Number(transferForm.destinationBranchId);
    const itemId = Number(transferForm.inventoryItemId); const quantity = Number(transferForm.quantity);
    if (!source || !destination || !itemId || !Number.isFinite(quantity) || quantity <= 0 || source === destination) { toast.error('Completa origen, destino, insumo y una cantidad válida'); return; }
    invalidateGovernanceRead();
    setGovernanceSaving(true);
    try {
      const created = await adminApi.createInventoryTransfer({ sourceBranchId: source, destinationBranchId: destination, notes: transferForm.notes.trim() || null, items: [{ inventoryItemId: itemId, quantity }] });
      setTransfers((current) => [created, ...(loadedGovernanceScope === governanceScope ? current.filter(({ id }) => id !== created.id) : [])]);
      setLoadedGovernanceScope(governanceScope);
      openGovernanceRecord(created.id);
      toast.success('Transferencia solicitada'); setTransferForm((current) => ({ ...current, quantity: '', notes: '' }));
    } catch (cause) { toast.error(getApiErrorMessage(cause)); }
    finally { setGovernanceSaving(false); }
  };

  const exportMovements = () => {
    const headers = ['Fecha', 'Sucursal', 'Insumo', 'Tipo', 'Cantidad', 'Registrado después', 'Reservado después', 'Costo total', 'Responsable', 'Motivo'];
    const values = movements.map((row) => [new Date(row.createdAt).toLocaleString('es-PE'), row.branchName ?? branches.find((branch) => branch.id === row.branchId)?.name ?? '', row.itemName, movementLabels[row.type], row.quantity, row.onHandAfter, row.reservedAfter, row.totalCost ?? '', row.actorName ?? '', row.reason ?? '']);
    const csv = [headers, ...values].map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = `inventario-movimientos-${new Date().toISOString().slice(0, 10)}.csv`; anchor.click(); URL.revokeObjectURL(url);
  };

  const startCount = async () => {
    if (!canManage || governanceLocked) return;
    const targetBranch = branchId ?? Number(countBranchId);
    if (!targetBranch || countName.trim().length < 3) { toast.error('Selecciona una sucursal y escribe un nombre para el conteo'); return; }
    invalidateGovernanceRead();
    setGovernanceSaving(true);
    try {
      const created = await adminApi.startInventoryCount({ branchId: targetBranch, name: countName.trim() });
      setCounts((current) => [created, ...(loadedGovernanceScope === governanceScope ? current.filter(({ id }) => id !== created.id) : [])]);
      setLoadedGovernanceScope(governanceScope);
      openGovernanceRecord(created.id);
      toast.success('Conteo físico iniciado');
    }
    catch (cause) { toast.error(getApiErrorMessage(cause)); }
    finally { setGovernanceSaving(false); }
  };

  const updateTransferStatus = async (id: number, action: 'approve' | 'ship' | 'receive') => {
    if (!canManage || governanceLocked) return;
    invalidateGovernanceRead();
    setGovernanceSaving(true);
    try {
      const updated = await adminApi.transitionInventoryTransfer(id, action);
      setTransfers((current) => current.map((row) => row.id === id ? updated : row));
    } catch (cause) { toast.error(getApiErrorMessage(cause)); }
    finally { setGovernanceSaving(false); }
  };

  const saveCountQuantity = (countId: number, item: InventoryCountRow['items'][number], input: HTMLInputElement) => {
    if (!canManage || governanceSaving || !input.value.trim()) return;
    const value = Number(input.value);
    if (!Number.isFinite(value) || value < 0 || (value === item.countedOnHand && pendingCountWrites === 0)) return;
    invalidateGovernanceRead();
    setPendingCountWrites((current) => current + 1);
    countWrites.current = countWrites.current.then(async () => {
      try {
        const updated = await adminApi.updateInventoryCountItem(countId, item.id, value);
        setCounts((current) => current.map((row) => row.id === countId ? updated : row));
      } catch (cause) {
        if (input.value === String(value)) input.value = item.countedOnHand?.toString() ?? '';
        toast.error(getApiErrorMessage(cause));
      } finally {
        setPendingCountWrites((current) => current - 1);
      }
    });
  };

  const updateCountStatus = async (id: number, action: 'submit' | 'approve') => {
    if (!canManage || governanceLocked) return;
    invalidateGovernanceRead();
    setGovernanceSaving(true);
    try {
      const updated = await adminApi.transitionInventoryCount(id, action);
      setCounts((current) => current.map((row) => row.id === id ? updated : row));
      if (action === 'approve') refresh();
    } catch (cause) { toast.error(getApiErrorMessage(cause)); }
    finally { setGovernanceSaving(false); }
  };

  const stock = useMemo(() => data ?? [], [data]);
  const summary = useMemo(() => ({
    low: stock.filter((row) => row.isLow),
    out: stock.filter((row) => row.stockStatus === 'OUT'),
    value: stock.reduce((total, row) => total + row.stockValue, 0),
    withoutCost: stock.filter((row) => row.onHand > 0 && row.averageUnitCost <= 0 && row.unitCost <= 0),
  }), [stock]);
  const visibleStock = useMemo(() => {
    const query = stockQuery.trim().toLocaleLowerCase('es');
    return stock.filter((row) =>
      (!query || `${row.name} ${row.code}`.toLocaleLowerCase('es').includes(query))
      && (filter === 'ALL' || (filter === 'ATTENTION' && row.isLow)
        || (filter === 'OUT' && row.stockStatus === 'OUT')
        || (filter === 'HEALTHY' && row.stockStatus === 'HEALTHY'))
      && (typeFilter === 'ALL'
        || (typeFilter === 'FINISHED' && row.itemType === 'FINISHED_PRODUCT')
        || (typeFilter === 'INGREDIENTS' && row.itemType !== 'FINISHED_PRODUCT')),
    ).sort((a, b) => sort === 'NAME' ? a.name.localeCompare(b.name, 'es')
      : sort === 'AVAILABLE' ? a.available - b.available
        : sort === 'VALUE' ? b.stockValue - a.stockValue
          : priority[a.stockStatus] - priority[b.stockStatus]
            || (a.isLow && b.isLow ? Number(a.itemType === 'FINISHED_PRODUCT') - Number(b.itemType === 'FINISHED_PRODUCT') : 0)
            || a.name.localeCompare(b.name, 'es'));
  }, [stock, stockQuery, filter, typeFilter, sort]);
  const visibleLowStock = useMemo(() => visibleStock.filter((row) => row.isLow), [visibleStock]);
  const hiddenLowStockCount = summary.low.length - visibleLowStock.length;
  const inventoryTotalPages = Math.max(1, Math.ceil(visibleStock.length / inventoryPageSize));
  const pagedStock = useMemo(() => {
    const start = (inventoryPage - 1) * inventoryPageSize;
    return visibleStock.slice(start, start + inventoryPageSize);
  }, [visibleStock, inventoryPage, inventoryPageSize]);
  const inventoryStart = visibleStock.length === 0 ? 0 : (inventoryPage - 1) * inventoryPageSize + 1;
  const inventoryEnd = Math.min(inventoryPage * inventoryPageSize, visibleStock.length);

  useEffect(() => {
    setInventoryPage(1);
  }, [stockQuery, filter, typeFilter, sort, inventoryPageSize, branchId]);

  const clearStockFilters = () => {
    setStockQuery('');
    setFilter('ALL');
    setTypeFilter('ALL');
    setSort('PRIORITY');
  };

  const showAllAttentionItems = () => {
    clearStockFilters();
    setFilter('ATTENTION');
    setInventoryPage(1);
    stockSection.current?.scrollIntoView({ block: 'start' });
  };

  useEffect(() => {
    setInventoryPage((current) => Math.min(current, inventoryTotalPages));
  }, [inventoryTotalPages]);

  const visibleMasterItems = masterItems?.filter((item) => showArchived ? !item.isActive && item.isEnabledInBranch : item.isActive) ?? [];

  useEffect(() => {
    if (!error) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [error]);

  const loadMasterItems = useCallback(async () => {
    if (!branchId) return;
    setMasterError(null);
    try {
      setMasterItems(await inventoryCatalogApi.list(branchId));
    } catch (loadError) {
      setMasterItems(null);
      setMasterError(getApiErrorMessage(loadError));
    }
  }, [branchId]);

  const closeModal = () => {
    setSelected(null);
    setAmount('');
    setReason('');
    setType('ADJUSTMENT');
  };

  const openMovement = (row: StockRow) => {
    setSelected(row); setType('ADJUSTMENT'); setAmount(''); setReason('');
  };

  const openEdit = (row: StockRow) => {
    setEditing(row);
    setEditCustomUnit(!isSuggestedUnit(row.unit));
    setEditForm({ name: row.name, itemType: row.itemType ?? 'INGREDIENT', unit: row.unit, imageUrl: row.imageUrl ?? '', unitCost: String(row.unitCost), minLevel: String(row.minLevel) });
  };

  const showHistory = (row: StockRow) => {
    setHistoryItemId(row.inventoryItemId);
    setTab('history');
  };

  const closeActions = () => { setActionAnchor(null); setActionRow(null); };

  const saveEdit = async () => {
    if (!editing || !branchId) return;
    const unitCost = Number(editForm.unitCost);
    const minLevel = Number(editForm.minLevel);
    if (editForm.name.trim().length < 2 || editForm.name.trim().length > 80 || !editForm.unit.trim() || editForm.unit.trim().length > 10
      || !validDecimal(editForm.unitCost, 4, 99_999_999.9999) || !validDecimal(editForm.minLevel, 2, 9_999_999_999.99)) {
      toast.error('Completa nombre, costo de referencia y stock mínimo válidos'); return;
    }
    setIsSaving(true);
    try {
      await adminApi.updateInventoryItem({ branchId, inventoryItemId: editing.inventoryItemId,
        name: editForm.name.trim(), itemType: editForm.itemType, unit: editForm.unit.trim(), imageUrl: editForm.imageUrl || null, unitCost, minLevel });
      toast.success('Insumo actualizado'); setEditing(null); refresh();
    } catch (cause) { toast.error(getApiErrorMessage(cause)); }
    finally { setIsSaving(false); }
  };

  const archiveItem = async (row: StockRow) => {
    if (!branchId) return;
    const { confirmed } = await confirm({
      title: `Archivar ${row.name}`,
      message: 'Desaparecerá del inventario de todas las cocinas. Su historial, compras y código se conservarán; podrás restaurarlo desde el maestro de insumos. Debe tener stock cero y no estar vinculado a recetas ni compras pendientes.',
      confirmLabel: 'Archivar insumo',
      tone: 'danger',
    });
    if (!confirmed) return;
    setIsSaving(true);
    try {
      await adminApi.archiveInventoryItem(branchId, row.inventoryItemId);
      toast.success('Insumo archivado. Puedes restaurarlo desde el maestro.');
      setEditing(null);
      refresh();
      if (enableOpen) void loadMasterItems();
    } catch (cause) { toast.error(getApiErrorMessage(cause)); }
    finally { setIsSaving(false); }
  };

  const restoreItem = async (item: MasterItem) => {
    if (!branchId) return;
    setEnablingId(item.inventoryItemId);
    try {
      await adminApi.restoreInventoryItem(branchId, item.inventoryItemId);
      toast.success('Insumo restaurado');
      await loadMasterItems();
      refresh();
    } catch (cause) { toast.error(getApiErrorMessage(cause)); }
    finally { setEnablingId(null); }
  };

  const deleteArchivedItem = async (item: MasterItem) => {
    if (!branchId) return;
    const { confirmed } = await confirm({
      title: `Eliminar ${item.name} definitivamente`,
      message: 'Se quitará el insumo y su código de todas las cocinas. Esta acción no se puede deshacer. Solo se permite si nunca tuvo movimientos, lotes, compras, recetas ni presupuestos de tortas, y no tiene stock. Si tuvo actividad, déjalo archivado para conservar el historial.',
      confirmLabel: 'Eliminar definitivamente',
      requireTypedText: item.name,
      tone: 'danger',
    });
    if (!confirmed) return;
    setEnablingId(item.inventoryItemId);
    try {
      await adminApi.deleteArchivedInventoryItem(branchId, item.inventoryItemId);
      toast.success('Insumo eliminado definitivamente');
      await loadMasterItems();
      refresh();
    } catch (cause) { toast.error(getApiErrorMessage(cause)); }
    finally { setEnablingId(null); }
  };

  const handleSave = async () => {
    if (!selected || !branchId) return;
    const assessment = assessMovement(selected, type, amount);
    if (assessment.state !== 'valid') {
      toast.error(assessment.state === 'empty' ? 'Ingresa la cantidad o el total que contaste en cocina.' : assessment.message);
      return;
    }

    if (reason.trim().length < 3) {
      toast.error('Explica el motivo del movimiento');
      return;
    }

    // Solo lo que RESTA stock pide confirmacion: el libro de movimientos es
    // inmutable y deshacerlo obliga a registrar otro movimiento encima.
    if (assessment.effect < 0) {
      const { confirmed } = await confirm({
        title: `Bajar el stock de ${selected.name}`,
        message: `La cantidad registrada bajará de ${formatQuantity(selected.onHand)} a ${formatQuantity(assessment.nextOnHand)} ${selected.unit}; quedarán ${formatQuantity(assessment.nextAvailable)} ${selected.unit} disponibles. Las reservas se mantienen. El movimiento queda en el historial y no se puede borrar.`,
        confirmLabel: 'Registrar movimiento',
        tone: 'danger',
      });
      if (!confirmed) return;
    }

    setIsSaving(true);
    try {
      await adminApi.adjustStock({
        branchId,
        inventoryItemId: selected.inventoryItemId,
        type,
        quantity: assessment.quantity,
        expectedOnHand: selected.onHand,
        expectedReserved: selected.reserved,
        reason: reason.trim(),
        idempotencyKey: crypto.randomUUID(),
      });
      toast.success('Inventario actualizado');
      closeModal();
      refresh();
      if (tab === 'history') void loadMovements();
    } catch (saveError) {
      toast.error(getApiErrorMessage(saveError));
      if (isAxiosError(saveError) && saveError.response?.status === 409) { closeModal(); refresh(); }
    } finally {
      setIsSaving(false);
    }
  };

  const handleEnable = async (item: MasterItem) => {
    if (!branchId) return;

    setEnablingId(item.inventoryItemId);
    try {
      const message = await inventoryCatalogApi.enable({
        branchId,
        inventoryItemId: item.inventoryItemId,
        initialStock: 0,
      });
      toast.success(message);
      await loadMasterItems();
      refresh();
    } catch (enableError) {
      toast.error(getApiErrorMessage(enableError));
    } finally {
      setEnablingId(null);
    }
  };


  if ((isLoading && !data) || isLoadingBranches) return <ModuleLoader />;

  const freshnessLabel = (() => {
    if (lastSuccessAt === null) return 'todavia sin datos de esta cocina';
    const seconds = Math.max(0, Math.round((now - lastSuccessAt) / 1000));
    return seconds < 90
      ? `datos de hace ${seconds} s`
      : `datos de ${formatRelative(new Date(lastSuccessAt))}`;
  })();

  const movementAssessment = selected ? assessMovement(selected, type, amount) : { state: 'empty' as const };
  const createBranchName = branches.find((branch) => branch.id === branchId)?.name ?? 'la sucursal seleccionada';
  const canSubmitMovement = movementAssessment.state === 'valid' && reason.trim().length >= 3 && reason.trim().length <= 255;
  const movementAction = type === 'ADJUSTMENT' ? 'Guardar conteo' : type === 'WASTE' ? 'Registrar merma' : 'Registrar entrada';

  const stockFiltered = Boolean(stockQuery.trim() || filter !== 'ALL' || typeFilter !== 'ALL' || sort !== 'PRIORITY');
  const sections = [
    {
      label: 'Almacén',
      items: [
        { value: 'stock', label: 'Existencias', icon: Package, status: summary.low.length ? { label: `${summary.low.length} por atender`, variant: 'warning' as const } : undefined },
        { value: 'history', label: 'Movimientos', icon: History },
        { value: 'transfers', label: 'Transferencias', icon: ArrowLeftRight },
        { value: 'counts', label: 'Conteos físicos', icon: ClipboardList },
      ],
    },
    ...(canManage ? [{ label: 'Configuración', items: [{ value: 'management', label: 'Gestión de insumos', icon: Settings2 }] }] : []),
  ];
  const currentTab = tab === 'management' && !canManage ? 'stock' : tab;
  const governanceSection: GovernanceSection | null = currentTab === 'transfers' || currentTab === 'counts' ? currentTab : null;
  const governanceListReady = loadedGovernanceScope === governanceScope;
  const activeTransfer = governanceListReady && transfers.find(({ id }) => id === governanceEditor);
  const activeCount = governanceListReady && counts.find(({ id }) => id === governanceEditor);
  const catalogReturnId = Number(searchParams.get('productoCatalogo'));
  const openMaster = () => {
    setShowArchived(false);
    setEnableOpen(true);
    void loadMasterItems();
  };

  return (
    <div className="grid min-w-0 gap-4">
      <AdminPageHeader
        className="mb-0"
        eyebrow="Almacén"
        title="Inventario de insumos"
        icon={Package}
        scope={
          <BranchSelector
            fullWidth
            value={branchId}
            branches={branches}
            onChange={setBranchId}
            allowAll={isSuperAdmin}
            onSelectAll={setGlobalScope}
            disabled={governanceLocked}
            hasError={Boolean(branchesError)}
          />
        }
        action={
          <AdminHeaderRefreshButton
            label="Actualizar inventario"
            disabled={Boolean(branchesError) || governanceLocked}
            onClick={() => {
              refresh();
              if (tab === 'history') void loadMovements();
              if (tab === 'transfers' || tab === 'counts') void loadGovernance();
            }}
          />
        }
      />

      {error && data && !branchesError && (
        <div role="status" className={cn(
          'flex flex-wrap items-center justify-between gap-2 rounded-card border px-4 py-3 text-sm',
          isStale ? 'border-red-200 bg-red-50 text-red-700' : 'border-accent-200 bg-accent-50 text-accent-800',
        )}>
          <p>Sin conexión con el servidor · {freshnessLabel}.</p>
          <Button size="sm" variant="outline" onClick={refresh}>Reintentar</Button>
        </div>
      )}

      <ResponsiveSectionNav
        variant="sidebar"
        label="Sección de inventario"
        navigationLabel="Secciones de inventario"
        value={currentTab}
        groups={sections}
        disabled={governanceLocked}
        showStatusInOptions
        onChange={(value) => setTab(value as InventorySection)}
      >
        <div className="@container grid min-w-0 gap-4">
          {catalogContext && currentTab === 'stock' && (
            <FormSection
              id="inventory-catalog-context"
              tabIndex={-1}
              className="border-brand-200"
              title={`Producto preparado: ${catalogContext.name}`}
              icon={PackagePlus}
              density="compact"
              headingLevel={2}
            >
              <p className="text-sm leading-6 text-ink-muted">Busca si el artículo ya existe. Si falta, regístralo como <strong>Producto terminado</strong> en <strong>{catalogContext.unit}</strong>.</p>
              {!branchId && <p role="status" className="mt-2 text-sm font-semibold text-brand-800">Selecciona una sucursal para registrar o habilitar sus existencias.</p>}
              <div className="mt-3 grid gap-2 @min-[530px]:flex @min-[530px]:flex-wrap">
                {canManage && <Button size="sm" disabled={!branchId} sx={{ whiteSpace: 'normal' }} onClick={() => {
                  setNewItem(createInventoryItemDraft({ name: catalogContext.name, itemType: 'FINISHED_PRODUCT', unit: catalogContext.unit }));
                  setCreateOpen(true);
                }}>Registrar producto terminado</Button>}
                {can(PERM.CATALOG_CUSTOMIZATION_WRITE) && <Button size="sm" variant="outline" component={Link} to={`${ROUTES.adminCakes}?producto=${catalogContext.productId}&seccion=recipes`} sx={{ whiteSpace: 'normal' }}>Continuar: conectar existencias</Button>}
                <Button size="sm" variant="outline" component={Link} to={`${ROUTES.adminCatalog}?producto=${catalogContext.productId}`}>Volver al producto</Button>
              </div>
            </FormSection>
          )}
          {catalogReturnId > 0 && (
            <Button className="justify-self-start" size="sm" variant="outline" component={Link} to={`${ROUTES.adminCatalog}?producto=${catalogReturnId}&paso=preparation`}>Volver al producto</Button>
          )}

          {branchesError ? (
            <LoadError title="No pudimos cargar las cocinas" message={branchesError} onRetry={() => void reloadBranches()} />
          ) : error && !data ? (
            <LoadError title="No pudimos cargar el inventario" message={error} onRetry={refresh} />
          ) : currentTab === 'stock' ? (
            <div ref={stockSection} className="grid min-w-0 scroll-mt-[calc(var(--admin-header-height,76px)+1rem)] gap-4">
              <FormSection title="Existencias" icon={Package} density="compact" headingLevel={2} className="p-3.5 [&>[data-ui-form-section-header]]:mb-3">
                {(stock.length > 0 || canManage) && (
                  <div className="mb-3 flex min-w-0 items-center justify-between gap-2">
                    {stock.length > 0 && (
                      <button
                        type="button"
                        aria-expanded={filtersOpen}
                        aria-controls="inventory-stock-filters"
                        className="flex min-h-11 min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-field border border-line bg-surface px-2.5 py-2 text-left hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-brand-600"
                        onClick={() => setFiltersOpen((open) => !open)}
                      >
                        <span className="flex items-center gap-1.5 text-sm font-semibold"><SlidersHorizontal aria-hidden="true" className="size-4 shrink-0 text-brand-700" />Buscar y filtrar</span>
                        <span className="flex items-center gap-1">
                          {stockFiltered ? <Badge variant="brand">{visibleStock.length}</Badge>
                            : summary.low.length > 0 && <Badge variant="warning">{summary.low.length} {summary.low.length === 1 ? 'alerta' : 'alertas'}</Badge>}
                          <ChevronDown aria-hidden="true" className={cn('size-4 shrink-0 text-ink-muted', filtersOpen && 'rotate-180')} />
                        </span>
                      </button>
                    )}
                    {canManage && (
                      <Tooltip content="Nuevo insumo">
                        <Button
                          aria-label="Nuevo insumo"
                          size="sm"
                          disabled={!branchId}
                          onClick={() => setCreateOpen(true)}
                          sx={{ minWidth: 44, minHeight: 44, gap: 1 }}
                        >
                          <Plus aria-hidden="true" className="size-4" />
                          <span className="hidden min-[420px]:inline">Nuevo insumo</span>
                        </Button>
                      </Tooltip>
                    )}
                  </div>
                )}
                {stock.length > 0 && (
                  <div id="inventory-stock-filters" hidden={!filtersOpen} className="mb-3 rounded-card border border-line">
                    <ListToolbar
                      className="rounded-none border-0 border-t border-line shadow-none"
                      ariaLabel="Buscar y filtrar existencias"
                      search={{ label: 'Buscar artículo', placeholder: 'Nombre o código del artículo', value: stockQuery, onChange: setStockQuery, wrapPlaceholder: true }}
                      results={visibleStock.length > 0 ? `Mostrando ${inventoryStart}–${inventoryEnd} de ${visibleStock.length} artículos` : 'No hay artículos con estos filtros'}
                      onReset={stockFiltered ? clearStockFilters : undefined}
                      filters={<>
                        <ListToolbarFilterGroup<StockTypeFilter>
                          label="Tipo de artículo"
                          ariaLabel="Filtrar existencias por tipo de artículo"
                          value={typeFilter}
                          onChange={setTypeFilter}
                          options={[{ value: 'ALL', label: 'Todos' }, { value: 'INGREDIENTS', label: 'Insumos' }, { value: 'FINISHED', label: 'Productos terminados' }]}
                        />
                        <ListToolbarFilterGroup<StockFilter>
                          label="Estado de existencias"
                          ariaLabel="Filtrar existencias por estado"
                          value={filter}
                          onChange={setFilter}
                          options={[{ value: 'ALL', label: 'Todos' }, { value: 'ATTENTION', label: 'Por atender' }, { value: 'OUT', label: 'Agotados' }, { value: 'HEALTHY', label: 'Sin alerta' }]}
                        />
                      </>}
                    >
                      <ListToolbarSelect<StockSort>
                        label="Ordenar por"
                        value={sort}
                        onChange={(value) => setSort(value as StockSort)}
                        options={[{ value: 'PRIORITY', label: 'Prioridad' }, { value: 'NAME', label: 'Nombre' }, { value: 'AVAILABLE', label: 'Menor disponible' }, { value: 'VALUE', label: 'Mayor valor' }]}
                      />
                      <ListToolbarSelect<number>
                        label="Por página"
                        ariaLabel="Artículos por página"
                        className="sm:max-w-40 sm:flex-[1_1_8rem]"
                        value={inventoryPageSize}
                        onChange={(value) => setInventoryPageSize(Number(value))}
                        options={INVENTORY_PAGE_SIZES.map((size) => ({ value: size, label: `${size} artículos` }))}
                      />
                    </ListToolbar>
                  </div>
                )}

                {stock.length === 0 ? (
                  <div className="grid gap-2 rounded-card border border-dashed border-line p-4">
                    <p className="text-sm font-bold">Empieza por tu primer insumo</p>
                    <p className="text-sm text-ink-muted">Registra su unidad, costo y stock mínimo. Puedes recibir existencias desde Compras.</p>
                    {canManage && !branchId && branches.length > 0 && <Button size="sm" className="justify-self-start" onClick={() => setCreateOpen(true)}>Crear primer insumo</Button>}
                    {canProcure && <Button size="sm" variant="outline" className="justify-self-start" component={Link} to={ROUTES.adminProcurement}>Ir a compras</Button>}
                  </div>
                ) : (
                  <>
                    <div className="hidden @min-[960px]:block">
                      <Table framed={false} caption="Existencias por artículo">
                        <Thead>
                          <Tr>
                            <Th>Artículo</Th>
                            <Th align="right">Registrado</Th>
                            <Th align="right">Reservado</Th>
                            <Th align="right">Disponible</Th>
                            <Th align="right">Costo / valor</Th>
                            <Th>Estado y cobertura</Th>
                            <Th align="right"><span className="sr-only">Acciones</span></Th>
                          </Tr>
                        </Thead>

                        <Tbody>
                          {pagedStock.map((row) => (
                            <Tr
                              key={row.inventoryItemId}
                              className={cn(
                                row.stockStatus === 'OUT' && 'bg-red-50',
                                row.stockStatus === 'CRITICAL' && 'bg-red-50/60',
                                row.stockStatus === 'LOW' && 'bg-amber-50/50',
                              )}
                            >
                              <Td>
                                <div className="flex items-start gap-3">
                                  <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-brand-50 text-brand-600">{row.imageUrl ? <img src={row.imageUrl} alt="" className="size-full object-cover" /> : <Package className="size-5" />}</span>
                                  <div className="min-w-0"><p className="font-bold text-ink">{row.name}</p>
                                    <p className="mt-0.5 text-xs text-ink-muted">{row.code} · {row.unit}</p>
                                    <p className="mt-1 text-label-xs font-semibold text-ink-muted">{row.itemType === 'FINISHED_PRODUCT' ? 'Producto terminado' : 'Insumo de elaboración'}</p>
                                    {row.usedInCake && <p className="mt-0.5 text-label text-ink-muted">Usado en tortas</p>}
                                    {row.impactedOptions.length > 0 && <p className="mt-0.5 max-w-56 text-label text-ink-muted">Impacta: {row.impactedOptions.join(', ')}</p>}
                                    {row.isLow && row.suggestedSubstitutes.length > 0 && <p className="mt-1 max-w-56 text-label font-semibold text-brand-700">Alternativas: {row.suggestedSubstitutes.join(', ')}</p>}
                                  </div>
                                </div>
                              </Td>
                              <Td align="right" className="text-ink-muted">
                                {formatQuantity(row.onHand)} {row.unit}
                              </Td>
                              <Td align="right" className="text-ink-muted">{formatQuantity(row.reserved)}</Td>
                              <Td
                                align="right"
                                className={cn(
                                  'font-semibold',
                                  row.isLow ? 'text-red-600' : 'text-ink',
                                )}
                              >
                                {formatQuantity(row.available)}
                              </Td>
                              <Td align="right"><p className="font-semibold whitespace-nowrap tabular-nums">{formatCurrency(row.stockValue)}</p><p className="whitespace-nowrap text-xs text-ink-muted">{row.averageUnitCost > 0 ? 'Prom.' : row.unitCost > 0 ? 'Ref.' : 'Sin costo'} {row.averageUnitCost > 0 || row.unitCost > 0 ? `S/ ${(row.averageUnitCost > 0 ? row.averageUnitCost : row.unitCost).toFixed(4)} / ${row.unit}` : ''}</p></Td>
                              <Td>
                                <div className="flex items-center justify-between gap-2">
                                  <Badge variant={STOCK_STATUS[row.stockStatus].badge}>{STOCK_STATUS[row.stockStatus].label}</Badge>
                                  <span className="text-label text-ink-muted">
                                    {row.daysRemaining === null ? 'Sin consumo reciente' : `≈ ${formatQuantity(row.daysRemaining)} días`}
                                  </span>
                                </div>
                                <div className="mt-2 h-1.5 overflow-hidden rounded-pill bg-surface-muted">
                                  <div
                                    className={cn('h-full rounded-pill', STOCK_STATUS[row.stockStatus].bar)}
                                    style={{ width: `${Math.min(100, row.targetLevel > 0 ? Math.max(3, (Math.max(0, row.available) / row.targetLevel) * 100) : 100)}%` }}
                                  />
                                </div>
                                <p className="mt-1 text-label text-ink-muted">Mín. {formatQuantity(row.minLevel)} · objetivo {formatQuantity(row.targetLevel)} {row.unit}</p>
                              </Td>
                              <Td align="right">
                                <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                                  {row.isLow && canProcure && branchId
                                    ? <Link to={purchaseLink(row, branchId)} className="rounded-lg bg-brand-700 px-3 py-2 text-xs font-bold text-white hover:bg-brand-800">Preparar compra</Link>
                                    : canManage && branchId
                                      ? <Button size="sm" variant="outline" onClick={() => openMovement(row)}>Movimiento</Button>
                                      : <Button size="sm" variant="outline" onClick={() => showHistory(row)}>Historial</Button>}
                                  {(canManage || row.isLow && canProcure) && <Button size="sm" variant="ghost" aria-label={`Más acciones para ${row.name}`} onClick={(event) => { setActionRow(row); setActionAnchor(event.currentTarget); }}><MoreHorizontal className="size-4" /></Button>}
                                </div>
                              </Td>
                            </Tr>
                          ))}
                          {visibleStock.length === 0 && (
                            <Tr>
                              {/* La fila vacía ocupa también la columna de acciones. */}
                              <Td colSpan={7} align="center" className="py-10 text-ink-muted">
                                No hay artículos que coincidan con los filtros. <button type="button" className="font-bold text-brand-700 underline" onClick={clearStockFilters}>Limpiar filtros</button>
                              </Td>
                            </Tr>
                          )}
                        </Tbody>
                      </Table>
                    </div>
                    <div className="grid min-w-0 items-start gap-3 @min-[530px]:grid-cols-2 @min-[960px]:hidden" aria-label="Existencias por artículo">
                      {pagedStock.map((row) => (
                        <Card
                          key={row.inventoryItemId}
                          shadow="none"
                          className={cn('grid min-w-0 gap-2.5 p-3', (row.stockStatus === 'OUT' || row.stockStatus === 'CRITICAL') && 'border-red-200', row.stockStatus === 'LOW' && 'border-amber-200')}
                        >
                          <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                            <div className="flex min-w-0 flex-1 items-start gap-2">
                              <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-field bg-brand-50 text-brand-700">{row.imageUrl ? <img src={row.imageUrl} alt="" loading="lazy" className="size-full object-cover" /> : <Package aria-hidden="true" className="size-4" />}</span>
                              <div className="min-w-0">
                                <h3 className="text-sm font-extrabold wrap-anywhere">{row.name}</h3>
                                <p className="text-xs wrap-anywhere text-ink-muted">{row.code}</p>
                              </div>
                            </div>
                            <Badge variant={STOCK_STATUS[row.stockStatus].badge}>{STOCK_STATUS[row.stockStatus].label}</Badge>
                          </div>
                          <dl className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 rounded-field bg-surface-muted px-2.5 py-1.5">
                            <dt className="text-xs font-semibold text-ink-muted">Disponible</dt>
                            <dd className={cn('min-w-0 text-base font-extrabold wrap-anywhere tabular-nums', row.isLow ? 'text-red-700' : 'text-brand-800')}>{formatQuantity(row.available)} {row.unit}</dd>
                          </dl>
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            {row.isLow && canProcure && branchId
                              ? <Button size="sm" component={Link} to={purchaseLink(row, branchId)}>Preparar compra</Button>
                              : canManage && branchId
                                ? <Button size="sm" variant="outline" onClick={() => openMovement(row)}>Movimiento</Button>
                                : <Button size="sm" variant="outline" onClick={() => showHistory(row)}>Historial</Button>}
                            {(canManage || row.isLow && canProcure) && (
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label={`Más acciones para ${row.name}`}
                                onClick={(event) => { setActionRow(row); setActionAnchor(event.currentTarget); }}
                                sx={{ minWidth: 40, px: 0 }}
                              >
                                <MoreHorizontal aria-hidden="true" className="size-4" />
                              </Button>
                            )}
                          </div>
                          <details className="group min-w-0 border-t border-line pt-2">
                            <summary className="flex min-h-8 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-brand-800">
                              Detalle de existencias
                              <ChevronDown aria-hidden="true" className="size-4 shrink-0 group-open:rotate-180" />
                            </summary>
                            <div className="grid min-w-0 gap-2 pb-1 pt-2 text-xs text-ink-muted">
                              <p>{row.itemType === 'FINISHED_PRODUCT' ? 'Producto terminado' : 'Insumo de elaboración'}{row.usedInCake && ' · Usado en tortas'}</p>
                              <dl className="grid min-w-0 grid-cols-2 gap-2 rounded-field bg-surface-muted p-2">
                                <div className="min-w-0"><dt>Registrado</dt><dd className="font-bold wrap-anywhere tabular-nums text-ink">{formatQuantity(row.onHand)} {row.unit}</dd></div>
                                <div className="min-w-0"><dt>Reservado</dt><dd className="font-bold wrap-anywhere tabular-nums text-ink">{formatQuantity(row.reserved)} {row.unit}</dd></div>
                              </dl>
                              <p>Cobertura estimada · {row.daysRemaining === null ? 'Sin consumo reciente' : `≈ ${formatQuantity(row.daysRemaining)} días`}</p>
                              <p>Mínimo {formatQuantity(row.minLevel)} · objetivo {formatQuantity(row.targetLevel)} {row.unit}</p>
                              {row.impactedOptions.length > 0 && <p className="wrap-anywhere"><strong className="text-ink">Impacta</strong> · {row.impactedOptions.join(', ')}</p>}
                              {row.isLow && row.suggestedSubstitutes.length > 0 && <p className="wrap-anywhere text-brand-800"><strong>Alternativas</strong> · {row.suggestedSubstitutes.join(', ')}</p>}
                              {row.isLow && <p className="font-semibold text-amber-900">Compra sugerida · {formatQuantity(row.suggestedPurchase)} {row.unit}</p>}
                              <p>Valor estimado <strong className="whitespace-nowrap tabular-nums">{formatCurrency(row.stockValue)}</strong></p>
                              <p>{row.averageUnitCost > 0 ? 'Costo promedio' : row.unitCost > 0 ? 'Costo de referencia' : 'Sin costo'} {row.averageUnitCost > 0 || row.unitCost > 0 ? `S/ ${(row.averageUnitCost || row.unitCost).toFixed(4)} / ${row.unit}` : ''}</p>
                            </div>
                          </details>
                        </Card>
                      ))}
                      {visibleStock.length === 0 && (
                        <p className="rounded-card border border-line bg-surface-muted p-3 text-sm text-ink-muted">
                          No hay artículos que coincidan con los filtros. <button type="button" className="font-bold text-brand-700 underline" onClick={clearStockFilters}>Limpiar filtros</button>
                        </p>
                      )}
                    </div>
                    {inventoryTotalPages > 1 && (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                        <p className="text-xs text-ink-muted">Mostrando {inventoryStart}–{inventoryEnd} de {visibleStock.length} artículos</p>
                        <Pagination page={inventoryPage} totalPages={inventoryTotalPages} onChange={setInventoryPage} />
                      </div>
                    )}
                  </>
                )}
              </FormSection>

              {summary.low.length > 0 && (
                <Card role="status" aria-label="Alertas de existencias" className={cn('p-4', visibleLowStock.length > 0 ? 'border-amber-200 bg-amber-50/70' : 'border-brand-100 bg-brand-50/70')}>
                  <div className="flex items-start gap-3">
                    <span className={cn('grid size-10 shrink-0 place-items-center rounded-card', visibleLowStock.length > 0 ? 'bg-amber-100 text-amber-800' : 'bg-brand-100 text-brand-700')}>{visibleLowStock.length > 0 ? <TriangleAlert className="size-5" aria-hidden="true" /> : <Info className="size-5" aria-hidden="true" />}</span>
                    <div className="min-w-0 flex-1">
                      {visibleLowStock.length > 0 ? <>
                        <p className="font-bold text-amber-950">{visibleLowStock.length} artículo{visibleLowStock.length === 1 ? ' requiere' : 's requieren'} atención en estos resultados</p>
                        <p className="mt-1 text-sm leading-relaxed text-amber-900">Revisa la cantidad sugerida antes de preparar la compra. Las existencias se actualizan cuando recibes el lote.</p>
                        {branchId === null && <p className="mt-2 text-sm text-amber-900">Este es un consolidado de todas las sucursales. Selecciona una sucursal para revisar sus existencias y preparar una compra.</p>}
                      </> : <>
                        <p className="font-bold text-brand-900">Hay alertas fuera de estos resultados</p>
                        <p className="mt-1 text-sm leading-relaxed text-brand-900">{summary.low.length} artículo{summary.low.length === 1 ? ' requiere' : 's requieren'} atención en {branchId === null ? 'el inventario consolidado de todas las sucursales' : 'el inventario de esta sucursal'}. {summary.low.length === 1 ? 'No coincide' : 'No coinciden'} con la búsqueda o los filtros actuales.</p>
                      </>}
                      {canProcure && branchId && visibleLowStock.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {visibleLowStock.slice(0, 4).map((row) => <Link key={row.inventoryItemId} to={purchaseLink(row, branchId)} className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-bold text-amber-950 hover:border-amber-600">Preparar compra de {row.name} · {formatQuantity(row.suggestedPurchase)} {row.unit}</Link>)}
                        </div>
                      )}
                      {hiddenLowStockCount > 0 && <div className="mt-3 flex flex-wrap items-center gap-2">
                        {visibleLowStock.length > 0 && <p className="text-sm text-amber-900">Además, {hiddenLowStockCount} artículo{hiddenLowStockCount === 1 ? ' por atender queda' : 's por atender quedan'} fuera de estos filtros.</p>}
                        <Button size="sm" variant="outline" onClick={showAllAttentionItems}>Ver todos los artículos por atender</Button>
                      </div>}
                    </div>
                  </div>
                </Card>
              )}

              <FormSection id="inventory-summary" tabIndex={-1} title="Resumen del inventario" icon={Wallet} density="compact" headingLevel={2}>
                <p className="mb-3 text-xs text-ink-muted">Resumen de {branchId === null ? 'todas las sucursales' : 'la sucursal seleccionada'}. Los totales incluyen todos los artículos, sin aplicar la búsqueda ni los filtros.</p>
                <dl className="grid min-w-0 grid-cols-2 gap-2 @min-[620px]:grid-cols-4">
                  {[
                    { label: 'Artículos activos', value: stock.length },
                    { label: 'Por atender', value: summary.low.length, detail: `${summary.out.length} ${summary.out.length === 1 ? 'agotado' : 'agotados'}` },
                    { label: 'Valor estimado', value: formatCurrency(summary.value) },
                    { label: 'Sin costo', value: summary.withoutCost.length },
                  ].map(({ label, value, detail }) => (
                    <div key={label} className="min-w-0 rounded-card border border-line bg-surface-muted p-2.5">
                      <dt className="text-xs font-semibold text-ink-muted">{label}</dt>
                      <dd className="mt-1 text-base font-extrabold wrap-anywhere tabular-nums text-ink">{value}</dd>
                      {detail && <dd className="text-xs text-ink-muted">{detail}</dd>}
                    </div>
                  ))}
                </dl>
              </FormSection>
              <details className="rounded-card border border-line bg-surface px-3.5 py-3">
                <summary className="cursor-pointer text-sm font-bold">Cómo se calculan las alertas, la cobertura y la compra sugerida</summary>
                <div className="mt-3 grid gap-2 border-t border-line pt-3 text-sm leading-6 text-ink-muted">
                  <p>El disponible es el saldo registrado menos lo reservado para pedidos. El consolidado reúne todas las sucursales. Para ajustar existencias, elige la sucursal correspondiente.</p>
                  <p>El inventario marca un artículo como agotado cuando el disponible llega a cero. El mínimo y los días de cobertura determinan las alertas de stock bajo o crítico.</p>
                  <p>La cobertura estima cuántos días durará el disponible con el consumo reciente. La compra sugerida calcula lo que falta para alcanzar el objetivo. El stock cambia al recibir la compra.</p>
                  <p>El valor estimado se calcula con el saldo registrado y su costo conocido. No representa dinero pagado ni ganancia.</p>
                </div>
              </details>
            </div>
          ) : governanceSection ? (
            <div className="grid min-w-0 gap-3">
              {governanceError && <LoadError title="No pudimos cargar el listado" message={governanceError} onRetry={() => void loadGovernance()} />}
              {governanceEditor === null ? (
                governanceSection === 'transfers' ? (
                  <AdminRecordList
                    title="Transferencias recientes"
                    icon={ArrowLeftRight}
                    singular="transferencia"
                    plural="transferencias"
                    createLabel="Nueva transferencia"
                    onCreate={canManage ? () => openGovernanceRecord('new') : undefined}
                    headingRef={governanceListHeading}
                    search={transferSearch}
                    onSearch={setTransferSearch}
                    searchPlaceholder="Número, sucursal o insumo"
                    busy={governanceLocked || governanceLoading || (!governanceListReady && !governanceError)}
                    items={governanceListReady ? transfers.map((transfer) => ({
                      id: transfer.id,
                      name: transfer.transferNumber,
                      description: `${transfer.sourceBranch?.name ?? 'Origen'} → ${transfer.destinationBranch?.name ?? 'Destino'}`,
                      searchText: `${transfer.sourceBranch?.name ?? ''} ${transfer.destinationBranch?.name ?? ''} ${transferStatus[transfer.status]} ${transfer.items.map((line) => line.item?.name ?? '').join(' ')}`,
                      icon: ArrowLeftRight,
                      summary: transferBadge(transfer),
                      onOpen: () => openGovernanceRecord(transfer.id),
                    })) : []}
                  />
                ) : (
                  <AdminRecordList
                    title="Conteos físicos"
                    icon={ClipboardList}
                    singular="conteo"
                    plural="conteos"
                    createLabel="Nuevo conteo"
                    onCreate={canManage ? () => openGovernanceRecord('new') : undefined}
                    headingRef={governanceListHeading}
                    search={countSearch}
                    onSearch={setCountSearch}
                    searchPlaceholder="Nombre o sucursal"
                    busy={governanceLocked || governanceLoading || (!governanceListReady && !governanceError)}
                    items={governanceListReady ? counts.map((count) => ({
                      id: count.id,
                      name: count.name,
                      description: count.branch?.name ?? 'Sucursal',
                      searchText: `${count.branch?.name ?? ''} ${countStatus[count.status]}`,
                      icon: ClipboardList,
                      summary: countBadge(count),
                      onOpen: () => openGovernanceRecord(count.id),
                    })) : []}
                  />
                )
              ) : (
                <div
                  ref={governanceRecord}
                  tabIndex={-1}
                  role="region"
                  aria-label={governanceSection === 'transfers' ? 'Ficha de transferencia' : 'Ficha de conteo físico'}
                  className="grid min-w-0 grid-cols-1 gap-3 focus:outline-none"
                >
                  <AdminRecordBack disabled={governanceLocked} onClick={returnToGovernanceList}>
                    {governanceSection === 'transfers' ? 'Volver a transferencias' : 'Volver a conteos'}
                  </AdminRecordBack>
                  {governanceEditor === 'new' && canManage ? (
                    governanceSection === 'transfers' ? (
                      <FormSection title="Nueva transferencia" icon={ArrowLeftRight} density="compact" headingLevel={2} description="La salida se registra al despachar y la entrada al recibir.">
                        <fieldset disabled={governanceLocked} className="grid min-w-0 gap-3">
                          <Select label="Sucursal de origen" value={transferForm.sourceBranchId} onChange={(event) => setTransferForm((current) => ({ ...current, sourceBranchId: event.target.value }))}>
                            <SelectOption value="" disabled>Selecciona origen</SelectOption>
                            {branches.map((branch) => <SelectOption key={branch.id} value={branch.id}>{branch.name}</SelectOption>)}
                          </Select>
                          <Select label="Sucursal de destino" value={transferForm.destinationBranchId} onChange={(event) => setTransferForm((current) => ({ ...current, destinationBranchId: event.target.value }))}>
                            <SelectOption value="" disabled>Selecciona destino</SelectOption>
                            {branches.map((branch) => <SelectOption key={branch.id} value={branch.id}>{branch.name}</SelectOption>)}
                          </Select>
                          <Select label="Insumo" value={transferForm.inventoryItemId} onChange={(event) => setTransferForm((current) => ({ ...current, inventoryItemId: event.target.value }))}>
                            <SelectOption value="" disabled>Selecciona insumo</SelectOption>
                            {stock.map((row) => <SelectOption key={row.inventoryItemId} value={row.inventoryItemId}>{row.name} · {row.unit}</SelectOption>)}
                          </Select>
                          <Input label="Cantidad" type="number" min="0.01" step="0.01" value={transferForm.quantity} onChange={(event) => setTransferForm((current) => ({ ...current, quantity: event.target.value }))} />
                          <Input label="Nota" value={transferForm.notes} onChange={(event) => setTransferForm((current) => ({ ...current, notes: event.target.value }))} placeholder="Motivo o referencia" />
                          <Button className="w-fit" isLoading={governanceSaving} onClick={() => void submitTransfer()}>Solicitar transferencia</Button>
                        </fieldset>
                      </FormSection>
                    ) : (
                      <FormSection title="Nuevo conteo físico" icon={ClipboardList} density="compact" headingLevel={2} description="Si el saldo cambia durante el conteo, inicia uno nuevo.">
                        <fieldset disabled={governanceLocked} className="grid min-w-0 gap-3">
                          <Input label="Nombre del conteo" value={countName} onChange={(event) => setCountName(event.target.value)} />
                          {branchId === null && (
                            <Select label="Sucursal" value={countBranchId} onChange={(event) => setCountBranchId(event.target.value)}>
                              <SelectOption value="" disabled>Selecciona sucursal</SelectOption>
                              {branches.map((branch) => <SelectOption key={branch.id} value={branch.id}>{branch.name}</SelectOption>)}
                            </Select>
                          )}
                          <Button className="w-fit" isLoading={governanceSaving} onClick={() => void startCount()}>Iniciar conteo</Button>
                        </fieldset>
                      </FormSection>
                    )
                  ) : governanceSection === 'transfers' && activeTransfer ? (
                    <FormSection
                      title={activeTransfer.transferNumber}
                      description={`${activeTransfer.sourceBranch?.name ?? 'Origen'} → ${activeTransfer.destinationBranch?.name ?? 'Destino'}`}
                      icon={ArrowLeftRight}
                      density="compact"
                      headingLevel={2}
                    >
                      {transferBadge(activeTransfer)}
                      {activeTransfer.notes && <p className="mt-2 wrap-anywhere text-sm text-ink-muted">{activeTransfer.notes}</p>}
                      <ul className="mt-3 divide-y divide-line rounded-field border border-line">
                        {activeTransfer.items.map((line) => (
                          <li key={line.id} className="flex flex-wrap items-baseline justify-between gap-2 p-3 text-sm">
                            <span className="min-w-0 wrap-anywhere font-bold text-ink">{line.item?.name ?? `Insumo #${line.inventoryItemId}`}</span>
                            <span className="text-ink-muted">{formatQuantity(line.quantityRequested)} {line.item?.unit}</span>
                          </li>
                        ))}
                      </ul>
                      {canManage && <div className="mt-3 flex flex-wrap gap-2">
                        {activeTransfer.status === 'REQUESTED' && <Button size="sm" variant="outline" disabled={governanceLocked} onClick={() => void updateTransferStatus(activeTransfer.id, 'approve')}>Aprobar</Button>}
                        {['REQUESTED', 'APPROVED'].includes(activeTransfer.status) && <Button size="sm" variant="outline" disabled={governanceLocked} onClick={() => void updateTransferStatus(activeTransfer.id, 'ship')}>Despachar</Button>}
                        {activeTransfer.status === 'IN_TRANSIT' && <Button size="sm" disabled={governanceLocked} onClick={() => void updateTransferStatus(activeTransfer.id, 'receive')}>Recibir</Button>}
                      </div>}
                    </FormSection>
                  ) : governanceSection === 'counts' && activeCount ? (
                    <FormSection
                      title={activeCount.name}
                      description={`${activeCount.branch?.name ?? 'Sucursal'} · ${new Date(activeCount.startedAt).toLocaleString('es-PE')}`}
                      icon={ClipboardList}
                      density="compact"
                      headingLevel={2}
                    >
                      {countBadge(activeCount)}
                      <ul className="mt-3 divide-y divide-line rounded-field border border-line">
                        {activeCount.items.map((item) => {
                          const name = item.item?.name ?? `Insumo #${item.inventoryItemId}`;
                          return <li key={item.id} className="grid min-w-0 grid-cols-1 items-center gap-2 p-3 @min-[420px]:grid-cols-[minmax(0,1fr)_8rem]">
                            <div className="min-w-0">
                              <p className="wrap-anywhere text-sm font-bold text-ink">{name}</p>
                              <p className="text-xs text-ink-muted">Sistema: {formatQuantity(item.expectedOnHand)} {item.item?.unit}</p>
                            </div>
                            {activeCount.status === 'OPEN' && canManage ? (
                              <input
                                aria-label={`Conteo de ${name}`}
                                type="number"
                                min="0"
                                step="0.01"
                                disabled={governanceSaving}
                                defaultValue={item.countedOnHand ?? ''}
                                className="min-h-11 w-full min-w-0 rounded-field border border-line px-3 py-2 text-right text-sm"
                                onBlur={(event) => saveCountQuantity(activeCount.id, item, event.currentTarget)}
                              />
                            ) : (
                              <p className="text-sm text-ink-muted">Contado: {item.countedOnHand === null ? 'Pendiente' : formatQuantity(item.countedOnHand)}</p>
                            )}
                          </li>;
                        })}
                      </ul>
                      {canManage && <div className="mt-3 flex flex-wrap gap-2">
                        {activeCount.status === 'OPEN' && <Button size="sm" disabled={governanceLocked} onClick={() => void updateCountStatus(activeCount.id, 'submit')}>Enviar a aprobación</Button>}
                        {activeCount.status === 'SUBMITTED' && <Button size="sm" disabled={governanceLocked} onClick={() => void updateCountStatus(activeCount.id, 'approve')}>Aprobar y ajustar</Button>}
                      </div>}
                    </FormSection>
                  ) : (
                    <p role="status" className="rounded-card border border-line bg-surface p-4 text-sm text-ink-muted">
                      {governanceLoading ? 'Cargando ficha…' : 'La ficha no está disponible en esta sucursal.'}
                    </p>
                  )}
                </div>
              )}
            </div>
          ) : currentTab === 'history' ? (
            <FormSection title="Libro de movimientos" icon={History} density="compact" headingLevel={2} className="min-w-0">
              <div className="mb-4 grid min-w-0 gap-3">
                <p className="text-sm text-ink-muted">{branchId === null ? 'Movimientos consolidados de todas las sucursales.' : 'Movimientos de la sucursal seleccionada.'}</p>
                <div className="grid min-w-0 items-end gap-3 @min-[480px]:grid-cols-2 @min-[830px]:grid-cols-4">
                  <Select label="Insumo" value={historyItemId ?? ''} wrapValue onChange={(event) => setHistoryItemId(event.target.value ? Number(event.target.value) : null)}>
                    <SelectOption value="">Todos</SelectOption>{stock.map((row) => <SelectOption key={row.inventoryItemId} value={row.inventoryItemId}>{row.name}</SelectOption>)}
                  </Select>
                  <Select label="Tipo" value={historyType} onChange={(event) => setHistoryType(event.target.value)}>
                    <SelectOption value="">Todos</SelectOption>
                    {Object.entries(movementLabels).map(([value, label]) => <SelectOption key={value} value={value}>{label}</SelectOption>)}
                  </Select>
                  <Input label="Desde" type="date" value={historyFrom} onChange={(event) => setHistoryFrom(event.target.value)} />
                  <Input label="Hasta" type="date" value={historyTo} onChange={(event) => setHistoryTo(event.target.value)} />
                </div>
                <Button size="sm" className="justify-self-start" variant="outline" disabled={!movements.length} onClick={exportMovements}>Exportar CSV</Button>
              </div>
              {movementError ? (
                <LoadError title="No pudimos cargar los movimientos" message={movementError} onRetry={() => void loadMovements()} />
              ) : movementLoading ? (
                <p className="p-4 text-sm text-ink-muted">Cargando movimientos…</p>
              ) : movements.length === 0 ? (
                <p className="rounded-card border border-line bg-surface-muted p-3 text-sm text-ink-muted">Todavía no hay movimientos con estos filtros.</p>
              ) : (
                <div className="overflow-x-auto rounded-card border border-line">
                  <Table framed={false} className="min-w-[740px]" caption="Movimientos del inventario">
                    <Thead><Tr><Th>Fecha y operación</Th><Th>Insumo</Th><Th align="right">Movimiento</Th><Th align="right">Saldo posterior</Th><Th>Motivo o referencia</Th></Tr></Thead>
                    <Tbody>
                      {movements.map((row) => (
                        <Tr key={row.id}>
                          <Td>
                            <p className="font-bold">{movementLabels[row.type]}</p>
                            <p className="text-xs text-ink-muted">{new Date(row.createdAt).toLocaleString('es-PE')}</p>
                            <p className="text-xs text-ink-muted">{row.actorName ? `Responsable: ${row.actorName}` : row.type === 'RESERVE' || row.type === 'RELEASE' ? 'Automático por pedido' : 'Responsable no registrado'}</p>
                          </Td>
                          <Td className="font-medium">{row.itemName}</Td>
                          <Td align="right" className="font-bold tabular-nums">
                            {row.type === 'RESERVE' ? 'Reserva +' : row.type === 'RELEASE' ? 'Liberación −' : row.type === 'PURCHASE' || row.type === 'ADJUSTMENT' && row.quantity > 0 ? '+' : '−'}{formatQuantity(Math.abs(row.quantity))} {row.unit}
                          </Td>
                          <Td align="right" className="tabular-nums">
                            <strong>{formatQuantity(row.onHandAfter)} {row.unit}</strong>
                            <p className="text-xs text-ink-muted">{formatQuantity(row.reservedAfter)} reservados</p>
                          </Td>
                          <Td className="text-ink-muted">{row.reason || (row.purchaseOrderId ? `Compra #${row.purchaseOrderId}` : row.orderId ? `Pedido #${row.orderId}` : 'Movimiento del sistema')}{row.lotId && <p className="text-xs">Lote #{row.lotId}</p>}</Td>
                        </Tr>
                      ))}
                    </Tbody>
                  </Table>
                </div>
              )}
              <WasteHelp context="inventory" className="mt-4" />
            </FormSection>
          ) : null}

          {canManage && !branchesError && (
            <div hidden={currentTab !== 'management'}>
              <FormSection title="Gestión de insumos" icon={Settings2} density="compact" headingLevel={2}>
                {!branchId && <p className="mb-3 text-sm text-ink-muted">Selecciona una sucursal para registrar, habilitar o producir existencias.</p>}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" leftIcon={<Plus aria-hidden="true" className="size-4" />} disabled={!branchId} onClick={() => setCreateOpen(true)}>Nuevo insumo</Button>
                  <Button size="sm" variant="outline" disabled={!branchId} onClick={openMaster}>Maestro de insumos</Button>
                  <StockProduction key={branchId ?? 'all'} branchId={branchId} stock={stock} onSaved={refresh} initialOutputId={Number(searchParams.get('producir')) || 0} />
                </div>
              </FormSection>
            </div>
          )}
        </div>
      </ResponsiveSectionNav>

      <Menu anchorEl={actionAnchor} open={Boolean(actionAnchor)} onClose={closeActions}>
        {canManage && branchId && <MenuItem onClick={() => { if (actionRow) openMovement(actionRow); closeActions(); }}>Registrar movimiento</MenuItem>}
        {canManage && branchId && <MenuItem onClick={() => { if (actionRow) openEdit(actionRow); closeActions(); }}>Editar insumo</MenuItem>}
        <MenuItem onClick={() => { if (actionRow) showHistory(actionRow); closeActions(); }}>Ver historial</MenuItem>
        {canManage && branchId && <MenuItem sx={{ color: 'error.main' }} onClick={() => { const row = actionRow; closeActions(); if (row) void archiveItem(row); }}>Archivar insumo</MenuItem>}
      </Menu>

      <Modal
        isOpen={selected !== null}
        onClose={() => { if (!isSaving) closeModal(); }}
        title={`Movimiento de ${selected?.name ?? ''}`}
        description="Actualiza las existencias de este artículo. Revisa el resultado antes de guardar."
        icon={RefreshCw}
        eyebrow="Control de existencias"
        maxWidth="lg"
        fullScreenAt="md"
        disableBackdropClose
        actions={
          <>
            <Button variant="outline" disabled={isSaving} onClick={closeModal}>Cancelar</Button>
            <Button isLoading={isSaving} disabled={!canSubmitMovement || isSaving} onClick={() => void handleSave()}>{movementAction}</Button>
          </>
        }
      >
        <Box className="grid min-w-0 gap-6" sx={{
          '&& .MuiOutlinedInput-root:not(.MuiInputBase-multiline)': { minHeight: 52 },
          '&& input.MuiInputBase-input': { py: '14px', fontSize: 16 },
          '& .MuiInputBase-inputMultiline': { fontSize: 16 },
          '& .MuiFormHelperText-root': { fontSize: 13, lineHeight: 1.6, mt: 1 },
          '& .MuiFormControlLabel-root': { minWidth: 0, borderRadius: 'var(--radius-card)', p: 1.5 },
          '& .MuiFormControlLabel-root .MuiTypography-body2': { fontSize: '14px !important' },
          '& .MuiFormControlLabel-root .MuiTypography-caption': { fontSize: '13px !important', lineHeight: 1.6 },
        }}>
          <section aria-label="Existencias actuales" className="min-w-0 rounded-card border border-line bg-surface-muted/60 p-4 sm:p-5">
            <div className="mb-4 flex min-w-0 items-start gap-2 text-sm text-ink-muted">
              <Store className="mt-0.5 size-4 shrink-0 text-brand-700" aria-hidden="true" />
              <p className="min-w-0 break-words">Sucursal: <strong className="text-ink">{createBranchName}</strong></p>
            </div>
            <dl className="grid min-w-0 grid-cols-3 gap-2 sm:gap-4">
              {[
                { label: 'Registrado', value: selected?.onHand ?? 0 },
                { label: 'Reservado', value: selected?.reserved ?? 0 },
                { label: 'Disponible', value: selected?.available ?? 0 },
              ].map(({ label, value }) => (
                <div key={label} className="min-w-0 rounded-field bg-white p-2.5 sm:px-4 sm:py-3">
                  <dt className="text-[12px] font-semibold text-ink-muted sm:text-[14px]">{label}</dt>
                  <dd className="mt-1 break-words text-heading-xs font-extrabold tabular-nums text-ink sm:text-2xl">{formatQuantity(value)} <span className="text-[12px] font-medium text-ink-muted sm:text-[14px]">{selected?.unit}</span></dd>
                </div>
              ))}
            </dl>
          </section>

          <RadioGroup
            name="inventory-movement-type"
            label="¿Qué necesitas registrar?"
            value={type}
            row
            disabled={isSaving}
            onChange={(value) => {
              setType(value as MovementType);
              // Contar el total y registrar una entrada o salida son cantidades distintas.
              setAmount('');
            }}
            options={MOVEMENTS.map((movement) => ({ value: movement.value, label: movement.label, description: movement.hint }))}
          />

          <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
            <section aria-labelledby="movement-data-title" className="grid min-w-0 gap-5">
              <div>
                <h3 id="movement-data-title" className="text-heading-xs font-extrabold text-ink">Datos del movimiento</h3>
                <p className="mt-1 text-sm leading-6 text-ink-muted">Indica la cantidad y deja una explicación para el historial.</p>
              </div>
              <Input
                id="inventory-movement-amount"
                label={type === 'ADJUSTMENT' ? 'Total contado en cocina' : type === 'WASTE' ? 'Cantidad perdida' : 'Cantidad que ingresa'}
                shrinkLabel
                type="number"
                min={type === 'ADJUSTMENT' ? '0' : '0.01'}
                step="0.01"
                value={amount}
                disabled={isSaving}
                required
                onChange={(event) => setAmount(event.target.value)}
                placeholder="Escribe la cantidad"
                endAdornment={selected?.unit}
                error={movementAssessment.state === 'invalid' ? movementAssessment.message : undefined}
                hint={type === 'ADJUSTMENT' ? 'Escribe cuántas existencias encontraste en total. Calcularemos cuánto falta o sobra.' : type === 'WASTE' ? 'La merma es la cantidad que se perdió, no un porcentaje. Al guardar se descontará de las existencias disponibles.' : 'Escribe solo la cantidad nueva que estás ingresando. Se sumará al stock.'}
              />
              {type === 'WASTE' && <WasteHelp context="inventory" />}
              <div className="min-w-0">
                <Textarea
                  id="inventory-movement-reason"
                  label="Motivo del movimiento"
                  shrinkLabel
                  rows={3}
                  value={reason}
                  disabled={isSaving}
                  required
                  minLength={3}
                  maxLength={255}
                  onChange={(event) => setReason(event.target.value)}
                  error={reason.length > 0 && reason.trim().length < 3 ? 'Escribe un motivo de al menos 3 caracteres.' : undefined}
                  hint="Explica qué ocurrió. Se guardará con tu usuario para poder revisar el cambio después."
                  placeholder={type === 'ADJUSTMENT' ? 'Ej.: diferencia encontrada en el conteo de cierre.' : type === 'WASTE' ? 'Ej.: unidades dañadas durante el almacenamiento.' : 'Ej.: ingreso excepcional autorizado por el encargado.'}
                />
                <p className="mt-1 text-right text-xs tabular-nums text-ink-muted">{reason.length}/255 caracteres</p>
              </div>
            </section>

            <section aria-labelledby="movement-preview-title" className="min-w-0 rounded-card border border-line bg-surface-muted/60 p-4 sm:p-5">
              <div className="flex items-start gap-2.5">
                <Info className="mt-1 size-5 shrink-0 text-brand-700" aria-hidden="true" />
                <div>
                  <h3 id="movement-preview-title" className="text-heading-xs font-extrabold text-ink">Así quedará el inventario</h3>
                  <p className="mt-1 text-sm leading-6 text-ink-muted">Revisa el efecto antes de guardar.</p>
                </div>
              </div>
              <div role="status" aria-live="polite" className="mt-4 min-w-0">
                {movementAssessment.state === 'valid' && selected ? <>
                  <p className={cn('rounded-field border px-3 py-2.5 text-sm font-bold', movementAssessment.effect < 0 ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-brand-200 bg-brand-50 text-brand-900')}>
                    Se {movementAssessment.effect < 0 ? 'restarán' : 'sumarán'} {formatQuantity(Math.abs(movementAssessment.effect))} {selected.unit}
                  </p>
                  <dl className="mt-4 grid gap-3 text-sm">
                    <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2 border-b border-line pb-3"><dt className="text-ink-muted">Registrado</dt><dd className="break-words font-bold tabular-nums text-ink">{formatQuantity(selected.onHand)} → {formatQuantity(movementAssessment.nextOnHand)} {selected.unit}</dd></div>
                    <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2 border-b border-line pb-3"><dt className="text-ink-muted">Reservado</dt><dd className="break-words font-bold tabular-nums text-ink">{formatQuantity(selected.reserved)} {selected.unit} <span className="font-normal text-ink-muted">· se mantiene</span></dd></div>
                    <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2"><dt className="font-bold text-ink">Disponible</dt><dd className="break-words text-heading-xs font-extrabold tabular-nums text-brand-800">{formatQuantity(selected.available)} → {formatQuantity(movementAssessment.nextAvailable)} {selected.unit}</dd></div>
                  </dl>
                  {movementAssessment.nextAvailable <= selected.minLevel && <p className="mt-4 rounded-field bg-amber-50 p-3 text-sm leading-6 text-amber-900">El disponible quedará en el mínimo o por debajo. Aparecerá una alerta para revisar la reposición.</p>}
                  {selected.impactedOptions.length > 0 && <p className="mt-3 text-sm leading-6 text-ink-muted">Se recalculará la disponibilidad de: {selected.impactedOptions.join(', ')}.</p>}
                </> : (
                  <p className="rounded-field border border-dashed border-brand-200 bg-white p-4 text-sm leading-6 text-ink-muted">{movementAssessment.state === 'invalid' ? 'Corrige la cantidad para calcular el resultado.' : 'Escribe la cantidad para ver cuánto cambiará el stock y cuántas existencias quedarán disponibles.'}</p>
                )}
              </div>
              <div className="mt-5 border-t border-line pt-4 text-sm leading-6 text-ink-muted">
                <p className="mb-1 font-bold text-ink">{type === 'ADJUSTMENT' ? 'Cómo funciona el conteo' : type === 'WASTE' ? 'Cuándo registrar una merma' : 'Cuándo usar una entrada manual'}</p>
                {type === 'ADJUSTMENT' && <p>Compara lo que contaste con el saldo registrado y guarda la diferencia. Si ambas cantidades coinciden, el stock ya está correcto.</p>}
                {type === 'WASTE' && <p>Descuenta existencias que ya no puedes utilizar o vender. Las cantidades reservadas para pedidos se conservan.</p>}
                {type === 'PURCHASE' && <p>Registra un ingreso excepcional con el costo de referencia del artículo. Para recibir una compra con proveedor y lote, usa <Link className="font-semibold text-brand-700 underline" to={ROUTES.adminProcurement}>Compras y proveedores</Link>.</p>}
              </div>
            </section>
          </div>
        </Box>
      </Modal>

      <Modal
        isOpen={editing !== null}
        onClose={() => setEditing(null)}
        title={`Editar ${editing?.name ?? 'insumo'}`}
        description="Actualiza los datos compartidos por todas las cocinas. El historial y el costo promedio registrado se conservan."
        icon={Pencil}
        eyebrow="Maestro de inventario"
        maxWidth="md"
        disableBackdropClose
        actions={<><Button variant="ghost" className="mr-auto text-red-700" disabled={isSaving} leftIcon={<Archive className="size-4" />} onClick={() => { if (editing) void archiveItem(editing); }}>Archivar</Button><Button variant="outline" disabled={isSaving} onClick={() => setEditing(null)}>Cancelar</Button><Button isLoading={isSaving} onClick={() => void saveEdit()}>Guardar cambios</Button></>}
      >
        <div className="grid min-w-0 grid-cols-1 gap-6">
          <EffectNote>El nombre, imagen, unidad, costo de referencia y mÃ­nimo se comparten entre cocinas. Guardar no cambia las existencias ni reescribe compras o movimientos anteriores. Si cambias el mÃ­nimo, se recalculan las alertas; la unidad solo puede cambiarse antes de usar este insumo.</EffectNote>
          <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <Input label="Nombre del insumo" value={editForm.name} onChange={(event) => setEditForm((current) => ({ ...current, name: event.target.value }))} />
            <div className="rounded-lg border border-line bg-surface-muted px-4 py-3 text-xs text-ink-muted">Código interno <strong className="mt-1 block font-mono text-sm text-ink">{editing?.code}</strong></div>
          </div>
          <Select label="Tipo de artículo" value={editForm.itemType} onChange={(event) => setEditForm((current) => ({ ...current, itemType: event.target.value as 'INGREDIENT' | 'FINISHED_PRODUCT' }))} hint="Un producto terminado representa unidades ya preparadas para vender; el insumo se usa en elaboración."><SelectOption value="INGREDIENT">Insumo de elaboración</SelectOption><SelectOption value="FINISHED_PRODUCT">Producto terminado</SelectOption></Select>
          <div className={cn('grid min-w-0 gap-4', editCustomUnit && 'sm:grid-cols-2')}>
            <InventoryUnitField
              value={editForm.unit}
              custom={editCustomUnit}
              onSelect={(value) => {
                setEditCustomUnit(value === 'other');
                setEditForm((current) => ({ ...current, unit: value === 'other' ? '' : value }));
              }}
            />
            {editCustomUnit && <Input label="Especifica la unidad" maxLength={10} value={editForm.unit} onChange={(event) => setEditForm((current) => ({ ...current, unit: event.target.value }))} hint="Ej. caja o paquete. Máximo 10 caracteres." required />}
          </div>
          <p className="-mt-3 text-xs text-ink-muted">Puedes cambiarla solo si el insumo no tiene movimientos, compras ni recetas. El sistema no convierte cantidades existentes.</p>
          <MediaPicker value={editForm.imageUrl} altText={editForm.name} category="ingredients" imagePurpose="ingredient" subjectName={editForm.name} label="Imagen del insumo · opcional" hint="Ayuda a identificarlo en Inventario. Para mostrar una foto al cliente al personalizar, elige una imagen en la opción correspondiente del Constructor." onChange={(image) => setEditForm((current) => ({ ...current, imageUrl: image.url }))} />
          <div className="border-t border-line pt-5">
            <h3 className="text-sm font-black text-ink">Control y costo</h3>
            <p className="mb-4 mt-1 text-xs text-ink-muted">El costo de referencia se usa en futuras entradas; los lotes ya recibidos conservan su costo.</p>
            <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
              <Input label={`Costo de referencia (S/ por ${editForm.unit || 'unidad'})`} type="number" min="0" step="0.0001" value={editForm.unitCost} onChange={(event) => setEditForm((current) => ({ ...current, unitCost: event.target.value }))} />
              <Input label={`Stock mínimo (${editForm.unit || 'unidad'})`} type="number" min="0" step="0.01" value={editForm.minLevel} onChange={(event) => setEditForm((current) => ({ ...current, minLevel: event.target.value }))} hint="Este umbral se comparte entre cocinas." />
            </div>
          </div>
        </div>
      </Modal>

      {canManage && <InventoryItemCreateModal
        isOpen={createOpen} branchId={branchId} branches={branches}
        draft={newItem} onDraftChange={setNewItem} onClose={() => setCreateOpen(false)}
        onCreated={item => {
          toast.success(`${item.itemType === 'FINISHED_PRODUCT' ? 'Producto terminado' : 'Insumo'} creado con código ${item.code}`);
          setCreateOpen(false); setNewItem(createInventoryItemDraft()); refresh();
          if (tab === 'history') void loadMovements();
        }}
      />}

      {/*
        El insumo es unico para todo el negocio y el stock es por cocina: sin esta
        lista, habilitar en Miraflores algo que dio de alta San Isidro era imposible
        (el codigo ya existe y "Nuevo insumo" respondia conflicto).
      */}
      <Modal
        isOpen={enableOpen}
        onClose={() => setEnableOpen(false)}
        title="Maestro de insumos"
        description="Habilita, restaura o elimina definitivamente insumos archivados sin historial."
        icon={PackagePlus}
        eyebrow="Gestión del inventario"
        maxWidth="md"
      >
        <div className="mb-4"><EffectNote>Habilitar añade el insumo a esta cocina con saldo cero; no duplica el código ni mueve stock de otra cocina. Restaurar vuelve a mostrar un insumo archivado donde ya estaba habilitado. Eliminar definitivamente solo funciona si nunca se usó: borra el insumo y su código de todas las cocinas; si hay historial, debes conservarlo archivado.</EffectNote></div>
        <div className="mb-4 flex gap-2 border-b border-line pb-3" role="tablist" aria-label="Estado de los insumos">
          <button type="button" role="tab" aria-selected={!showArchived} onClick={() => setShowArchived(false)} className={cn('rounded-lg px-3 py-2 text-sm font-bold', !showArchived ? 'bg-brand-700 text-white' : 'text-ink-muted hover:bg-brand-50')}>Activos</button>
          <button type="button" role="tab" aria-selected={showArchived} onClick={() => setShowArchived(true)} className={cn('rounded-lg px-3 py-2 text-sm font-bold', showArchived ? 'bg-brand-700 text-white' : 'text-ink-muted hover:bg-brand-50')}>Archivados</button>
        </div>
        {masterError ? (
          <LoadError
            title="No pudimos cargar el maestro de insumos"
            message={masterError}
            onRetry={() => void loadMasterItems()}
          />
        ) : masterItems === null ? (
          <p className="py-6 text-center text-sm text-ink-muted">Cargando insumos…</p>
        ) : visibleMasterItems.length === 0 ? (
          <p className="py-6 text-center text-sm text-ink-muted">
            {showArchived ? 'No hay insumos archivados en esta cocina.' : 'Todavía no hay insumos activos en el negocio.'}
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-2">
            {visibleMasterItems.map((item) => (
              <li
                key={item.inventoryItemId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line px-3 py-2"
              >
                <div className="flex min-w-0 max-w-full items-center gap-3">
                  <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-brand-50 text-brand-600">{item.imageUrl ? <img src={item.imageUrl} alt="" className="size-full object-cover" /> : <Package className="size-5" />}</span>
                  <div className="min-w-0 wrap-anywhere">
                    <p className="text-sm font-semibold text-ink">{item.name}</p>
                    <p className="text-xs text-ink-muted">{item.code} · {item.unit}</p>
                  </div>
                </div>

                {!item.isActive ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="outline" className="shrink-0" leftIcon={<RotateCcw className="size-4" />} disabled={enablingId !== null} isLoading={enablingId === item.inventoryItemId} onClick={() => void restoreItem(item)}>Restaurar</Button>
                    <Button size="sm" variant="ghost" className="shrink-0 text-red-700" leftIcon={<Trash2 className="size-4" />} disabled={enablingId !== null} onClick={() => void deleteArchivedItem(item)}>Eliminar</Button>
                  </div>
                ) : item.isEnabledInBranch ? (
                  <Badge variant="success" className="shrink-0">
                    <Check className="size-3" /> Ya en esta cocina
                  </Badge>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    className="shrink-0"
                    isLoading={enablingId === item.inventoryItemId}
                    onClick={() => void handleEnable(item)}
                  >
                    Habilitar
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </div>
  );
};

export default InventoryPage;
