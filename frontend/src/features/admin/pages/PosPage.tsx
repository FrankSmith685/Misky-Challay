import { ListToolbar, ListToolbarSelect } from '@components/ui/ListToolbar';
import { useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { useAppSelector } from '@app/hooks';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { ArrowRight, Banknote, CreditCard, Minus, Plus, Receipt, ShoppingBag, ShoppingCart, Smartphone, Store } from 'lucide-react';
import toast from '@components/mui/MuiToast';
import { Button } from '@components/ui/Button';
import { Card } from '@components/ui/Card';
import { Badge } from '@components/ui/Badge';
import { FormSection } from '@components/ui/FormSection';
import { Input } from '@components/ui/Input';
import { ResponsiveSectionNav } from '@components/ui/ResponsiveSectionNav';
import { Select, SelectOption } from '@components/ui/Select';
import { AdminHeaderRefreshButton } from '@features/admin/components/AdminHeaderControls';
import { AdminPageHeader } from '@features/admin/components/AdminPageHeader';
import { LoadError } from '@components/common/LoadError';
import { ModuleLoader } from '@components/common/PageLoader';
import { formatCurrency } from '@lib/format';
import { cn } from '@lib/cn';
import { getApiErrorMessage } from '@services/api/client';
import { ROUTES } from '@constants/routes';
import { adminApi } from '../services/admin.service';
import { BranchSelector } from '../components/BranchSelector';
import { useActiveBranch } from '../hooks/useActiveBranch';
import type { DiningPaymentMethod, PosProduct, PosSaleResult } from '../types';

interface CartLine { product: PosProduct; quantity: number }
interface PaymentRow { method: DiningPaymentMethod; amount: string; reference: string; operationCode: string; payerPhone: string }
type SaleAttempt = { key: string; cart: CartLine[]; payments: PaymentRow[]; cashReceived: string; customerName: string; notes: string; couponCode: string; documentType: 'BOLETA' | 'FACTURA'; billingDocType: 'DNI' | 'RUC' | 'CE'; billingDocNumber: string; billingName: string; billingAddress: string };

const PAYMENT_OPTIONS: Array<{ value: DiningPaymentMethod; label: string; icon: typeof Banknote }> = [
  { value: 'cash', label: 'Efectivo', icon: Banknote }, { value: 'card', label: 'Tarjeta / POS', icon: CreditCard },
  { value: 'yape', label: 'Yape', icon: Smartphone }, { value: 'plin', label: 'Plin', icon: Smartphone },
];
const emptyPayment = (method: DiningPaymentMethod = 'cash'): PaymentRow => ({ method, amount: '', reference: '', operationCode: '', payerPhone: '' });

type PosSection = 'catalog' | 'checkout';

const Amount = ({ value }: { value: number }) => (
  <span className="whitespace-nowrap tabular-nums">{formatCurrency(value)}</span>
);

const PosPage = () => {
  const userId = useAppSelector((state) => state.auth.user?.id);
  const confirm = useConfirm();
  const { branchId, branches, setBranchId, isLoadingBranches, branchesError, reloadBranches } = useActiveBranch();
  const [section, setSection] = useState<PosSection>('catalog');
  const [catalog, setCatalog] = useState<PosProduct[]>([]);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogRevision, setCatalogRevision] = useState(0);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [payments, setPayments] = useState<PaymentRow[]>([emptyPayment()]);
  const [cashReceived, setCashReceived] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [notes, setNotes] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [quoteTotal, setQuoteTotal] = useState<number | null>(null);
  const [quoteDiscount, setQuoteDiscount] = useState(0);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [documentType, setDocumentType] = useState<'BOLETA' | 'FACTURA'>('BOLETA');
  const [billingDocType, setBillingDocType] = useState<'DNI' | 'RUC' | 'CE'>('DNI');
  const [billingDocNumber, setBillingDocNumber] = useState('');
  const [billingName, setBillingName] = useState('');
  const [billingAddress, setBillingAddress] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSale, setLastSale] = useState<PosSaleResult | null>(null);
  const [pendingSale, setPendingSale] = useState(false);
  const attempt = useRef<SaleAttempt | null>(null);
  const workspace = useRef<HTMLDivElement>(null);
  const checkoutContent = useRef<HTMLDivElement>(null);
  const attemptStorage = `dulceflow:pos-attempt:${userId}:${branchId}`;
  const locked = saving || pendingSale;

  const total = useMemo(() => cart.reduce((sum, line) => sum + line.product.price * line.quantity, 0), [cart]);
  const itemCount = useMemo(() => cart.reduce((sum, line) => sum + line.quantity, 0), [cart]);
  const categories = useMemo(() => {
    const map = new Map<number, string>();
    catalog.forEach((product) => { if (product.categoryId !== null) map.set(product.categoryId, product.categoryName || `Categoría ${product.categoryId}`); });
    return [...map.entries()];
  }, [catalog]);
  const paidTotal = useMemo(() => payments.reduce((sum, part) => sum + (Number(part.amount) || 0), 0), [payments]);
  const chargeTotal = quoteTotal ?? total;
  const paymentDifference = chargeTotal - paidTotal;
  const cashPart = payments.find((part) => part.method === 'cash');
  const cashAmount = Number(cashPart?.amount) || (payments.length === 1 && cashPart ? chargeTotal : 0);
  const cashValue = Number(cashReceived) || cashAmount;
  const changePreview = cashPart && cashValue >= cashAmount ? cashValue - cashAmount : 0;

  const resetSaleDraft = () => {
    setCart([]); setPayments([emptyPayment()]); setCashReceived(''); setCustomerName(''); setNotes(''); setCouponCode(''); setQuoteTotal(null); setQuoteDiscount(0);
    setDocumentType('BOLETA'); setBillingDocType('DNI'); setBillingDocNumber(''); setBillingName(''); setBillingAddress('');
  };
  const changeBranch = async (next: number) => {
    if (saving || pendingSale) { toast.error('Primero recupera el resultado de la venta pendiente.'); return; }
    if (cart.length && !(await confirm({ title: 'Cambiar de sucursal', message: 'La venta actual tiene productos. Al cambiar de sucursal se descartará este borrador.', confirmLabel: 'Descartar y cambiar' })).confirmed) return;
    resetSaleDraft(); setLastSale(null); setError(null); setSection('catalog'); setBranchId(next);
  };

  useEffect(() => {
    if (!branchId || isLoadingBranches || branchesError) return;
    const controller = new AbortController();
    setCatalog([]);
    setLoading(true);
    setCatalogError(null);
    adminApi.posCatalog(branchId, controller.signal)
      .then((rows) => { if (!controller.signal.aborted) setCatalog(rows); })
      .catch((cause) => { if (!controller.signal.aborted) setCatalogError(getApiErrorMessage(cause)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [branchId, branchesError, catalogRevision, isLoadingBranches]);
  useEffect(() => {
    attempt.current = null; resetSaleDraft(); setPendingSale(false);
    try {
      const stored = sessionStorage.getItem(attemptStorage);
      if (stored) {
        const restored = JSON.parse(stored) as SaleAttempt;
        if (typeof restored.key === 'string' && Array.isArray(restored.cart) && Array.isArray(restored.payments)) {
          attempt.current = restored; setPendingSale(true); setSection('checkout'); setCart(restored.cart); setPayments(restored.payments); setCashReceived(restored.cashReceived); setCustomerName(restored.customerName); setNotes(restored.notes); setCouponCode(restored.couponCode); setDocumentType(restored.documentType); setBillingDocType(restored.billingDocType); setBillingDocNumber(restored.billingDocNumber); setBillingName(restored.billingName); setBillingAddress(restored.billingAddress);
        }
      }
    } catch { setError('No pudimos recuperar la venta pendiente. Revisa Pedidos antes de crear otra venta.'); setPendingSale(true); }
  }, [attemptStorage]);
  useEffect(() => {
    if (total <= 0 || payments.length !== 1 || payments[0].amount) return;
    setPayments((current) => current.length === 1 && !current[0].amount ? [{ ...current[0], amount: chargeTotal.toFixed(2) }] : current);
  }, [total, chargeTotal, payments]);
  useEffect(() => {
    if (!branchId || cart.length === 0 || !couponCode.trim()) { setQuoteTotal(null); setQuoteDiscount(0); setQuoteLoading(false); return undefined; }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setQuoteLoading(true);
      adminApi.posQuote({ branchId, couponCode: couponCode.trim(), items: cart.map((line) => ({ productId: line.product.productId, variantId: line.product.variantId, quantity: line.quantity })) }, controller.signal)
        .then((quote) => { if (!controller.signal.aborted) { setQuoteTotal(quote.total); setQuoteDiscount(quote.discountTotal); setPayments((current) => current.length === 1 ? [{ ...current[0], amount: quote.total.toFixed(2) }] : current); } })
        .catch((cause) => { if (!controller.signal.aborted) { setQuoteTotal(null); setQuoteDiscount(0); setError(getApiErrorMessage(cause)); } })
        .finally(() => { if (!controller.signal.aborted) setQuoteLoading(false); });
    }, 350);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [branchId, cart, couponCode]);

  const visibleCatalog = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase('es');
    return catalog.filter((product) => (!normalized || `${product.name} ${product.variantName ?? ''}`.toLocaleLowerCase('es').includes(normalized)) && (category === 'all' || String(product.categoryId) === category));
  }, [catalog, query, category]);
  const add = (product: PosProduct) => {
    if (pendingSale || saving) return;
    setLastSale(null); setQuoteTotal(null); setQuoteDiscount(0); setCart((current) => { const found = current.find((line) => line.product.productId === product.productId && line.product.variantId === product.variantId); if (found) return current.map((line) => line === found ? { ...line, quantity: Math.min(20, line.quantity + 1) } : line); return [...current, { product, quantity: 1 }]; });
  };
  const changeQuantity = (productId: number, variantId: number, delta: number) => {
    if (pendingSale || saving) return;
    setQuoteTotal(null); setQuoteDiscount(0); setCart((current) => current.flatMap((line) => { if (line.product.productId !== productId || line.product.variantId !== variantId) return [line]; const quantity = line.quantity + delta; return quantity > 0 ? [{ ...line, quantity: Math.min(20, quantity) }] : []; }));
  };
  const updatePayment = (index: number, patch: Partial<PaymentRow>) => setPayments((current) => current.map((part, rowIndex) => rowIndex === index ? { ...part, ...patch } : part));
  const choosePayment = (method: DiningPaymentMethod) => { if (method === 'yape' || method === 'plin') { setPayments([{ ...emptyPayment(method), amount: chargeTotal.toFixed(2) }]); return; } updatePayment(0, { method }); };
  const addPayment = () => { if (payments.length >= 4 || payments.some((part) => part.method === 'yape' || part.method === 'plin')) return; setPayments((current) => [...current, emptyPayment(current.some((part) => part.method === 'card') ? 'cash' : 'card')]); };

  const sell = async () => {
    if (!branchId || cart.length === 0 || saving || (pendingSale && !attempt.current)) return;
    if (Math.abs(paymentDifference) > 0.01 && !attempt.current) { toast.error(`Los pagos deben sumar ${formatCurrency(chargeTotal)}`); return; }
    setSaving(true); setError(null);
    try {
      const current = attempt.current ?? { key: crypto.randomUUID(), cart, payments: payments.map((part, index) => ({ ...part, amount: part.amount || (payments.length === 1 && index === 0 ? chargeTotal.toFixed(2) : '') })), cashReceived, customerName, notes, couponCode, documentType, billingDocType, billingDocNumber, billingName, billingAddress };
      attempt.current = current; sessionStorage.setItem(attemptStorage, JSON.stringify(current)); setPendingSale(true);
      const sale = await adminApi.createPosSale({ branchId, payments: current.payments.map((part) => ({ method: part.method, amount: Number(part.amount), reference: part.reference.trim() || undefined, operationCode: part.operationCode.trim() || undefined, payerPhone: part.payerPhone.trim() || undefined })), cashReceived: Number(current.cashReceived) || undefined, customerName: current.customerName.trim() || undefined, notes: current.notes.trim() || undefined, couponCode: current.couponCode.trim() || undefined, documentType: current.documentType, billingDocType: current.billingDocNumber.trim() ? current.billingDocType : undefined, billingDocNumber: current.billingDocNumber.trim() || undefined, billingName: current.billingName.trim() || undefined, billingAddress: current.billingAddress.trim() || undefined, idempotencyKey: current.key, items: current.cart.map((line) => ({ productId: line.product.productId, variantId: line.product.variantId, quantity: line.quantity })) });
      sessionStorage.removeItem(attemptStorage); attempt.current = null; setPendingSale(false); setLastSale(sale); resetSaleDraft(); setSection('catalog');
      setCatalogRevision((value) => value + 1);
      requestAnimationFrame(() => workspace.current?.scrollIntoView({ block: 'start' }));
      toast.success(sale.paymentPending ? `Venta ${sale.orderNumber} creada; falta verificar el pago` : `Venta ${sale.orderNumber} registrada · ${formatCurrency(sale.total)}`);
    } catch (cause) {
      if (axios.isAxiosError(cause) && cause.response && cause.response.status < 500) { sessionStorage.removeItem(attemptStorage); attempt.current = null; setPendingSale(false); }
      const message = getApiErrorMessage(cause); setError(message); toast.error(message);
    } finally { setSaving(false); }
  };

  const refreshCatalog = () => setCatalogRevision((value) => value + 1);
  const goToCheckout = () => {
    setSection('checkout');
    requestAnimationFrame(() => {
      workspace.current?.scrollIntoView({ block: 'start' });
      checkoutContent.current?.focus({ preventScroll: true });
    });
  };
  const sections = [{
    label: 'Venta',
    items: [
      { value: 'catalog', label: 'Catálogo', icon: ShoppingBag },
      {
        value: 'checkout',
        label: 'Cobro y comprobante',
        icon: CreditCard,
        status: itemCount > 0 ? { label: `${itemCount} ${itemCount === 1 ? 'producto' : 'productos'}`, variant: 'brand' as const } : undefined,
      },
    ],
  }];

  if (isLoadingBranches) return <ModuleLoader />;
  const header = (
    <AdminPageHeader
      className="mb-0"
      eyebrow="Venta en mostrador"
      title="Punto de venta"
      icon={Store}
      action={
        <AdminHeaderRefreshButton
          label="Actualizar catálogo"
          isLoading={loading}
          disabled={!branchId || locked || Boolean(branchesError)}
          onClick={refreshCatalog}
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

  if (branchesError) {
    return <div className="grid gap-4">{header}<LoadError title="No pudimos cargar las sucursales" message={branchesError} onRetry={() => void reloadBranches()} /></div>;
  }

  return (
    <div className="grid min-w-0 gap-4">
      {header}
      <div ref={workspace} className="grid min-w-0 scroll-mt-[calc(var(--admin-header-height,76px)+1rem)] gap-4">
        {error && <p role="alert" className="rounded-card border border-red-100 bg-red-50 p-4 text-sm text-red-800">{error}</p>}
        {pendingSale && (
          <p role="status" className="rounded-card border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            El resultado de la venta está pendiente. Recupera la operación desde Cobro y comprobante.
          </p>
        )}
        {lastSale && (
          <Card
            shadow="e1"
            role="status"
            className={cn('flex flex-wrap items-center justify-between gap-3 p-4', lastSale.paymentPending ? 'bg-amber-50' : 'bg-brand-50')}
          >
            <div className="flex items-center gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-card bg-surface text-brand-700">
                <Receipt aria-hidden="true" className="size-4" />
              </span>
              <div>
                <p className="font-extrabold">{lastSale.paymentPending ? 'Venta pendiente de verificación' : 'Venta registrada'}</p>
                <p className="text-sm text-ink-muted">
                  {lastSale.orderNumber} · <Amount value={lastSale.total} />
                  {lastSale.change > 0 && <> · Vuelto <Amount value={lastSale.change} /></>}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" component={Link} to={`${ROUTES.adminOrders}?pedido=${encodeURIComponent(lastSale.orderNumber)}`}>Ver pedido</Button>
              {lastSale.paymentPending && (
                <Button size="sm" component={Link} to={`${ROUTES.adminDirectPayments}?pedido=${encodeURIComponent(lastSale.orderNumber)}`}>Revisar pago</Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => setLastSale(null)}>Nueva venta</Button>
            </div>
          </Card>
        )}

        <ResponsiveSectionNav
          variant="sidebar"
          label="Sección de punto de venta"
          navigationLabel="Secciones del punto de venta"
          value={section}
          groups={sections}
          showStatusInOptions
          onChange={(value) => setSection(value as PosSection)}
        >
          <div className="@container min-w-0">
            <div className="grid min-w-0 items-start gap-4 @min-[680px]:grid-cols-[minmax(0,1fr)_minmax(0,18rem)] @min-[800px]:grid-cols-[minmax(0,1fr)_minmax(0,21rem)]">
              {section === 'catalog' ? (
                <FormSection className="@container" title="Catálogo" icon={ShoppingBag} density="compact" headingLevel={2}>
                  <ListToolbar
                    className="rounded-none border-0 bg-transparent p-0 shadow-none sm:p-0 @min-[420px]:[&>div:first-child]:grid @min-[420px]:[&>div:first-child]:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]"
                    ariaLabel="Buscar y filtrar productos del punto de venta"
                    search={{ label: 'Buscar producto', placeholder: 'Nombre del producto', value: query, onChange: setQuery }}
                    results={loading ? 'Cargando productos…' : `${visibleCatalog.length} ${visibleCatalog.length === 1 ? 'producto' : 'productos'}`}
                    onReset={query || category !== 'all' ? () => { setQuery(''); setCategory('all'); } : undefined}
                  >
                    <ListToolbarSelect label="Categoría" value={category} onChange={setCategory}
                      options={[{ value: 'all', label: 'Todas las categorías' }, ...categories.map(([id, name]) => ({ value: String(id), label: name }))]} />
                  </ListToolbar>
                  <div className="mt-4">
                    {catalogError ? (
                      <LoadError title="No pudimos cargar el catálogo" message={catalogError} onRetry={refreshCatalog} />
                    ) : loading ? (
                      <ModuleLoader />
                    ) : visibleCatalog.length === 0 ? (
                      <p className="rounded-card border border-line bg-surface-muted p-4 text-sm text-ink-muted">
                        {query || category !== 'all' ? 'No hay productos con estos filtros.' : 'No hay productos disponibles para vender en esta sucursal.'}
                      </p>
                    ) : (
                      <ul className="grid gap-3 @min-[420px]:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))]">
                        {visibleCatalog.map((product) => (
                          <li key={`${product.productId}-${product.variantId}`} className="grid min-w-0 grid-cols-[4.75rem_minmax(0,1fr)] overflow-hidden rounded-card border border-line @min-[420px]:flex @min-[420px]:flex-col">
                            <div className="min-h-20 overflow-hidden bg-brand-50 @min-[420px]:aspect-[4/3]">
                              {product.imageUrl ? (
                                <img src={product.imageUrl} alt="" className="size-full object-cover" loading="lazy" />
                              ) : (
                                <div className="grid size-full place-items-center text-brand-400"><ShoppingBag aria-hidden="true" className="size-7" /></div>
                              )}
                            </div>
                            <div className="flex min-w-0 flex-1 flex-col gap-2 p-3">
                              <div className="flex-1">
                                <p className="text-sm font-extrabold wrap-anywhere">{product.name}</p>
                                <p className="mt-0.5 text-xs wrap-anywhere text-ink-muted">{product.variantName ?? 'Presentación estándar'}</p>
                                {product.cakeSaleMode === 'SEMI_CUSTOM' && <p className="mt-1 text-xs font-semibold text-brand-700">Base lista para personalizar</p>}
                              </div>
                              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                                <strong className="text-sm text-brand-800"><Amount value={product.price} /></strong>
                                <Button size="sm" aria-label={`Agregar ${product.name}${product.variantName ? ` · ${product.variantName}` : ''}`}
                                  leftIcon={<Plus aria-hidden="true" className="size-4" />} sx={{ minHeight: 44 }}
                                  disabled={locked || !branchId} onClick={() => add(product)}>
                                  Agregar
                                </Button>
                              </div>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </FormSection>
              ) : (
                <div ref={checkoutContent} tabIndex={-1} role="region" aria-label="Cobro y comprobante" className="grid min-w-0 gap-4">
                  <FormSection title="Cliente y comprobante" icon={Receipt} density="compact" headingLevel={2}>
                    <div className="grid min-w-0 gap-3">
                      <Input label="Cliente (opcional)" disabled={locked} value={customerName} onChange={(event) => setCustomerName(event.target.value)} placeholder="Nombre para el ticket" />
                      <Input label="Nota para Cocina (opcional)" disabled={locked} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Mensaje o indicación" />
                      <Input label="Cupón autorizado (opcional)" disabled={locked} value={couponCode} maxLength={40} onChange={(event) => setCouponCode(event.target.value.toUpperCase())} placeholder="Código de campaña" />
                      <div className="grid gap-3 border-t border-line pt-3">
                        <Select id="pos-receipt-type" label="Comprobante" disabled={locked} value={documentType} onChange={(event) => setDocumentType(event.target.value as 'BOLETA' | 'FACTURA')}>
                          <SelectOption value="BOLETA">Boleta</SelectOption>
                          <SelectOption value="FACTURA">Factura</SelectOption>
                        </Select>
                        {documentType === 'FACTURA' ? (
                          <>
                            <Input label="RUC" disabled={locked} value={billingDocNumber} onChange={(event) => { setBillingDocType('RUC'); setBillingDocNumber(event.target.value); }} placeholder="11 dígitos" />
                            <Input label="Razón social" disabled={locked} value={billingName} onChange={(event) => setBillingName(event.target.value)} />
                            <Input label="Domicilio fiscal" disabled={locked} value={billingAddress} onChange={(event) => setBillingAddress(event.target.value)} />
                          </>
                        ) : (
                          <div className="grid gap-3 @min-[380px]:grid-cols-[minmax(0,8rem)_minmax(0,1fr)]">
                            <Select id="pos-id-type" label="Tipo de documento" disabled={locked} value={billingDocType} onChange={(event) => setBillingDocType(event.target.value as 'DNI' | 'RUC' | 'CE')}>
                              <SelectOption value="DNI">DNI</SelectOption>
                              <SelectOption value="CE">CE</SelectOption>
                              <SelectOption value="RUC">RUC</SelectOption>
                            </Select>
                            <Input label="Documento (opcional)" disabled={locked} value={billingDocNumber} onChange={(event) => setBillingDocNumber(event.target.value)} placeholder="Identificación" />
                          </div>
                        )}
                      </div>
                    </div>
                  </FormSection>
                  <FormSection title="Medios de pago" icon={CreditCard} density="compact" headingLevel={2}>
                    <fieldset disabled={locked} className="grid min-w-0 gap-3">
                      <legend className="sr-only">Medios de pago</legend>
                      <div className="grid grid-cols-2 gap-2 @min-[540px]:grid-cols-4">
                        {PAYMENT_OPTIONS.map(({ value, label, icon: Icon }) => {
                          const selected = payments.length === 1 && payments[0]?.method === value;
                          return (
                            <Button
                              key={value}
                              variant={selected ? 'primary' : 'outline'}
                              size="sm"
                              aria-pressed={selected}
                              sx={{ minHeight: 44, whiteSpace: 'normal', lineHeight: 1.35 }}
                              leftIcon={<Icon aria-hidden="true" className="size-4" />}
                              disabled={locked}
                              onClick={() => choosePayment(value)}
                            >
                              {label}
                            </Button>
                          );
                        })}
                      </div>
                      {payments.map((part, index) => (
                        <div key={index} className="grid min-w-0 gap-3 rounded-card border border-line bg-surface-muted/50 p-3">
                          <div className="grid items-end gap-3 @min-[390px]:grid-cols-2">
                            <Select
                              id={`pos-payment-${index + 1}`}
                              label={`Medio de pago ${index + 1}`}
                              value={part.method}
                              disabled={locked}
                              onChange={(event) => updatePayment(index, { method: event.target.value as DiningPaymentMethod })}
                            >
                              {PAYMENT_OPTIONS.filter(({ value }) => payments.length === 1 || value === 'cash' || value === 'card')
                                .map(({ value, label }) => <SelectOption key={value} value={value}>{label}</SelectOption>)}
                            </Select>
                            <Input
                              label={`Monto ${index + 1}`}
                              type="number"
                              min="0.01"
                              step="0.01"
                              value={part.amount}
                              disabled={locked}
                              onChange={(event) => updatePayment(index, { amount: event.target.value })}
                              placeholder={payments.length === 1 ? chargeTotal.toFixed(2) : undefined}
                            />
                          </div>
                          {part.method === 'cash' && (
                            <Input label="Efectivo recibido (opcional)" type="number" min="0" step="0.01" disabled={locked}
                              value={cashReceived} onChange={(event) => setCashReceived(event.target.value)} placeholder={part.amount || chargeTotal.toFixed(2)} />
                          )}
                          {part.method === 'card' && (
                            <Input label="Referencia del voucher / POS" disabled={locked} maxLength={80}
                              value={part.reference} onChange={(event) => updatePayment(index, { reference: event.target.value })} placeholder="Ej. últimos 4 dígitos" />
                          )}
                          {(part.method === 'yape' || part.method === 'plin') && (
                            <div className="grid gap-3 @min-[390px]:grid-cols-2">
                              <Input label="Código de operación" disabled={locked} maxLength={24}
                                value={part.operationCode} onChange={(event) => updatePayment(index, { operationCode: event.target.value })} />
                              <Input label="Teléfono del pagador (opcional)" type="tel" disabled={locked}
                                value={part.payerPhone} onChange={(event) => updatePayment(index, { payerPhone: event.target.value })} />
                            </div>
                          )}
                          {payments.length > 1 && (
                            <div className="flex justify-end">
                              <Button aria-label={`Quitar pago ${index + 1}`} size="sm" variant="ghost" disabled={locked}
                                onClick={() => setPayments((current) => current.filter((_, rowIndex) => rowIndex !== index))}>
                                Quitar pago
                              </Button>
                            </div>
                          )}
                        </div>
                      ))}
                      {payments.length < 4 && !payments.some((part) => part.method === 'yape' || part.method === 'plin') && (
                        <div className="flex justify-end">
                          <Button variant="outline" size="sm" disabled={locked} leftIcon={<Plus aria-hidden="true" className="size-4" />} onClick={addPayment}>
                            Dividir pago
                          </Button>
                        </div>
                      )}
                    </fieldset>
                    <div className={cn('mt-4 rounded-card p-3 text-sm', Math.abs(paymentDifference) <= 0.01 ? 'bg-brand-50 text-brand-800' : 'bg-amber-50 text-amber-900')}>
                      <div className="flex flex-wrap justify-between gap-x-2"><span>Pagos registrados</span><strong><Amount value={paidTotal} /></strong></div>
                      {Math.abs(paymentDifference) > 0.01 && (
                        <div className="mt-1 flex flex-wrap justify-between gap-x-2">
                          <span>{paymentDifference > 0 ? 'Falta' : 'Excede'}</span><strong><Amount value={Math.abs(paymentDifference)} /></strong>
                        </div>
                      )}
                      {changePreview > 0 && <div className="mt-1 flex flex-wrap justify-between gap-x-2"><span>Vuelto</span><strong><Amount value={changePreview} /></strong></div>}
                    </div>
                    <p className="mt-3 text-xs leading-relaxed text-ink-muted">Los pagos con Yape o Plin quedan pendientes hasta que Caja verifique el código de operación.</p>
                    <Button
                      className="mt-4 w-full"
                      size="lg"
                      disabled={cart.length === 0 || saving || !branchId || (pendingSale ? !attempt.current : quoteLoading || Math.abs(paymentDifference) > 0.01)}
                      isLoading={saving}
                      onClick={() => void sell()}
                    >
                      {pendingSale ? 'Recuperar venta pendiente' : `Cobrar ${formatCurrency(chargeTotal)}`}
                    </Button>
                  </FormSection>
                </div>
              )}

              <div className={cn(
                'min-w-0 @min-[680px]:sticky @min-[680px]:top-[calc(var(--admin-header-height,76px)+1rem)]',
                section === 'catalog' ? 'hidden @min-[680px]:block' : 'order-first @min-[680px]:order-none',
              )}>
                <FormSection title="Venta actual" icon={ShoppingCart} density="compact" headingLevel={2}>
                  {cart.length === 0 ? (
                    <p className="text-sm text-ink-muted">Agrega productos para comenzar la venta.</p>
                  ) : (
                    <>
                      <Badge variant="brand">{itemCount} {itemCount === 1 ? 'producto' : 'productos'}</Badge>
                      <ul className="mt-3 grid gap-2 @min-[680px]:max-h-[42dvh] @min-[680px]:overflow-y-auto">
                        {cart.map(({ product, quantity }) => (
                          <li key={`${product.productId}:${product.variantId}`} className="rounded-card border border-line px-3 py-2.5">
                            <p className="text-sm font-bold wrap-anywhere">{product.name}</p>
                            {product.variantName && <p className="text-xs wrap-anywhere text-ink-muted">{product.variantName}</p>}
                            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                              <div className="inline-flex items-center rounded-field border border-line bg-white">
                                <button type="button" aria-label={`Quitar una unidad de ${product.name}`}
                                  className="grid size-10 place-items-center disabled:opacity-45" disabled={locked}
                                  onClick={() => changeQuantity(product.productId, product.variantId, -1)}>
                                  <Minus aria-hidden="true" className="size-4" />
                                </button>
                                <span className="min-w-6 text-center text-sm font-bold tabular-nums">{quantity}</span>
                                <button type="button" aria-label={`Agregar una unidad de ${product.name}`}
                                  className="grid size-10 place-items-center disabled:opacity-45" disabled={locked || quantity >= 20}
                                  onClick={() => changeQuantity(product.productId, product.variantId, 1)}>
                                  <Plus aria-hidden="true" className="size-4" />
                                </button>
                              </div>
                              <div className="text-right">
                                <p className="text-xs text-ink-muted"><Amount value={product.price} /> c/u</p>
                                <p className="text-sm font-extrabold"><Amount value={product.price * quantity} /></p>
                              </div>
                            </div>
                          </li>
                        ))}
                      </ul>
                      <div className="mt-4 border-t border-line pt-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-bold">
                          <span>Total</span><strong className="text-xl text-brand-800"><Amount value={chargeTotal} /></strong>
                        </div>
                        {quoteDiscount > 0 && <p className="mt-1 text-right text-xs font-semibold text-brand-700">Descuento aplicado: -<Amount value={quoteDiscount} /></p>}
                        {quoteLoading && <p role="status" className="mt-1 text-right text-xs text-ink-muted">Validando cupón…</p>}
                        {section === 'catalog' && (
                          <Button className="mt-3 w-full" onClick={goToCheckout} disabled={saving} endIcon={<ArrowRight aria-hidden="true" className="size-4" />}>
                            {pendingSale ? 'Ir a recuperar la venta' : 'Ir al cobro'}
                          </Button>
                        )}
                      </div>
                    </>
                  )}
                </FormSection>
              </div>
            </div>

            {section === 'catalog' && itemCount > 0 && (
              <div className="sticky bottom-2 z-10 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-card border border-line bg-surface px-3 py-2 shadow-e3 @min-[680px]:hidden">
                <div role="status" className="grid">
                  <span className="text-xs text-ink-muted">{itemCount} {itemCount === 1 ? 'producto' : 'productos'}</span>
                  <strong className="text-brand-800"><Amount value={chargeTotal} /></strong>
                </div>
                <Button onClick={goToCheckout} disabled={saving} endIcon={<ArrowRight aria-hidden="true" className="size-4" />}>
                  {pendingSale ? 'Ir a recuperar la venta' : 'Ir al cobro'}
                </Button>
              </div>
            )}
          </div>
        </ResponsiveSectionNav>
      </div>
    </div>
  );
};

export default PosPage;
