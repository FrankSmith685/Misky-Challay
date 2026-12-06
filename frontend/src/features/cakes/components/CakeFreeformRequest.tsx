import type { DesignRepeat } from '../hooks/useDesignRepeat';
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Box, ChevronDown, ImagePlus, MapPin, MessageSquareText, Palette } from 'lucide-react';
import toast from '@components/mui/MuiToast';
import { useAppSelector } from '@app/hooks';
import { Button } from '@components/ui/Button';
import { Input } from '@components/ui/Input';
import { Textarea } from '@components/ui/Textarea';
import { FormGrid, FormStack } from '@components/ui/FormSection';
import type { ProductDetail } from '@features/catalog/types';
import type { DeliverySlot } from '@features/geo/types';
import { ROUTES } from '@constants/routes';
import { whatsappNumber } from '@lib/whatsapp';
import { getApiErrorMessage } from '@services/api/client';
import { cakesApi } from '../cakes.service';
import { CakeDeliveryFields } from './CakeDeliveryFields';
import { CakeReferenceUpload } from './CakeReferenceUpload';
import { CakeReferenceViewer } from './CakeReferenceViewer';
import type { CakeTheme } from '../cakeThemes.service';
import type { CakePreviewShareInput, CakePreviewSnapshot } from '../cakePreview.service';
import { cakeDesignForNewReference, defaultCakeVisualDesign } from '../utils/cakeVisualDesign';
import { prepareCakeReference } from '../utils/prepareCakeReference';

const Cake3dExperience = lazy(() =>
  import('./Cake3dExperience').then((module) => ({ default: module.Cake3dExperience })),
);

const imageDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('No se pudo leer la imagen'));
    reader.readAsDataURL(file);
  });

// Margen para la fecha provisional de una cotización móvil. La fecha real se
// coordina después; este valor solo permite guardar la solicitud sin chocar con
// la comparación estricta del backend contra Date.now().
const PROVISIONAL_QUOTE_BUFFER_HOURS = 1;

export const CakeFreeformRequest = ({
  prefill,
  product,
  slots,
  branchId,
  deliveryType,
  deliveryLabel,
  slotsLoading,
  slotsError,
  slotsReason,
  minLeadHours,
  onChooseBranch,
  authenticated,
  onLogin,
  isOpen,
  onOpenChange,
  initialServings,
  theme,
  alwaysOpen = false,
  dedicated = false,
  mobileEmbedded = false,
  mobileCompactQuote = false,
}: {
  prefill?: DesignRepeat;
  theme?: CakeTheme | null;
  alwaysOpen?: boolean;
  dedicated?: boolean;
  mobileEmbedded?: boolean;
  mobileCompactQuote?: boolean;
  product: ProductDetail;
  slots: DeliverySlot[];
  branchId: number | null;
  deliveryType: 'DELIVERY' | 'PICKUP';
  deliveryLabel?: string;
  slotsLoading: boolean;
  slotsError?: string;
  slotsReason?: string;
  minLeadHours: number;
  onChooseBranch: () => void;
  authenticated: boolean;
  onLogin: () => void;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  initialServings?: number;
}) => {
  const navigate = useNavigate();
  const profilePhone = useAppSelector((state) => state.auth.user?.phone);
  const whatsappAvailable = Boolean(whatsappNumber(profilePhone));
  const [servings, setServings] = useState(
    prefill?.request.brief?.servings ? String(prefill.request.brief.servings) : initialServings ? String(initialServings) : '',
  );
  const openingServings = useRef({ isOpen, initialServings });
  const [occasion, setOccasion] = useState('Celebración');
  const [description, setDescription] = useState(prefill?.request.description ?? '');
  const [whatsappOptIn, setWhatsappOptIn] = useState(false);
  const [flavor, setFlavor] = useState(prefill?.request.brief?.flavor ?? '');
  const [filling, setFilling] = useState(prefill?.request.brief?.filling ?? '');
  const [message, setMessage] = useState(prefill?.request.brief?.message ?? '');
  const [notes, setNotes] = useState(prefill?.request.brief?.notes ?? '');
  const [slotId, setSlotId] = useState<number | null>(null);
  const [image, setImage] = useState<File | null>(null);
  const [referenceDataUrl, setReferenceDataUrl] = useState<string | null>(
    prefill?.references[0]?.dataUrl ?? null,
  );
  const [referenceBusy, setReferenceBusy] = useState(false);
  const [referenceError, setReferenceError] = useState('');
  const [visualDesign, setVisualDesign] = useState(
    () => prefill?.request.brief?.visualDesign ?? defaultCakeVisualDesign(),
  );
  const referenceRequest = useRef(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dateError, setDateError] = useState('');
  const [show3d, setShow3d] = useState(false);
  const [quoteStep, setQuoteStep] = useState<1 | 2 | 3>(1);
  const selectedSlot = slots.find((slot) => slot.id === slotId) ?? null;
  const quoteStepLabels = ['Porciones', 'Detalles', 'Revisar y enviar'];
  const validateQuoteServings = () => {
    const count = Number(servings);
    if (
      !Number.isSafeInteger(count) ||
      count < (theme?.minServings ?? 1) ||
      count > (theme?.maxServings ?? 500)
    ) {
      setError(`Indica entre ${theme?.minServings ?? 1} y ${theme?.maxServings ?? 500} porciones.`);
      return false;
    }
    return true;
  };
  const continueQuoteDetails = () => {
    setError('');
    if (!branchId) {
      onChooseBranch();
      return;
    }
    if (!authenticated) {
      onLogin();
      return;
    }
    if (!validateQuoteServings()) return;
    setQuoteStep(2);
  };
  const continueQuoteReview = () => {
    setError('');
    if (flavor.trim().length < 2 || filling.trim().length < 2) {
      setError('Indica el sabor del bizcocho y el relleno que deseas.');
      return;
    }
    if (description.trim().length < 10) {
      setError('Describe tu idea con al menos 10 caracteres.');
      return;
    }
    setQuoteStep(3);
  };
  const jumpTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    });
  };
  const previewServings = Number(servings);
  const validPreviewServings =
    Number.isInteger(previewServings) && previewServings >= 1 && previewServings <= 500
      ? previewServings
      : undefined;
  const previewVariants = [...product.variants].sort(
    (a, b) => (a.servingSize ?? 0) - (b.servingSize ?? 0),
  );
  const referenceVariant =
    previewVariants.find((variant) => (variant.servingSize ?? 0) >= (validPreviewServings ?? 0)) ??
    previewVariants.at(-1);
  const previewConfig: CakePreviewSnapshot | null = referenceVariant
    ? {
        productId: product.id,
        productSlug: product.slug,
        productName: product.name,
        variantId: referenceVariant.id,
        variantName: referenceVariant.name,
        servings:
          validPreviewServings ??
          (referenceVariant.servingSize ? Number(referenceVariant.servingSize) : null),
        themeName: theme?.name ?? null,
        themeSlug: theme?.slug ?? null,
        options: [
          ...(flavor.trim()
            ? [{ groupName: 'Sabor', optionName: flavor.trim(), quantity: 1 }]
            : []),
          ...(filling.trim()
            ? [{ groupName: 'Relleno', optionName: filling.trim(), quantity: 1 }]
            : []),
        ],
      }
    : null;
  const previewShare: CakePreviewShareInput | undefined =
    referenceVariant &&
    validPreviewServings &&
    flavor.trim().length >= 2 &&
    filling.trim().length >= 2
      ? {
          source: 'FREEFORM',
          productId: product.id,
          variantId: referenceVariant.id,
          requestedServings: validPreviewServings,
          ...(theme ? { themeId: theme.id, themeVersion: theme.version } : {}),
          selections: [],
          visualFlavor: flavor.trim(),
          visualFilling: filling.trim(),
        }
      : undefined;

  useEffect(() => {
    setSlotId(null);
    setDateError('');
  }, [branchId]);

  useEffect(() => {
    const previous = openingServings.current;
    if (!prefill && isOpen && (!previous.isOpen || previous.initialServings !== initialServings) && initialServings && Number.isSafeInteger(initialServings))
      setServings(String(initialServings));
    openingServings.current = { isOpen, initialServings };
  }, [initialServings, isOpen, prefill]);
  useEffect(() => {
    setDescription(prefill?.request.description ?? '');
  }, [theme?.id, prefill]);
  useEffect(() => {
    if (mobileCompactQuote) {
      setQuoteStep(1);
      setError('');
    }
  }, [mobileCompactQuote, product.id]);
  useEffect(
    () => () => {
      referenceRequest.current += 1;
    },
    [],
  );
  const selectImage = async (file: File | null) => {
    const request = ++referenceRequest.current;
    setImage(file);
    setReferenceDataUrl(null);
    setReferenceError('');
    setReferenceBusy(Boolean(file));
    if (!file) return;
    try {
      const dataUrl = await prepareCakeReference(file);
      if (request === referenceRequest.current) {
        setVisualDesign(cakeDesignForNewReference);
        setReferenceDataUrl(dataUrl);
      }
    } catch (cause) {
      if (request === referenceRequest.current) {
        setImage(null);
        setReferenceError(getApiErrorMessage(cause));
      }
    } finally {
      if (request === referenceRequest.current) setReferenceBusy(false);
    }
  };
  const change3dReference = (dataUrl: string | null) => {
    referenceRequest.current += 1;
    setImage(null);
    if (dataUrl) setVisualDesign(cakeDesignForNewReference);
    setReferenceDataUrl(dataUrl);
    setReferenceBusy(false);
    setReferenceError('');
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (referenceBusy) return;
    if (mobileCompactQuote && quoteStep !== 3) return;
    setError('');
    if (!branchId) {
      onChooseBranch();
      return;
    }
    if (!authenticated) {
      onLogin();
      return;
    }
    const count = Number(servings);
    if (
      !Number.isSafeInteger(count) ||
      count < (theme?.minServings ?? 1) ||
      count > (theme?.maxServings ?? 500)
    ) {
      setError(`Indica entre ${theme?.minServings ?? 1} y ${theme?.maxServings ?? 500} porciones.`);
      return;
    }
    if (!mobileCompactQuote && (occasion.trim().length < 2 || description.trim().length < 10)) {
      setError('Completa la ocasión y describe tu idea con al menos 10 caracteres.');
      return;
    }
    if (mobileCompactQuote && description.trim().length < 10) {
      setError('Describe tu idea con al menos 10 caracteres.');
      setQuoteStep(2);
      return;
    }
    if (flavor.trim().length < 2 || filling.trim().length < 2) {
      setError('Indica el sabor del bizcocho y el relleno que deseas.');
      if (mobileCompactQuote) setQuoteStep(2);
      return;
    }
    if (!mobileCompactQuote && !selectedSlot) {
      setDateError('Selecciona la fecha y hora que deseas solicitar.');
      document.getElementById('freeform-delivery-slot')?.focus();
      return;
    }
    const variants = [...product.variants].sort(
      (a, b) => (a.servingSize ?? 0) - (b.servingSize ?? 0),
    );
    const referenceVariant =
      variants.find((variant) => (variant.servingSize ?? 0) >= count) ?? variants.at(-1);
    if (!referenceVariant) {
      setError('Esta torta aún no tiene una presentación de referencia.');
      return;
    }
    if (
      image &&
      (!['image/jpeg', 'image/png', 'image/webp'].includes(image.type) || image.size > 5_000_000)
    ) {
      setError('La imagen debe ser JPG, PNG o WebP y pesar menos de 5 MB.');
      return;
    }
    setBusy(true);
    try {
      // En la cotización compacta todavía no se elige una fecha: el backend
      // necesita una fecha provisional para guardar la solicitud. Añadimos una
      // hora de margen porque la validación compara contra `Date.now()` al
      // recibir la petición y la fecha exacta de `ahora + plazo` puede quedar
      // por debajo del límite durante el viaje de red.
      const provisionalDesiredAt = new Date(
        Date.now() + (Math.max(0, minLeadHours, theme?.minLeadHours ?? 0) + PROVISIONAL_QUOTE_BUFFER_HOURS) * 60 * 60_000,
      ).toISOString();
      await cakesApi.submitDesign({
        branchId,
        productId: product.id,
        variantId: referenceVariant.id,
        desiredAt: selectedSlot?.startsAt ?? provisionalDesiredAt,
        referenceDataUrls: prefill?.references.slice(1).map((entry) => entry.dataUrl),
        requestKind: 'FREEFORM',
        selections: [],
        description: mobileCompactQuote
          ? description.trim() || `Solicitud de tamaño personalizado de ${count} porciones.`
          : description.trim(),
        whatsappOptIn: whatsappOptIn && whatsappAvailable,
        themeId: theme?.id,
        themeVersion: theme?.version,
        brief: {
          occasion: mobileCompactQuote ? 'Tamaño personalizado' : occasion.trim(),
          theme: theme?.name ?? '',
          style: '',
          colors: [],
          servings: count,
          message: message.trim(),
          budget: '',
          notes: notes.trim(),
          flavor: flavor.trim(),
          filling: filling.trim(),
          ...(referenceDataUrl ||
          JSON.stringify(visualDesign) !== JSON.stringify(defaultCakeVisualDesign())
            ? {
                visualDesign: {
                  ...visualDesign,
                  image: {
                    ...visualDesign.image,
                    visible: Boolean(referenceDataUrl) && visualDesign.image.visible,
                  },
                },
              }
            : {}),
        },
        ...(image
          ? { referenceDataUrl: await imageDataUrl(image) }
          : referenceDataUrl
            ? { referenceDataUrl }
            : {}),
      });
      toast.success(
        'Solicitud a medida enviada. Te avisaremos cuando tenga precio y fecha confirmados.',
      );
      navigate(ROUTES.designRequests);
    } catch (cause) {
      setError(getApiErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <details
      id="cake-freeform"
      open={mobileEmbedded || alwaysOpen || isOpen}
      onToggle={(event) => {
        if (!alwaysOpen && !mobileEmbedded) onOpenChange(event.currentTarget.open);
      }}
      className={`cake-surface group scroll-mt-28 ${dedicated ? 'border-brand-200 shadow-e2' : ''} ${mobileEmbedded ? 'cake-freeform--mobile-embedded border-0 bg-transparent shadow-none' : ''}`}
    >
      <summary
        onClick={alwaysOpen ? (event) => event.preventDefault() : undefined}
        aria-disabled={alwaysOpen || undefined}
        className={`cake-freeform-toggle flex list-none items-center gap-3 p-5 sm:gap-4 sm:p-7 ${alwaysOpen ? 'cursor-default' : 'cursor-pointer'}`}
      >
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent-50 text-accent-700">
          <Palette className="size-5" strokeWidth={1.6} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <strong className="block text-base font-semibold leading-6 text-ink">
            {theme ? `Solicitar ${theme.name}` : dedicated ? 'Cuéntanos tu idea' : '¿Necesitas una torta fuera de estas opciones?'}
          </strong>
          <span className="mt-1 block text-sm leading-6 text-ink-muted">
            {theme
              ? 'El modelo seleccionado acompañará tu solicitud. Cuéntanos cómo te gustaría adaptarlo.'
              : dedicated
                ? 'Completa los detalles esenciales y te enviaremos una propuesta de precio y fecha.'
                : 'Otros tamaños, formas o acabados. Cuéntanos tu idea y recibe una cotización personalizada.'}
          </span>
        </span>
        <span className="hidden shrink-0 rounded-full border border-line bg-surface-muted px-3 py-1.5 text-label font-medium text-ink-muted xl:block">
          {dedicated ? 'Solicitud sin compromiso' : 'Por cotización'}
        </span>
        {!alwaysOpen && (
          <ChevronDown
            className="size-4 shrink-0 text-ink-muted transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        )}
      </summary>
      {dedicated && (
        <ol className="grid gap-2 border-t border-line bg-surface-muted/45 p-4 sm:grid-cols-3 sm:px-7" aria-label="Pasos para solicitar tu diseño">
          {[
            ['Cuéntanos tu idea', 'freeform-idea-title'],
            ['Coordina entrega', 'freeform-delivery-title'],
            ['Recibe la propuesta', 'freeform-submit'],
          ].map(([label, target], index) => (
            <li key={label}>
              <button type="button" onClick={() => jumpTo(target)} className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-line bg-white/80 px-3 py-2.5 text-left text-xs font-semibold text-ink transition hover:border-brand-300 hover:bg-white">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-50 text-label-xs font-bold text-brand-700">{index + 1}</span>
              {label}
              </button>
            </li>
          ))}
        </ol>
      )}
      <form
        aria-label="Solicitud de torta a medida"
        onSubmit={(event) => void submit(event)}
        className={`min-w-0 ${mobileCompactQuote ? 'cake-compact-quote p-2 sm:p-4' : 'border-t border-line p-5 sm:p-7'} ${dedicated ? 'bg-surface-muted/15' : ''}`}
      >
        <section aria-labelledby="freeform-idea-title">
          <div className="mb-5 flex items-start gap-3">
            {!mobileCompactQuote && <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700">
              <MessageSquareText className="size-4" aria-hidden="true" />
            </span>}
            <div>
              <h3 id="freeform-idea-title" className={`text-sm font-semibold text-ink ${mobileCompactQuote ? 'md:text-base' : ''}`}>
                {mobileCompactQuote ? 'Cotización personalizada' : 'Tu idea'}
              </h3>
              <p className="mt-1 text-xs leading-5 text-ink-muted">
                {mobileCompactQuote
                  ? 'Indica el tamaño que necesitas. La fecha y la entrega se coordinan después de la cotización.'
                  : dedicated
                    ? 'Cuéntanos lo esencial; podrás adjuntar una imagen si quieres.'
                    : 'Define las porciones y los detalles que te gustaría incluir.'}
              </p>
            </div>
          </div>
          {theme && !mobileCompactQuote && (
            <div className="mb-5 flex items-center gap-4 rounded-xl border border-brand-100 bg-brand-50/60 p-3">
              {theme.imageUrls[0] && (
                <img
                  src={theme.imageUrls[0]}
                  alt="Modelo de referencia"
                  className="size-20 shrink-0 rounded-lg object-cover"
                />
              )}
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">
                  Modelo elegido
                </p>
                <p className="font-semibold text-ink">{theme.name}</p>
                <p className="mt-1 text-xs text-ink-muted">{theme.description}</p>
              </div>
            </div>
          )}
          {mobileCompactQuote ? (
            <div className="space-y-5 xl:space-y-6">
              <ol className="grid grid-cols-3 gap-2 border-b border-line pb-3 md:gap-3 md:pb-5" aria-label="Pasos de la cotización">
                {quoteStepLabels.map((label, index) => {
                  const step = (index + 1) as 1 | 2 | 3;
                  const active = quoteStep === step;
                  const complete = quoteStep > step;
                  return (
                    <li key={label} aria-current={active ? 'step' : undefined} className={`px-1 py-1 text-center text-label-xs font-semibold md:flex md:min-w-0 md:items-center md:gap-2 md:rounded-card md:border md:px-3 md:py-2.5 md:text-left md:text-label ${active ? 'text-brand-800 md:border-brand-200 md:bg-brand-50' : complete ? 'text-brand-700 md:border-line' : 'text-ink-muted md:border-line'}`}>
                      <span className={`mx-auto mb-1 grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-bold md:m-0 ${active ? 'bg-brand-600 text-white' : complete ? 'bg-brand-100 text-brand-700' : 'bg-surface-muted text-ink-muted'}`}>{complete ? '✓' : step}</span>
                      {label}
                    </li>
                  );
                })}
              </ol>

              {quoteStep === 1 && (
                <div className="space-y-4 md:space-y-5">
                  <div className="cake-compact-quote__servings-fields grid gap-4 md:rounded-card md:bg-surface-muted/60 md:p-5">
                    <div className="min-w-0">
                      <h4 className="text-sm font-bold text-ink">¿Para cuántas personas?</h4>
                      <p className="mt-1 text-xs leading-5 text-ink-muted">Primero calcularemos una referencia para el tamaño que necesitas.</p>
                    </div>
                    <Input
                      id="freeform-servings"
                      label="Número de porciones"
                      type="number"
                      min={theme?.minServings ?? 1}
                      max={theme?.maxServings ?? 500}
                      step="1"
                      required
                      value={servings}
                      onChange={(event) => { setServings(event.target.value); setError(''); }}
                      placeholder="Ej. 40"
                      disabled={busy}
                      hint={`Indica entre ${theme?.minServings ?? 1} y ${theme?.maxServings ?? 500} porciones.`}
                    />
                  </div>
                  {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm leading-5 text-red-800">{error}</p>}
                  <div className="md:flex md:justify-end md:border-t md:border-line md:pt-4">
                    <Button type="button" onClick={continueQuoteDetails} disabled={busy} className="w-full md:w-auto">
                      Continuar con los detalles
                    </Button>
                  </div>
                </div>
              )}

              {quoteStep === 2 && (
                <div className="space-y-4">
                  <div>
                    <h4 className="text-sm font-bold text-ink">Cuéntanos cómo la imaginas</h4>
                    <p className="mt-1 text-xs leading-5 text-ink-muted">Estos datos ayudan al equipo a preparar una propuesta más precisa.</p>
                  </div>
                  <FormGrid minColumnWidth={220}>
                    <Input
                      id="freeform-flavor"
                      label="Sabores"
                      required
                      minLength={2}
                      maxLength={80}
                      value={flavor}
                      onChange={(event) => { setFlavor(event.target.value); setError(''); }}
                      disabled={busy}
                      placeholder="Ej. vainilla"
                    />
                    <Input
                      id="freeform-filling"
                      label="Relleno"
                      required
                      minLength={2}
                      maxLength={80}
                      value={filling}
                      onChange={(event) => { setFilling(event.target.value); setError(''); }}
                      disabled={busy}
                      placeholder="Ej. fudge casero"
                    />
                  </FormGrid>
                  <Textarea
                    id="freeform-description"
                    label="Descripción del diseño"
                    required
                    minLength={10}
                    maxLength={4000}
                    rows={4}
                    value={description}
                    onChange={(event) => { setDescription(event.target.value); setError(''); }}
                    placeholder="Describe la forma, los colores, la decoración y los acabados…"
                    disabled={busy}
                    hint="Describe el resultado esperado con al menos 10 caracteres."
                  />
                  <Input
                    id="freeform-message"
                    label="Texto en la torta (opcional)"
                    maxLength={160}
                    value={message}
                    onChange={(event) => setMessage(event.target.value)}
                    disabled={busy}
                    placeholder="Ej. Feliz cumpleaños, Ana"
                  />
                  <Textarea
                    id="freeform-notes"
                    label="Otras indicaciones (opcional)"
                    maxLength={1200}
                    rows={3}
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    disabled={busy}
                    placeholder="Restricciones, colores o detalles importantes"
                  />
                  <div className="space-y-3">
                    <div className="mb-3 flex items-start gap-3">
                      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700"><ImagePlus className="size-4" aria-hidden="true" /></span>
                      <div>
                        <h4 className="text-sm font-semibold text-ink">Imagen de referencia <span className="font-normal text-ink-muted">(opcional)</span></h4>
                        <p className="mt-1 text-xs leading-5 text-ink-muted">Una foto ayuda a entender el estilo que buscas.</p>
                      </div>
                    </div>
                    <CakeReferenceUpload
                      file={image}
                      existingDataUrl={referenceDataUrl}
                      onChange={(file) => void selectImage(file)}
                      disabled={busy || referenceBusy}
                    />
                    {referenceBusy && <p role="status" className="mt-2 text-xs text-ink-muted">Preparando imagen…</p>}
                    {referenceError && <p role="alert" className="mt-2 text-xs text-red-700">{referenceError}</p>}
                  </div>
                  {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm leading-5 text-red-800">{error}</p>}
                  <div className="flex gap-2 md:justify-end">
                    <Button type="button" variant="outline" onClick={() => { setError(''); setQuoteStep(1); }} disabled={busy} className="flex-1 md:flex-none">Atrás</Button>
                    <Button type="button" onClick={continueQuoteReview} disabled={busy || referenceBusy} className="flex-[1.5] md:flex-none">Revisar solicitud</Button>
                  </div>
                </div>
              )}

              {quoteStep === 3 && (
                <div className="space-y-4">
                  <div>
                    <h4 className="text-sm font-bold text-ink">Revisa tu solicitud</h4>
                    <p className="mt-1 text-xs leading-5 text-ink-muted">Aún no se realizará ningún pago. Primero recibirás una propuesta con precio y fecha.</p>
                  </div>
                  <dl className="divide-y divide-line rounded-xl border border-line bg-surface-muted/30 text-sm">
                    <div className="flex items-start justify-between gap-4 p-3"><dt className="text-ink-muted">Porciones</dt><dd className="font-semibold text-ink">{servings}</dd></div>
                    <div className="flex items-start justify-between gap-4 p-3"><dt className="text-ink-muted">Sabores</dt><dd className="text-right font-semibold text-ink">{flavor}</dd></div>
                    <div className="flex items-start justify-between gap-4 p-3"><dt className="text-ink-muted">Relleno</dt><dd className="text-right font-semibold text-ink">{filling}</dd></div>
                    <div className="p-3"><dt className="text-ink-muted">Diseño</dt><dd className="mt-1 whitespace-pre-wrap break-words font-medium text-ink">{description}</dd></div>
                    {message.trim() && <div className="flex items-start justify-between gap-4 p-3"><dt className="text-ink-muted">Texto</dt><dd className="text-right font-semibold text-ink">{message}</dd></div>}
                    {notes.trim() && <div className="p-3"><dt className="text-ink-muted">Indicaciones</dt><dd className="mt-1 whitespace-pre-wrap break-words font-medium text-ink">{notes}</dd></div>}
                    <div className="p-3">
                      <dt className="text-ink-muted">Referencia</dt>
                      <dd className="mt-2 flex items-center gap-3">
                        {referenceDataUrl ? <CakeReferenceViewer title="Imagen de referencia" alt="Vista previa de la imagen de referencia" src={referenceDataUrl} showLabel label="Ampliar" triggerClassName="group block w-16 shrink-0 text-center">
                          <img src={referenceDataUrl} alt="" className="size-16 rounded-lg border border-line bg-white object-contain" />
                        </CakeReferenceViewer> : null}
                        <span className="font-semibold text-ink">{image || referenceDataUrl ? 'Imagen adjunta' : 'Sin imagen'}</span>
                      </dd>
                    </div>
                  </dl>
                  <Button type="button" variant="outline" onClick={() => { setError(''); setQuoteStep(2); }} disabled={busy} className="w-full md:w-auto">Editar detalles</Button>
                </div>
              )}
            </div>
          ) : (
          <FormStack>
            <FormGrid minColumnWidth={220}>
              <Input
                id="freeform-servings"
                label="Número de porciones"
                type="number"
                min={theme?.minServings ?? 1}
                max={theme?.maxServings ?? 500}
                step="1"
                required
                value={servings}
                onChange={(event) => setServings(event.target.value)}
                placeholder="Ej. 70"
                disabled={busy}
                hint={`Indica entre ${theme?.minServings ?? 1} y ${theme?.maxServings ?? 500} porciones.`}
              />
              <Input
                id="freeform-occasion"
                label="Ocasión"
                required
                minLength={2}
                maxLength={80}
                value={occasion}
                onChange={(event) => setOccasion(event.target.value)}
                disabled={busy}
                placeholder="Ej. Cumpleaños, aniversario…"
              />
            </FormGrid>
            <FormGrid minColumnWidth={220}>
              <Input
                id="freeform-flavor"
                      label="Sabores"
                required
                minLength={2}
                maxLength={80}
                value={flavor}
                onChange={(event) => setFlavor(event.target.value)}
                disabled={busy}
                placeholder="Ej. vainilla"
              />
              <Input
                id="freeform-filling"
                label="Relleno"
                required
                minLength={2}
                maxLength={80}
                value={filling}
                onChange={(event) => setFilling(event.target.value)}
                disabled={busy}
                placeholder="Ej. fudge casero"
              />
            </FormGrid>
            <Textarea
              id="freeform-description"
              label={theme ? 'Cómo quieres este diseño' : 'Cuéntanos qué quieres'}
              required
              minLength={10}
              maxLength={4000}
              rows={4}
              value={description}
              onChange={(event) => {
                setDescription(event.target.value);
                setError('');
              }}
              placeholder={
                theme
                  ? 'Indica si lo quieres igual al modelo o qué cambiarías: colores, flores, forma y acabados…'
                  : 'Describe la forma, los colores, la decoración y los acabados…'
              }
              disabled={busy}
              hint="Describe el resultado esperado con al menos 10 caracteres."
            />
            <FormGrid minColumnWidth={220}>
              <Input
                id="freeform-message"
                label="Texto en la torta (opcional)"
                maxLength={160}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                disabled={busy}
                placeholder="Ej. Feliz cumpleaños, Ana"
              />
              <Input
                id="freeform-notes"
                label="Otros detalles (opcional)"
                maxLength={1200}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                disabled={busy}
                placeholder="Restricciones o indicaciones"
              />
            </FormGrid>
          </FormStack>
          )}
          {!mobileCompactQuote && !dedicated && previewConfig && (
            <div className="mt-5 rounded-xl border border-brand-200 bg-white p-3">
              <button
                type="button"
                aria-expanded={show3d}
                onClick={() => setShow3d((current) => !current)}
                className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-brand-50 px-3 text-xs font-semibold text-brand-800"
              >
                <Box className="size-4" />
                {show3d ? 'Ocultar vista 3D' : 'Ver idea en 3D'}
              </button>
              {show3d && (
                <div className="mt-3">
                  <Suspense
                    fallback={
                      <p role="status" className="text-xs text-ink-muted">
                        Preparando visor 3D…
                      </p>
                    }
                  >
                    <Cake3dExperience
                      config={previewConfig}
                      shareInput={previewShare}
                      visualDesign={visualDesign}
                      onDesignChange={setVisualDesign}
                      referenceDataUrl={referenceDataUrl}
                      onReferenceChange={change3dReference}
                    />
                  </Suspense>
                </div>
              )}
              <p className="mt-2 text-label leading-4 text-ink-muted">
                La vista 3D es una referencia visual opcional. El diseño final, el precio y la fecha
                se confirman después de revisar tu solicitud.
              </p>
            </div>
          )}
        </section>

        {!mobileCompactQuote && <div className="mt-7 border-t border-line pt-7">
          <FormGrid minColumnWidth={300}>
            {!mobileCompactQuote && (
            <section aria-labelledby="freeform-delivery-title" className="min-w-0">
              <div className="mb-5 flex items-start gap-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700">
                  <MapPin className="size-4" aria-hidden="true" />
                </span>
                <div>
                  <h3 id="freeform-delivery-title" className="text-sm font-semibold text-ink">
                    Lugar y fecha
                  </h3>
                  <p className="mt-1 text-xs leading-5 text-ink-muted">
                    La fecha se confirmará en la propuesta.
                  </p>
                </div>
              </div>
              <CakeDeliveryFields
                id="freeform-delivery-slot"
                branchId={branchId}
                deliveryType={deliveryType}
                deliveryLabel={deliveryLabel}
                onChooseBranch={onChooseBranch}
                slots={slots}
                slotId={slotId}
                onSlotChange={(id) => {
                  setSlotId(id);
                  setDateError('');
                }}
                slotsLoading={slotsLoading}
                slotsError={slotsError}
                slotsReason={slotsReason}
                minLeadHours={minLeadHours}
                dateLabel="Fecha y hora solicitadas"
                dateError={dateError}
                disabled={busy}
              />
            </section>
            )}
            {!mobileCompactQuote && <section aria-labelledby="freeform-reference-title" className="min-w-0">
              <div className="mb-5 flex items-start gap-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700">
                  <ImagePlus className="size-4" aria-hidden="true" />
                </span>
                <div>
                  <h3 id="freeform-reference-title" className="text-sm font-semibold text-ink">
                    Imagen de referencia{' '}
                    <span className="font-normal text-ink-muted">(opcional)</span>
                  </h3>
                  <p className="mt-1 text-xs leading-5 text-ink-muted">
                    Una foto nos ayuda a entender el estilo que buscas.
                  </p>
                </div>
              </div>
              <CakeReferenceUpload
                file={image}
                existingDataUrl={referenceDataUrl}
                onChange={(file) => void selectImage(file)}
                disabled={busy || referenceBusy}
              />
              {referenceBusy && (
                <p role="status" className="mt-2 text-xs text-ink-muted">
                  {dedicated ? 'Preparando imagen…' : 'Preparando imagen para 3D…'}
                </p>
              )}
              {referenceError && (
                <p role="alert" className="mt-2 text-xs text-red-700">
                  {referenceError}
                </p>
              )}
            </section>}
          </FormGrid>
        </div>}

        {(!mobileCompactQuote || quoteStep === 3) && <div id="freeform-submit" className={`${mobileCompactQuote ? 'mt-4' : 'mt-7 border-t border-line pt-5'} scroll-mt-28`}>
          {!mobileCompactQuote && <label className="mb-4 flex cursor-pointer items-start gap-3 rounded-xl border border-brand-100 bg-brand-50/40 p-3 text-sm text-ink">
            <input
              type="checkbox"
              checked={whatsappOptIn && whatsappAvailable}
              disabled={!whatsappAvailable}
              onChange={(event) => setWhatsappOptIn(event.target.checked)}
              className="mt-1"
            />
            <span>
              Acepto recibir por WhatsApp de Misky Challay la {dedicated ? 'propuesta' : 'cotización'} de esta solicitud. Es
              opcional y se enviará al celular de mi cuenta.
            </span>
          </label>}
          {!mobileCompactQuote && authenticated && !whatsappAvailable && (
            <p className="mb-4 text-xs text-ink-muted">
              Para activar estos avisos,{' '}
              <Link to={ROUTES.accountProfile} className="font-semibold text-brand-700 underline">
                agrega tu celular en Mi perfil
              </Link>
              .
            </p>
          )}
          {error && (
            <p
              role="alert"
              className="mb-4 rounded-xl bg-red-50 p-3 text-sm leading-6 text-red-800"
            >
              {error}
            </p>
          )}
          <div className={`flex flex-col gap-4 ${mobileCompactQuote ? 'md:flex-row md:items-center md:justify-between' : 'xl:flex-row xl:items-center xl:justify-between'}`}>
            <div className="min-w-0 max-w-md">
              <p className="text-sm font-semibold text-ink">{mobileCompactQuote ? 'Cotización sin costo' : dedicated ? 'Solicitud sin compromiso' : 'Cotización sin costo'}</p>
              <p className="mt-1 text-xs leading-5 text-ink-muted">
                {mobileCompactQuote
                  ? 'Recibirás una propuesta con precio. La fecha y la entrega se coordinan después.'
                  : dedicated
                    ? 'Revisaremos tu idea y te enviaremos precio, fecha y condiciones antes de cualquier pago.'
                    : 'Recibirás una propuesta con precio y fecha. Tú decides si la aceptas.'}
              </p>
            </div>
            {authenticated ? (
              <Button
                type="submit"
                isLoading={busy}
                disabled={busy || (!mobileCompactQuote && slotsLoading)}
                className="w-full shrink-0 sm:w-auto"
              >
                {mobileCompactQuote || dedicated ? 'Enviar solicitud' : 'Solicitar cotización'}
              </Button>
            ) : (
              <Button type="button" onClick={onLogin} className="w-full shrink-0 sm:w-auto">
                Ingresar para enviar mi idea
              </Button>
            )}
          </div>
        </div>}
      </form>
    </details>
  );
};
