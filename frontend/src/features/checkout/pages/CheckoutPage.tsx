import axios from 'axios';
import { priceConfirmation } from '../priceConfirmation';
import {
  beginCheckoutAttempt,
  readCheckoutAttempt,
  forgetCheckoutAttempt,
  type CheckoutAttempt,
} from '../checkoutAttempt';
import { useLiveRefresh } from '@services/realtime';
import { deliveryDestinationKey, deliverySelectionKey } from '../deliveryPreference';
import { useCheckoutTerms } from '@services/checkoutTerms';
import { ExperienceCheckout } from '@features/experiences/ExperienceCheckout';
import { describeCakeVisualDesign } from '@features/cakes/utils/cakeVisualDesign';
import { cleanCakeDetails, cleanCakeText } from '@features/cakes/utils/cakeText';
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Gift,
  MessageSquareText,
  Clock3,
  CreditCard,
  Loader2,
  MapPin,
  ReceiptText,
  Smartphone,
  RefreshCw,
  Store,
  Tag,
  UserRound,
  Utensils,
  Wallet,
} from 'lucide-react';
import toast from '@components/mui/MuiToast';
import { ModuleLoader } from '@components/common/PageLoader';
import { ResponsiveImage } from '@components/common/ResponsiveImage';
import { Button } from '@components/ui/Button';
import { Input } from '@components/ui/Input';
import { Textarea } from '@components/ui/Textarea';
import { DeliverySlotCalendar } from '@features/geo/components/DeliverySlotCalendar';
import { Checkbox } from '@components/ui/Checkbox';
import { Chip } from '@components/ui/Chip';
import { Card, CardDescription, CardTitle } from '@components/ui/Card';
import { Modal } from '@components/ui/Modal';
import { StickyActionBar } from '@components/ui/StickyActionBar';
import { CheckoutStepper } from '@components/ui/CheckoutStepper';
import { PriceBreakdown, type SummaryLine } from '@components/ui/PriceBreakdown';
import { ChoiceGroup } from '@components/ui/ChoiceGroup';
import { Callout } from '@components/ui/Callout';
import { FormGrid, FormStack } from '@components/ui/FormSection';
import { useAppDispatch, useAppSelector } from '@app/hooks';
import { flushCustomerWorkspace } from '@app/CustomerWorkspaceSync';
import { consumePurchasedItems, updateItemQuantity, removeItem } from '@features/cart/cartSlice';
import { CART_ITEM_THUMBNAIL_SIZES, quotedCartVariantName } from '@features/cart/utils/cartPresentation';
import { useAppState } from '@context/AppStateContext';
import { getApiErrorMessage } from '@services/api/client';
import { formatCurrency, formatDate } from '@lib/format';
import { cn } from '@lib/cn';
import { whatsappNumber } from '@lib/whatsapp';
import { isValidDni, isValidRuc } from '@lib/peruDocs';
import { ROUTES } from '@constants/routes';
import { geoApi } from '@features/geo/services/geo.service';
import { getDeliveryReferenceError } from '@features/geo/utils/deliveryAddress';
import type { Address, DeliverySlot } from '@features/geo/types';
import { accountApi } from '@features/account/services/account.service';
import {
  useInvoicingSettings,
  useLocalPaymentSettings,
  useOnlinePaymentSettings,
  useReceiptSettings,
} from '@services/businessInfo';
import { checkoutApi, withGuestOrderToken } from '../services/checkout.service';
import { rememberPendingOrder } from '../pendingOrder';
import { PendingOrderBanner } from '../components/PendingOrderBanner';
import CulqiCheckoutPage, { preloadCulqiScripts } from './CulqiCheckoutPage';
import { CheckoutDestinationPicker } from '../components/CheckoutDestinationPicker';
import { CheckoutMinimumDialog } from '../components/CheckoutMinimumDialog';
import {
  CheckoutEditableRow,
  CheckoutSection,
  revealCheckoutSection,
} from '../components/CheckoutSection';
import { CheckoutItems } from '../components/CheckoutItems';
import { CheckoutPaymentMethods } from '../components/CheckoutPaymentMethods';
import { usePendingOrder } from '../usePendingOrder';
import type { CheckoutInput, OrderQuote } from '../types';
import { takePendingCoupon } from '../couponPrefill';

const DRAFT_STORAGE = 'verde-bowl:checkout-draft:v1';
/**
 * La facturacion NO viaja en el borrador: el borrador se borra al confirmar la
 * compra y con el se iban el RUC y la razon social, que no cambian de un pedido al
 * siguiente. Quien factura los reteclaba cada vez.
 */
const BILLING_STORAGE = 'verde-bowl:checkout-billing:v1';

/**
 * Motivo por el que todavia no se puede confirmar. Es la UNICA fuente de verdad de
 * los dos CTA (aside y barra fija): antes cada uno decidia por su cuenta con
 * `!quote?.meetsMinimum || missingDestination` y, como sin destino la cotizacion ni
 * arranca, la barra movil se quedaba en "Calculando..." con el boton muerto.
 */
type BlockReason =
  | 'falta_experiencia'
  | 'falta_direccion'
  | 'falta_local'
  | 'referencia_invalida'
  | 'falta_horario'
  | 'sin_auto'
  | 'bajo_minimo'
  | 'error_cotizacion'
  | 'falta_pago';

interface BlockAction {
  /** Lo que se lee en la barra fija en lugar del importe. */
  value: string;
  /** Etiqueta corta del boton: la barra fija mide 360 px en el peor caso. */
  label: string;
  /** Acción explícita en el resumen lateral, donde hay más espacio. */
  desktopLabel?: string;
  icon: ReactNode;
  run: () => void;
}

interface QuoteState {
  inputKey: string;
  value: OrderQuote | null;
  error: string | null;
  loading: boolean;
}

/**
 * Checkout (M08).
 * El total NO se calcula aqui: cada cambio se recotiza en el backend (RN-007).
 * Al pagar, el pedido nace PENDING_PAYMENT y solo el webhook lo confirma (RN-014).
 */
const CheckoutPage = () => {
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const { items } = useAppSelector((state) => state.cart);
  const user = useAppSelector((state) => state.auth.user);
  const { terms, error: termsLoadError, refresh: refreshTerms } = useCheckoutTerms();
  const [consent, setConsent] = useState<{ version: number; userId: number | null } | null>(null);
  const [termsIssue, setTermsIssue] = useState('');
  const termsAccepted = Boolean(
    terms && consent?.version === terms.version && consent?.userId === (user?.id ?? null),
  );
  useEffect(() => {
    setConsent(null);
    setTermsIssue('');
  }, [user?.id]);
  const {
    address,
    branchId,
    pickupBranch,
    deliveryType,
    setDeliveryType,
    selectDelivery,
    selectPickup,
    setAddress,
    setBranch,
    openLocationModal,
  } = useAppState();
  const invoicing = useInvoicingSettings();
  const localPayments = useLocalPaymentSettings();
  const onlinePayments = useOnlinePaymentSettings();
  const receipts = useReceiptSettings();

  const {
    pending,
    isChecking: isCheckingPending,
    dismiss: dismissPending,
    recoveryError,
    retryRecovery,
  } = usePendingOrder();

  const [experience, setExperience] = useState<CheckoutInput['experience']>();
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);
  const [useWallet, setUseWallet] = useState(true);
  const [paymentMethod, setPaymentMethod] = useState<'ONLINE' | 'YAPE' | 'PLIN'>('ONLINE');
  useEffect(() => {
    if (paymentMethod !== 'ONLINE' || onlinePayments.onlineProvider !== 'culqi' || !onlinePayments.culqiPublicKey) return;
    void preloadCulqiScripts().catch(() => undefined);
  }, [onlinePayments.culqiPublicKey, onlinePayments.onlineProvider, paymentMethod]);
  // Comprobante: boleta (por defecto) o factura con RUC.
  const [documentType, setDocumentType] = useState<'BOLETA' | 'FACTURA'>('BOLETA');
  const [ruc, setRuc] = useState('');
  const [razonSocial, setRazonSocial] = useState('');
  const [fiscalAddress, setFiscalAddress] = useState('');
  // DNI del comprador: la boleta lo pide a partir del umbral SUNAT.
  const [boletaDni, setBoletaDni] = useState('');
  const [billingError, setBillingError] = useState<string | null>(null);
  const [serviceMode, setServiceMode] = useState<'ASAP' | 'SCHEDULED'>('ASAP');
  const [slotId, setSlotId] = useState<number | null>(null);
  const slotChoiceRef = useRef(slotId);
  slotChoiceRef.current = slotId;
  const [slots, setSlots] = useState<DeliverySlot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsReason, setSlotsReason] = useState('');
  const [slotsReasonCode, setSlotsReasonCode] = useState('');
  const [slotsError, setSlotsError] = useState(false);
  const [slotsRefreshError, setSlotsRefreshError] = useState(false);
  const [slotsRetry, setSlotsRetry] = useState(0);
  const [slotsInputKey, setSlotsInputKey] = useState('');
  const slotsStateRef = useRef({ inputKey: slotsInputKey, error: slotsError });
  slotsStateRef.current = { inputKey: slotsInputKey, error: slotsError };
  const [slotsNotice, setSlotsNotice] = useState('');
  const [serverSchedule, setServerSchedule] = useState<{
    key: string;
    requiresScheduledDelivery: boolean;
    minimumLeadHours: number;
    isOpenNow: boolean;
    deliveryVehicleType?: 'CAR' | null;
  } | null>(null);
  // No trasladar las restricciones de otra dirección, sede o producto al pedido actual.
  const scheduleKey = JSON.stringify({
    items: items.map((item) => deliverySelectionKey({ ...item, themeId: item.theme?.id, themeVersion: item.theme?.version })),
    experience: experience?.packageId,
    deliveryType,
    branchId,
    latitude: address?.latitude,
    longitude: address?.longitude,
  });
  const currentSchedule = serverSchedule?.key === scheduleKey ? serverSchedule : null;
  const branchClosed = currentSchedule?.isOpenNow === false;
  const destinationKey = deliveryDestinationKey({ branchId, deliveryType, address });
  const preferredSlotIds = useMemo(() => [...new Set(items.flatMap((item) => {
    const preference = item.preferredDelivery;
    if (preference && preference.destinationKey !== destinationKey) return [];
    const id = preference?.slotId ?? item.preferredSlotId;
    return id ? [id] : [];
  }))], [destinationKey, items]);
  const hasPreferredSlot = preferredSlotIds.length > 0;
  const requiresSchedule =
    Boolean(experience) ||
    (currentSchedule ? currentSchedule.requiresScheduledDelivery : items.some(
      (item) => item.designQuoteId || (item.preparationMode !== 'READY_STOCK' && item.requiresScheduledDelivery),
    ));
  const needsCar =
    deliveryType === 'DELIVERY' && (currentSchedule?.deliveryVehicleType === 'CAR' ||
    items.some((item) => item.requiresCarDelivery));
  const hasKitchenItems = Boolean(experience) || (currentSchedule
    ? currentSchedule.requiresScheduledDelivery
    : items.some((item) =>
        item.designQuoteId ||
        item.preparationMode === 'MADE_TO_ORDER' ||
        (item.preparationMode == null && item.requiresScheduledDelivery),
      ));
  const readyStockOnly = items.length > 0 && !hasKitchenItems;
  const minimumLeadHours = currentSchedule?.minimumLeadHours ?? Math.max(
    0,
    ...items.map((item) => item.minLeadHours ?? 0),
  );
  const schedulingKey = JSON.stringify([destinationKey]);
  const appliedSchedulingKey = useRef<string | null>(null);

  // Una preferencia inicia la programación una sola vez; permite volver a ASAP.
  // Otro destino necesita una elección nueva y una nueva comprobación de cupo.
  useEffect(() => {
    if (appliedSchedulingKey.current === schedulingKey) return;
    appliedSchedulingKey.current = schedulingKey;
    setSlotId(null);
    setServiceMode(requiresSchedule || branchClosed || hasPreferredSlot ? 'SCHEDULED' : 'ASAP');
  }, [schedulingKey, requiresSchedule, branchClosed, hasPreferredSlot]);

  useEffect(() => {
    if (requiresSchedule || branchClosed) {
      setServiceMode('SCHEDULED');
    }
  }, [requiresSchedule, branchClosed]);

  // La cotizacion del servidor puede confirmar despues de montar que todo el
  // carrito es producto preparado. No heredamos una programacion vieja del
  // borrador: el cliente puede elegirla explicitamente.
  useEffect(() => {
    if (!readyStockOnly || requiresSchedule || branchClosed || hasPreferredSlot) return;
    setServiceMode((current) => (current === 'SCHEDULED' ? 'ASAP' : current));
    setSlotId(null);
  }, [readyStockOnly, requiresSchedule, branchClosed, hasPreferredSlot]);

  /*
   * El contacto sale del perfil, no en blanco: quien acaba de registrarse ya dio
   * su nombre y su telefono, y volver a pedirselos aqui parece que la cuenta no
   * hubiera servido de nada. Sigue siendo editable —se pide para ESTE pedido, no
   * para la cuenta—, asi que cambiarlo aqui no toca su perfil.
   */
  const profileName = [user?.firstName, user?.lastName].filter(Boolean).join(' ');
  const [contactName, setContactName] = useState(profileName);
  const [contactPhone, setContactPhone] = useState(user?.phone ?? '');
  const guestContactPhone = contactPhone.replace(/\D/g, '').replace(/^51(?=\d{9}$)/, '');
  const [contactEmail, setContactEmail] = useState(user?.email ?? '');
  const whatsappContactAvailable = Boolean(whatsappNumber(user?.phone ?? contactPhone));
  const [isGift, setIsGift] = useState(false);
  const [gift, setGift] = useState({
    recipientName: '',
    recipientPhone: '',
    hidePrices: true,
    message: '',
  });
  const [giftError, setGiftError] = useState<string | undefined>();
  const giftRecipientRef = useRef<HTMLInputElement>(null);
  const [whatsappOptIn, setWhatsappOptIn] = useState(false);
  const [kitchenNotes, setKitchenNotes] = useState('');
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [savedAddresses, setSavedAddresses] = useState<Address[]>([]);
  const deliveryReferenceError =
    deliveryType === 'DELIVERY' && address ? getDeliveryReferenceError(address) : undefined;

  const [quoteState, setQuoteState] = useState<QuoteState | null>(null);
  const [isPaying, setIsPaying] = useState(false);
  const [inlineCulqiOrder, setInlineCulqiOrder] = useState<string | null>(null);
  const isRedirecting = useRef(false);
  const [minimumDialog, setMinimumDialog] = useState<{ minimumOrder: number } | null>(null);
  const [contactErrors, setContactErrors] = useState<{ name?: string; phone?: string; email?: string }>({});
  /*
   * Permite relanzar la cotizacion sin que cambie la entrada. `quoteInput` ignora
   * contacto, notas, DNI, RUC y metodo de pago, asi que ante un 500 puntual la unica
   * salida era marcar y desmarcar "usar saldo" o recargar la pagina.
   */
  const [quoteNonce, setQuoteNonce] = useState(0);

  // El detalle completo se abre en un modal para mantener la entrega visible en móvil.
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);
  /*
   * Ultima cotizacion valida. El fallo de red ya no vacia el resumen: sin esto un 500
   * puntual borraba desglose, ETA y medio de pago y dejaba el CTA sin nada que decir.
   */
  const lastValidQuoteRef = useRef<{ inputKey: string; value: OrderQuote } | null>(null);
  // Para llevar el foco al primer campo invalido, no solo hacer scroll a su seccion.
  const contactNameRef = useRef<HTMLInputElement>(null);
  const contactPhoneRef = useRef<HTMLInputElement>(null);
  const contactEmailRef = useRef<HTMLInputElement>(null);
  const rucRef = useRef<HTMLInputElement>(null);
  const razonSocialRef = useRef<HTMLInputElement>(null);
  const boletaDniRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const draft = JSON.parse(localStorage.getItem(DRAFT_STORAGE) ?? 'null') as {
        couponInput?: string;
        appliedCoupon?: string | null;
        useWallet?: boolean;
        serviceMode?: 'ASAP' | 'SCHEDULED';
        slotId?: number | null;
        schedulingKey?: string;
        contactName?: string;
        contactPhone?: string;
        contactEmail?: string;
        kitchenNotes?: string;
        deliveryNotes?: string;
        paymentMethod?: 'ONLINE' | 'YAPE' | 'PLIN';
        experience?: CheckoutInput['experience'];
      } | null;
      if (!draft) return;
      setCouponInput(draft.couponInput ?? '');
      setAppliedCoupon(draft.appliedCoupon ?? null);
      setUseWallet(draft.useWallet ?? true);
      // Las versiones previas añadían la primera fecha preferida a esta clave.
      if (draft.schedulingKey === schedulingKey || draft.schedulingKey?.startsWith(`${schedulingKey.slice(0, -1)},`)) {
        const restoreScheduled = requiresSchedule || (
          draft.serviceMode === 'SCHEDULED' &&
          (!readyStockOnly || draft.slotId != null || hasPreferredSlot)
        );
        setServiceMode(restoreScheduled ? 'SCHEDULED' : 'ASAP');
        setSlotId(restoreScheduled ? draft.slotId ?? null : null);
      }
      setContactName(draft.contactName || profileName);
      setContactPhone(draft.contactPhone || (user?.phone ?? ''));
      setContactEmail(draft.contactEmail || (user?.email ?? ''));
      setKitchenNotes(draft.kitchenNotes ?? '');
      setDeliveryNotes(draft.deliveryNotes ?? '');
      setExperience(draft.experience);
      setPaymentMethod(
        draft.paymentMethod === 'YAPE' ||
          draft.paymentMethod === 'PLIN'
          ? draft.paymentMethod
          : 'ONLINE',
      );
    } catch {
      localStorage.removeItem(DRAFT_STORAGE);
    }
    // El borrador se restaura solo al entrar al checkout.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const pendingCoupon = takePendingCoupon();
    if (!pendingCoupon) return;
    setCouponInput(pendingCoupon);
    setAppliedCoupon(pendingCoupon);
    setQuoteNonce((current) => current + 1);
  }, []);

  /*
   * La facturacion se guarda atada al usuario. Va aparte del borrador para sobrevivir
   * a la compra, y comprobar el id evita lo unico malo de esa supervivencia: que en un
   * equipo compartido el RUC del cliente anterior se cuele en el pedido del siguiente.
   */
  useEffect(() => {
    if (!user) return;
    try {
      const billing = JSON.parse(localStorage.getItem(BILLING_STORAGE) ?? 'null') as {
        userId?: number;
        documentType?: 'BOLETA' | 'FACTURA';
        ruc?: string;
        razonSocial?: string;
        fiscalAddress?: string;
        boletaDni?: string;
      } | null;
      if (!billing) return;
      if (billing.userId !== user.id) {
        localStorage.removeItem(BILLING_STORAGE);
        return;
      }
      setDocumentType(billing.documentType === 'FACTURA' ? 'FACTURA' : 'BOLETA');
      setRuc(billing.ruc ?? '');
      setRazonSocial(billing.razonSocial ?? '');
      setFiscalAddress(billing.fiscalAddress ?? '');
      setBoletaDni(billing.boletaDni ?? '');
    } catch {
      localStorage.removeItem(BILLING_STORAGE);
    }
  }, [user]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      localStorage.setItem(
        DRAFT_STORAGE,
        JSON.stringify({
          couponInput,
          appliedCoupon,
          useWallet,
          serviceMode,
          slotId,
          schedulingKey,
          contactName,
          contactPhone,
          contactEmail,
          kitchenNotes,
          deliveryNotes,
          paymentMethod,
          experience,
        }),
      );
    }, 250);
    return () => window.clearTimeout(timer);
  }, [
    couponInput,
    appliedCoupon,
    useWallet,
    serviceMode,
    slotId,
    schedulingKey,
    contactName,
    contactPhone,
    contactEmail,
    kitchenNotes,
    deliveryNotes,
    paymentMethod,
    experience,
  ]);

  useEffect(() => {
    if (!user) return;
    const timer = window.setTimeout(() => {
      localStorage.setItem(
        BILLING_STORAGE,
        JSON.stringify({
          userId: user.id,
          documentType,
          ruc,
          razonSocial,
          fiscalAddress,
          boletaDni,
        }),
      );
    }, 250);
    return () => window.clearTimeout(timer);
  }, [user, documentType, ruc, razonSocial, fiscalAddress, boletaDni]);

  useEffect(() => {
    if (!user) return;
    accountApi
      .listAddresses()
      .then(setSavedAddresses)
      .catch(() => setSavedAddresses([]));
  }, [user]);

  const chooseSavedAddress = async (saved: Address) => {
    if (saved.latitude == null || saved.longitude == null) {
      toast.error(
        'Esta dirección no tiene un punto exacto. Búscala de nuevo o márcala en el mapa para calcular el delivery.',
      );
      return;
    }
    try {
      const coverage = await geoApi.checkCoverage({
        districtId: saved.districtId ?? undefined,
        latitude: Number(saved.latitude),
        longitude: Number(saved.longitude),
      });
      if (!coverage.covered || !coverage.branch)
        throw new Error(coverage.reason ?? 'Esta dirección no tiene cobertura');
      selectDelivery(
        {
          id: saved.id,
          label: saved.label,
          line1: saved.line1,
          reference: saved.reference ?? undefined,
          districtId: saved.districtId ?? undefined,
          latitude: saved.latitude == null ? undefined : Number(saved.latitude),
          longitude: saved.longitude == null ? undefined : Number(saved.longitude),
        },
        coverage.branch.id,
      );
      toast.success(`Dirección cambiada a ${saved.label}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : getApiErrorMessage(error));
    }
  };

  const [purchaseAttempt, setPurchaseAttempt] = useState(() => readCheckoutAttempt(user?.id ?? null));

  /**
   * Entrada de la COTIZACION: solo lo que puede cambiar el precio.
   * El contacto y las notas se anaden al confirmar (`buildPlaceInput`). Tenerlos aqui
   * disparaba un POST /checkout/quote por cada tecla escrita, y cada quote recotiza
   * items, cupones, cobertura y saldo.
   */
  const addressLabel = address?.label;
  const addressLine1 = address?.line1;
  const addressDistrictId = address?.districtId;
  const addressLatitude = address?.latitude;
  const addressLongitude = address?.longitude;
  const quoteAddress = useMemo(
    () =>
      addressLine1
        ? {
            label: addressLabel,
            line1: addressLine1,
            districtId: addressDistrictId,
            latitude: addressLatitude,
            longitude: addressLongitude,
          }
        : null,
    [addressLabel, addressLine1, addressDistrictId, addressLatitude, addressLongitude],
  );

  const quoteInput = useMemo<CheckoutInput | null>(() => {
    if (items.length === 0) return null;

    const base: CheckoutInput = {
      items: items.map((item) => ({
        productId: item.productId,
        variantId: item.variantId,
        requestedServings: item.requestedServings,
        quantity: item.quantity,
        designQuoteId: item.designQuoteId,
        themeId: item.theme?.id,
        themeVersion: item.theme?.version,
        specialInstructions:
          [
            cleanCakeText(item.specialInstructions?.replace(/^(Descripción del diseño|Indicaciones): /, ''), true),
            describeCakeVisualDesign(item.cakeVisualDesign, Boolean(item.referenceDataUrl)),
          ]
            .filter(Boolean)
            .join('\n') || undefined,
        selections: item.selections.map((selection) => ({
          optionId: selection.optionId,
          quantity: selection.quantity,
        })),
      })),
      experience,
      deliveryType,
      serviceMode: requiresSchedule ? 'SCHEDULED' : serviceMode,
      deliverySlotId: requiresSchedule || serviceMode === 'SCHEDULED' ? (slotId ?? undefined) : undefined,
      couponCode: appliedCoupon ?? undefined,
      paymentMethod,
      useWallet,
    };

    if (deliveryType === 'DELIVERY') {
      if (!quoteAddress || !branchId) return null;
      base.address = quoteAddress;
    } else {
      if (!branchId || pickupBranch?.id !== branchId) return null;
      base.branchId = branchId;
    }

    return base;
  }, [
    items,
    requiresSchedule,
    deliveryType,
    serviceMode,
    slotId,
    quoteAddress,
    branchId,
    pickupBranch,
    appliedCoupon,
    paymentMethod,
    useWallet,
    experience,
  ]);

  // Los precios pertenecen a una entrada concreta: nunca se reutiliza la tarifa
  // de otra dirección, modalidad o cantidad mientras llega la nueva respuesta.
  const quoteInputKey = quoteInput ? JSON.stringify(quoteInput) : '';
  const currentQuoteState = quoteState?.inputKey === quoteInputKey ? quoteState : null;
  const quote = currentQuoteState?.value ?? null;
  const pricedItems = items.map((item, index) => {
    const line = quote?.items[index];
    return line && line.productId === item.productId && line.variantId === item.variantId && line.quantity === item.quantity
      ? { ...item, lineTotal: line.lineTotal, variantName: quotedCartVariantName(line.variantName, item.variantName) }
      : item;
  });
  const quoteError = currentQuoteState?.error ?? null;
  const isQuoting = Boolean(quoteInput && (!currentQuoteState || currentQuoteState.loading));
  const cartPricesChanged = !isQuoting && pricedItems.some((item, index) => Math.abs(item.lineTotal - items[index].lineTotal) > 0.009);
  const availabilityKey = quoteInput
    ? JSON.stringify({
        ...quoteInput,
        deliverySlotId: undefined,
        serviceMode: 'ASAP',
        couponCode: undefined,
        useWallet: false,
      })
    : '';
  const sameSlotsInput = slotsInputKey === availabilityKey;
  const currentSlots = sameSlotsInput ? slots : [];
  const checkingSlots = Boolean(
    availabilityKey && (slotsLoading || slotsInputKey !== availabilityKey),
  );
  const noCarFleet =
    deliveryType === 'DELIVERY' &&
    sameSlotsInput &&
    !checkingSlots &&
    slotsReasonCode === 'NO_CAR_FLEET';
  const schedulePending =
    ((requiresSchedule || branchClosed || serviceMode === 'SCHEDULED') &&
      (!slotId || !sameSlotsInput || !slots.some((slot) => slot.id === slotId))) ||
    Boolean(quote?.schedulePending);

  /** Carga util del pedido: la cotizacion mas los datos que no afectan al precio. */
  const buildPlaceInput = (): CheckoutInput | null => {
    if (
      !quoteInput || !quote ||
      deliveryReferenceError ||
      schedulePending ||
      (experience && experience.brief.trim().length < 10)
    )
      return null;
    const notes = [
      hasKitchenItems && kitchenNotes.trim() ? `COCINA: ${kitchenNotes.trim()}` : '',
      deliveryType === 'DELIVERY' && deliveryNotes.trim() ? `REPARTO: ${deliveryNotes.trim()}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    return {
      ...quoteInput,
      priceConfirmation: priceConfirmation(quote),
      ...(quoteInput.address && address
        ? {
            address: {
              ...quoteInput.address,
              reference: address.reference?.trim() || undefined,
              hasHouseNumber: address.hasHouseNumber,
            },
          }
        : {}),
      items: quoteInput.items.map((entry, index) => ({
        ...entry,
        referenceDataUrl: items[index]?.referenceDataUrl,
        aiProposalDataUrl:
          items[index]?.cakeAiProposal?.dataUrl ?? items[index]?.archivedAiProposalDataUrl,
        designDetails: cleanCakeDetails(items[index]?.designDetails),
      })),
      contactName: contactName || undefined,
      contactPhone: (user ? contactPhone : guestContactPhone) || undefined,
      contactEmail: contactEmail.trim() || undefined,
      whatsappOptIn,
      gift: isGift ? gift : undefined,
      termsAccepted,
      termsVersion: terms?.version,
      notes: notes || undefined,
      paymentMethod,
      billing:
        receipts.mode === 'INTERNAL_ONLY'
          ? undefined
          : documentType === 'FACTURA'
            ? {
                documentType: 'FACTURA',
                docNumber: ruc.trim(),
                name: razonSocial.trim(),
                address: fiscalAddress.trim() || undefined,
              }
            : {
                documentType: 'BOLETA',
                // Solo se manda el DNI cuando el umbral lo exige y el campo esta visible:
                // asi un DNI a medias de un total anterior no viaja escondido.
                docNumber: boletaNeedsDni ? boletaDni.trim() || undefined : undefined,
              },
    };
  };

  useLiveRefresh(
    ['availability', 'coverage', 'production', 'inventory', 'delivery', 'catalog'],
    () => setSlotsRetry((value) => value + 1),
    { enabled: serviceMode === 'SCHEDULED', intervalMs: 60000 },
  );

  /** Franjas de la sucursal, para los pedidos programados (RN-004). */
  useEffect(() => {
    if (slotsStateRef.current.inputKey !== availabilityKey) {
      setSlotsError(false);
      setSlotsNotice('');
      setSlotsReasonCode('');
    }
    if (!branchId || serviceMode !== 'SCHEDULED' || !availabilityKey) {
      setSlots([]);
      setSlotsLoading(false);
      setSlotId(null);
      setSlotsRefreshError(false);
      setSlotsReasonCode('');
      return;
    }
    let active = true;
    setSlotsLoading(true);

    checkoutApi
      .availability(JSON.parse(availabilityKey) as CheckoutInput)
      .then((response) => {
        const available = response.slots;
        if (!active) return;
        const valid = available.filter(
          (slot) =>
            slot.available > 0 &&
            new Date(slot.startsAt).getTime() >= Date.now() + minimumLeadHours * 3_600_000,
        );
        setSlots(valid);
        setSlotsError(false);
        setSlotsRefreshError(false);
        setSlotsInputKey(availabilityKey);
        setSlotsReason(response.reasons.map((reason) => reason.message).join(' '));
        setSlotsReasonCode(response.reasons.find((reason) => reason.code === 'NO_CAR_FLEET')?.code ?? '');
        setSlotsLoading(false);
        const current = slotChoiceRef.current;
        const validIds = new Set(valid.map((slot) => slot.id));
        const next = current !== null && validIds.has(current)
          ? current
          : preferredSlotIds.find((id) => validIds.has(id)) ?? null;
        if (next === null && (current !== null || hasPreferredSlot)) {
          setSlotsNotice(
            'La fecha consultada ya no tiene disponibilidad para todo el pedido o para esta ubicación. Elige otro horario con cupo.',
          );
        } else if (current !== null && next !== current) {
          setSlotsNotice('El horario anterior ya no está disponible. Conservamos otra fecha que elegiste y que sirve para todo el pedido.');
        } else {
          setSlotsNotice('');
        }
        setSlotId(next);
      })
      .catch((error) => {
        if (active) {
          const unavailable = axios.isAxiosError(error) && error.response?.status === 422;
          setSlotsLoading(false);
          if (!unavailable && slotsStateRef.current.inputKey === availabilityKey && !slotsStateRef.current.error) {
            setSlotsRefreshError(true);
            return;
          }
          setSlots([]);
          setSlotId(null);
          setSlotsInputKey(availabilityKey);
          setSlotsRefreshError(false);
          setSlotsError(!unavailable);
          setSlotsReasonCode('');
          setSlotsReason(
            unavailable
              ? getApiErrorMessage(error)
              : '',
          );
        }
      });
    return () => {
      active = false;
    };
  }, [branchId, serviceMode, preferredSlotIds, hasPreferredSlot, minimumLeadHours, slotsRetry, availabilityKey]);

  useEffect(() => {
    if (lastValidQuoteRef.current?.inputKey !== quoteInputKey) {
      lastValidQuoteRef.current = null;
    }
    if (!quoteInput) {
      setQuoteState(null);
      return;
    }

    let cancelled = false;
    const previousQuote = lastValidQuoteRef.current?.inputKey === quoteInputKey
      ? lastValidQuoteRef.current.value
      : null;
    setQuoteState({
      inputKey: quoteInputKey,
      value: previousQuote,
      error: null,
      loading: true,
    });

    checkoutApi
      .quote(quoteInput)
      .then((result) => {
        if (cancelled) return;
        setServerSchedule({
          key: scheduleKey,
          requiresScheduledDelivery: Boolean(result.requiresScheduledDelivery),
          minimumLeadHours: result.minimumLeadHours ?? 0,
          isOpenNow: result.isOpenNow,
          deliveryVehicleType: result.deliveryVehicleType,
        });
        lastValidQuoteRef.current = { inputKey: quoteInputKey, value: result };
        setQuoteState({ inputKey: quoteInputKey, value: result, error: null, loading: false });
      })
      .catch((error) => {
        if (cancelled) return;
        // Solo se mantiene un importe que corresponde a los mismos datos del pedido.
        setQuoteState({
          inputKey: quoteInputKey,
          value: previousQuote,
          error: getApiErrorMessage(error),
          loading: false,
        });
      });

    return () => {
      cancelled = true;
    };
  }, [quoteInput, quoteInputKey, quoteNonce, scheduleKey]);

  // El comprobante se emite por el valor total de la venta (el saldo es un medio de
  // pago, no un descuento): esto es lo que compara SUNAT contra el umbral.
  const invoiceTotal = quote ? quote.grandTotal + quote.walletAmount : 0;
  // La boleta pide DNI a partir del umbral SUNAT (el backend lo revalida).
  const boletaNeedsDni =
    receipts.mode !== 'INTERNAL_ONLY' &&
    documentType === 'BOLETA' &&
    invoiceTotal >= invoicing.boletaDniThreshold;

  const onlineLabel = 'Tarjetas';
  const depositPlan = quote?.paymentPlan === 'DEPOSIT_BALANCE';
  const paymentMethodAvailable =
    paymentMethod === 'ONLINE'
      ? onlinePayments.onlineEnabled
      : paymentMethod === 'YAPE'
        ? localPayments.yapeEnabled
        : localPayments.plinEnabled;
  /*
   * Si el medio elegido deja de estar disponible se cae al primero que si lo
   * este. Antes se caia siempre a tarjeta, que sin pasarela configurada no se
   * ofrece: el cliente quedaba con un medio invisible seleccionado.
   */
  useEffect(() => {
    if (isQuoting) return;
    const available: Array<'ONLINE' | 'YAPE' | 'PLIN'> = [
      ...(onlinePayments.onlineEnabled ? (['ONLINE'] as const) : []),
      ...(localPayments.yapeEnabled ? (['YAPE'] as const) : []),
      ...(localPayments.plinEnabled ? (['PLIN'] as const) : []),
    ];
    if (available.length > 0 && !available.includes(paymentMethod)) {
      setPaymentMethod(available[0]);
    }
  }, [
    localPayments.plinEnabled,
    localPayments.yapeEnabled,
    onlinePayments.onlineEnabled,
    paymentMethod,
    depositPlan,
    quote,
    isQuoting,
  ]);

  if (inlineCulqiOrder)
    return <CulqiCheckoutPage embeddedOrderNumber={inlineCulqiOrder} />;

  if (items.length === 0) {
    if (isCheckingPending || isPaying || isRedirecting.current) return <ModuleLoader />;
    if (!pending) return <Navigate to={ROUTES.cart} replace />;
    /*
     * Es la pantalla a la que vuelve quien pulsa "atras" en la pasarela: el pedido
     * ya se creo y el carrito se vacio al crearlo. Sin el aviso, esto se leia como
     * "he perdido mi compra" cuando en realidad el pedido sigue vivo esperando pago.
     */
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <PendingOrderBanner
          pending={pending}
          onResolved={dismissPending}
          recoveryError={recoveryError}
          onRetry={retryRecovery}
          onResume={(checkoutUrl) => {
            if (pending?.payment?.provider === 'culqi') {
              setInlineCulqiOrder(pending.order.orderNumber);
              return;
            }
            const target = new URL(checkoutUrl, window.location.origin);
            if (target.origin === window.location.origin)
              navigate(`${target.pathname}${target.search}${target.hash}`, { replace: true });
            else window.location.replace(checkoutUrl);
          }}
        />
        <div className="grid justify-items-center gap-4 text-center">
          <p className="text-ink-muted">
            No hay nada más que pagar aquí: tus productos están en el pedido de arriba.
          </p>
          <Button variant="outline" onClick={() => navigate(ROUTES.menu)}>
            Ver el menú
          </Button>
        </div>
      </div>
    );
  }

  /** Relanza la cotizacion sin que cambie `quoteInput` (ver `quoteNonce`). */
  const retryQuote = () => setQuoteNonce((current) => current + 1);

  const handleApplyCoupon = () => {
    const code = couponInput.trim().toUpperCase();
    // Aplicar con el campo vacio es como se quita un cupon a mano. El `return` temprano
    // de antes dejaba pegado el codigo que el backend acababa de rechazar, y como el
    // cupon se persiste, ni recargar desbloqueaba.
    setCouponInput(code);
    setAppliedCoupon(code || null);
    // Reaplicar el mismo codigo no cambia `quoteInput`: sin esto "Aplicar" no hacia nada.
    retryQuote();
  };

  const handleRemoveCoupon = () => {
    setCouponInput('');
    setAppliedCoupon(null);
    retryQuote();
  };

  const handlePay = async () => {
    if (purchaseAttempt) {
      await submitPurchase(purchaseAttempt);
      return;
    }
    if (!terms || termsLoadError || !termsAccepted) {
      setTermsIssue(
        termsLoadError
          ? 'No pudimos cargar las condiciones. Reintenta para continuar.'
          : 'Acepta los términos y condiciones antes de confirmar el pedido.',
      );
      document
        .getElementById('checkout-terms')
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      document.getElementById('checkout-terms-checkbox')?.focus({ preventScroll: true });
      return;
    }
    const recipientError = isGift && gift.recipientName.trim().length < 2
      ? 'Escribe el nombre de la persona que recibirá el regalo.'
      : undefined;
    setGiftError(recipientError);
    if (recipientError) {
      revealCheckoutSection('checkout-contact');
      giftRecipientRef.current?.focus({ preventScroll: true });
      return;
    }
    const placeInput = buildPlaceInput();
    if (
      isPaying ||
      isQuoting ||
      quoteError ||
      !placeInput ||
      !quote?.meetsMinimum ||
      (quote.grandTotal > 0 && !paymentMethodAvailable)
    )
      return;

    const validContactPhone = user ? /^[0-9+\s-]{6,20}$/.test(contactPhone.trim()) : /^\d{9}$/.test(guestContactPhone);
    const errors = {
      ...(!user && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contactEmail.trim())
        ? { email: 'Ingresa un correo electrónico válido.' }
        : {}),
      ...(contactName.trim().length < 2
        ? { name: 'Escribe el nombre de quien recibirá el pedido.' }
        : {}),
      ...(!validContactPhone
        ? { phone: user ? 'Ingresa un teléfono válido de 6 a 20 dígitos.' : 'Ingresa un celular peruano de 9 dígitos.' }
        : {}),
    };
    setContactErrors(errors);
    if (Object.keys(errors).length) {
      revealCheckoutSection('checkout-contact');
      // El scroll llevaba a la seccion pero no al campo: sin foco, quien va con teclado
      // o lector de pantalla se quedaba sin saber cual de los dos hay que corregir.
      (errors.name ? contactNameRef : errors.email ? contactEmailRef : contactPhoneRef).current?.focus({ preventScroll: true });
      return;
    }

    // Comprobante: la factura exige un RUC valido y razon social; la boleta pide DNI a
    // partir del umbral SUNAT. El backend revalida todo antes de crear el pedido.
    const billingIssue =
      receipts.mode === 'INTERNAL_ONLY'
        ? null
        : documentType === 'FACTURA'
          ? !isValidRuc(ruc)
            ? 'Ingresa un RUC válido (11 dígitos, empieza en 10/20).'
            : razonSocial.trim().length < 3
              ? 'Ingresa la razón social.'
              : null
          : boletaNeedsDni && !boletaDni.trim()
            ? `Para una boleta de ${formatCurrency(invoiceTotal)} necesitamos tu DNI.`
            : boletaNeedsDni && !isValidDni(boletaDni)
              ? 'El DNI debe tener 8 dígitos.'
              : null;
    setBillingError(billingIssue);
    if (billingIssue) {
      revealCheckoutSection('checkout-billing');
      const invalidBillingField =
        documentType === 'FACTURA' ? (isValidRuc(ruc) ? razonSocialRef : rucRef) : boletaDniRef;
      invalidBillingField.current?.focus({ preventScroll: true });
      return;
    }

    try {
      const attempt = beginCheckoutAttempt(user?.id ?? null, placeInput, items);
      setPurchaseAttempt(attempt);
      await submitPurchase(attempt);
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    }
  };

  async function submitPurchase(attempt: CheckoutAttempt) {
    if (isPaying || attempt.userId !== (user?.id ?? null)) return;
    setIsPaying(true);
    try {
      const order = await checkoutApi.place(attempt.input, attempt.key);
      isRedirecting.current = true;
      dispatch(consumePurchasedItems(attempt.items));
      // El pedido ya reservó los productos: espera a que el carrito vacío se
      // sincronice antes de entrar a Culqi para no restaurarlo al volver atrás.
      await flushCustomerWorkspace();
      forgetCheckoutAttempt();
      setPurchaseAttempt(null);
      localStorage.removeItem(DRAFT_STORAGE);
      if (order.status === 'PENDING_PAYMENT') rememberPendingOrder(order.orderNumber);
      if (order.checkoutUrl && order.status === 'PENDING_PAYMENT') {
        if (order.provider === 'culqi') {
          // Culqi usa un modal dentro de esta misma pantalla. No cambiamos de
          // ruta ni recargamos el checkout, así el cliente ve una sola transición.
          setInlineCulqiOrder(order.orderNumber);
          return;
        }
        const checkoutUrl = withGuestOrderToken(order.checkoutUrl, order.orderNumber) ?? order.checkoutUrl;
        // Culqi vive en una ruta propia de la misma aplicación. Navegar dentro
        // del router evita recargar todo el checkout y deja que el modal se abra
        // sin mostrar una segunda pantalla intermedia.
        const target = new URL(checkoutUrl, window.location.origin);
        if (target.origin === window.location.origin)
          navigate(`${target.pathname}${target.search}${target.hash}`, { replace: true });
        else window.location.replace(checkoutUrl);
      } else navigate(`${ROUTES.checkoutSuccess}?pedido=${order.orderNumber}`);
    } catch (error) {
      isRedirecting.current = false;
      // A transport error or a 5xx can arrive after COMMIT: keep the frozen purchase.
      const status = axios.isAxiosError(error) ? error.response?.status : undefined;
      const code = axios.isAxiosError(error) ? error.response?.data?.code : undefined;
      if (
        (status && status >= 400 && status < 500 && ![408, 409, 429].includes(status)) ||
        code === 'TERMS_CHANGED' || code === 'PRICE_CHANGED'
      ) {
        forgetCheckoutAttempt();
        setPurchaseAttempt(null);
      }
      if (code === 'PRICE_CHANGED') setQuoteNonce((value) => value + 1);
      void refreshTerms();
      toast.error(getApiErrorMessage(error));
    } finally {
      setIsPaying(false);
    }
  }

  const missingDestination =
    (deliveryType === 'DELIVERY' && (!address || !branchId)) ||
    (deliveryType === 'PICKUP' && (!branchId || pickupBranch?.id !== branchId));
  const payingMobile = paymentMethod === 'YAPE' || paymentMethod === 'PLIN';
  const selectedLocal =
    paymentMethod === 'YAPE'
      ? {
          name: 'Yape',
          phone: localPayments.yapePhone,
          recipient: localPayments.yapeRecipient,
          qr: localPayments.yapeQrImageUrl,
        }
      : {
          name: 'Plin',
          phone: localPayments.plinPhone,
          recipient: localPayments.plinRecipient,
          qr: localPayments.plinQrImageUrl,
        };

  const itemCount = items.reduce((total, item) => total + item.quantity, 0);
  // Antes de elegir destino solo mostramos productos; envío y descuentos los valida el servidor.
  const productsSubtotal = items.reduce((total, item) => total + item.lineTotal, 0);
  const missingForMinimum = quote
    ? Math.max(0, quote.minimumOrder - (quote.productSubtotal ?? quote.subtotal))
    : 0;
  /** Primera cotizacion en vuelo: todavia no hay ningun importe que ensenar. */
  const isFirstQuote = isQuoting && !quote;
  const updateCheckoutQuantity = (id: string, quantity: number) => {
    const item = items.find((entry) => entry.id === id);
    if (
      !item ||
      item.designQuoteId ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > 20 ||
      quantity === item.quantity ||
      isPaying ||
      isQuoting
    )
      return;
    // La cantidad cambió: el importe anterior deja de servir para confirmar.
    setQuoteState(null);
    dispatch(updateItemQuantity({ id, quantity }));
  };

  const blockReason: BlockReason | null = missingDestination
    ? deliveryType === 'DELIVERY'
      ? 'falta_direccion'
      : 'falta_local'
    : deliveryReferenceError
      ? 'referencia_invalida'
      : quoteError
        ? 'error_cotizacion'
        : noCarFleet
          ? 'sin_auto'
        : schedulePending
          ? 'falta_horario'
          : !quote
            ? isFirstQuote
              ? null
              : 'error_cotizacion'
            : !quote.meetsMinimum
              ? 'bajo_minimo'
              : experience && experience.brief.trim().length < 10
                ? 'falta_experiencia'
                : quote.grandTotal > 0 && !paymentMethodAvailable
                  ? 'falta_pago'
                  : null;

  const scrollToSection = (id: string) => {
    revealCheckoutSection(id);
  };

  /*
   * Los textos van cortos a proposito: en la barra fija comparten 328 px con el boton a
   * 360 px de ancho. El icono se reserva para el CTA del aside, que si tiene sitio.
   */
  const blockAction: BlockAction | null = blockReason
    ? {
        falta_direccion: {
          value: 'Falta tu dirección',
          label: 'Elegir dirección',
          desktopLabel: 'Ir a dirección',
          icon: <MapPin className="size-4" />,
          run: () => scrollToSection('checkout-destination'),
        },
        falta_local: {
          value: 'Falta elegir local',
          label: 'Elegir local',
          desktopLabel: 'Ir a locales',
          icon: <Store className="size-4" />,
          run: () => scrollToSection('checkout-destination'),
        },
        falta_horario: {
          value: 'Falta elegir horario',
          label: 'Elegir horario',
          desktopLabel: 'Elegir horario',
          icon: <CalendarClock className="size-4" />,
          run: () => scrollToSection('checkout-schedule'),
        },
        sin_auto: {
          value: 'Auto no disponible',
          label: 'Cambiar a recojo',
          desktopLabel: 'Cambiar a recojo en taller',
          icon: <Store className="size-4" />,
          run: () => {
            setDeliveryType('PICKUP');
            scrollToSection('checkout-destination');
          },
        },
        referencia_invalida: {
          value: 'Revisa la referencia',
          label: 'Referencia',
          desktopLabel: 'Revisar referencia',
          icon: <MapPin className="size-4" />,
          run: () => {
            scrollToSection('checkout-destination');
            document.getElementById('checkout-address-reference')?.focus({ preventScroll: true });
          },
        },
        bajo_minimo: {
          value: `Te faltan ${formatCurrency(missingForMinimum)}`,
          label: 'Completar mínimo',
          desktopLabel: 'Completar pedido mínimo',
          icon: <Utensils className="size-4" />,
          run: () => {
            if (quote) setMinimumDialog({ minimumOrder: quote.minimumOrder });
          },
        },
        error_cotizacion: {
          value: 'No pudimos calcular',
          label: 'Reintentar',
          icon: <RefreshCw className="size-4" />,
          run: retryQuote,
        },
        falta_experiencia: {
          value: 'Describe tu idea para el QR',
          label: 'Completar idea',
          icon: <Tag className="size-4" />,
          run: () => scrollToSection('checkout-experience'),
        },
        falta_pago: {
          value: 'Elige cómo pagar',
          label: 'Elegir pago',
          icon: <CreditCard className="size-4" />,
          run: () => scrollToSection('checkout-payment'),
        },
      }[blockReason]
    : null;

  /*
   * Etiqueta de confirmacion compartida: la barra fija decia "Continuar al pago" aunque
   * el saldo cubriera todo el pedido. La version compacta se queda sin el importe porque
   * la propia barra ya lo muestra al lado.
   */
  const payLabel =
    quote?.grandTotal === 0
      ? 'Pagar con mi saldo'
      : payingMobile
        ? `Continuar con ${selectedLocal.name}`
        : `${depositPlan ? 'Pagar anticipo' : 'Pagar'} ${quote ? formatCurrency(depositPlan ? (quote.depositAmount ?? 0) : quote.grandTotal) : ''}`;
  const payLabelCompact =
    quote?.grandTotal === 0
      ? 'Pagar con saldo'
      : payingMobile
        ? `Continuar con ${selectedLocal.name}`
        : depositPlan
          ? 'Pagar anticipo'
          : 'Pagar en línea';
  const payIcon =
    quote?.grandTotal === 0 ? (
      <Wallet className="size-4" />
    ) : payingMobile ? (
      <Smartphone className="size-4" />
    ) : (
      <CreditCard className="size-4" />
    );
  const totalLabel = schedulePending
    ? 'Total estimado'
    : quote?.grandTotal === 0
      ? 'Total'
      : depositPlan
        ? 'Total del pedido'
        : payingMobile
          ? `A pagar con ${selectedLocal.name}`
          : 'A pagar en línea';
  const paymentLabel =
    quote?.grandTotal === 0
      ? 'Con mi saldo'
      : payingMobile
        ? selectedLocal.name
        : onlineLabel;
  const cakeDeliveryFee = quote?.cakeDeliveryFee ?? 0;
  const baseDeliveryFee = quote ? Math.max(0, quote.deliveryFee - cakeDeliveryFee) : 0;
  const destinationSummary =
    deliveryType === 'PICKUP'
      ? pickupBranch
        ? `${pickupBranch.name} · ${pickupBranch.addressLine}`
        : 'Local de recojo pendiente'
      : address
        ? [address.label, address.line1].filter(Boolean).join(' · ')
        : 'Dirección de entrega pendiente';

  const summaryLines: SummaryLine[] = quote
    ? [
        { label: 'Productos', value: formatCurrency(quote.productSubtotal ?? quote.subtotal) },
        ...(quote.experience
          ? [{ label: quote.experience.name, value: formatCurrency(quote.experience.price) }]
          : []),
        {
          label:
            deliveryType === 'DELIVERY'
              ? quote.deliveryVehicleType === 'CAR'
                ? 'Entrega en auto'
                : 'Delivery'
              : 'Recojo en taller',
          value:
            baseDeliveryFee === 0
              ? deliveryType === 'PICKUP'
                ? 'Sin costo'
                : 'Gratis'
              : formatCurrency(baseDeliveryFee),
        },
        ...(cakeDeliveryFee > 0
          ? [{ label: 'Manejo especial de torta', value: formatCurrency(cakeDeliveryFee) }]
          : []),
        ...(quote.discountTotal > 0
          ? [
              {
                label: 'Descuentos',
                value: `-${formatCurrency(quote.discountTotal)}`,
                tone: 'positive' as const,
              },
            ]
          : []),
        ...(quote.walletAmount > 0
          ? [
              {
                label: 'Saldo aplicado',
                value: `-${formatCurrency(quote.walletAmount)}`,
                tone: 'positive' as const,
              },
            ]
          : []),
        ...(quote.paymentPlan === 'DEPOSIT_BALANCE'
          ? [
              { label: 'Anticipo (50%)', value: formatCurrency(quote.depositAmount ?? 0) },
              { label: 'Saldo antes de entrega', value: formatCurrency(quote.balanceAmount ?? 0) },
            ]
          : []),
      ]
    : [];

  // La misma acción valida los datos y confirma desde escritorio o móvil.
  const confirmOrReveal = () => {
    if (isPaying || isQuoting) return;
    if (blockAction) {
      blockAction.run();
      return;
    }
    void handlePay();
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    confirmOrReveal();
  };

  return (
    <div className="mx-auto w-full max-w-[var(--content-max-width)] px-4 pb-28 pt-5 sm:px-6 sm:pt-7 lg:px-[var(--content-gutter)] lg:pb-12">
      <h1 className="mb-5 text-[24px] font-bold text-ink">Finaliza tu pedido</h1>
      <div className="mb-4 sm:hidden">
        <p className="text-xs font-semibold text-ink-muted">Paso 2 de 3 <span className="mx-1 text-line">·</span> Checkout</p>
      </div>
      <div className="hidden sm:block">
        <CheckoutStepper current={1} className="mb-5 max-w-xl sm:mb-7" />
      </div>
      <PendingOrderBanner
        pending={pending}
        onResolved={dismissPending}
        recoveryError={recoveryError}
        onRetry={retryRecovery}
        onResume={(checkoutUrl) => {
          if (pending?.payment?.provider === 'culqi') {
            setInlineCulqiOrder(pending.order.orderNumber);
            return;
          }
          const target = new URL(checkoutUrl, window.location.origin);
          if (target.origin === window.location.origin)
            navigate(`${target.pathname}${target.search}${target.hash}`, { replace: true });
          else window.location.replace(checkoutUrl);
        }}
      />
      {cartPricesChanged && (
        <Callout tone="warning" size="sm" className="mb-4">
          Actualizamos el precio de tus productos. Revisa el detalle antes de pagar.
        </Callout>
      )}
      {purchaseAttempt && (
        <div role="alert" className="mb-5 rounded-card border border-amber-300 bg-amber-50 p-4">
          <p>
            La confirmación anterior quedó pendiente de respuesta. Recupera esa misma compra antes
            de iniciar otra. Los cambios posteriores de tu carrito se conservarán.
          </p>
          <Button
            className="mt-3"
            isLoading={isPaying}
            onClick={() => void submitPurchase(purchaseAttempt)}
          >
            Recuperar compra anterior
          </Button>
        </div>
      )}

      {/* El contenedor de la rejilla ES el formulario: asi Enter confirma, el teclado
          movil ofrece tecla de accion y el navegador tiene contexto de autorrelleno,
          sin reindentar el arbol. La barra fija queda fuera a proposito (su boton no
          envia: pasa por `confirmOrReveal`). */}
      {/* Resumen compacto: el detalle completo vive en un modal para que Entrega sea
          la primera decisión visible y no quede debajo de las referencias visuales. */}
      <section
        aria-label="Resumen del pedido"
        className="mb-5 overflow-hidden rounded-[20px] border border-brand-200 bg-white lg:hidden"
      >
        <button
          type="button"
          onClick={() => setIsSummaryOpen(true)}
          aria-label="Resumen del pedido"
          className="flex min-h-[88px] w-full items-center gap-3 px-4 py-3 text-left"
        >
          {pricedItems[0] && (
            <ResponsiveImage
              src={pricedItems[0].imageUrl || '/images/cakes/custom.svg'}
              sizes={CART_ITEM_THUMBNAIL_SIZES}
              variant="thumbnail"
              alt=""
              className="size-14 shrink-0 rounded-xl bg-surface-muted object-cover"
            />
          )}
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-bold leading-5 text-ink">
              Tu pedido <span className="text-xs font-normal text-ink-muted">· {itemCount} {itemCount === 1 ? 'producto' : 'productos'}</span>
            </span>
            {pricedItems[0] && (
              <span className="mt-1 block truncate text-xs leading-5 text-ink-muted">
                {pricedItems[0].name} · {pricedItems[0].variantName}
              </span>
            )}
            <span className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-brand-700">
              Ver detalles <ChevronRight className="size-3.5" />
            </span>
          </span>
          <span className="shrink-0 text-right text-[16px] font-bold text-brand-700" aria-live="polite">
            {formatCurrency(quote ? quote.grandTotal : productsSubtotal)}
          </span>
        </button>
      </section>

      <form
        onSubmit={handleSubmit}
        noValidate
        className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(340px,.85fr)] lg:gap-7"
      >
        <div className="checkout-fields grid min-w-0 divide-y divide-line rounded-[24px] border border-line bg-white px-4 sm:px-5 lg:gap-4 lg:divide-y-0 lg:rounded-none lg:border-0 lg:bg-transparent lg:px-0">
          {quoteError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 lg:hidden"
            >
              <p>{quoteError}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" isLoading={isQuoting} onClick={retryQuote}>
                  Reintentar
                </Button>
                {appliedCoupon && (
                  <Button size="sm" variant="ghost" onClick={handleRemoveCoupon}>
                    Quitar cupón y recalcular
                  </Button>
                )}
              </div>
            </div>
          )}

          <CheckoutSection title="Entrega" number={1} icon={CalendarClock}>
            <div className="mb-3 flex min-h-12 items-center justify-between gap-3 rounded-xl bg-surface-muted px-3 text-sm font-semibold lg:hidden">
              {requiresSchedule || serviceMode === 'SCHEDULED' || branchClosed
                ? deliveryType === 'PICKUP' ? 'Recojo programado' : 'Entrega programada'
                : deliveryType === 'PICKUP' ? 'Recojo lo antes posible' : 'Entrega lo antes posible'}
              <CheckCircle2 className="size-5 shrink-0 text-brand-700" aria-hidden="true" />
            </div>
            <div className="divide-y divide-line rounded-[20px] border border-line px-3 lg:rounded-none lg:border-0 lg:px-0">
              <CheckoutEditableRow
                id="checkout-destination"
                title="Dirección o recojo"
                summary={destinationSummary}
                icon={MapPin}
              >
                <FormStack spacing={2.5}>
                  <ChoiceGroup
                    ariaLabel="Cómo quieres recibirlo"
                    value={deliveryType}
                    onChange={setDeliveryType}
                    className="flex-col sm:flex-row"
                    options={[
                      {
                        value: 'DELIVERY',
                        label: needsCar ? 'Entrega en auto' : 'Delivery',
                        icon: <MapPin className="size-4" />,
                      },
                      {
                        value: 'PICKUP',
                        label: 'Recojo en taller',
                        icon: <Store className="size-4" />,
                      },
                    ]}
                  />

                  <CheckoutDestinationPicker
                    deliveryLabel={needsCar ? 'Entrega en auto' : 'Delivery'}
                    deliveryType={deliveryType}
                    address={deliveryType === 'DELIVERY' ? address : null}
                    pickupBranch={
                      deliveryType === 'PICKUP' && pickupBranch?.id === branchId
                        ? pickupBranch
                        : null
                    }
                    branchId={branchId}
                    deliveryFee={quote?.deliveryFee}
                    cakeDeliveryFee={quote?.cakeDeliveryFee}
                    extraDeliveryFee={quote?.extraDeliveryFee}
                    deliveryFeeLoading={isFirstQuote}
                    onReferenceChange={(reference) => {
                      if (address) setAddress({ ...address, reference });
                    }}
                    onDelivery={selectDelivery}
                    onPickup={selectPickup}
                    onCoverageInvalid={() => setBranch(null)}
                    onChangeAddress={() => {
                      setAddress(null);
                      setBranch(null);
                    }}
                    onChangePickup={() => setBranch(null)}
                    onOpenMap={openLocationModal}
                  />
                  {needsCar && deliveryType === 'DELIVERY' && (
                    <p role="note" className="text-xs text-ink-muted">
                      Entrega en auto para cuidar tu torta. Costo según dirección.
                    </p>
                  )}
                  {deliveryType === 'DELIVERY' && savedAddresses.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      <span className="w-full text-xs font-semibold text-ink-muted">
                        Tus direcciones guardadas
                      </span>
                      {savedAddresses.map((saved) => (
                        <button
                          key={saved.id}
                          type="button"
                          onClick={() => void chooseSavedAddress(saved)}
                          className={cn(
                            'rounded-field border px-3 py-1.5 text-xs font-semibold',
                            address?.id === saved.id
                              ? 'border-brand-600 bg-brand-50 text-brand-700'
                              : 'border-line bg-white text-ink-muted',
                          )}
                        >
                          {saved.label} · {saved.line1}
                        </button>
                      ))}
                    </div>
                  )}
                </FormStack>
              </CheckoutEditableRow>

              <CheckoutEditableRow
                id="checkout-schedule"
                title={deliveryType === 'PICKUP' ? 'Cuándo recoger' : 'Fecha y horario de entrega'}
                summary={
                  slotId && currentSlots.find((slot) => slot.id === slotId)
                    ? formatDate(currentSlots.find((slot) => slot.id === slotId)!.startsAt)
                    : requiresSchedule || serviceMode === 'SCHEDULED' || branchClosed
                      ? 'Elegir fecha y horario'
                      : 'Lo antes posible'
                }
                icon={CalendarClock}
              >
                <FormStack spacing={2.5}>
                  {branchClosed && (
                    <Callout tone="info" size="sm" icon={CalendarClock}>
                      El local está cerrado. Elige una fecha y horario para reservar.
                    </Callout>
                  )}
                  {requiresSchedule && minimumLeadHours > 0 && !noCarFleet && (
                    <p className="text-xs leading-5 text-ink-muted">
                      Pide con {minimumLeadHours} horas de anticipación. Todos los productos se
                      entregan juntos.
                    </p>
                  )}
                  {!requiresSchedule && (
                    <ChoiceGroup
                      ariaLabel="Cuándo lo quieres"
                      value={serviceMode}
                      onChange={(mode) => {
                        setServiceMode(mode);
                        if (mode === 'ASAP') {
                          setSlotId(null);
                          setSlotsNotice('');
                        }
                      }}
                      className="flex-col sm:flex-row"
                      options={[
                        {
                          value: 'ASAP' as const,
                          label: 'Lo antes posible',
                          disabled: branchClosed,
                          icon: <Clock3 className="size-4" />,
                        },
                        {
                          value: 'SCHEDULED' as const,
                          label: deliveryType === 'PICKUP' ? 'Programar recojo' : 'Programar entrega',
                          icon: <CalendarClock className="size-4" />,
                        },
                      ]}
                    />
                  )}

                  {readyStockOnly && serviceMode === 'SCHEDULED' && hasPreferredSlot && (
                    <p className="rounded-field border border-brand-100 bg-brand-50 px-3 py-2 text-xs leading-5 text-brand-900">
                      Elegiste un horario programado para este producto preparado. Para recogerlo sin fecha ni franja, selecciona «Lo antes posible».
                    </p>
                  )}

                  {(requiresSchedule || serviceMode === 'SCHEDULED') &&
                    (!branchId ? (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-brand-100 bg-brand-50/35 p-4">
                        <div>
                          <p className="text-sm font-bold text-ink">
                            Primero elige dónde recibirás tu pedido
                          </p>
                          <CardDescription>
                            Así podremos mostrarte las fechas y horarios con cupo.
                          </CardDescription>
                        </div>
                        <button
                          type="button"
                          onClick={() => scrollToSection('checkout-destination')}
                          className="min-h-10 rounded-field border border-brand-200 bg-white px-3 text-xs font-bold text-brand-700 transition-colors hover:bg-brand-50"
                        >
                          Elegir destino
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {slotsNotice && !checkingSlots && (
                          <p
                            role="status"
                            className="rounded-field border border-amber-200 bg-amber-50 p-3 text-sm leading-6 text-amber-900"
                          >
                            {slotsNotice}
                          </p>
                        )}
                        {slotsRefreshError && sameSlotsInput && (
                          <div
                            role="status"
                            className="rounded-field border border-amber-200 bg-amber-50 p-3 text-sm leading-6 text-amber-900"
                          >
                            No pudimos actualizar los horarios. Se conserva tu elección de la última
                            consulta.{' '}
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={checkingSlots}
                              onClick={() => setSlotsRetry((count) => count + 1)}
                            >
                              Reintentar actualización
                            </Button>
                          </div>
                        )}
                        {noCarFleet ? (
                          <Callout tone="warning" size="sm" icon={Store}>
                            <div className="space-y-2">
                              <p className="font-bold">Entrega en auto no disponible</p>
                              <p className="text-xs leading-5">
                                Este taller no tiene un vehículo en auto configurado. Elige recojo
                                en taller o cambia de sede para continuar.
                              </p>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setDeliveryType('PICKUP');
                                  scrollToSection('checkout-destination');
                                }}
                              >
                                Cambiar a recojo en taller
                              </Button>
                            </div>
                          </Callout>
                        ) : (
                          <DeliverySlotCalendar
                            deliveryType={deliveryType}
                            emptyMessage={slotsReason}
                            id="slot"
                            slots={currentSlots}
                            value={slotId}
                            onChange={(value) => {
                              setSlotId(value);
                              setSlotsNotice('');
                            }}
                            loading={checkingSlots && (!sameSlotsInput || slotsError)}
                            refreshing={checkingSlots && sameSlotsInput && !slotsError}
                            loadError={slotsError}
                            onRetry={() => setSlotsRetry((count) => count + 1)}
                          />
                        )}
                        <p className="text-xs leading-5 text-ink-muted">
                          El cupo se reserva al crear el pedido.
                        </p>
                      </div>
                    ))}
                </FormStack>
              </CheckoutEditableRow>
            </div>
          </CheckoutSection>

          <CheckoutSection title="Tus datos" number={2} icon={UserRound}>
            <section
              id="checkout-contact"
              aria-label="Datos de contacto"
              className="scroll-mt-20 pb-4"
            >
              {!user && (
                <div className="mb-4 rounded-field border border-brand-200 bg-brand-50/60 px-3 py-3 text-sm">
                  <p className="font-semibold text-ink">Comprar como invitado</p>
                  <p className="mt-1 text-xs leading-5 text-ink-muted">Completa tus datos y recibirás un enlace seguro para seguir el pedido.</p>
                  <Link to={ROUTES.login} state={{ from: ROUTES.checkout }} className="mt-2 inline-flex font-semibold text-brand-700 underline">¿Ya tienes cuenta? Inicia sesión</Link>
                </div>
              )}
              <FormGrid>
                <Input
                  ref={contactNameRef}
                  name="contactName"
                  label="Nombre"
                  value={contactName}
                  onChange={(event) => {
                    setContactName(event.target.value);
                    setContactErrors((current) => ({ ...current, name: undefined }));
                  }}
                  placeholder="Para quien es el pedido"
                  autoComplete="name"
                  error={contactErrors.name}
                />
                <Input
                  ref={contactPhoneRef}
                  name="contactPhone"
                  label="Teléfono"
                  value={contactPhone}
                  onChange={(event) => {
                    setContactPhone(event.target.value);
                    setContactErrors((current) => ({ ...current, phone: undefined }));
                  }}
                  placeholder="999 888 777"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  error={contactErrors.phone}
                />
              </FormGrid>
              {!user && (
                <div className="mt-3">
                  <Input
                    ref={contactEmailRef}
                    name="contactEmail"
                    label="Correo electrónico"
                    value={contactEmail}
                    onChange={(event) => {
                      setContactEmail(event.target.value);
                      setContactErrors((current) => ({ ...current, email: undefined }));
                    }}
                    placeholder="tu@correo.com"
                    type="email"
                    autoComplete="email"
                    error={contactErrors.email}
                  />
                  <p className="mt-1 text-xs text-ink-muted">Te enviaremos el enlace seguro para consultar tu pedido.</p>
                </div>
              )}
              <div className="mt-3">
                <Checkbox
                  checked={whatsappOptIn}
                  disabled={!whatsappContactAvailable}
                  onChange={(event) => setWhatsappOptIn(event.target.checked)}
                  label="Avisos del pedido por WhatsApp (opcional)"
                />
                {!whatsappContactAvailable && user && (
                  <p className="ml-8 mt-1 text-xs text-ink-muted">
                    Para activar estos avisos,{' '}
                    <Link
                      to={ROUTES.accountProfile}
                      className="font-semibold text-brand-700 underline"
                    >
                      agrega tu celular en Mi perfil
                    </Link>
                    .
                  </p>
                )}
                {!whatsappContactAvailable && !user && (
                  <p className="ml-8 mt-1 text-xs text-ink-muted">Usaremos el celular del pedido solo si aceptas recibir avisos.</p>
                )}
              </div>
            </section>

            <section aria-label="Regalo" className="my-4 rounded-[20px] border border-line p-3">
              <label className="flex min-h-11 cursor-pointer items-center gap-3">
                <Gift className="size-5 shrink-0 text-brand-800" aria-hidden="true" />
                <span className="min-w-0 flex-1 text-base font-semibold text-ink">
                  ¿Es un regalo?
                </span>
                <input
                  type="checkbox"
                  aria-label="Es un regalo"
                  className="size-4 shrink-0 accent-brand-700"
                  checked={isGift}
                  onChange={(event) => {
                    const enabled = event.target.checked;
                    setIsGift(enabled);
                    if (!enabled) setGiftError(undefined);
                  }}
                />
              </label>
              {isGift && (
                <div className="mt-3 space-y-3 border-t border-line pt-4">
                  <Input
                    ref={giftRecipientRef}
                    id="gift-recipient-name"
                    label="Nombre del destinatario"
                    maxLength={120}
                    value={gift.recipientName}
                    error={giftError}
                    onChange={(event) => {
                      setGift({ ...gift, recipientName: event.target.value });
                      if (giftError) setGiftError(undefined);
                    }}
                  />
                  <Input
                    label="Teléfono del destinatario (para coordinar la entrega)"
                    maxLength={30}
                    value={gift.recipientPhone}
                    onChange={(event) => setGift({ ...gift, recipientPhone: event.target.value })}
                  />
                  <Textarea
                    label="Dedicatoria del regalo"
                    maxLength={500}
                    value={gift.message}
                    onChange={(event) => setGift({ ...gift, message: event.target.value })}
                  />
                  <label className="flex min-h-11 items-center gap-3">
                    <input
                      type="checkbox"
                      checked={gift.hidePrices}
                      onChange={(event) => setGift({ ...gift, hidePrices: event.target.checked })}
                    />
                    Ocultar precios en la ficha del destinatario
                  </label>
                  <p className="text-xs text-ink-muted">
                    Los avisos de compra siguen llegando a tu cuenta. Podrás compartir una ficha del
                    regalo sin tus datos de pago.
                  </p>
                </div>
              )}
            </section>
            {(hasKitchenItems || deliveryType === 'DELIVERY') && (
              <CheckoutEditableRow title="Indicaciones (opcional)" bordered icon={MessageSquareText}>
                <FormGrid>
                  {hasKitchenItems && (
                    <Textarea
                      rows={3}
                      label="Indicaciones para cocina"
                      value={kitchenNotes}
                      onChange={(event) => setKitchenNotes(event.target.value)}
                      placeholder="Texto en la torta, acabado o empaque…"
                      maxLength={250}
                    />
                  )}
                  {deliveryType === 'DELIVERY' && (
                    <Textarea
                      rows={3}
                      label="Indicaciones adicionales para la entrega (opcional)"
                      value={deliveryNotes}
                      onChange={(event) => setDeliveryNotes(event.target.value)}
                      placeholder="Ej. llamar al llegar o dejar en recepción"
                      maxLength={250}
                    />
                  )}
                </FormGrid>
              </CheckoutEditableRow>
            )}
            {receipts.mode !== 'INTERNAL_ONLY' && (
              <CheckoutEditableRow
                id="checkout-billing"
                bordered
                title="Comprobante de pago"
                summary={
                  documentType === 'FACTURA' ? `Factura · ${ruc || 'Completar RUC'}` : 'Boleta'
                }
                icon={ReceiptText}
              >
                <FormStack spacing={2.5}>
                  <ChoiceGroup
                    ariaLabel="Tipo de comprobante"
                    value={documentType}
                    onChange={(type) => {
                      setDocumentType(type);
                      setBillingError(null);
                    }}
                    className="flex-col sm:flex-row"
                    options={[
                      { value: 'BOLETA', label: 'Boleta' },
                      { value: 'FACTURA', label: 'Factura' },
                    ]}
                  />
                  {documentType === 'FACTURA' && (
                    <FormStack>
                      <Input
                        ref={rucRef}
                        name="ruc"
                        label="RUC"
                        value={ruc}
                        onChange={(event) => {
                          setRuc(event.target.value.replace(/\D/g, '').slice(0, 11));
                          setBillingError(null);
                        }}
                        placeholder="20123456789"
                        inputMode="numeric"
                        /* No hay token de autorrelleno para el RUC: dejarlo abierto invitaba al
                     navegador a ofrecer telefonos y codigos postales guardados. */
                        autoComplete="off"
                        error={billingError && !isValidRuc(ruc) ? billingError : undefined}
                      />
                      <Input
                        ref={razonSocialRef}
                        name="razonSocial"
                        label="Razón social"
                        value={razonSocial}
                        onChange={(event) => {
                          setRazonSocial(event.target.value);
                          setBillingError(null);
                        }}
                        placeholder="Mi Empresa S.A.C."
                        maxLength={200}
                        autoComplete="organization"
                        error={billingError && isValidRuc(ruc) ? billingError : undefined}
                      />
                      <Input
                        name="fiscalAddress"
                        label="Dirección fiscal (opcional)"
                        value={fiscalAddress}
                        onChange={(event) => setFiscalAddress(event.target.value)}
                        placeholder="Av. Ejemplo 123, Lima"
                        maxLength={200}
                        autoComplete="street-address"
                      />
                    </FormStack>
                  )}
                  {documentType === 'BOLETA' && boletaNeedsDni && (
                    <div className="grid gap-2 rounded-card border border-line bg-surface-muted/45 p-4">
                      <Input
                        ref={boletaDniRef}
                        name="boletaDni"
                        label="DNI"
                        value={boletaDni}
                        onChange={(event) => {
                          setBoletaDni(event.target.value.replace(/\D/g, '').slice(0, 8));
                          setBillingError(null);
                        }}
                        placeholder="12345678"
                        inputMode="numeric"
                        autoComplete="off"
                        error={billingError ?? undefined}
                      />
                      <p className="mt-1 text-xs text-ink-muted">
                        A partir de {formatCurrency(invoicing.boletaDniThreshold)}, SUNAT pide
                        identificar la boleta con tu DNI.
                      </p>
                    </div>
                  )}
                </FormStack>
              </CheckoutEditableRow>
            )}
          </CheckoutSection>

          <ExperienceCheckout value={experience} onChange={setExperience} />

          <CheckoutSection title="Pago" number={3} icon={CreditCard}>
            {quote && quote.walletBalance > 0 && (
              <CheckoutEditableRow
                title="Usar mi saldo"
                summary={formatCurrency(quote.walletBalance)}
                icon={Wallet}
              >
                <Checkbox
                  checked={useWallet}
                  onChange={(event) => setUseWallet(event.target.checked)}
                  label={
                    <span>
                      <span className="flex items-center gap-1.5 text-sm font-medium text-ink">
                        <Wallet className="size-4 text-brand-600" />
                        Usar mi saldo ({formatCurrency(quote.walletBalance)} disponibles)
                      </span>
                      <span className="mt-0.5 block text-xs text-ink-muted">
                        {useWallet && quote.walletAmount > 0
                          ? `Se aplicaran ${formatCurrency(quote.walletAmount)}${
                              quote.grandTotal > 0
                                ? ` y el resto (${formatCurrency(quote.grandTotal)}) se cobra con tarjeta.`
                                : ' y no se cobrara nada a tu tarjeta.'
                            }`
                          : 'Si no alcanza, cobramos la diferencia con tu tarjeta.'}
                      </span>
                    </span>
                  }
                />
              </CheckoutEditableRow>
            )}

            <section id="checkout-payment" className="scroll-mt-24 py-3">
              <h3 className="sr-only">¿Cómo quieres pagar?</h3>
              {!quote || quote.grandTotal > 0 ? (
                <FormStack spacing={2}>
                  <CheckoutPaymentMethods
                    disabled={isPaying}
                    value={paymentMethod}
                    onChange={setPaymentMethod}
                    online={onlinePayments.onlineEnabled}
                    yape={localPayments.yapeEnabled}
                    plin={localPayments.plinEnabled}
                  />
                  {!onlinePayments.onlineEnabled &&
                    !localPayments.yapeEnabled &&
                    !localPayments.plinEnabled && (
                      <Callout tone="warning" size="sm">
                        Por ahora no hay medios de pago disponibles para este pedido. Inténtalo más
                        tarde.
                      </Callout>
                    )}
                </FormStack>
              ) : (
                <p className="text-xs leading-5 text-ink-muted">Tu saldo cubre este pedido.</p>
              )}
            </section>

            <CheckoutEditableRow
              title="Cupón o promoción"
              bordered
              summary={appliedCoupon || 'Agregar código'}
              icon={Tag}
            >
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                <Input
                  name="couponCode"
                  label="Código de cupón"
                  value={couponInput}
                  onChange={(event) => setCouponInput(event.target.value.toUpperCase())}
                  onKeyDown={(event) => {
                    // Enter aqui aplica el cupon. Sin esto enviaria el formulario, es decir,
                    // confirmaria el pedido desde el campo de un codigo a medio escribir.
                    if (event.key !== 'Enter') return;
                    event.preventDefault();
                    handleApplyCoupon();
                  }}
                  placeholder="DULCE10"
                  autoComplete="off"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleApplyCoupon}
                  className="shrink-0"
                >
                  Aplicar
                </Button>
              </div>

              {appliedCoupon && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Chip onRemove={handleRemoveCoupon}>
                    <Tag className="size-3.5" />
                    {appliedCoupon}
                  </Chip>
                  {isQuoting && <span className="text-xs text-ink-muted">Validando…</span>}
                </div>
              )}

              {/* Sin `!isQuoting` esto parpadeaba en falso mientras viajaba la peticion:
                el desglose que se esta mirando es todavia el del cupon anterior. */}
              {appliedCoupon && !isQuoting && quote?.discounts.length === 0 && !quoteError && (
                <CardDescription className="mt-2 text-xs">
                  El cupon {appliedCoupon} no aplica a este pedido.
                </CardDescription>
              )}

              {quote?.discounts.map((discount) => (
                <p
                  key={discount.code}
                  className="mt-2 flex items-center gap-1.5 text-sm text-brand-700"
                >
                  <Tag className="size-4" />
                  {discount.description} · -{formatCurrency(discount.amount)}
                </p>
              ))}
              {!appliedCoupon &&
                quote?.discounts.some((discount) => discount.source === 'COUPON') && (
                  <CardDescription className="mt-2 text-xs">
                    Puedes ingresar el código de tu tarjeta o promoción.
                  </CardDescription>
                )}
            </CheckoutEditableRow>
            <section
              id="checkout-terms"
              className={cn(
                'mt-4 rounded-2xl border p-4 text-[14px] transition-colors',
                termsIssue
                  ? 'border-red-300 bg-red-50/60'
                  : 'border-line bg-surface-muted/35',
              )}
              aria-label="Aceptación de condiciones"
            >
              {terms && !termsLoadError ? (
                <>
                  <div className="flex items-start gap-3">
                    <input
                      id="checkout-terms-checkbox"
                      type="checkbox"
                      className="mt-0.5 size-5 shrink-0 accent-brand-700"
                      checked={termsAccepted}
                      disabled={isPaying}
                      aria-invalid={Boolean(termsIssue)}
                      aria-describedby={termsIssue ? 'checkout-terms-error' : undefined}
                      onChange={(event) => {
                        setConsent(
                          event.target.checked
                            ? { version: terms.version, userId: user?.id ?? null }
                            : null,
                        );
                        setTermsIssue('');
                      }}
                    />
                    <div className="min-w-0 flex-1">
                      <label
                        htmlFor="checkout-terms-checkbox"
                        className="block cursor-pointer font-semibold leading-5 text-ink"
                      >
                        {terms.acceptanceLabel}
                      </label>
                      <Link
                        className="mt-1 inline-flex font-semibold text-brand-700 underline underline-offset-2"
                        to={ROUTES.terms}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Leer ${terms.title}, versi\u00f3n ${terms.version}`}
                      >
                        {'Leer t\u00e9rminos y condiciones'}
                      </Link>
                    </div>
                  </div>
                  {consent && consent.version !== terms.version && (
                    <p className="mt-3 rounded-field border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">
                      Las condiciones se actualizaron. Revisa y acepta la nueva versión.
                    </p>
                  )}
                </>
              ) : (
                <>
                  <p>
                    {termsLoadError
                      ? 'No pudimos cargar las condiciones de compra.'
                      : 'Cargando condiciones de compra…'}
                  </p>
                  <Button type="button" variant="ghost" onClick={() => void refreshTerms()}>
                    Reintentar
                  </Button>
                </>
              )}
              {termsIssue && (
                <p
                  id="checkout-terms-error"
                  role="alert"
                  className="mt-3 flex items-start gap-2 text-xs font-semibold leading-5 text-red-700"
                >
                  <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <span>{termsIssue}</span>
                </p>
              )}
            </section>
          </CheckoutSection>
        </div>

        <aside className="hidden lg:sticky lg:top-24 lg:block lg:h-fit" aria-label="Resumen y pago">
          <Card className="overflow-hidden p-0">
            <div className="flex items-start justify-between gap-3 border-b border-line bg-gradient-to-r from-brand-50 to-white p-5">
              <div>
                <p className="text-label-xs font-extrabold uppercase tracking-[.14em] text-brand-700">
                  Confirmación
                </p>
                <CardTitle className="mt-1 text-lg font-black">Resumen de tu pedido</CardTitle>
              </div>
              {isQuoting && <Loader2 className="size-4 animate-spin text-brand-600" />}
            </div>

            <div className="grid gap-5 p-5">
              <CheckoutItems
                items={pricedItems}
                disabled={isPaying || isQuoting}
                onQuantity={updateCheckoutQuantity}
                onRemove={(id) => {
                  if (!isPaying && !isQuoting) {
                    setQuoteState(null);
                    dispatch(removeItem(id));
                  }
                }}
              />

              <div className="rounded-card border border-line bg-surface-muted/60 p-3 text-xs leading-5">
                <p className="font-bold text-ink">
                  {deliveryType === 'PICKUP' ? 'Recojo en taller' : 'Dirección de entrega'}
                </p>
                <p className="mt-1 break-words text-ink-muted">{destinationSummary}</p>
                {deliveryType === 'DELIVERY' && address?.reference && (
                  <p className="mt-1 break-words text-ink-muted">Referencia: {address.reference}</p>
                )}
              </div>

              {/* Region viva: cada recotizacion cambiaba el importe en silencio. */}
              {(quote || isFirstQuote) && (
                <div className="border-t border-line pt-4" aria-live="polite" aria-busy={isQuoting}>
                  {quote && (
                    <div className="mb-4 rounded-card border border-brand-100 bg-brand-50 p-4 text-xs leading-5 text-brand-800">
                      <p className="flex items-center gap-1.5 font-bold">
                        <CheckCircle2 className="size-4" /> Atiende {quote.branchName}
                      </p>
                      {serviceMode === 'ASAP' && !requiresSchedule && !branchClosed && (
                        <p className="mt-1 flex items-center gap-1.5">
                          <Clock3 className="size-3.5" />{' '}
                          {deliveryType === 'DELIVERY'
                            ? `Entrega estimada: ${quote.etaMinutes} min`
                            : hasKitchenItems
                              ? `Preparación estimada: ${quote.etaMinutes} min`
                              : `Disponible para recojo en aproximadamente ${quote.etaMinutes} min`}
                          {quote.routeDistanceKm ? ` · ${quote.routeDistanceKm} km` : ''}
                        </p>
                      )}
                      {quote.etaSource === 'LIVE_ROUTE' && (
                        <p className="mt-1 font-semibold text-brand-700">
                          Ruta actualizada con la ubicación exacta.
                        </p>
                      )}
                      {serviceMode === 'ASAP' &&
                        !requiresSchedule &&
                        !branchClosed &&
                        quote.demandLevel !== 'LOW' && (
                          <p className="mt-1 font-semibold text-amber-800">
                            {quote.demandLevel === 'HIGH'
                              ? 'Demanda alta: el tiempo ya incluye la espera actual.'
                              : 'Demanda moderada en esta cocina.'}
                          </p>
                        )}
                    </div>
                  )}
                  <PriceBreakdown
                    lines={summaryLines}
                    totalLabel={totalLabel}
                    totalValue={quote ? formatCurrency(quote.grandTotal) : '—'}
                    isLoading={isFirstQuote}
                    note={
                      quote ? (
                        <div className="grid gap-2">
                          {quote.taxTotal > 0 && (
                            <div className="flex justify-between">
                              <span>Incluye IGV ({Math.round(quote.taxRate * 100)}%)</span>
                              <span>{formatCurrency(quote.taxTotal)}</span>
                            </div>
                          )}
                          {schedulePending && (
                            <p>Elige fecha y horario para confirmar disponibilidad.</p>
                          )}
                        </div>
                      ) : undefined
                    }
                  />
                </div>
              )}

              {/* El fallo se resuelve aqui mismo. Antes solo informaba, y como el cupon se
                persiste en localStorage ni recargar sacaba a quien aplicaba uno malo. */}
              {quoteError && (
                <div
                  className="grid gap-2.5 rounded-card border border-red-100 bg-red-50 p-3 text-xs leading-5 text-red-700"
                  role="alert"
                >
                  <p className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 size-4 shrink-0" />
                    <span>
                      {quoteError}
                      {quote && ' Mientras tanto ves los importes de la última cotización válida.'}
                    </span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      leftIcon={<RefreshCw className="size-3.5" />}
                      isLoading={isQuoting}
                      onClick={retryQuote}
                    >
                      Reintentar
                    </Button>
                    {appliedCoupon && (
                      <Button type="button" size="sm" variant="ghost" onClick={handleRemoveCoupon}>
                        Quitar cupón y recalcular
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {quote && !quote.meetsMinimum && (
                <Callout tone="warning" size="sm" icon={AlertCircle}>
                  <strong>Faltan {formatCurrency(missingForMinimum)} en productos.</strong> El
                  mínimo es {formatCurrency(quote.minimumOrder)} y llevas{' '}
                  {formatCurrency(quote.subtotal)}. El delivery no cuenta para este mínimo.
                </Callout>
              )}

              {missingDestination && (
                <p className="rounded-card border border-line bg-surface-muted p-3 text-xs leading-5 text-ink-muted">
                  {deliveryType === 'DELIVERY'
                    ? 'Elige tu direccion para continuar.'
                    : 'Elige el local donde vas a recoger.'}
                </p>
              )}

              {/* Recordatorio, no un segundo control: el selector vive en `checkout-payment`
                y desde lg ambas columnas se ven a la vez. Dos grupos identicos para el
                mismo estado se leen como dos decisiones distintas. */}
              {quote && quote.grandTotal > 0 && (
                <div className="flex items-center justify-between gap-3 border-t border-line pt-4 text-sm">
                  <span className="flex min-w-0 items-center gap-2">
                    {payingMobile ? (
                      <Smartphone className="size-4 shrink-0 text-brand-700" />
                    ) : (
                      <CreditCard className="size-4 shrink-0 text-brand-700" />
                    )}
                    <span className="min-w-0 truncate font-medium text-ink">{paymentLabel}</span>
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => scrollToSection('checkout-payment')}
                  >
                    Cambiar
                  </Button>
                </div>
              )}

              {/* Nunca deshabilitado: si algo bloquea, el boton hace lo que hay que hacer. */}
              <Button
                type="submit"
                className="w-full"
                size="lg"
                leftIcon={blockAction ? blockAction.icon : payIcon}
                isLoading={isPaying || isQuoting}
              >
                {blockAction ? (blockAction.desktopLabel ?? blockAction.label) : payLabel}
              </Button>

              <CardDescription className="text-center text-xs leading-5">
                {blockReason === 'bajo_minimo'
                  ? 'Completa el mínimo ajustando cantidades aquí o eligiendo otros productos. Después podrás pagar.'
                  : blockReason === 'falta_horario'
                    ? 'Elige un horario disponible para continuar con el pago.'
                    : quote?.grandTotal === 0
                      ? 'Tu saldo cubre todo el pedido: no se cobrara nada a tu tarjeta.'
                      : payingMobile
                        ? 'Crearás el pedido y verás los datos para transferir. El taller verificará el pago reportado.'
                        : 'El pago se procesa fuera de esta web. Nunca guardamos datos de tu tarjeta.'}
              </CardDescription>
            </div>
          </Card>
        </aside>
      </form>

      <Modal
        isOpen={isSummaryOpen}
        onClose={() => setIsSummaryOpen(false)}
        title="Detalles de tu pedido"
        description="Revisa productos, indicaciones y referencias antes de continuar."
        icon={ReceiptText}
        mobileSurface
        actions={
          <Button type="button" variant="outline" onClick={() => setIsSummaryOpen(false)}>
            Cerrar
          </Button>
        }
      >
        <div className="grid gap-3 px-4 pb-4 pt-3 sm:px-0 sm:pb-0 sm:pt-0">
          <CheckoutItems
            items={pricedItems}
            disabled={isPaying || isQuoting}
            onQuantity={updateCheckoutQuantity}
            onRemove={(id) => {
              if (!isPaying && !isQuoting) {
                setQuoteState(null);
                dispatch(removeItem(id));
              }
            }}
          />
          {quote ? (
            <PriceBreakdown
              lines={summaryLines}
              totalLabel="Total del pedido"
              totalValue={formatCurrency(quote.grandTotal)}
              prominentTotal
              note={schedulePending ? 'Elige fecha y horario para confirmar disponibilidad.' : undefined}
            />
          ) : (
            <PriceBreakdown
              lines={[
                { label: 'Subtotal de productos', value: formatCurrency(productsSubtotal) },
                { label: 'Envío', value: 'Por confirmar' },
              ]}
              totalLabel="Total del pedido"
              totalValue={formatCurrency(productsSubtotal)}
              prominentTotal
              note="El total se confirma al elegir la entrega."
            />
          )}
        </div>
      </Modal>

      <CheckoutMinimumDialog
        isOpen={minimumDialog !== null}
        items={items}
        quote={quote}
        minimumOrder={quote?.minimumOrder ?? minimumDialog?.minimumOrder ?? 0}
        isQuoting={isQuoting}
        quoteError={quoteError}
        onQuantityChange={updateCheckoutQuantity}
        onRetry={retryQuote}
        onClose={() => setMinimumDialog(null)}
      />

      {/* "Calculando…" solo mientras hay una peticion en vuelo sin nada que ensenar.
          Antes salia siempre que `quote` fuera null, incluido el caso en que la
          cotizacion ni arrancaba por falta de destino: eterno y con el boton muerto. */}
      <StickyActionBar
        hideFrom="lg"
        stacked
        label={
          blockAction?.value ?? (quote
            ? depositPlan
              ? 'Anticipo'
              : schedulePending
                ? 'Total estimado'
                : 'Total'
            : 'Subtotal referencial')
        }
        value={
          isFirstQuote
            ? 'Calculando…'
            : quote
              ? formatCurrency(
                  depositPlan ? (quote.depositAmount ?? quote.grandTotal) : quote.grandTotal,
                )
              : formatCurrency(productsSubtotal)
        }
      >
        <Button
          component={Link}
          to={ROUTES.cart}
          type="button"
          size="lg"
          variant="outline"
          className="min-w-0 px-3"
          aria-label="Volver al carrito"
        >
          <ArrowLeft className="size-4" />
          <span>Atrás</span>
        </Button>
        <Button
          type="button"
          size="lg"
          leftIcon={blockAction ? undefined : payIcon}
          isLoading={isPaying || isQuoting}
          onClick={confirmOrReveal}
        >
          {blockAction ? blockAction.label : payLabelCompact}
        </Button>
      </StickyActionBar>
    </div>
  );
};

export default CheckoutPage;
