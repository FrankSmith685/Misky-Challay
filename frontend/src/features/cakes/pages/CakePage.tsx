import { useDesignRepeat } from '../hooks/useDesignRepeat';
import { Input } from '@components/ui/Input';
import { ResponsiveImage } from '@components/common/ResponsiveImage';
import { saleContentLabel, isGroupedSaleFormat } from '@features/catalog/salePresentation';
import { isCakeConfigurator, productHref, usesCatalogProductPage } from '@features/catalog/pastry';
import { customerDetailsFor } from '@features/catalog/customerDetails';
import { CakeAvailabilityNotice } from '../components/CakeAvailabilityNotice';
import { useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock3,
  ImagePlus,
  MessageSquareText,
  Package,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import toast from '@components/mui/MuiToast';
import { useAppDispatch, useAppSelector } from '@app/hooks';
import { useAppState } from '@context/AppStateContext';
import { addItem } from '@features/cart/cartSlice';
import { catalogApi } from '@features/catalog/services/catalog.service';
import type { ProductDetail } from '@features/catalog/types';
import { productAvailabilityLabel } from '@features/catalog/availability';
import type { DeliverySlot } from '@features/geo/types';
import { geoApi } from '@features/geo/services/geo.service';
import { Button } from '@components/ui/Button';
import { Modal } from '@components/ui/Modal';
import { StickyActionBar } from '@components/ui/StickyActionBar';
import { Textarea } from '@components/ui/Textarea';
import { formatCurrency } from '@lib/format';
import { getApiErrorMessage } from '@services/api/client';
import { ROUTES } from '@constants/routes';
import { useMediaQuery } from '@hooks/useMediaQuery';
import type { CartItem } from '@/types/domain';
import { deliveryDestinationKey, deliverySelectionKey, hasDeliveryDestination, type DeliveryPreference } from '@features/checkout/deliveryPreference';
import {
  cakesApi,
  type CakeProfile,
  type CakeVisualPreviewInput,
  type DesignBrief,
} from '../cakes.service';
import { CakeBuilderSummary } from '../components/CakeBuilderSummary';
import { CatalogCakeHero } from '../components/CatalogCakeHero';
import { FavoriteButton } from '@features/favorites/components/FavoriteButton';
import { CakeReferenceUpload } from '../components/CakeReferenceUpload';
import { CakeReferenceViewer } from '../components/CakeReferenceViewer';
import { compactCakeReference, prepareCakeReference } from '../utils/prepareCakeReference';
import CakeDesignWizard from '../components/CakeDesignWizard';
import { CakeFreeformRequest } from '../components/CakeFreeformRequest';
import { CakeQuoteSummary } from '../components/CakeQuoteSummary';
import { CakeInspirationGallery } from '../components/CakeInspirationGallery';
import { CakeSizeSelector, CakeSizeSelectorSkeleton, cakeSizeName } from '../components/CakeSizeSelector';
import { CakeOptionsPanel, CakeOptionsPanelSkeleton } from '../components/CakeOptionsPanel';
import { CakeAddonsPanel } from '../components/CakeAddonsPanel';
import { useCakeBuilder } from '../hooks/useCakeBuilder';
import { useCartFeedback } from '@features/cart/components/CartFeedbackProvider';
import { useCakeVisualPreview } from '../hooks/useCakeVisualPreview';
import { cakeThemesApi, type CakeTheme } from '../cakeThemes.service';
import { CakeThemeBanner } from '../components/CakeThemeBanner';
import { cakePreviewApi, type CakePreviewSnapshot } from '../cakePreview.service';
import {
  cakeDesignForNewReference,
  cakePreviewDesign,
  defaultCakeVisualDesign,
  type CakeVisualDesign,
} from '../utils/cakeVisualDesign';
import { cleanCakeText } from '../utils/cakeText';
import {
  cakeVisualDraftKey,
  clearCakeVisualDraft,
  readCakeVisualDraft,
  writeCakeVisualDraft,
  writeCakeDetailsDraft,
} from '../utils/cakeVisualDraft';
import { previewCakePrice } from '../utils/cakePricePreview';
import { clearCakePreviewLoginDraft, readCakePreviewLoginDraft, saveCakePreviewLoginDraft } from '../utils/cakePreviewLoginDraft';
import '../cake-configurator.css';

const STEPS = ['Tamaño', 'Personalización', 'Detalles'] as const;
const CUSTOM_CAKE_SLUG = 'torta-a-tu-gusto';
const selectionKey = (selections: Array<{ optionId: number; quantity: number }>) =>
  selections
    .map((entry) => `${entry.optionId}:${entry.quantity}`)
    .sort()
    .join('|');

const CakeBuilderLoadError = ({ message, onRetry }: { message: string; onRetry: () => void }) => (
  <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
    <p>{message}</p>
    <Button variant="outline" size="sm" className="mt-3" onClick={onRetry}>
      Volver a cargar
    </Button>
  </div>
);

const CakePage = () => {
  const { slug } = useParams<{ slug: string }>();
  const wideConfigurator = useMediaQuery('(min-width: 1024px)');
  const [searchParams] = useSearchParams();
  const themeSlug = searchParams.get('diseno');
  const specialRequest = searchParams.get('solicitud') === 'especial';
  const previewToken = searchParams.get('vista');
  const repeatRequestId = searchParams.get('repetirSolicitud');
  const actorId = useAppSelector((state) => state.auth.user?.id);
  const [theme, setTheme] = useState<CakeTheme | null>(null);
  const navigate = useNavigate();
  const notifyAdded = useCartFeedback();
  const location = useLocation();
  const dispatch = useAppDispatch();
  const authenticated = useAppSelector((state) => state.auth.isAuthenticated);
  const navigationState = location.state as { editItem?: CartItem; customCakeEntry?: boolean } | null;
  const currentPath = location.pathname + location.search;
  const [returnDraft] = useState(() => authenticated ? readCakePreviewLoginDraft(currentPath) : null);
  const loginDraft = returnDraft?.path === currentPath ? returnDraft : null;
  const loginConfigurationKey = loginDraft ? `ia:${loginDraft.expiresAt}` : null;
  const editingBeforeLogin = useAppSelector((state) => loginDraft?.editItemId
    ? state.cart.items.find((item) => item.id === loginDraft.editItemId) : undefined);
  const editing = navigationState?.editItem ?? editingBeforeLogin;
  const editingSlotId = editing?.preferredSlotId;
  const [preferredDelivery, setPreferredDelivery] = useState<DeliveryPreference | undefined>(editing?.preferredDelivery);
  const [sharedImport, setSharedImport] = useState<{
    token: string;
    snapshot: CakePreviewSnapshot | null;
    error: string;
  }>({ token: '', snapshot: null, error: '' });
  const [sharedRetry, setSharedRetry] = useState(0);
  const [sharedNotice, setSharedNotice] = useState<{ token: string; message: string } | null>(null);
  const sharedPending = Boolean(previewToken && !editing && sharedImport.token !== previewToken);
  const sharedSnapshot =
    !editing && previewToken && sharedImport.token === previewToken ? sharedImport.snapshot : null;
  const sharedConfiguration = sharedSnapshot?.configuration;
  const restoredServingsRef = useRef('');
  const mobileBackHandlerRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    const handleProductBack = (event: Event) => {
      const detail = (event as CustomEvent<{ handled?: boolean }>).detail;
      if (!detail || detail.handled || !mobileBackHandlerRef.current) return;
      detail.handled = true;
      mobileBackHandlerRef.current();
    };
    window.addEventListener('misky:product-back', handleProductBack);
    return () => window.removeEventListener('misky:product-back', handleProductBack);
  }, []);
  const { branchId, address, pickupBranch, deliveryType, openLocationModal } = useAppState();
  const [product, setProduct] = useState<ProductDetail | null>(null);
  const repeat = useDesignRepeat(repeatRequestId, actorId, product?.id);
  const [profile, setProfile] = useState<CakeProfile | null>(null);
  const [slots, setSlots] = useState<DeliverySlot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState('');
  const [slotsReason, setSlotsReason] = useState('');
  const [slotId, setSlotId] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [designDetails, setDesignDetails] = useState(
    editing?.designDetails ?? { inscription: '', occasion: '', finish: '' },
  );
  const [referenceFile, setReferenceFile] = useState<File | null>(null);
  const [referenceDataUrl, setReferenceDataUrl] = useState<string | null>(
    editing?.referenceDataUrl ?? null,
  );
  const [visualDesign, setVisualDesign] = useState<CakeVisualDesign>(() =>
    cakePreviewDesign(editing?.cakeVisualDesign),
  );
  const importedVisualToken = useRef('');
  const visualDraftKey = cakeVisualDraftKey(slug ?? '', themeSlug, previewToken, editing?.id);
  const visualDraftState = useRef({ design: visualDesign, reference: referenceDataUrl });
  visualDraftState.current = { design: visualDesign, reference: referenceDataUrl };
  useEffect(() => {
    const timer = setTimeout(
      () =>
        writeCakeDetailsDraft(
          visualDraftKey,
          message,
          designDetails,
          visualDraftState.current.design,
          visualDraftState.current.reference,
        ),
      400,
    );
    return () => clearTimeout(timer);
  }, [visualDraftKey, message, designDetails]);
  useEffect(() => {
    const restore = () => {
      // Una entrada nueva siempre empieza vacía. Solo una edición desde el
      // carrito o un enlace compartido tiene permiso para recuperar un borrador.
      if (!editing && !previewToken) return;
      const draft = readCakeVisualDraft(visualDraftKey);
      if (!draft) return;
      setMessage(draft.description ?? '');
      setDesignDetails(draft.details ?? { inscription: '', occasion: '', finish: '' });
      setReferenceDataUrl(draft.reference);
      setVisualDesign(draft.design);
    };
    window.addEventListener('dulceflow:drafts-restored', restore);
    return () => window.removeEventListener('dulceflow:drafts-restored', restore);
  }, [editing, previewToken, visualDraftKey]);
  const changeVisualDesign = (design: CakeVisualDesign) => {
    visualDraftState.current = { ...visualDraftState.current, design };
    setVisualDesign(design);
    writeCakeVisualDraft(visualDraftKey, design, visualDraftState.current.reference);
  };
  const changeVisualReference = (reference: string | null) => {
    const currentDesign = visualDraftState.current.design;
    const design = reference
      ? cakeDesignForNewReference(currentDesign)
      : { ...currentDesign, reconstruction: undefined };
    visualDraftState.current = { design, reference };
    setVisualDesign(design);
    setReferenceDataUrl(reference);
    writeCakeVisualDraft(visualDraftKey, design, reference);
  };
  const [referenceBusy, setReferenceBusy] = useState(false);
  const [referenceError, setReferenceError] = useState('');
  const referenceChange = useRef(0);
  const [quantity, setQuantity] = useState(editing?.quantity ?? 1);
  const [error, setError] = useState('');
  const [legacyRedirect, setLegacyRedirect] = useState<'SEMI_CUSTOM' | 'ADVANCED' | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const addingLock = useRef(false);
  const [step, setStep] = useState(0);
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const [orderReviewOpen, setOrderReviewOpen] = useState(false);
  const [threeDOpen, setThreeDOpen] = useState(false);
  const [activeGroupId, setActiveGroupId] = useState<number | null>(null);
  const [manualQuoteOpen, setManualQuoteOpen] = useState(specialRequest);
  const [manualQuoteServings, setManualQuoteServings] = useState<number | undefined>();
  const [sizeQuoteOpen, setSizeQuoteOpen] = useState(false);
  const [customSelected, setCustomSelected] = useState(Boolean(editing?.requestedServings));
  const [customServings, setCustomServings] = useState(
    editing?.requestedServings ? String(editing.requestedServings) : '',
  );
  const requestedServings = customSelected ? Number(customServings) : undefined;
  const designFlow = Boolean(theme || product && isCakeConfigurator(product));
  const initialSelections = useMemo(
    () =>
      loginDraft?.selections ??
      editing?.selections.map((entry) => ({
        optionId: entry.optionId,
        quantity: entry.quantity,
      })) ??
      repeat.value?.request.selectionsJson ??
      sharedConfiguration?.selections ??
      [],
    [editing, sharedConfiguration, repeat.value, loginDraft],
  );
  const builderEnabled =
    !sharedPending &&
    !repeat.pending &&
    product !== null &&
    (product.type === 'CUSTOMIZABLE' || Boolean(profile?.customServingsJson?.enabled) || Boolean(theme)) &&
    !usesCatalogProductPage(product) &&
    (!themeSlug || Boolean(theme)) &&
    theme?.saleMode !== 'QUOTE';
  const builder = useCakeBuilder({
    productId: product?.id ?? 0,
    branchId,
    enabled: builderEnabled,
    initialVariantId:
      loginDraft?.variantId ?? editing?.variantId ?? repeat.value?.request.variantId ?? sharedSnapshot?.variantId,
    initialSelections,
    initialConfigurationKey: loginConfigurationKey ?? (repeat.value
      ? `repeat:${repeat.value.request.id}`
      : sharedSnapshot && previewToken
        ? previewToken
        : 'default'),
    initialRequestedServings: loginDraft?.requestedServings ?? sharedConfiguration?.requestedServings,
    requestedServings,
    quantity,
    theme,
  });
  const selectedSlot = slots.find((slot) => slot.id === slotId) ?? null;
  const allowedVariants =
    product?.variants.filter(
      (variant) =>
        !theme ||
        theme.saleMode !== 'CONFIGURED' ||
        theme.variantRules.some((rule) => rule.variantId === variant.id),
    ) ?? [];
  const selectionHydrating = builderEnabled && builder.isLoading;
  const selectionLoadError = builderEnabled && Boolean(builder.loadError) && !builder.restoration;
  const selectionReady = !builderEnabled || (!selectionHydrating && !selectionLoadError && Boolean(builder.restoration));
  const effectiveVariantId = !selectionReady
    ? null
    : allowedVariants.some((variant) => variant.id === builder.variantId)
      ? builder.variantId
      : (allowedVariants.find((variant) => variant.isDefault)?.id ?? allowedVariants[0]?.id ?? null);
  const selectedVariant =
    allowedVariants.find((variant) => variant.id === effectiveVariantId) ?? null;
  const customRule = profile?.customServingsJson;
  const customValid =
    !customSelected ||
    Boolean(
      customRule?.enabled &&
      Number.isSafeInteger(requestedServings) &&
      requestedServings! >= customRule.minServings &&
      requestedServings! <= customRule.maxServings &&
      selectedVariant?.id === customRule.baseVariantId,
    );
  const validatedQuote =
    builder.quote?.variantId === effectiveVariantId &&
    builder.quote.quantity === quantity &&
    (builder.quote.requestedServings ?? undefined) === requestedServings &&
    (builder.quote.theme?.id ?? null) === (theme?.id ?? null) &&
    builder.quote.theme?.version === theme?.version &&
    selectionKey(builder.quote.selections) === selectionKey(builder.selections)
      ? builder.quote
      : null;
  const isAdvanced = profile?.saleMode === 'ADVANCED';
  const businessEntry =
    Boolean(themeSlug) || isAdvanced || searchParams.get('canal') === 'empresas';
  const isCustom = product?.type === 'CUSTOMIZABLE';
  const needsQuote = isCustom || customSelected || Boolean(theme);
  const isCake = !product?.family || product.family === 'CAKE';
  const guidedCake = designFlow && isCake && !businessEntry && !specialRequest && !repeatRequestId &&
    (slug === CUSTOM_CAKE_SLUG || navigationState?.customCakeEntry === true);
  const offersCustomChoice = isCake && !theme && product?.preparationMode !== 'READY_STOCK'
    && profile?.saleMode !== 'ADVANCED' && Boolean(customRule && (customRule.enabled || customRule.quoteEnabled !== false));
  const hasAlternativeServingOption =
    isCake &&
    (offersCustomChoice ||
      theme?.saleMode === 'CONFIGURED');
  const singlePresentation =
    !isCustom && allowedVariants.length === 1 && !hasAlternativeServingOption
      ? selectedVariant
      : null;
  const quantityValid = Number.isInteger(quantity) && quantity >= 1 && quantity <= 20;
  const details = customerDetailsFor({ ...product, family: product?.family ?? 'CAKE' });
  const hasDetails = designFlow && Object.values(details).some(Boolean);
  const groups = builder.config?.groups ?? [];
  const activeGroupIndex = Math.max(0, groups.findIndex((group) => group.id === activeGroupId));
  const currentGroup = groups[activeGroupIndex];
  const nextGroup = groups[activeGroupIndex + 1];
  const currentGroupUnits = currentGroup ? builder.unitsInGroup(currentGroup) : 0;
  const currentGroupComplete = !currentGroup || (
    currentGroupUnits >= currentGroup.minSelection && currentGroupUnits <= currentGroup.maxSelection
  );
  const hasPersonalization = groups.length > 0;
  const visibleSteps = STEPS.map((label, index) => ({ label: index === 0 && !designFlow ? 'Presentación' : label, index }))
    .filter(({ index }) => index === 0 || index === 1 && hasPersonalization || index === 2 && hasDetails);
  const finalStepIndex = visibleSteps[visibleSteps.length - 1].index;
  const isFinalStep = step === finalStepIndex;
  useEffect(() => { setStep(current => current === 1 && !hasPersonalization || current === 2 && !hasDetails ? 0 : current); }, [hasDetails, hasPersonalization]);
  const builderReady = !builder.isLoading && builder.missingGroups.length === 0;
  const selectedGroupNames = (pattern: RegExp) =>
    groups
      .filter((group) => pattern.test(group.name))
      .flatMap((group) =>
        group.options
          .filter((option) => builder.getQuantity(option.id) > 0)
          .map((option) => option.name),
      )
      .join(', ');
  const visualFlavor = selectedGroupNames(/sabor|bizcocho|masa/i);
  const visualFilling = selectedGroupNames(/relleno/i);
  const visualPhysicalAddons = selectedGroupNames(/adicional|complement/i);
  const visualDigitalExperiences = selectedGroupNames(/experien/i);
  const visualDigitalInvitations = selectedGroupNames(/invitaci/i);
  const visualAddons = [visualPhysicalAddons, visualDigitalExperiences, visualDigitalInvitations].filter(Boolean).join(', ');
  const illustrationExtras = groups
    .filter((group) => /adicional|complement|extra/i.test(group.name) && !/experien|invitaci|digital/i.test(group.name))
    .flatMap((group) => group.options.flatMap((option) => {
      const quantity = builder.getQuantity(option.id);
      return quantity ? [{ name: option.name, quantity }] : [];
    }));
  const selectedSizeGuide = customRule?.sizeGuides?.find(
    (guide) => guide.variantId === selectedVariant?.id && (guide.minServings !== guide.maxServings || guide.diameterCm !== null),
  );
  const sizeLabel = customSelected
    ? designFlow ? 'Más porciones' : 'Personalizable'
    : selectedSizeGuide
      ? `${selectedSizeGuide.diameterCm ? `${selectedSizeGuide.diameterCm} cm · ` : ''}${selectedSizeGuide.minServings}–${selectedSizeGuide.maxServings} porciones`
      : cakeSizeName(selectedVariant?.name ?? 'Elige un tamaño');
  const servings = customSelected
    ? Number.isSafeInteger(requestedServings) && requestedServings! > 0
      ? requestedServings!
      : null
    : selectedSizeGuide
      ? null
      : (selectedVariant?.servingSize ?? null);
  const visualOptions = groups.flatMap((group) =>
    group.options.flatMap((option) => {
      const count = builder.getQuantity(option.id);
      return count ? [{ groupName: group.name, optionName: option.name, quantity: count }] : [];
    }),
  );
  const cleanedMessage = details.notes ? cleanCakeText(message, true) : '';
  const cleanedDesignDetails = {
    inscription: details.inscription ? cleanCakeText(designDetails.inscription) : '',
    occasion: details.occasion ? cleanCakeText(designDetails.occasion) : '',
    finish: details.finish ? cleanCakeText(designDetails.finish) : '',
  };
  const previewInput = {
    flavor: visualFlavor,
    filling: visualFilling,
    addons: visualAddons,
    description: [
      cleanedMessage,
      cleanedDesignDetails.inscription ? 'Texto exacto: ' + cleanedDesignDetails.inscription : '',
      cleanedDesignDetails.occasion ? 'Ocasión: ' + cleanedDesignDetails.occasion : '',
      cleanedDesignDetails.finish ? 'Acabado: ' + cleanedDesignDetails.finish : '',
    ]
      .filter(Boolean)
      .join('\n'),
    sizeLabel,
    diameterCm: customSelected ? null : (selectedSizeGuide?.diameterCm ?? null),
    servings: customSelected
      ? customValid
        ? requestedServings
        : null
      : Number(selectedVariant?.servingSize) || null,
    options: visualOptions,
    referenceDataUrl: referenceDataUrl ?? undefined,
  };
  const preview = useCakeVisualPreview(
    previewInput,
    Boolean(designFlow && isCake && isCustom && selectedVariant && customValid && !referenceBusy),
    {
      actorId,
      visible: Boolean(designFlow && isCake && isCustom && (step === 2 || !guidedCake)),
      saved: editing?.cakeAiProposal && {
        dataUrl: editing.cakeAiProposal.dataUrl,
        input: { ...editing.cakeAiProposal.recipe, referenceDataUrl: editing.referenceDataUrl },
      },
    },
  );
  const selectReference = async (file: File | null) => {
    const change = ++referenceChange.current;
    setReferenceError('');
    if (!file) {
      setReferenceFile(null);
      changeVisualReference(null);
      setReferenceBusy(false);
      return;
    }
    setReferenceBusy(true);
    try {
      const dataUrl = await prepareCakeReference(file);
      if (change === referenceChange.current) {
        setReferenceFile(file);
        changeVisualReference(dataUrl);
      }
    } catch (cause) {
      if (change === referenceChange.current) {
        setReferenceError(cause instanceof Error ? cause.message : 'No se pudo leer la imagen.');
      }
    } finally {
      if (change === referenceChange.current) setReferenceBusy(false);
    }
  };
  const availableOptionIds = new Set(
    groups.flatMap((group) =>
      group.options.filter((option) => option.isAvailable).map((option) => option.id),
    ),
  );
  const visiblePresets = (builder.config?.presets ?? []).filter(
    (preset) =>
      preset.selections.length > 0 &&
      preset.selections.every((selection) => availableOptionIds.has(selection.optionId)),
  );

  useEffect(() => {
    if (!previewToken || editing) return;
    let active = true;
    cakePreviewApi
      .get(previewToken)
      .then(({ snapshot }) => {
        if (
          snapshot.productSlug !== slug ||
          (snapshot.themeSlug ?? null) !== themeSlug ||
          !snapshot.configuration
        ) {
          throw new Error(
            'Este enlace no permite recuperar opciones para esta torta. Abre la vista compartida original.',
          );
        }
        if (active) setSharedImport({ token: previewToken, snapshot, error: '' });
      })
      .catch((cause) => {
        if (active)
          setSharedImport({
            token: previewToken,
            snapshot: null,
            error: getApiErrorMessage(cause),
          });
      });
    return () => {
      active = false;
    };
  }, [editing, previewToken, sharedRetry, slug, themeSlug]);

  useEffect(() => {
    referenceChange.current += 1;
    setStep(0);
    setSlotId(null);
    setReferenceFile(null);
    const canRestoreDraft = Boolean(editing || previewToken || loginDraft);
    const draftKey = cakeVisualDraftKey(slug ?? '', themeSlug, previewToken, editing?.id);
    if (!canRestoreDraft) clearCakeVisualDraft(draftKey);
    const draft = canRestoreDraft ? readCakeVisualDraft(draftKey) : null;
    setMessage(
      draft?.description ??
        editing?.specialInstructions?.replace(
          /^(Descripción del diseño|Mensaje en la torta|Indicaciones): /,
          '',
        ) ??
        '',
    );
    setDesignDetails(
      draft?.details ?? editing?.designDetails ?? { inscription: '', occasion: '', finish: '' },
    );
    setReferenceDataUrl(draft ? draft.reference : (editing?.referenceDataUrl ?? null));
    setVisualDesign(cakePreviewDesign(draft?.design ?? editing?.cakeVisualDesign));
    importedVisualToken.current = '';
    setReferenceBusy(false);
    setReferenceError('');
    setQuantity(loginDraft?.quantity ?? editing?.quantity ?? 1);
    const count = loginDraft ? loginDraft.requestedServings : editing?.requestedServings;
    setCustomSelected(Boolean(count));
    setCustomServings(count ? String(count) : '');
    setManualQuoteOpen(false);
    setActiveGroupId(null);
    setThreeDOpen(false);
  }, [slug, editing, themeSlug, previewToken, loginDraft]);

  useEffect(() => {
    if (!loginConfigurationKey || builder.restoration?.sourceKey !== loginConfigurationKey || !hasDetails) return;
    setStep(2);
    clearCakePreviewLoginDraft();
  }, [builder.restoration?.sourceKey, hasDetails, loginConfigurationKey]);

  useEffect(() => {
    if (!sharedSnapshot || !previewToken || importedVisualToken.current === previewToken) return;
    importedVisualToken.current = previewToken;
    const draft = readCakeVisualDraft(cakeVisualDraftKey(slug ?? '', themeSlug, previewToken));
    setVisualDesign(cakePreviewDesign(draft?.design ?? sharedSnapshot.visualDesign));
    setReferenceDataUrl(draft ? draft.reference : (sharedSnapshot.referenceImageDataUrl ?? null));
  }, [sharedSnapshot, previewToken, slug, themeSlug]);

  useEffect(() => {
    if (!slug) return undefined;
    let active = true;
    setError('');
    setLegacyRedirect(null);
    setTheme(null);
    setProduct((current) => (current?.slug === slug ? current : null));
    Promise.all([
      catalogApi.getProduct(slug, branchId),
      themeSlug ? cakeThemesApi.get(themeSlug, branchId) : Promise.resolve(null),
    ])
      .then(async ([detail, selectedTheme]) => {
        const cakeProfile = await cakesApi.profile(detail.id);
        if (!active) return;
        if (selectedTheme && selectedTheme.productId !== detail.id)
          throw new Error(
            'Este diseño pertenece a otra torta. Vuelve a elegirlo desde Para empresas.',
          );
        setTheme(selectedTheme);
        setManualQuoteOpen(specialRequest || selectedTheme?.saleMode === 'QUOTE');
        setProduct(
          selectedTheme?.saleMode === 'CONFIGURED'
            ? {
                ...detail,
                variants: detail.variants.filter((variant) =>
                  selectedTheme.variantRules.some((rule) => rule.variantId === variant.id),
                ),
              }
            : detail,
        );
        setProfile({
          ...cakeProfile,
          minLeadHours: Math.max(cakeProfile.minLeadHours, selectedTheme?.minLeadHours ?? 0),
        });
      })
      .catch((cause) => {
        if (!active) return;
        setProduct(null);
        if (!themeSlug && axios.isAxiosError(cause) && cause.response?.status === 404) {
          if (slug === CUSTOM_CAKE_SLUG) setLegacyRedirect('SEMI_CUSTOM');
          else if (slug === 'torta-diseno-especial') setLegacyRedirect('ADVANCED');
        }
        setError(getApiErrorMessage(cause));
      });
    return () => {
      active = false;
    };
  }, [branchId, editing, slug, themeSlug, specialRequest]);

  useEffect(() => {
    if (
      !previewToken ||
      !sharedSnapshot ||
      !profile ||
      profile.productId !== sharedSnapshot.productId ||
      builder.restoration?.sourceKey !== previewToken ||
      restoredServingsRef.current === previewToken
    )
      return;
    restoredServingsRef.current = previewToken;
    const count = builder.restoration.requestedServings;
    const rule = profile.customServingsJson;
    const allowed = Boolean(
      count &&
      rule.enabled &&
      count >= rule.minServings &&
      count <= rule.maxServings &&
      sharedSnapshot.variantId === rule.baseVariantId,
    );
    setCustomSelected(allowed);
    setCustomServings(allowed ? String(count) : '');
  }, [builder.restoration, previewToken, profile, sharedSnapshot]);

  useEffect(() => {
    if (
      !previewToken ||
      !sharedSnapshot?.configuration ||
      builder.isLoading ||
      !builder.config ||
      builder.restoration?.sourceKey !== previewToken ||
      sharedNotice?.token === previewToken
    )
      return;
    const count = sharedSnapshot.configuration.requestedServings;
    const rule = profile?.customServingsJson;
    const servingsChanged = Boolean(
      count &&
      (!rule?.enabled ||
        count < rule.minServings ||
        count > rule.maxServings ||
        sharedSnapshot.variantId !== rule.baseVariantId),
    );
    const changed =
      builder.variantId !== sharedSnapshot.variantId ||
      selectionKey(builder.selections) !== selectionKey(sharedSnapshot.configuration.selections) ||
      Boolean(
        sharedSnapshot.configuration.themeVersion &&
        theme?.version !== sharedSnapshot.configuration.themeVersion,
      ) ||
      servingsChanged;
    setSharedNotice({
      token: previewToken,
      message: builder.restoration.fromDraft
        ? 'Recuperamos tus últimos cambios en este dispositivo. Revisa la combinación y el precio actual antes de continuar.'
        : changed
          ? 'Recuperamos el diseño. Algunas opciones o medidas cambiaron en el catálogo; revisa la presentación y tu combinación antes de continuar.'
          : 'Recuperamos la presentación y las opciones de la vista compartida. Revisa el precio actual y elige tu entrega.',
    });
    setSummaryExpanded(true);
    setStep(1);
  }, [
    builder.config,
    builder.isLoading,
    builder.restoration,
    builder.selections,
    builder.variantId,
    previewToken,
    profile,
    sharedNotice,
    sharedSnapshot,
    theme?.version,
  ]);

  useEffect(() => {
    setSlots([]);
    setSlotsError('');
    setSlotsReason('');
    if (!branchId || !profile || product?.preparationMode === 'READY_STOCK') {
      setSlotsLoading(false);
      return undefined;
    }
    let active = true;
    setSlotsLoading(true);
    geoApi
      .getSlotsWithMeta(branchId, 45, deliveryType === 'DELIVERY' ? 'CAR' : undefined)
      .then((response) => {
        if (!active) return;
        setSlotsReason(response.reason?.message ?? '');
        const nextSlots = response.slots;
        const valid = nextSlots.filter(
          (slot) =>
            new Date(slot.startsAt).getTime() >= Date.now() + profile.minLeadHours * 3_600_000 &&
            slot.available > 0,
        );
        setSlots(valid);
        setSlotId((current) =>
          valid.some((slot) => slot.id === current)
            ? current
            : valid.some((slot) => slot.id === editingSlotId)
              ? (editingSlotId ?? null)
              : null,
        );
      })
      .catch((cause) => {
        if (active) setSlotsError(getApiErrorMessage(cause));
      })
      .finally(() => {
        if (active) setSlotsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [branchId, deliveryType, product?.preparationMode, profile, editingSlotId]);

  useEffect(() => {
    if (product)
      document.title = specialRequest
        ? 'Solicitar diseño especial | Misky Challay'
        : `${theme?.name ?? product.name} | Misky Challay`;
  }, [product, theme, specialRequest]);

  useEffect(() => {
    if (
      activeGroupId !== null &&
      activeGroupId !== -1 &&
      builder.config &&
      !builder.config.groups.some((group) => group.id === activeGroupId)
    )
      setActiveGroupId(null);
  }, [activeGroupId, builder.config]);

  const canAdd = Boolean(
    product?.isAvailable &&
    quantityValid &&
    selectedVariant &&
    customValid &&
    builderReady &&
    !builder.isQuoting &&
    !referenceBusy &&
    !adding &&
    !preview.generating &&
    (!needsQuote || validatedQuote),
  );

  const addToCart = async (afterAdd: 'feedback' | 'cart' = 'feedback') => {
    if (!product || !selectedVariant || !profile || !canAdd || addingLock.current) return;
    const quote = validatedQuote;
    const preference = preferredDelivery?.destinationKey === deliveryDestinationKey({ branchId, deliveryType, address })
      && preferredDelivery.selectionKey === deliverySelectionKey({ productId: product.id, variantId: selectedVariant.id,
        quantity, selections: builder.selections, requestedServings, themeId: theme?.id, themeVersion: theme?.version })
      ? preferredDelivery : undefined;
    const cartItem: CartItem = {
      id: editing?.id ?? crypto.randomUUID(),
      productId: product.id,
      slug: product.slug,
      variantId: selectedVariant.id,
      name: theme?.name ?? product.name,
      variantName:
        (isGroupedSaleFormat(selectedVariant.saleFormat))
          ? `${selectedVariant.name} · ${saleContentLabel(selectedVariant)}`
          : quote?.variantName ??
        (selectedVariant.servingSize
          ? `${cakeSizeName(selectedVariant.name)} · ${selectedVariant.servingSize} ${selectedVariant.servingUnit ?? 'unidades'}`
          : selectedVariant.name),
      imageUrl: theme?.imageUrls[0] ?? product.imageUrl,
      quantity,
      preferredSlotId: preference?.slotId,
      preferredDelivery: preference,
      theme: quote?.theme ?? undefined,
      requestedServings: customSelected ? requestedServings : undefined,
      unitPrice: quote?.basePrice ?? selectedVariant.basePrice,
      extrasTotal: quote?.extrasTotal ?? 0,
      lineTotal: quote?.lineTotal ?? selectedVariant.basePrice * quantity,
      selections:
        quote?.selections.map((entry) => ({
          groupId: entry.groupId,
          groupName: entry.groupName,
          optionId: entry.optionId,
          optionName: entry.optionName,
          quantity: entry.quantity,
          priceDelta: entry.priceDelta,
        })) ?? [],
      designDetails: cleanedDesignDetails,
      specialInstructions: cleanedMessage
        ? `${designFlow ? 'Descripción del diseño' : 'Indicaciones'}: ${cleanedMessage}`
        : undefined,
      referenceDataUrl: designFlow ? (referenceDataUrl ?? undefined) : undefined,
      cakeVisualDesign:
        designFlow && isCake &&
        (referenceDataUrl ||
          JSON.stringify(visualDesign) !== JSON.stringify(defaultCakeVisualDesign()))
          ? visualDesign
          : undefined,
      preparationMode: product.preparationMode,
      requiresScheduledDelivery: product.preparationMode !== 'READY_STOCK',
      requiresCarDelivery: product.family === 'CAKE',
      minLeadHours: product.preparationMode === 'READY_STOCK' ? 0 : Math.max(profile.minLeadHours, theme?.minLeadHours ?? 0),
    };
    addingLock.current = true;
    setAdding(true);
    try {
      if (designFlow && isCake && preview.generatedDataUrl) {
        const recipe: CakeVisualPreviewInput = { ...previewInput };
        delete recipe.referenceDataUrl;
        cartItem.cakeAiProposal = {
          dataUrl: await compactCakeReference(preview.generatedDataUrl),
          recipe,
        };
      }
      dispatch(addItem(cartItem));
      setOrderReviewOpen(false);
      if (editing) {
        toast.success('Producto actualizado en el carrito');
        navigate(ROUTES.cart);
      } else {
        // El carrito conserva la configuraciÃ³n en el item; el configurador debe
        // quedar listo para empezar otra torta desde cero.
        reset();
        if (afterAdd === 'cart') navigate(ROUTES.cart);
        else notifyAdded(cartItem);
      }
    } catch (cause) {
      toast.error(getApiErrorMessage(cause));
    } finally {
      addingLock.current = false;
      setAdding(false);
    }
  };

  const submitDesign = async (input: {
    description: string;
    brief: DesignBrief;
    referenceDataUrl: string;
    referenceDataUrls: string[];
  }) => {
    if (!product || !selectedVariant || !branchId || !selectedSlot) return;
    setBusy(true);
    setError('');
    try {
      await cakesApi.submitDesign({
        branchId,
        productId: product.id,
        variantId: selectedVariant.id,
        desiredAt: selectedSlot.startsAt,
        selections: builder.selections,
        ...input,
      });
      toast.success('Solicitud enviada al equipo de diseño');
      navigate(ROUTES.designRequests);
    } catch (cause) {
      setError(getApiErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const goToStep = (next: number) => {
    setStep(next);
    if (next !== 0) setSizeQuoteOpen(false);
    setError('');
    window.requestAnimationFrame(() => {
      const configurator = document.getElementById('cake-configurator');
      if (!configurator?.getClientRects().length) return;
      if (!window.matchMedia('(max-width: 767px)').matches) {
        configurator.scrollIntoView({
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
          block: 'start',
        });
      }
      configurator
        .querySelector<HTMLElement>('[data-cake-step-heading]')
        ?.focus({ preventScroll: true });
    });
  };

  const focusGroup = (id: number) => {
    window.requestAnimationFrame(() => {
      const section = document.querySelector<HTMLElement>(`#cake-configurator [data-cake-group-id="${id}"]`);
      if (!section?.getClientRects().length) return;
      if (!window.matchMedia('(max-width: 767px)').matches) {
        section.scrollIntoView({
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
          block: 'start',
        });
      }
      section
        .querySelector<HTMLButtonElement>('[data-cake-group-toggle]')
        ?.focus({ preventScroll: true });
    });
  };

  const editGroup = (id: number) => {
    setSizeQuoteOpen(false);
    setActiveGroupId(id);
    setStep(1);
    setError('');
    focusGroup(id);
  };

  const changeGroup = (id: number | null) => {
    setActiveGroupId(id);
    if (id !== null && id > 0) focusGroup(id);
  };

  const continueToNext = () => {
    if (!customValid) {
      goToStep(0);
      return;
    }
    if (step === 0 && !isFinalStep) {
      goToStep(hasPersonalization ? 1 : 2);
      return;
    }
    if (step === 1 && currentGroup) {
      if (!currentGroupComplete) {
        editGroup(currentGroup.id);
        return;
      }
      if (nextGroup) {
        editGroup(nextGroup.id);
        return;
      }
    }
    if (!builderReady) {
      const first = groups.find((group) => builder.missingGroups.includes(group.name));
      if (first) editGroup(first.id);
      return;
    }
    if (step === 1 && !isFinalStep) {
      goToStep(2);
      return;
    }
    if (canAdd) {
      if (guidedCake) setOrderReviewOpen(true);
      else void addToCart();
      return;
    }
    setError('Completa las opciones del producto antes de agregarlo al carrito.');
  };

  const requestManualQuote = () => {
    setManualQuoteServings(
      requestedServings && Number.isSafeInteger(requestedServings)
        ? requestedServings
        : Number(selectedVariant?.servingSize) || undefined,
    );
    setManualQuoteOpen(true);
    window.requestAnimationFrame(() =>
      document
        .getElementById('cake-freeform')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    );
  };

  const reset = () => {
    builder.reset();
    setOrderReviewOpen(false);
    setSizeQuoteOpen(false);
    setCustomSelected(false);
    setCustomServings('');
    setMessage('');
    referenceChange.current += 1;
    setReferenceFile(null);
    setReferenceDataUrl(null);
    setVisualDesign(defaultCakeVisualDesign());
    clearCakeVisualDraft(visualDraftKey);
    setReferenceBusy(false);
    setReferenceError('');
    setQuantity(1);
    setSlotId(null);
    setActiveGroupId(null);
    goToStep(0);
  };

  const showSummary = () => {
    setSummaryExpanded(true);
  };

  if (
    legacyRedirect &&
    ((legacyRedirect === 'SEMI_CUSTOM' && slug === CUSTOM_CAKE_SLUG) ||
      (legacyRedirect === 'ADVANCED' && slug === 'torta-diseno-especial'))
  )
    return <Navigate replace to={ROUTES.menuMode(legacyRedirect)} />;
  if (repeatRequestId && !authenticated)
    return (
      <div className="container-shell py-12">
        <p>Ingresa a tu cuenta para recuperar el dise?o original.</p>
        <Button
          onClick={() =>
            navigate(ROUTES.login, { state: { from: location.pathname + location.search } })
          }
        >
          Ingresar
        </Button>
      </div>
    );
  if (repeat.error)
    return (
      <div className="container-shell py-12" role="alert">
        {repeat.error}
        <Link className="block underline" to={ROUTES.designRequests}>
          Ver mis solicitudes
        </Link>
      </div>
    );
  if (error && !product)
    return (
      <div className="container-shell py-16" role="alert">
        <p>{error}</p>
        <Link
          className="mt-4 inline-flex font-semibold text-brand-700"
          to={businessEntry ? ROUTES.business : ROUTES.menu}
        >
          {businessEntry ? 'Volver a Para empresas' : 'Volver al catálogo'}
        </Link>
      </div>
    );
  if (product && usesCatalogProductPage(product)) return <Navigate replace to={productHref(product)} state={location.state} />;
  if (repeat.pending || !product || !profile || (themeSlug && theme?.slug !== themeSlug))
    return (
      <div className="container-shell space-y-6 py-10" role="status">
        <span className="sr-only">Cargando el configurador de tortas…</span>
        <div className="h-6 w-36 animate-pulse rounded-lg bg-brand-50" />
        <div className="h-24 max-w-2xl animate-pulse rounded-xl bg-brand-50" />
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <div className="h-96 animate-pulse rounded-2xl bg-brand-50" />
          <div className="h-96 animate-pulse rounded-2xl bg-brand-50" />
        </div>
      </div>
    );

  const themeRule = theme?.variantRules.find((rule) => rule.variantId === effectiveVariantId);
  const basePrice = customSelected
    ? customValid && selectedVariant && customRule
      ? selectedVariant.basePrice +
        Math.round(
          (requestedServings! - Number(selectedVariant.servingSize)) *
            customRule.pricePerExtraServing *
            100,
        ) /
          100
      : null
    : (selectedVariant?.basePrice ?? null);
  const priceScale =
    customSelected && customValid && selectedVariant?.servingSize
      ? requestedServings! / Number(selectedVariant.servingSize)
      : 1;
  const pricePreview = previewCakePrice({
    basePrice,
    groups,
    selections: builder.selections,
    quantity,
    priceScale,
    theme: theme && themeRule ? { name: theme.name, priceDelta: themeRule.priceDelta } : null,
  });
  const summaryGroups = groups.map((group) => ({
    id: group.id,
    name: group.name,
    optional: group.minSelection === 0,
    complete:
      builder.unitsInGroup(group) > 0 &&
      builder.unitsInGroup(group) >= group.minSelection &&
      builder.unitsInGroup(group) <= group.maxSelection,
    label:
      group.options
        .filter((option) => builder.getQuantity(option.id) > 0)
        .map(
          (option) =>
            `${option.name}${builder.getQuantity(option.id) > 1 ? ` ×${builder.getQuantity(option.id)}` : ''}`,
        )
        .join(', ') || (group.minSelection === 0 ? 'Opcional' : ''),
  }));
  const wideSummary = designFlow && isCake && isCustom && Boolean(selectedVariant);
  const threeD =
    wideSummary && !guidedCake && selectedVariant
      ? {
          visualDesign,
          onDesignChange: changeVisualDesign,
          referenceDataUrl,
          onReferenceChange: (dataUrl: string | null) => {
            referenceChange.current += 1;
            setReferenceFile(null);
            changeVisualReference(dataUrl);
            setReferenceBusy(false);
            setReferenceError('');
          },
          config: {
            productId: product.id,
            productSlug: product.slug,
            productName: product.name,
            variantId: selectedVariant.id,
            variantName: selectedVariant.name,
            servings:
              requestedServings ??
              (selectedVariant.servingSize ? Number(selectedVariant.servingSize) : null),
            diameterCm: customSelected ? null : (selectedSizeGuide?.diameterCm ?? null),
            themeName: theme?.name ?? null,
            themeSlug: theme?.slug ?? null,
            options: groups.flatMap((group) =>
              group.options.flatMap((option) => {
                const count = builder.getQuantity(option.id);
                return count
                  ? [{ groupName: group.name, optionName: option.name, quantity: count }]
                  : [];
              }),
            ),
          },
          shareInput: customValid
            ? {
                source: 'CONFIGURATOR' as const,
                productId: product.id,
                variantId: selectedVariant.id,
                ...(customSelected && requestedServings ? { requestedServings } : {}),
                ...(theme ? { themeId: theme.id, themeVersion: theme.version } : {}),
                selections: builder.selections,
              }
            : undefined,
        }
      : undefined;
  const requiredGroups = groups.filter((group) => group.minSelection > 0);
  const completedGroups = requiredGroups.filter(
    (group) =>
      builder.unitsInGroup(group) >= group.minSelection &&
      builder.unitsInGroup(group) <= group.maxSelection,
  ).length;
  const groupContinueLabel = guidedCake && step === 1 && currentGroup
    ? !currentGroupComplete
      ? `Elegir ${currentGroup.name.toLocaleLowerCase('es')}`
      : nextGroup ? `${nextGroup.minSelection ? 'Elegir' : 'Ver'} ${nextGroup.name.toLocaleLowerCase('es')}` : null
    : null;
  const finalActionLabel = guidedCake ? 'Revisar mi torta' : 'Agregar al carrito';
  const continueLabel = groupContinueLabel ?? (isFinalStep && builderReady ? finalActionLabel :
    step === 0
      ? isCustom
        ? designFlow ? 'Elegir sabores' : 'Elegir relleno y adicionales'
        : 'Continuar'
      : step === 1
        ? builderReady
          ? hasDetails ? 'Continuar a detalles' : finalActionLabel
          : `Elegir ${(builder.missingGroups[0] ?? 'opciones').toLocaleLowerCase('es')}`
        : finalActionLabel);
  const continueDisabled =
    !selectionReady ||
    !selectedVariant ||
    !customValid ||
    !quantityValid ||
    referenceBusy ||
    (isFinalStep && builderReady && !groupContinueLabel && !canAdd) ||
    (needsQuote && builder.isLoading);
  const desktopContinueDisabled = continueDisabled || (guidedCake && step === 1 && !currentGroupComplete);
  const catalogMobile = !designFlow && !specialRequest && !isAdvanced;
  const mobileContinueLabel = selectionHydrating ? 'Cargando...' : catalogMobile && step === 0 && !isFinalStep ? 'Continuar' : continueLabel;
  const deliveryLabel = deliveryType === 'PICKUP' ? pickupBranch?.name : address?.line1;
  const servingLabel = singlePresentation?.servingSize
    ? saleContentLabel({ ...singlePresentation, servingUnit: singlePresentation.servingUnit ?? 'porciones' })
    : 'Formato único';
  const servingsHighlight = customSelected && requestedServings
    ? `${requestedServings} porciones`
    : selectedSizeGuide
      ? `${selectedSizeGuide.minServings}–${selectedSizeGuide.maxServings} porciones`
      : selectedVariant?.servingSize
        ? saleContentLabel({ ...selectedVariant, servingUnit: selectedVariant.servingUnit ?? 'porciones' })
        : null;
  const mobileSelectionName = customSelected
    ? 'Tamaño personalizado'
    : cakeSizeName(selectedVariant?.name ?? 'Elige un tamaño');
  const mobileFlavorSizeContext = customSelected
    ? sizeLabel
    : `${mobileSelectionName} · ${sizeLabel}`;
  const quantityField = (id = 'cake-quantity') => (
    <Input
      id={id}
      label={singlePresentation ? 'Cantidad' : 'Cantidad de presentaciones'}
      type="number"
      min="1"
      max="20"
      step="1"
      inputMode="numeric"
      value={quantity || ''}
      onChange={(event) => setQuantity(Number(event.target.value))}
      error={!quantityValid ? 'Elige entre 1 y 20 presentaciones.' : undefined}
    />
  );
  const mobileFlowSteps = [
    { key: 'size', label: isCake ? 'Porciones' : 'Presentación', kind: 'size' as const, groupId: null },
    ...groups.map((group) => ({ key: `group-${group.id}`, label: group.name, kind: 'group' as const, groupId: group.id })),
    ...(hasDetails ? [{ key: 'details', label: 'Detalles', kind: 'details' as const, groupId: null }] : []),
  ];
  const mobileFlowIndex = step === 0
    ? 0
    : step === 2
      ? Math.max(0, mobileFlowSteps.length - 1)
      : currentGroup ? activeGroupIndex + 1 : 0;
  const mobileBlueprint = !isAdvanced && !specialRequest && !manualQuoteOpen;
  const desktopSizeStep = guidedCake && step === 0 && mobileBlueprint;
  const inlineDesktopQuote = desktopSizeStep && !customRule?.enabled && customRule?.quoteEnabled !== false && product.preparationMode !== 'READY_STOCK';
  const showingDesktopQuote = inlineDesktopQuote && sizeQuoteOpen;
  const mobileCurrentFlowStep = mobileFlowSteps[mobileFlowIndex] ?? null;
  const mobileBlueprintGroup = mobileCurrentFlowStep?.kind === 'group'
    ? groups[mobileFlowIndex - 1] ?? null
    : null;
  const mobileBlueprintIsAddons = Boolean(
    mobileBlueprintGroup && /adicional|extra|complement|experien|invitaci/i.test(`${mobileBlueprintGroup.name} ${mobileBlueprintGroup.code}`),
  );
  const mobileGroupComplete = mobileBlueprintGroup
    ? builder.unitsInGroup(mobileBlueprintGroup) >= mobileBlueprintGroup.minSelection &&
      builder.unitsInGroup(mobileBlueprintGroup) <= mobileBlueprintGroup.maxSelection
    : false;
  const mobileGroupActionLabel = mobileBlueprintGroup && !mobileGroupComplete && mobileBlueprintGroup.minSelection > 0
    ? `Elige ${mobileBlueprintGroup.name.toLocaleLowerCase('es')}`
    : 'Continuar';
  const mobileBlueprintIsDetails = mobileCurrentFlowStep?.kind === 'details' && hasDetails;
  const mobileContinueAction = mobileBlueprintIsDetails
    ? 'Revisar mi torta'
    : isFinalStep && !nextGroup && (!mobileBlueprintGroup || mobileGroupComplete)
      ? finalActionLabel
      : mobileFlowIndex === 0 ? continueLabel : mobileGroupActionLabel;
  const wideDetails = guidedCake && mobileBlueprint && mobileBlueprintIsDetails;
  const mobilePreviousStep = mobileFlowIndex > 0 ? mobileFlowSteps[mobileFlowIndex - 1] : null;
  const mobileBackLabel = mobilePreviousStep ? `Volver a ${mobilePreviousStep.label}` : 'Volver al catálogo';
  const goToPreviousFlowStep = () => {
    if (mobileFlowIndex === 0) {
      navigate(
        businessEntry ? ROUTES.business : specialRequest ? ROUTES.cake(product.slug) : ROUTES.menu,
        specialRequest ? { state: { customCakeEntry: true } } : undefined,
      );
      return;
    }
    const previousStep = mobilePreviousStep;
    if (!previousStep) return;
    if (previousStep.kind === 'size') {
      goToStep(0);
      return;
    }
    if (previousStep.kind === 'group' && previousStep.groupId !== null) {
      editGroup(previousStep.groupId);
      return;
    }
    goToStep(0);
  };
  mobileBackHandlerRef.current = goToPreviousFlowStep;
  const mobileCustomQuotePending = customSelected && !customRule?.enabled;
  const mobileDisplayedPrice = selectionHydrating
    ? 'Cargando...'
    : mobileCustomQuotePending
    ? 'Por calcular'
    : validatedQuote
      ? formatCurrency(validatedQuote.lineTotal)
    : pricePreview
      ? formatCurrency(pricePreview.lineTotal)
      : basePrice !== null
        ? formatCurrency(basePrice)
        : 'Por calcular';
  const inlineSizeQuote = !customRule?.enabled && sizeQuoteOpen ? (
    <CakeFreeformRequest
      theme={theme}
      product={product}
      slots={slots}
      branchId={branchId}
      deliveryType={deliveryType}
      deliveryLabel={deliveryLabel}
      slotsLoading={slotsLoading}
      slotsError={slotsError}
      slotsReason={slotsReason}
      minLeadHours={profile.minLeadHours}
      onChooseBranch={openLocationModal}
      authenticated={authenticated}
      onLogin={() =>
        navigate(ROUTES.login, {
          state: { from: `${ROUTES.cake(product.slug)}${location.search}` },
        })
      }
      isOpen
      onOpenChange={setSizeQuoteOpen}
      initialServings={
        manualQuoteServings ??
        (theme
          ? Math.max(theme.minServings, Number(selectedVariant?.servingSize) || 0)
          : Number(selectedVariant?.servingSize) || undefined)
      }
      mobileEmbedded
      mobileCompactQuote
    />
  ) : null;

  const signInForPreview = () => {
    if (!selectedVariant) return;
    try {
      writeCakeDetailsDraft(visualDraftKey, message, designDetails, visualDesign, referenceDataUrl);
      saveCakePreviewLoginDraft({
        path: currentPath,
        variantId: selectedVariant.id,
        selections: builder.selections,
        quantity,
        requestedServings,
        editItemId: editing?.id,
      });
    } catch {
      setError('No pudimos guardar tu diseño para volver después de iniciar sesión.');
      return;
    }
    navigate(ROUTES.login, { state: { from: currentPath } });
  };

  const proposalAlt = 'Imagen de referencia generada con IA para tu torta';
  const renderReferenceProposal = (largePreview = false) => (
    <>
      {!preview.generatedDataUrl && (
        <div className="cake-ai-reference__action">
          <div>
            <strong>Imagen con IA (opcional)</strong>
            <small>Usa tu descripción, con o sin foto.</small>
            <p role="status" className="text-xs font-semibold leading-5 text-ink">{preview.quotaMessage}</p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            leftIcon={<Sparkles className="size-3.5" />}
            onClick={authenticated ? () => void preview.generate() : signInForPreview}
            disabled={authenticated && !preview.canGenerate}
          >
            {!authenticated ? 'Ingresar para generar' : preview.generating ? 'Generando…' : 'Generar imagen'}
          </Button>
        </div>
      )}
      {preview.generationError && (
        <p role="alert" className="cake-ai-reference__proposal-error">{preview.generationError}</p>
      )}
      {preview.phase === 'unavailable' && (
        <p role="status" className="rounded-card bg-surface-muted p-3 text-xs text-ink-muted">
          La generación de imágenes no está disponible ahora. Puedes subir una foto o continuar con tu pedido.
        </p>
      )}
      {preview.generatedDataUrl && (
        <div className="cake-ai-reference__proposal" aria-live="polite">
          <div className="cake-ai-reference__proposal-heading">
            {largePreview ? (
              <h4 className="text-sm font-semibold leading-5 text-ink">Propuesta con IA</h4>
            ) : (
              <div>
                <span>Imagen generada con IA</span>
                <strong>Así podría verse tu referencia</strong>
              </div>
            )}
            <span className="cake-ai-reference__proposal-status">Generada</span>
          </div>
          {largePreview ? (
            <CakeReferenceViewer
              title="Propuesta generada con IA"
              alt={proposalAlt}
              src={preview.generatedDataUrl}
              triggerClassName="cake-reference-preview"
              showLabel
              label="Ampliar"
            >
              <img src={preview.generatedDataUrl} alt={proposalAlt} />
            </CakeReferenceViewer>
          ) : <img className="cake-ai-reference__proposal-image" src={preview.generatedDataUrl} alt={proposalAlt} />}
          <p role="status" className="text-xs font-semibold leading-5 text-ink">{preview.quotaMessage}</p>
          <Button type="button" size="sm" variant="outline" onClick={authenticated ? () => void preview.generate(true) : signInForPreview} disabled={authenticated && !preview.canGenerate}>
            {!authenticated ? 'Ingresar para generar' : preview.generating ? 'Generando…' : 'Generar otra imagen'}
          </Button>
        </div>
      )}
    </>
  );

  const productName = theme?.name ?? product.name;
  const productImage = theme?.imageUrls[0] ?? product.imageUrl;
  const detailsReferenceUpload = (
    <>
      <CakeReferenceUpload
        file={referenceFile}
        existingDataUrl={referenceDataUrl}
        onChange={selectReference}
        disabled={referenceBusy}
        largePreview={wideDetails}
      />
      {referenceBusy && <p role="status" className="mt-2 text-xs text-ink-muted">Preparando imagen…</p>}
      {referenceError && <p role="alert" className="mt-2 text-xs text-red-700">{referenceError}</p>}
    </>
  );

  const designFields = isCake && (details.inscription || details.occasion || details.finish) ? (
    <div className={wideDetails ? 'flex flex-wrap gap-4 [&>*]:min-w-0 [&>*]:flex-[1_1_11rem]' : 'mb-4 grid gap-3'}>
      {details.inscription && (
        <Input
          label="Texto exacto sobre la torta"
          shrinkLabel={wideDetails}
          placeholder={wideDetails ? 'Ej. Feliz cumpleaños, Ana' : undefined}
          maxLength={150}
          value={designDetails.inscription}
          onChange={(event) => setDesignDetails({ ...designDetails, inscription: event.target.value })}
        />
      )}
      {details.occasion && (
        <Input
          label="Ocasión"
          shrinkLabel={wideDetails}
          placeholder={wideDetails ? 'Ej. Cumpleaños' : undefined}
          maxLength={100}
          value={designDetails.occasion}
          onChange={(event) => setDesignDetails({ ...designDetails, occasion: event.target.value })}
        />
      )}
      {details.finish && (
        <Input
          label="Colores y acabado"
          shrinkLabel={wideDetails}
          placeholder={wideDetails ? 'Ej. Crema y detalles dorados' : undefined}
          maxLength={300}
          value={designDetails.finish}
          onChange={(event) => setDesignDetails({ ...designDetails, finish: event.target.value })}
        />
      )}
    </div>
  ) : null;
  const designFieldsSummary = Object.values(cleanedDesignDetails).filter(Boolean).join(' · ');

  return (
    <div
      className={`cake-page container-shell ${mobileBlueprint ? 'cake-page--mobile-blueprint' : 'pb-28'} ${catalogMobile ? 'cake-page--catalog' : 'pt-5 sm:pt-6'} ${guidedCake && sizeQuoteOpen ? 'cake-page--inline-quote' : ''} ${wideDetails ? 'cake-page--review-layout' : ''} ${guidedCake || singlePresentation ? 'lg:pb-8' : 'lg:pb-16'}`}
    >
      {previewToken && !editing && (
        <div
          role={sharedImport.error && !sharedPending ? 'alert' : 'status'}
          className={`mb-5 rounded-xl border p-4 text-sm leading-6 ${sharedImport.error && !sharedPending ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-brand-200 bg-brand-50 text-brand-900'}`}
        >
          {sharedPending ? (
            'Cargando las opciones de la vista compartida…'
          ) : sharedImport.error ? (
            <>
              <p>{sharedImport.error}</p>
              <button
                type="button"
                onClick={() => {
                  setSharedImport({ token: '', snapshot: null, error: '' });
                  setSharedRetry((current) => current + 1);
                }}
                className="mt-2 font-semibold underline"
              >
                Volver a intentar
              </button>
            </>
          ) : sharedNotice?.token === previewToken ? (
            sharedNotice.message
          ) : (
            'Recuperando tu combinación…'
          )}
        </div>
      )}
      <nav
        aria-label="Ruta de navegación"
        className={`mb-5 items-center gap-2 text-label text-ink-muted ${catalogMobile || mobileBlueprint ? 'hidden lg:flex' : 'flex'}`}
      >
        <Link
          to={businessEntry ? ROUTES.business : specialRequest ? ROUTES.cake(product.slug) : ROUTES.menu}
          state={specialRequest ? { customCakeEntry: true } : undefined}
          className="inline-flex items-center gap-1.5 hover:text-brand-700"
        >
          <ArrowLeft className="size-3.5" /> {businessEntry ? 'Para empresas' : specialRequest ? 'Crea tu torta' : 'Catálogo'}
        </Link>
        <ChevronRight className="size-3" />
        <span className="font-medium text-ink">{specialRequest ? 'Diseño especial' : theme?.name ?? product.name}</span>
      </nav>

      {catalogMobile && !mobileBlueprint && (
        <CatalogCakeHero
          key={product.id}
          product={product}
          price={validatedQuote?.unitPrice ?? pricePreview?.unitPrice ?? basePrice}
          presentation={servings ? `${sizeLabel} · ${servings} porciones` : sizeLabel}
          minLeadHours={profile.minLeadHours}
        />
      )}
      <header className={`cake-page-header mb-6 gap-5 sm:mb-7 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center ${catalogMobile || mobileBlueprint ? 'hidden lg:grid' : 'grid'}`}>
        <div className="min-w-0">
          <p className="cake-eyebrow">
            {designFlow ? 'Pastelería a tu medida' : 'Pastelería Misky Challay'}
          </p>
          <h1 className="cake-page-title mt-1 text-ink">{specialRequest ? 'Solicita un diseño especial' : theme?.name ?? product.name}</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-ink-muted">
            {specialRequest
              ? 'Cuéntanos una forma, tamaño o acabado diferente y prepararemos una propuesta para ti.'
              : theme?.saleMode === 'QUOTE'
              ? 'Cuéntanos las porciones y los detalles que imaginas. Revisaremos tu solicitud antes de confirmar el precio y la fecha.'
              : isAdvanced
                ? 'Comparte tu idea y diseñemos una torta para tu ocasión especial.'
                : designFlow && isCustom
                  ? guidedCake
                    ? 'Elige tus sabores y personaliza cada detalle. Confirmarás la fecha de entrega al finalizar la compra.'
                    : 'Elige tus sabores, personaliza cada detalle y consulta una fecha de entrega.'
                  : product.description || 'Elige una presentación y consulta una fecha de entrega.'}
          </p>
          {!isAdvanced && !specialRequest && (basePrice !== null || servingsHighlight) && (
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-ink-muted" aria-label="Información rápida de la torta">
              {basePrice !== null && <span className="font-semibold text-brand-800">Desde {formatCurrency(basePrice)}</span>}
              {servingsHighlight && <span>{servingsHighlight}</span>}
            </div>
          )}
        </div>
        <div className="flex min-w-0 items-center gap-3 sm:justify-end">
          <ResponsiveImage
            src={theme?.imageUrls[0] ?? product.imageUrl ?? '/images/cakes/custom.svg'}
            sizes="56px"
            variant="thumbnail"
            loading="lazy"
            alt={theme?.name ?? 'Torta de referencia'}
            className="size-14 shrink-0 rounded-xl object-cover sm:hidden"
          />
          <div className="cake-lead-card flex min-w-0 items-center gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700">
              <Clock3 className="size-4" strokeWidth={1.5} />
            </span>
            <p className="text-xs font-semibold text-ink">
              {productAvailabilityLabel(product, hasDeliveryDestination({ branchId, deliveryType, address, pickupBranch }))}
              <span className="mt-0.5 block text-label font-normal text-ink-muted">
                {product.preparationMode === 'READY_STOCK'
                  ? 'Sujeto a existencias del taller'
                  : `${profile.minLeadHours} horas de anticipación`}
              </span>
            </p>
          </div>
        </div>
      </header>
      {mobileBlueprint && (
        <section className={`cake-mobile-blueprint ${wideDetails ? 'md:hidden' : 'lg:hidden'} ${catalogMobile ? 'cake-mobile-blueprint--catalog' : ''}`} aria-label="Configura tu pedido paso a paso">
          {mobileFlowIndex === 0 && (
            <>
              <article className="cake-mobile-blueprint__card">
              <div className="cake-mobile-blueprint__card-heading">
                <span className="cake-mobile-blueprint__card-number">1</span>
                <div>
                  <h1 className="mb-1 text-sm font-bold text-ink">{theme?.name ?? product.name}</h1>
                  <span className="cake-mobile-blueprint__step-label">Paso 1 de {mobileFlowSteps.length}</span>
                  <h2>{isCake ? '¿Para cuántas personas?' : 'Elige tu presentación'}</h2>
                  <p>{isCake ? 'Cuántas porciones necesitas?' : 'Selecciona el formato para continuar.'}</p>
                </div>
              </div>
              <div className="cake-mobile-blueprint__preview relative">
                <ResponsiveImage
                  src={theme?.imageUrls[0] ?? product.imageUrl ?? '/images/cakes/custom.svg'}
                  sizes="(min-width: 640px) 720px, 82vw"
                  priority="high"
                  alt={`Referencia de ${theme?.name ?? product.name}`}
                />
                {catalogMobile && <FavoriteButton
                  product={{
                    productId: product.id,
                    slug: product.slug,
                    name: product.name,
                    imageUrl: product.imageUrl,
                    priceFrom: product.variants.length ? Math.min(...product.variants.map((variant) => variant.basePrice)) : 0,
                    type: product.type,
                  }}
                  className="absolute right-2 top-2 size-11"
                />}
              </div>
              <div className="cake-mobile-blueprint__size-selector">
                {selectionHydrating ? <CakeSizeSelectorSkeleton /> : selectionLoadError ? <CakeBuilderLoadError message={builder.loadError!} onRetry={builder.retryLoad} /> : <CakeSizeSelector
                  isCake={isCake}
                  variants={allowedVariants.map((variant) => ({
                    ...variant,
                    basePrice:
                      variant.basePrice +
                      (theme?.variantRules.find((rule) => rule.variantId === variant.id)?.priceDelta ?? 0),
                  }))}
                  variantId={effectiveVariantId}
                  rule={null}
                  sizeGuides={isCake ? customRule?.sizeGuides : undefined}
                  quoteRange={theme?.saleMode === 'CONFIGURED' ? { min: theme.minServings, max: theme.maxServings } : undefined}
                  customSelected={customSelected}
                  customServings={customServings}
                  customValid={customValid}
                  customLabel={customRule?.enabled ? undefined : 'Personalizado'}
                  onVariantChange={(id) => {
                    setCustomSelected(false);
                    setSizeQuoteOpen(false);
                    builder.setVariantId(id);
                  }}
                  onCustomSelect={() => {
                    if (!customRule?.baseVariantId) return;
                    setCustomSelected(true);
                    setCustomServings(customServings || String(customRule.minServings));
                    builder.setVariantId(customRule.baseVariantId);
                  }}
                  onServingsChange={(value) => {
                    if (!customRule?.baseVariantId) return;
                    setCustomServings(value);
                    setCustomSelected(true);
                    builder.setVariantId(customRule.baseVariantId);
                  }}
                  onRequestQuote={requestManualQuote}
                />}
              </div>
              {catalogMobile && quantityField('mobile-cake-quantity')}
              {offersCustomChoice && (customRule?.enabled ? (
                <div className="cake-mobile-blueprint__custom-size">
                  <div>
                    <h3>Otra cantidad de porciones</h3>
                    <p>Los tamaños estándar llegan hasta {customRule.minServings - 1} porciones. Indica otra cantidad y calcularemos el precio.</p>
                  </div>
                  <Input
                    id="mobile-custom-cake-servings"
                    label="Número de porciones"
                    type="number"
                    min={customRule.minServings}
                    max={customRule.maxServings}
                    step={1}
                    inputMode="numeric"
                    value={customServings}
                    onChange={(event) => {
                      setCustomServings(event.target.value);
                      setCustomSelected(true);
                      if (customRule.baseVariantId) builder.setVariantId(customRule.baseVariantId);
                    }}
                  />
                </div>
              ) : (
                <button
                  type="button"
                  className="cake-mobile-blueprint__custom-quote"
                  aria-expanded={sizeQuoteOpen}
                  onClick={() => setSizeQuoteOpen((current) => !current)}
                >
                  <span className="cake-mobile-blueprint__custom-quote-check" aria-hidden="true">
                    {sizeQuoteOpen && <Check className="size-3.5" strokeWidth={3} />}
                  </span>
                  <span className="cake-mobile-blueprint__custom-quote-copy">
                    <span className="cake-mobile-blueprint__custom-quote-label">Más opciones</span>
                    <strong>{sizeQuoteOpen ? 'Cerrar cotización' : 'Solicitar cotización'}</strong>
                    <small>{sizeQuoteOpen ? 'Indica las porciones y cuéntanos tu idea.' : 'Para otra cantidad o un diseño especial.'}</small>
                  </span>
                  {sizeQuoteOpen ? (
                    <ChevronUp className="size-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
                  )}
                </button>
              ))}
              {!wideConfigurator && inlineSizeQuote && (
                <div className="cake-mobile-blueprint__custom-quote-form">{inlineSizeQuote}</div>
              )}
              </article>
              <button
                type="button"
                className="cake-mobile-blueprint__summary-trigger"
                onClick={() => setSummaryExpanded(true)}
                aria-haspopup="dialog"
              >
                <span>{isCake ? 'Ver resumen de tu torta' : 'Ver resumen del pedido'}</span>
                <ChevronRight className="size-3.5" aria-hidden="true" />
              </button>
            </>
          )}

          {mobileBlueprintGroup && (
            <article className="cake-mobile-blueprint__card">
              <div className="cake-mobile-blueprint__card-heading">
                <span className="cake-mobile-blueprint__card-number">{mobileFlowIndex + 1}</span>
                <div>
                  <span className="cake-mobile-blueprint__step-label">Paso {mobileFlowIndex + 1} de {mobileFlowSteps.length}</span>
                  <div className="cake-mobile-blueprint__title-row">
                    <h2>{mobileBlueprintGroup.name}</h2>
                    {mobileBlueprintIsAddons && <span className="cake-mobile-blueprint__optional-badge">Opcional</span>}
                  </div>
                  <p>{mobileBlueprintIsAddons ? 'Personaliza los detalles finales.' : mobileBlueprintGroup.minSelection > 0 ? 'Elige 1 opción para continuar.' : 'Opcional'}</p>
                </div>
              </div>
              {!mobileBlueprintIsAddons && (
                <p className="cake-mobile-blueprint__selection-inline" aria-label="Tamaño elegido">
                  {mobileFlavorSizeContext}
                </p>
              )}
              <button
                type="button"
                className="cake-mobile-blueprint__summary-trigger"
                onClick={() => setSummaryExpanded(true)}
                aria-haspopup="dialog"
              >
                <span>{isCake ? 'Ver resumen de tu torta' : 'Ver resumen del pedido'}</span>
                <ChevronRight className="size-3.5" aria-hidden="true" />
              </button>
              {builder.isLoading ? (
                <CakeOptionsPanelSkeleton count={4} />
              ) : mobileBlueprintIsAddons ? (
                <CakeAddonsPanel
                  builder={builder}
                  group={mobileBlueprintGroup}
                  priceScale={priceScale}
                />
              ) : (
                <CakeOptionsPanel
                  builder={builder}
                  activeGroupId={mobileBlueprintGroup.id}
                  onGroupChange={(id) => {
                    if (id !== null) setActiveGroupId(id);
                  }}
                  priceScale={priceScale}
                  sizeLabel={mobileSelectionName}
                  compactCards
                  showMobileProgress={false}
                  showInternalNext={false}
                  showGroupHeader={false}
                />
              )}
            </article>
          )}

          {mobileBlueprintIsDetails && (
            <article className="cake-mobile-blueprint__card">
              <div className="cake-mobile-blueprint__card-heading">
                <span className="cake-mobile-blueprint__card-number">{mobileFlowSteps.length}</span>
                <div>
                  <span className="cake-mobile-blueprint__step-label">Paso {mobileFlowSteps.length} de {mobileFlowSteps.length}</span>
                  <h2>Tu idea, nuestra IA</h2>
                  <p>Describe tu torta y genera una propuesta con IA. La foto es opcional.</p>
                </div>
              </div>
              <button
                type="button"
                className="cake-mobile-blueprint__summary-trigger"
                onClick={() => setSummaryExpanded(true)}
                aria-haspopup="dialog"
              >
                <span>{isCake ? 'Ver resumen de tu torta' : 'Ver resumen del pedido'}</span>
                <ChevronRight className="size-3.5" aria-hidden="true" />
              </button>
              {isCake && (
                <CakeReferenceUpload
                  file={referenceFile}
                  existingDataUrl={referenceDataUrl}
                  onChange={selectReference}
                  disabled={referenceBusy}
                />
              )}
              {details.notes && (
                <Textarea
                  id="cake-mobile-message"
                  label="Detalles de la celebración (opcional)"
                  rows={5}
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  maxLength={isCake ? 250 : 255}
                  placeholder="Ej. cumpleaños, colores, nombre y acabado que imaginas."
                  hint={`${message.length}/${isCake ? 250 : 255}`}
                />
              )}
              {designFields}
              {renderReferenceProposal()}
            </article>
          )}
        </section>
      )}
      {repeat.value && (
        <p role="status" className="mb-4 rounded-xl bg-brand-50 p-4 text-sm">
          Recuperamos tu idea y referencias. Revisa el texto y elige una nueva fecha. El equipo
          publicar? una nueva cotizaci?n; el precio anterior no se reutiliza.
        </p>
      )}
      {!product.isAvailable && (
        <p
          role="status"
          className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
        >
          Este producto no está disponible en el taller seleccionado. Puedes revisar otra ubicación
          o volver al catálogo.
        </p>
      )}

      {isAdvanced ? (
        <CakeDesignWizard
          key={repeat.value?.request.id ?? 'new'}
          prefill={repeat.value}
          product={product}
          profile={profile}
          builder={builder}
          slots={slots}
          slotId={slotId}
          onSlotChange={setSlotId}
          branchId={branchId}
          onChooseBranch={openLocationModal}
          authenticated={authenticated}
          onLogin={() =>
            navigate(ROUTES.login, {
              state: { from: `${ROUTES.cake(product.slug)}${location.search}` },
            })
          }
          onSubmit={submitDesign}
          busy={busy}
          error={error}
        />
      ) : (
        <div
          data-cake-layout
          className={`${mobileBlueprint ? (wideDetails ? 'hidden md:grid md:grid-cols-[minmax(0,1fr)_minmax(15rem,33%)] md:gap-5' : 'hidden lg:grid') : 'grid'} items-start gap-6 lg:gap-8 ${wideSummary && !manualQuoteOpen ? 'lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_420px]' : 'lg:grid-cols-[minmax(0,1fr)_340px]'}`}
        >
          <div className="min-w-0 space-y-5">
            {!specialRequest && theme && <CakeThemeBanner theme={theme} onAdapt={requestManualQuote} />}
            {!specialRequest && theme?.saleMode !== 'QUOTE' && (
              <section
                id="cake-configurator"
                className="cake-surface scroll-mt-28 overflow-hidden"
                aria-label="Configura tu pedido"
              >
                <nav
                  aria-label="Pasos de personalización"
                  className={`cake-steps grid border-b border-line ${visibleSteps.length === 3 ? 'grid-cols-3' : visibleSteps.length === 2 ? 'grid-cols-2' : 'grid-cols-1'}`}
                >
                  {visibleSteps.map(({ label, index }, stepNumber) => {
                    const completed =
                      index === 0
                        ? customValid && Boolean(selectedVariant) && step > 0
                        : index === 1
                          ? builderReady && step > 1
                          : canAdd;
                    return (
                      <button
                        key={label}
                        type="button"
                        aria-current={step === index ? 'step' : undefined}
                        data-complete={completed}
                        onClick={() => goToStep(index)}
                        className="cake-step-button flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 px-1.5 py-2 text-label-xs sm:min-h-18 sm:flex-row sm:gap-3 sm:px-4 sm:py-3 sm:text-sm"
                      >
                        <span className="cake-step-number grid size-7 shrink-0 place-items-center rounded-full text-label-xs font-semibold">
                          {completed ? <Check className="size-3.5" /> : `0${stepNumber + 1}`}
                        </span>
                        <span className="min-w-0 text-center sm:text-left">
                          <span className="block font-semibold">{label}</span>
                          <span className="mt-0.5 hidden text-label-xs font-normal text-ink-muted md:block">
                            {index === 0 && singlePresentation
                              ? 'Revisa la cantidad'
                              : [
                                  isCake ? 'Elige las porciones' : 'Elige el formato',
                                  'Combina tus opciones',
                                  'Indicaciones del pedido',
                                ][index]}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </nav>
                {step === 1 && groups.length > 1 && (
                  <nav className="cake-mobile-personalization-steps md:hidden" aria-label="Pasos de personalizaciÃ³n">
                    <div className="cake-mobile-personalization-steps__track">
                      {mobileFlowSteps.filter((flowStep) => flowStep.kind !== 'details').map((flowStep, index) => {
                        const active = index === mobileFlowIndex;
                        const group = flowStep.groupId ? groups.find((entry) => entry.id === flowStep.groupId) : null;
                        const complete = flowStep.kind === 'size'
                          ? Boolean(selectedVariant)
                          : Boolean(group && builder.unitsInGroup(group) >= group.minSelection && builder.unitsInGroup(group) <= group.maxSelection);
                        return (
                          <button
                            key={flowStep.key}
                            type="button"
                            aria-current={active ? 'step' : undefined}
                            aria-label={`Paso ${index + 1}: ${flowStep.label}`}
                            onClick={() => {
                              if (flowStep.kind === 'size') goToStep(0);
                              else if (flowStep.groupId) {
                                setActiveGroupId(flowStep.groupId);
                                goToStep(1);
                              }
                            }}
                            className={`cake-mobile-flow-step ${active ? 'is-active' : ''} ${complete ? 'is-complete' : ''}`}
                          >
                            <span className="cake-mobile-flow-step__number">{complete ? <Check className="size-3" strokeWidth={3} /> : index + 1}</span>
                            <span>{flowStep.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </nav>
                )}

                <div key={step} className="cake-step-panel p-4 sm:p-7">
                  <div className="mb-6">
                    <p className="cake-section-eyebrow">
                      <span className="md:hidden">Paso {mobileFlowIndex + 1} de {mobileFlowSteps.length}</span>
                      <span className="hidden md:inline">
                        {guidedCake
                          ? `Paso ${mobileFlowIndex + 1} de ${mobileFlowSteps.length}`
                          : `Paso ${visibleSteps.findIndex((entry) => entry.index === step) + 1} de ${visibleSteps.length}`}
                      </span>
                    </p>
                    <h2
                      data-cake-step-heading
                      tabIndex={-1}
                      className="mt-1 text-title-sm font-semibold leading-tight tracking-tight text-ink outline-none sm:text-2xl"
                    >
                      {step === 0
                        ? singlePresentation
                          ? 'Revisa tu pedido'
                          : isCake
                            ? '¿Para cuántas personas?'
                            : 'Elige tu presentación'
                        : step === 1
                          ? 'Dale tu toque personal'
                          : 'Los últimos detalles'}
                    </h2>
                    <p className={`mt-2 text-sm leading-6 text-ink-muted ${catalogMobile && !wideDetails ? 'hidden lg:block' : ''}`}>
                      {step === 0
                        ? singlePresentation
                          ? 'Esta presentación ya está seleccionada. Ajusta la cantidad antes de continuar.'
                          : isCake
                            ? 'Encuentra el tamaño ideal para compartir.'
                            : 'Revisa el contenido, el precio y la cantidad de presentaciones.'
                        : step === 1
                          ? requiredGroups.length
                            ? 'Completa las opciones obligatorias. Los adicionales son opcionales.'
                            : 'Elige lo que quieras añadir. También puedes continuar sin extras.'
                          : wideDetails
                            ? 'Añade las indicaciones que quieras compartir con el taller.'
                            : 'Añade tus indicaciones y consulta una fecha con cupo antes de agregar tu pedido.'}
                    </p>
                  </div>

                  {step === 0 &&
                    (singlePresentation ? (
                      <section
                        className="cake-quantity-card p-4 sm:p-5"
                        aria-label="Presentación de tu pedido"
                      >
                        <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_minmax(170px,220px)] sm:items-center sm:gap-6">
                          <div className="min-w-0">
                            <p className="cake-section-eyebrow">Presentación incluida</p>
                            <div className="mt-2 flex items-center gap-3">
                              <span className="cake-size-art shrink-0">
                                <Package className="size-5" strokeWidth={1.5} />
                              </span>
                              <div className="min-w-0">
                                <h3 className="text-base font-semibold text-ink">
                                  {singlePresentation.name}
                                </h3>
                                <p className="mt-0.5 text-sm text-ink-muted">{servingLabel}</p>
                              </div>
                            </div>
                          </div>
                          <div className="min-w-0">{quantityField()}</div>
                        </div>
                        <div className="mt-5 flex flex-wrap items-end justify-between gap-4 border-t border-line pt-4">
                          <div>
                            <p className="text-xs text-ink-muted">Precio por presentación</p>
                            <p className="cake-price mt-0.5 text-xl font-semibold text-ink">
                              {formatCurrency(basePrice ?? singlePresentation.basePrice)}
                            </p>
                          </div>
                          <div className={catalogMobile ? 'hidden lg:block' : undefined}>
                            <Button
                              onClick={continueToNext}
                              disabled={continueDisabled}
                              className="w-full sm:w-auto"
                            >
                              Continuar <ArrowRight className="ml-2 size-4" />
                            </Button>
                          </div>
                        </div>
                      </section>
                    ) : (
                      <>
                        {selectionHydrating ? <CakeSizeSelectorSkeleton wideColumns={desktopSizeStep} /> : selectionLoadError ? <CakeBuilderLoadError message={builder.loadError!} onRetry={builder.retryLoad} /> : <CakeSizeSelector
                          isCake={isCake}
                          wideColumns={desktopSizeStep}
                          variants={allowedVariants.map((variant) => ({
                            ...variant,
                            basePrice:
                              variant.basePrice +
                              (theme?.variantRules.find((rule) => rule.variantId === variant.id)
                                ?.priceDelta ?? 0),
                          }))}
                          variantId={effectiveVariantId}
                          rule={offersCustomChoice && !inlineDesktopQuote ? customRule : null}
                          sizeGuides={isCake ? customRule?.sizeGuides : undefined}
                          quoteRange={
                            theme?.saleMode === 'CONFIGURED'
                              ? { min: theme.minServings, max: theme.maxServings }
                              : undefined
                          }
                          customSelected={customSelected || manualQuoteOpen}
                          customServings={customServings}
                          customValid={customValid}
                          customLabel={customRule?.enabled ? (designFlow ? undefined : 'Personalizable') : 'Personalizado'}
                          onVariantChange={(id) => {
                            setCustomSelected(false);
                            setManualQuoteOpen(false);
                            setSizeQuoteOpen(false);
                            builder.setVariantId(id);
                          }}
                          onCustomSelect={() => {
                            if (!customRule?.baseVariantId) return;
                            setCustomSelected(true);
                            setCustomServings(customServings || String(customRule.minServings));
                            builder.setVariantId(customRule.baseVariantId);
                          }}
                          onServingsChange={(value) => {
                            if (!customRule?.baseVariantId) return;
                            setCustomServings(value);
                            setCustomSelected(true);
                            builder.setVariantId(customRule.baseVariantId);
                          }}
                          onRequestQuote={requestManualQuote}
                        />}
                        {inlineDesktopQuote && (
                          <div className="cake-desktop-size-quote-panel mt-6 data-[expanded=true]:mt-8" data-expanded={sizeQuoteOpen}>
                            <button
                              type="button"
                              className="cake-mobile-blueprint__custom-quote cake-desktop-size-quote"
                              aria-expanded={sizeQuoteOpen}
                              aria-controls="desktop-size-quote"
                              onClick={() => {
                                if (sizeQuoteOpen) setCustomSelected(false);
                                setSizeQuoteOpen(!sizeQuoteOpen);
                              }}
                            >
                              <span className="grid size-10 shrink-0 place-items-center rounded-card bg-accent-100 text-accent-800">
                                <SlidersHorizontal className="size-5" aria-hidden="true" />
                              </span>
                              <span className="cake-mobile-blueprint__custom-quote-copy flex-1">
                                <span className="cake-mobile-blueprint__custom-quote-label">Más opciones</span>
                                <strong>{sizeQuoteOpen ? 'Cerrar cotización' : 'Solicitar cotización'}</strong>
                                <small>Para otra cantidad o un diseño especial.</small>
                              </span>
                              {sizeQuoteOpen ? <ChevronUp className="size-4 shrink-0" aria-hidden="true" /> : <ChevronRight className="size-4 shrink-0" aria-hidden="true" />}
                            </button>
                            <div id="desktop-size-quote" hidden={!sizeQuoteOpen} className="cake-desktop-size-quote-form">
                              {wideConfigurator && inlineSizeQuote}
                            </div>
                          </div>
                        )}
                        <div className={`cake-quantity-card mt-5 gap-4 p-4 sm:grid-cols-[minmax(0,1fr)_minmax(170px,220px)] sm:items-center sm:gap-6 sm:p-5 ${showingDesktopQuote ? 'hidden' : 'grid'}`}>
                          <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-ink">Tu pedido</h3>
                            <p className={`mt-1 text-sm leading-6 text-ink-muted ${catalogMobile ? 'hidden lg:block' : ''}`}>
                              Cada unidad corresponde a la presentación seleccionada.{' '}
                              {theme?.saleMode === 'CONFIGURED'
                                ? 'Si necesitas otras porciones, solicita una cotización para este diseño.'
                                : isCustom
                                  ? !desktopSizeStep && 'En el siguiente paso podrás elegir las opciones y ver sus precios.'
                                  : 'Consulta fechas y horarios con cupo debajo de tu selección.'}
                            </p>
                          </div>
                          <div className="min-w-0">{quantityField()}</div>
                        </div>
                      </>
                    ))}

                  {step === 1 && (
                    <>
                      {builder.isLoading ? (
                        <CakeOptionsPanelSkeleton count={6} />
                      ) : builder.loadError ? (
                        <div role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">
                          <p>{builder.loadError}</p>
                          <Button
                            variant="outline"
                            size="sm"
                            className="mt-3"
                            onClick={builder.retryLoad}
                          >
                            Volver a cargar
                          </Button>
                        </div>
                      ) : groups.length ? (
                        <>
                          <div className="mb-4 flex items-center justify-between text-xs">
                            <span className="font-medium text-ink-muted">Tu combinación</span>
                            <span className="font-semibold text-brand-700">
                              {requiredGroups.length ? `${completedGroups} de ${requiredGroups.length} obligatorios listos` : 'Sin elecciones obligatorias'}
                            </span>
                          </div>
                          <CakeOptionsPanel
                            builder={builder}
                            activeGroupId={activeGroupId}
                            onGroupChange={changeGroup}
                            priceScale={priceScale}
                            sizeLabel={mobileSelectionName}
                            showMobileProgress={false}
                          />
                        </>
                      ) : (
                        <p className="rounded-xl bg-surface-muted p-4 text-sm text-ink-muted">
                          Esta torta ya tiene su receta lista. Continúa para añadir indicaciones.
                        </p>
                      )}
                      {visiblePresets.length > 0 && (
                        <CakeInspirationGallery
                          presets={visiblePresets}
                          onApply={(preset) => {
                            builder.applySelections(preset.selections);
                            toast.success(`Combinación «${preset.name}» aplicada`);
                          }}
                        />
                      )}
                    </>
                  )}

                  {step === 2 && hasDetails && (
                    <div className="space-y-6">
                      {!wideDetails && <p className="rounded-card border border-brand-100 bg-brand-50/50 p-4 text-sm leading-6 text-ink-muted">
                        La dirección, el costo de delivery y la fecha disponible se confirmarán en
                        el checkout antes de pagar.
                      </p>}
                      <section className={wideDetails ? 'rounded-card border border-line bg-surface-muted/30 p-4 lg:p-5' : 'border-t border-line pt-5'}>
                        <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
                          <MessageSquareText className="size-4 text-brand-700" aria-hidden="true" />{' '}
                          {wideDetails
                            ? 'Indicaciones de diseño'
                            : designFlow
                            ? 'Describe el diseño que imaginas'
                            : 'Indicaciones para el pedido'}
                        </h3>
                        <p className="mb-4 mt-2 text-xs leading-5 text-ink-muted">
                          {wideDetails
                            ? 'Cuéntanos cómo quieres tu torta. Puedes usar esta descripción para generar una propuesta con IA.'
                            : designFlow
                            ? 'Indica la ocasión, el nombre, la edad, los colores y el texto que quieres sobre la torta. Al generar con IA, usaremos esta descripción junto con tu foto y tus sabores.'
                            : 'Agrega cualquier detalle importante para preparar tu pedido.'}
                        </p>
                        {(!wideDetails || !details.notes) && designFields}
                        {details.notes && <Textarea
                          id="cake-message"
                          label={
                            designFlow
                              ? 'Descripción de tu torta (opcional)'
                              : 'Indicaciones (opcional)'
                          }
                          shrinkLabel={wideDetails}
                          rows={wideDetails ? 2 : 4}
                          maxRows={wideDetails ? 5 : undefined}
                          value={message}
                          onChange={(event) => setMessage(event.target.value)}
                          maxLength={isCake ? 500 : 255}
                          placeholder={
                            wideDetails
                              ? 'Ej. Torta azul con flores pequeñas y el mensaje «Feliz cumpleaños, Ana».'
                              : designFlow
                              ? 'Ej. Cumpleaños de Pepe, 15 años. Escribir «Feliz cumpleaños, Pepe», añadir velas con el número 15 y detalles dorados.'
                              : 'Ej. Empacar las unidades por separado'
                          }
                          hint={`${message.length}/${isCake ? 500 : 255} caracteres${designFlow && !guidedCake ? ' · Después de editar, pulsa Generar o Actualizar propuesta con IA.' : ''}`}
                        />}
                        {wideDetails && details.notes && designFields && (
                          <details className="group mt-3 rounded-card border border-line bg-surface">
                            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-card px-3 py-2.5 text-sm font-semibold text-ink hover:bg-surface-muted [&::-webkit-details-marker]:hidden">
                              <SlidersHorizontal className="size-4 shrink-0 text-brand-700" aria-hidden="true" />
                              <span className="min-w-0 flex-1">
                                Más detalles <span className="font-normal text-ink-muted">(opcional)</span>
                                <span className="block truncate text-xs font-normal text-ink-muted group-open:hidden">
                                  {designFieldsSummary || 'Texto exacto, ocasión y colores'}
                                </span>
                              </span>
                              <ChevronDown className="size-4 shrink-0 text-ink-muted group-open:rotate-180" aria-hidden="true" />
                            </summary>
                            <div className="border-t border-line px-3 pb-4 pt-5">{designFields}</div>
                          </details>
                        )}
                        {!wideDetails && designFlow && isCake && (
                          <div className="mt-5">
                            <h4 className="mb-2 text-sm font-semibold text-ink">
                              Imagen de referencia{' '}
                              <span className="font-normal text-ink-muted">(opcional)</span>
                            </h4>
                            <p className="mb-3 text-xs leading-5 text-ink-muted">
                              Sube una foto de la torta que imaginas. La IA conservará su estilo y
                              aplicará tu descripción, tus sabores y tu relleno.
                              {threeD && ' La vista 3D es opcional.'}
                            </p>
                            {detailsReferenceUpload}
                          </div>
                        )}
                        {guidedCake && !wideDetails && <div className="mt-5 grid gap-3">{renderReferenceProposal()}</div>}
                      </section>
                      {wideDetails && (
                        <section aria-labelledby="cake-details-reference-heading" className="cake-details-reference rounded-card border border-line p-4 lg:p-5">
                          <h3 id="cake-details-reference-heading" className="flex items-center gap-2 text-sm font-semibold text-ink">
                            <ImagePlus className="size-4 text-brand-700" aria-hidden="true" /> Referencia visual
                          </h3>
                          <p className="mb-4 mt-2 text-xs leading-5 text-ink-muted">
                            Puedes subir una foto o generar una propuesta con tus sabores e indicaciones.
                          </p>
                          <div className="cake-details-reference__options">
                            {isCake && <div className="min-w-0">{detailsReferenceUpload}</div>}
                            <div className="grid min-w-0 gap-2">{renderReferenceProposal(true)}</div>
                          </div>
                        </section>
                      )}
                    </div>
                  )}

                  {catalogMobile && builder.validationMessage && (
                    <p role="alert" className="mt-5 rounded-xl bg-red-50 p-4 text-sm text-red-800">
                      {builder.validationMessage}
                    </p>
                  )}
                  {error && (
                    <p role="alert" className="mt-5 rounded-xl bg-red-50 p-4 text-sm text-red-800">
                      {error}
                    </p>
                  )}
                  {!desktopSizeStep && !(step === 0 && singlePresentation) && (
                    <div className={`mt-7 flex-wrap items-center justify-between gap-3 border-t border-line pt-5 ${catalogMobile && step === 0 ? 'hidden lg:flex' : 'flex'}`}>
                      {step > 0 ? (
                        <button
                          type="button"
                          onClick={guidedCake ? goToPreviousFlowStep : () => goToStep(visibleSteps[Math.max(0, visibleSteps.findIndex(entry => entry.index === step) - 1)].index)}
                          aria-label={guidedCake ? mobileBackLabel : undefined}
                          className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-ink-muted hover:text-brand-700"
                        >
                          <ArrowLeft className="size-4" /> Volver
                        </button>
                      ) : (
                        <span className={`text-label text-ink-muted ${catalogMobile ? 'hidden lg:inline' : ''}`}>
                          {isFinalStep ? 'Revisa tu presentación antes de agregarla al carrito.' : 'Puedes cambiarlo en el siguiente paso.'}
                        </span>
                      )}
                      {!wideDetails && (step !== 1 || guidedCake) && (
                        <div className={catalogMobile ? 'hidden lg:block' : undefined}>
                          <Button onClick={continueToNext} disabled={desktopContinueDisabled || (guidedCake && builder.isQuoting)}>
                            {step === 0 && !isFinalStep
                              ? isCustom
                                ? designFlow ? 'Continuar con los sabores' : 'Continuar a personalización'
                                : 'Continuar'
                              : continueLabel}
                            {isFinalStep && canAdd ? (
                              <ShoppingBag className="ml-2 size-4" />
                            ) : (
                              <ArrowRight className="ml-2 size-4" />
                            )}
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </section>
            )}

            {!guidedCake && !specialRequest && !manualQuoteOpen && theme?.saleMode !== 'QUOTE' && <div className={designFlow && !mobileBlueprint ? undefined : 'hidden lg:block'}><CakeAvailabilityNotice
              item={product.isAvailable && quantityValid && customValid && selectedVariant && (!needsQuote || validatedQuote) ? {
                productId: product.id, variantId: selectedVariant.id, quantity,
                selections: builder.selections, requestedServings,
                themeId: theme?.id, themeVersion: theme?.version,
              } : null}
              minLeadHours={Math.max(profile.minLeadHours, theme?.minLeadHours ?? 0)}
              readyStock={product.preparationMode === 'READY_STOCK'} initialPreference={editing?.preferredDelivery}
              onChange={setPreferredDelivery} /></div>}

            {!guidedCake && designFlow && isCake && profile.saleMode === 'SEMI_CUSTOM' && !specialRequest && !theme && !repeat.value && (
              <section className="cake-surface flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-7" aria-labelledby="special-cake-request-title">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-50 text-accent-700">
                    <MessageSquareText className="size-5" strokeWidth={1.6} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h2 id="special-cake-request-title" className="text-base font-semibold leading-6 text-ink">
                      ¿Necesitas una torta fuera de estas opciones?
                    </h2>
                    <p className="mt-1 text-sm leading-6 text-ink-muted">
                      Solicita un diseño especial para otra forma, tamaño o acabado.
                    </p>
                  </div>
                </div>
                <Button
                  component={Link}
                  to={`${ROUTES.cake(product.slug)}?solicitud=especial`}
                  variant="outline"
                  className="w-full shrink-0 sm:w-auto"
                  endIcon={<ArrowRight className="size-4" />}
                >
                  Solicitar diseño especial
                </Button>
              </section>
            )}

            {(specialRequest || manualQuoteOpen || Boolean(repeat.value) || (isCake && profile.saleMode === 'SEMI_CUSTOM' && theme?.saleMode === 'QUOTE')) && (
              <CakeFreeformRequest
                key={repeat.value?.request.id ?? 'new'}
                prefill={repeat.value}
                theme={theme}
                alwaysOpen={specialRequest || theme?.saleMode === 'QUOTE' || Boolean(repeat.value)}
                product={product}
                dedicated={specialRequest}
                slots={slots}
                branchId={branchId}
                deliveryType={deliveryType}
                deliveryLabel={deliveryLabel}
                slotsLoading={slotsLoading}
                slotsError={slotsError}
                slotsReason={slotsReason}
                minLeadHours={profile.minLeadHours}
                onChooseBranch={openLocationModal}
                authenticated={authenticated}
                onLogin={() =>
                  navigate(ROUTES.login, {
                    state: { from: `${ROUTES.cake(product.slug)}${location.search}` },
                  })
                }
                isOpen={manualQuoteOpen}
                onOpenChange={setManualQuoteOpen}
                initialServings={
                  manualQuoteServings ??
                  (theme
                    ? Math.max(theme.minServings, Number(selectedVariant?.servingSize) || 0)
                    : undefined)
                }
              />
            )}
          </div>

          {manualQuoteOpen ? (
            <CakeQuoteSummary
              productName={theme?.name ?? product.name}
              productImage={theme?.imageUrls[0] ?? product.imageUrl}
              onReturn={() => {
                if (specialRequest)
                  navigate(ROUTES.cake(product.slug), { replace: true, state: { customCakeEntry: true } });
                else if (theme?.saleMode === 'QUOTE')
                  navigate(ROUTES.cake(product.slug), { state: { customCakeEntry: true } });
                else {
                  setManualQuoteOpen(false);
                  goToStep(step);
                }
              }}
            />
          ) : (
            <CakeBuilderSummary
              isCake={isCake}
              designFlow={designFlow}
              hideMobileCard={catalogMobile || mobileBlueprint}
              quantity={quantity}
              servingUnit={selectedVariant?.servingUnit ?? 'unidades'}
              presentationContent={isGroupedSaleFormat(selectedVariant?.saleFormat) ? saleContentLabel(selectedVariant) : undefined}
              hasSinglePresentation={Boolean(singlePresentation)}
              productName={productName}
              productImage={productImage}
              showProductReference={desktopSizeStep}
              showVisualPanel={!guidedCake || desktopSizeStep || wideDetails || (wideConfigurator && step === 1 && isCustom)}
              reviewLayout={wideDetails}
              sizeLabel={mobileSelectionName}
              servings={servings}
              groups={summaryGroups}
              detailsStep={mobileFlowSteps.findIndex((entry) => entry.kind === 'details') + 1 || undefined}
              totalSteps={mobileFlowSteps.length}
              visual={
                designFlow && isCake && isCustom
                  ? {
                      flavor: visualFlavor,
                      filling: visualFilling,
                      addons: visualAddons,
                      illustrationOnly: guidedCake,
                      servings: previewInput.servings,
                      diameterCm: previewInput.diameterCm,
                      servingsLabel: servingsHighlight,
                      extras: illustrationExtras,
                      description: previewInput.description,
                      referenceDataUrl,
                      generatedDataUrl: preview.generatedDataUrl,
                      generating: preview.generating,
                      canGenerate: preview.canGenerate,
                      generationError: preview.generationError,
                      phase: preview.phase,
                      finishingPrevious: preview.finishingPrevious,
                      proposalOutdated: preview.proposalOutdated,
                      onGenerate: () => void preview.generate(),
                      onSignIn: authenticated ? undefined : signInForPreview,
                      quotaMessage: preview.quotaMessage,
                    }
                  : undefined
              }
              threeD={threeD}
              threeDOpen={threeDOpen}
              onThreeDOpenChange={setThreeDOpen}
              quote={validatedQuote}
              pricePreview={pricePreview}
              isQuoting={builder.isQuoting}
              validationMessage={builder.validationMessage}
              selectedSlot={null}
              readyToAdd={canAdd && !groupContinueLabel}
              finalStep={isFinalStep}
              personalizing={step === 1}
              mobileExpanded={summaryExpanded}
              onToggleMobile={() => setSummaryExpanded((current) => !current)}
              deliveryType={deliveryType}
              continueLabel={showingDesktopQuote ? undefined : continueLabel}
              continueDisabled={desktopContinueDisabled}
              onAddToCart={guidedCake ? continueToNext : addToCart}
              onReset={reset}
              onContinue={continueToNext}
              onEditSize={() => goToStep(0)}
              onEditGroup={editGroup}
            />
          )}
        </div>
      )}

      {mobileBlueprint && !manualQuoteOpen && !sizeQuoteOpen && !mobileCustomQuotePending && (
        <StickyActionBar
          hideFrom={wideDetails ? 'md' : 'lg'}
          maxWidth="2xl"
          className="cake-mobile-blueprint__sticky-bar"
          label="Total del pedido"
          value={mobileDisplayedPrice}
        >
          <div className="cake-mobile-blueprint__actions">
            {mobileFlowIndex > 0 && (
              <Button
                size="md"
                variant="outline"
                className="cake-mobile-blueprint__back-action"
                aria-label={mobileBackLabel}
                onClick={goToPreviousFlowStep}
              >
                <ArrowLeft className="size-4" />
                <span>Atrás</span>
              </Button>
            )}
            <Button
              size="md"
              className="cake-mobile-blueprint__continue-action"
              aria-label={mobileContinueAction}
              disabled={continueDisabled || builder.isQuoting || Boolean(mobileBlueprintGroup && !mobileGroupComplete && mobileBlueprintGroup.minSelection > 0)}
              onClick={() => {
                if (mobileBlueprintIsDetails) setOrderReviewOpen(true);
                else continueToNext();
              }}
            >
              {mobileContinueAction}
              <ChevronRight className="ml-1 size-4" />
            </Button>
          </div>
        </StickyActionBar>
      )}

      {(mobileBlueprintIsDetails || (guidedCake && isFinalStep)) && (
        <Modal
          isOpen={orderReviewOpen}
          onClose={() => setOrderReviewOpen(false)}
          title="Tu torta está lista"
          description="Revisa tu diseño antes de guardarlo en tu pedido."
          icon={ShoppingBag}
          maxWidth="sm"
          fullScreenAt="md"
          mobileSurface
          actions={(
            <>
              <Button variant="outline" onClick={() => setOrderReviewOpen(false)}>
                Volver a editar
              </Button>
              <Button onClick={() => void addToCart('cart')} disabled={!canAdd} isLoading={adding}>
                Guardar y revisar pedido
              </Button>
            </>
          )}
        >
          <div className="grid gap-4 px-4 pt-4 sm:px-0 sm:pt-0">
            <section className="rounded-card border border-brand-200 bg-brand-50/55 p-3" aria-label="Configuración de tu torta">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-ink">Tu configuración</h3>
                <span className="text-label-xs font-semibold text-brand-700">Paso {mobileFlowSteps.length} de {mobileFlowSteps.length}</span>
              </div>
              <dl className="grid grid-cols-2 gap-3 text-xs">
                <div className="min-w-0">
                  <dt className="text-ink-muted">Porciones</dt>
                  <dd className="mt-0.5 break-words font-semibold text-ink">{servingsHighlight || sizeLabel}</dd>
                </div>
                {quantity > 1 && <div><dt className="text-ink-muted">Cantidad</dt><dd className="mt-0.5 font-semibold text-ink">{quantity}</dd></div>}
                {summaryGroups.map((group) => (
                  <div key={group.id} className="min-w-0">
                    <dt className="text-ink-muted">{group.name}</dt>
                    <dd className="mt-0.5 break-words font-semibold text-ink">{group.complete ? group.label : group.optional ? 'Sin seleccionar' : 'Por elegir'}</dd>
                  </div>
                ))}
              </dl>
            </section>

            {(referenceDataUrl || preview.generatedDataUrl) && (
              <section aria-label="Referencias visuales">
                <h3 className="mb-2 text-sm font-bold text-ink">Referencias visuales</h3>
                <div className={`grid gap-2 ${referenceDataUrl && preview.generatedDataUrl ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  {referenceDataUrl && <figure className="overflow-hidden rounded-card border border-brand-100 bg-brand-50/40">
                    <CakeReferenceViewer title="Foto de referencia subida" src={referenceDataUrl} showLabel triggerClassName="block w-full px-2 pt-2">
                      <img src={referenceDataUrl} alt="" className="h-32 w-full object-contain" />
                    </CakeReferenceViewer>
                    <figcaption className="border-t border-brand-100 px-2 py-1.5 text-label-xs font-semibold text-brand-800">Foto subida</figcaption>
                  </figure>}
                  {preview.generatedDataUrl && <figure className="overflow-hidden rounded-card border border-accent-200 bg-accent-50/40">
                    <CakeReferenceViewer title="Imagen de referencia generada con IA" src={preview.generatedDataUrl} showLabel triggerClassName="block w-full px-2 pt-2">
                      <img src={preview.generatedDataUrl} alt="" className="h-32 w-full object-contain" />
                    </CakeReferenceViewer>
                    <figcaption className="border-t border-accent-200 px-2 py-1.5 text-label-xs font-semibold text-accent-800">Generada con IA</figcaption>
                  </figure>}
                </div>
              </section>
            )}

            {previewInput.description.trim() && (
              <section className="rounded-card border border-line bg-white p-3" aria-label="Indicaciones de la celebración">
                <h3 className="text-sm font-bold text-ink">Indicaciones</h3>
                <p className="mt-1 whitespace-pre-line text-xs leading-5 text-ink-muted">{previewInput.description.trim()}</p>
              </section>
            )}

            <div className="flex items-center justify-between gap-3 rounded-card border border-brand-200 bg-brand-50 px-3 py-2.5">
              <span className="text-xs font-semibold text-brand-900">Presupuesto estimado de tu torta</span>
              <strong className="cake-price text-lg text-brand-700">{mobileDisplayedPrice}</strong>
            </div>
            <p className="text-label-xs leading-4 text-ink-muted">
              La imagen es referencial; el presupuesto corresponde a la configuración seleccionada.
            </p>
          </div>
        </Modal>
      )}

      {!isAdvanced && !manualQuoteOpen && !mobileBlueprint && (
        <StickyActionBar hideFrom="lg" maxWidth="2xl">
          <div data-cake-mobile-actions className="flex w-full items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={showSummary}
              aria-label={isCake ? 'Ver el detalle de tu torta' : 'Ver el detalle de tu pedido'}
              aria-haspopup="dialog"
              aria-expanded={summaryExpanded}
              className="min-h-11 min-w-0 flex-1 text-left"
            >
              <span className="flex items-center gap-1 text-label-xs leading-tight text-ink-muted">
                {catalogMobile ? 'Total' : validatedQuote ? 'Total de tu pedido' : 'Precio actual'}
                <ChevronUp className="size-3" />
              </span>
              <span className="cake-price mt-0.5 block truncate text-xl font-semibold leading-tight text-ink">
                {validatedQuote
                  ? formatCurrency(validatedQuote.lineTotal)
                  : pricePreview
                    ? formatCurrency(pricePreview.lineTotal)
                    : 'Por calcular'}
              </span>
            </button>
            <Button
              size="md"
              className="shrink-0"
              sx={{ whiteSpace: 'normal', maxWidth: '65%' }}
              aria-label={continueLabel}
              disabled={continueDisabled || builder.isQuoting}
              onClick={continueToNext}
            >
              {mobileContinueLabel}
              <ChevronRight className="ml-1 size-4 shrink-0" />
            </Button>
          </div>
        </StickyActionBar>
      )}
    </div>
  );
};

export default CakePage;
