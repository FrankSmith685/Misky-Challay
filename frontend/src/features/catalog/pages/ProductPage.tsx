import { saleContentLabel } from '@features/catalog/salePresentation';
import { useLiveRefresh } from '@services/realtime';
import { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, RefreshCw, ShoppingBag, Store, Truck } from 'lucide-react';
import toast from '@components/mui/MuiToast';
import { ModuleLoader } from '@components/common/PageLoader';
import { Button } from '@components/ui/Button';
import { StickyActionBar } from '@components/ui/StickyActionBar';
import { QuantityStepper } from '@components/ui/QuantityStepper';
import { ProductMedia } from '@components/ui/ProductMedia';
import { PRODUCT_DETAIL_SIZES } from '@components/common/ResponsiveImage';
import { ChoiceGroup } from '@components/ui/ChoiceGroup';
import { AnimatedNumber } from '@components/ui/AnimatedNumber';
import { Breadcrumbs } from '@components/ui/Breadcrumbs';
import { useAppDispatch } from '@app/hooks';
import { useAppState } from '@context/AppStateContext';
import { addItem } from '@features/cart/cartSlice';
import { getApiErrorMessage } from '@services/api/client';
import { formatCurrency } from '@lib/format';
import { ROUTES } from '@constants/routes';
import { catalogApi } from '../services/catalog.service';
import { ProductCard } from '../components/ProductCard';
import { AvailabilityAlertButton } from '../components/AvailabilityAlertButton';
import { FavoriteButton } from '@features/favorites/components/FavoriteButton';
import { ProductReviewsSection } from '@features/reviews/components/ProductReviewsSection';
import type { Product, ProductDetail } from '../types';
import { ProductAvailabilityPanel } from '@features/checkout/components/ProductAvailabilityPanel';
import {
  deliveryDestinationKey,
  deliverySelectionKey,
  hasDeliveryDestination,
  type DeliveryPreference,
} from '@features/checkout/deliveryPreference';
import { productAvailabilityLabel } from '../availability';
import { ProductChoices, type ProductChoiceState } from '../components/ProductChoices';
import { productHref, usesCatalogProductPage } from '../pastry';
import type { CartItem } from '@/types/domain';
import { Textarea } from '@components/ui/Textarea';
import { customerDetailsFor } from '../customerDetails';
import { useCartFeedback } from '@features/cart/components/CartFeedbackProvider';

const BRAND = 'Misky Challay';

/** Cambia una meta ya declarada en index.html y devuelve cómo dejarla como estaba. */
const setMetaContent = (selector: string, value: string) => {
  const tag = document.head.querySelector<HTMLMetaElement>(selector);
  if (!tag) return () => undefined;
  const previous = tag.content;
  tag.content = value;
  return () => {
    tag.content = previous;
  };
};

/** Las redes necesitan la URL absoluta de la imagen, no la ruta del servidor. */
const toAbsoluteUrl = (src: string | null) => {
  if (!src) return null;
  try {
    return new URL(src, window.location.origin).href;
  } catch {
    return null;
  }
};

/** Ficha de producto: precio, variantes y disponibilidad contextual. */
const ProductPage = () => {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const editing = (location.state as { editItem?: CartItem } | null)?.editItem;
  const dispatch = useAppDispatch();
  const notifyAdded = useCartFeedback();
  const { branchId, address, pickupBranch, deliveryType, openLocationModal } = useAppState();

  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [relatedProducts, setRelatedProducts] = useState<Product[]>([]);
  const [variantId, setVariantId] = useState<number | null>(null);
  const [quantity, setQuantity] = useState(editing?.quantity ?? 1);
  const [instructions, setInstructions] = useState(editing?.specialInstructions ?? '');
  const [preferredDelivery, setPreferredDelivery] = useState<DeliveryPreference | undefined>(
    editing?.preferredDelivery,
  );
  const [choiceState, setChoiceState] = useState<ProductChoiceState>({ source: '', quote: null });
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const loadedSource = useRef('');
  const displayImage = product?.imageUrl ?? product?.categoryImageUrl ?? null;
  useLiveRefresh(['catalog', 'inventory', 'coverage'], () => setRetryNonce((value) => value + 1));

  useEffect(() => {
    if (!slug) return undefined;
    let active = true;

    const source = `${slug}:${branchId}`;
    const background = loadedSource.current === source;
    if (!background) setIsLoading(true);
    setLoadError(null);
    catalogApi
      .getProduct(slug, branchId)
      .then(async (detail) => {
        if (!active) return;
        setProduct(detail);
        const preferred =
          detail.variants.find(
            (variant) => editing?.productId === detail.id && variant.id === editing.variantId,
          ) ??
          detail.variants.find((variant) => variant.isDefault) ??
          detail.variants[0];
        setVariantId((current) =>
          background && detail.variants.some((variant) => variant.id === current)
            ? current
            : (preferred?.id ?? null),
        );
        if (!background) setQuantity(editing?.productId === detail.id ? editing.quantity : 1);
        if (!background)
          setInstructions(
            editing?.productId === detail.id ? (editing.specialInstructions ?? '') : '',
          );
        loadedSource.current = source;

        try {
          const related = await catalogApi.getProducts({
            categoryId: detail.categoryId,
            branchId,
          });
          if (active) {
            setRelatedProducts(related.filter((entry) => entry.id !== detail.id).slice(0, 3));
          }
        } catch {
          if (active) setRelatedProducts([]);
        }
      })
      .catch((error) => {
        if (!active) return;
        if (!background) {
          setProduct(null);
          setRelatedProducts([]);
        }
        setLoadError(getApiErrorMessage(error));
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug, branchId, retryNonce, editing]);

  /**
   * En Perú el enlace del plato viaja por WhatsApp: sin esto se comparte la tarjeta
   * genérica del sitio. El título afina el que RouteEffects dedujo del slug, porque
   * este efecto corre después del suyo.
   */
  useEffect(() => {
    if (!product) return undefined;

    const title = `${product.name} | ${BRAND}`;
    const description =
      product.description?.trim() ||
      `Pide ${product.name} en ${BRAND}: ingredientes reales y entrega en tu zona.`;
    const image = toAbsoluteUrl(displayImage);

    document.title = title;
    const restore = [
      setMetaContent('meta[name="description"]', description),
      setMetaContent('meta[property="og:title"]', title),
      setMetaContent('meta[property="og:description"]', description),
      setMetaContent('meta[name="twitter:title"]', title),
      setMetaContent('meta[name="twitter:description"]', description),
      ...(image
        ? [
            setMetaContent('meta[property="og:image"]', image),
            setMetaContent('meta[property="og:image:alt"]', product.name),
            setMetaContent('meta[name="twitter:image"]', image),
          ]
        : []),
    ];

    return () => restore.forEach((undo) => undo());
  }, [displayImage, product]);

  if (isLoading) return <ModuleLoader />;

  if (!product) {
    return (
      <div className="bg-surface-muted px-4 py-20">
        <div className="mx-auto max-w-xl rounded-card border border-line bg-white p-8 text-center shadow-e2 sm:p-10">
          <span className="mx-auto grid size-12 place-items-center rounded-card bg-red-50 text-red-600">
            <AlertTriangle className="size-6" />
          </span>
          <h1 className="mt-5 text-2xl font-black text-ink">No pudimos abrir este plato</h1>
          <p className="mt-2 leading-7 text-ink-muted">
            {loadError ?? 'El producto no existe o ya no está publicado.'}
          </p>
          <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
            {loadError && (
              <Button
                onClick={() => setRetryNonce((value) => value + 1)}
                leftIcon={<RefreshCw className="size-4" />}
              >
                Reintentar
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => navigate(ROUTES.menu)}
              leftIcon={<ArrowLeft className="size-4" />}
            >
              Volver al menú
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (product.family === 'CAKE' && !usesCatalogProductPage(product))
    return <Navigate replace to={productHref(product)} state={location.state} />;

  const variant = product.variants.find((entry) => entry.id === variantId) ?? product.variants[0];
  const choiceSource = `${product.id}:${variant?.id}:${branchId}:${quantity}`;
  const editingProduct = editing?.productId === product.id ? editing : undefined;
  const details = customerDetailsFor(product);
  const choiceQuote = choiceState.source === choiceSource ? choiceState.quote : null;
  const choicesReady = product.type !== 'CUSTOMIZABLE' || Boolean(choiceQuote);
  const selections =
    choiceQuote?.selections.map((line) => ({ optionId: line.optionId, quantity: line.quantity })) ??
    [];
  const unitPrice = choiceQuote?.unitPrice ?? variant?.basePrice ?? 0;
  const total = choiceQuote?.lineTotal ?? Math.round(unitPrice * quantity * 100) / 100;
  const availabilityItem =
    variant && choicesReady
      ? { productId: product.id, variantId: variant.id, quantity, selections }
      : null;
  const selectedPreference =
    preferredDelivery?.destinationKey ===
      deliveryDestinationKey({ branchId, deliveryType, address }) &&
    availabilityItem &&
    preferredDelivery.selectionKey === deliverySelectionKey(availabilityItem)
      ? preferredDelivery
      : undefined;
  const purchaseContext = branchId
    ? deliveryType === 'PICKUP'
      ? {
          icon: Store,
          title: `Recojo en ${pickupBranch?.name ?? 'taller seleccionado'}`,
          detail: pickupBranch?.addressLine ?? 'Consulta las fechas de este local.',
        }
      : {
          icon: Truck,
          title: 'Entrega en tu dirección',
          detail: address?.line1 ?? 'Elige tu dirección para consultar disponibilidad.',
        }
    : null;

  const handleAdd = () => {
    if (!variant || !product.isAvailable || !choicesReady) return;

    const cartItem: CartItem = {
      id: editingProduct?.id ?? crypto.randomUUID(),
      productId: product.id,
      slug: product.slug,
      variantId: variant.id,
      name: product.name,
      variantName: variant.servingSize
        ? [...new Set([variant.name, saleContentLabel(variant)])].filter(Boolean).join(' · ')
        : variant.name,
      imageUrl: displayImage,
      quantity,
      unitPrice: choiceQuote?.basePrice ?? variant.basePrice,
      extrasTotal: choiceQuote?.extrasTotal ?? 0,
      lineTotal: total,
      selections:
        choiceQuote?.selections.map((line) => ({
          groupId: line.groupId,
          groupName: line.groupName,
          optionId: line.optionId,
          optionName: line.optionName,
          quantity: line.quantity,
          priceDelta: line.priceDelta,
        })) ?? [],
      preferredSlotId: selectedPreference?.slotId,
      preferredDelivery: selectedPreference,
      preparationMode: product.preparationMode,
      requiresScheduledDelivery: product.preparationMode !== 'READY_STOCK',
      requiresCarDelivery: product.family === 'CAKE',
      minLeadHours: product.preparationMode === 'READY_STOCK' ? 0 : product.minLeadHours,
      specialInstructions: details.notes ? instructions.trim() || undefined : undefined,
    };
    dispatch(addItem(cartItem));

    if (editingProduct) {
      toast.success('Producto actualizado en el carrito');
      navigate(ROUTES.cart);
      return;
    }
    notifyAdded(cartItem);
    setQuantity(1);
    setInstructions('');
  };

  return (
    <>
      <div className="bg-white pb-24 lg:bg-surface-muted lg:pb-16">
        <div className="mx-auto max-w-8xl pb-6 lg:px-8 lg:pb-12 lg:pt-9">
          <Breadcrumbs
            items={[
              { label: 'Inicio', to: '/' },
              { label: 'Menú', to: ROUTES.menu },
              { label: product.name },
            ]}
            className="mb-6 hidden lg:flex"
          />

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.06fr)_minmax(390px,.94fr)] lg:gap-12">
            <section className="min-w-0 lg:sticky lg:top-24 lg:h-fit">
              <div className="relative overflow-hidden bg-white lg:rounded-card lg:border lg:border-line lg:p-2 lg:shadow-e3">
                <ProductMedia
                  src={displayImage}
                  alt={product.name}
                  priority
                  sizes={PRODUCT_DETAIL_SIZES}
                  ratio="4/3"
                  className="lg:rounded-[3px]"
                >
                  <div className="pointer-events-none absolute inset-0 hidden bg-gradient-to-t from-black/35 via-transparent to-transparent lg:block" />
                  <span
                    className={`absolute bottom-4 left-4 rounded-pill px-3 py-1.5 text-xs font-extrabold shadow-lg ${
                      product.isAvailable ? 'hidden bg-white text-brand-700 lg:block' : 'bg-red-50 text-red-700'
                    }`}
                  >
                    {productAvailabilityLabel(
                      product,
                      hasDeliveryDestination({ branchId, deliveryType, address, pickupBranch }),
                    )}
                  </span>
                  <FavoriteButton
                    className="absolute right-3 top-3 size-11 border border-line bg-white/95 shadow-sm"
                    product={{
                      productId: product.id,
                      slug: product.slug,
                      name: product.name,
                      imageUrl: displayImage,
                      priceFrom: product.variants.length
                        ? Math.min(...product.variants.map((entry) => entry.basePrice))
                        : 0,
                      type: product.type,
                    }}
                  />
                </ProductMedia>
              </div>
            </section>

            <section className="min-w-0 px-4 lg:px-0 lg:py-2">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-bold leading-tight text-ink sm:text-3xl lg:mt-2 lg:text-4xl">
                    {product.name}
                  </h1>
                </div>
              </div>

              {variant && (
                <p className="mt-2 text-xl font-bold text-brand-700">
                  {formatCurrency(choiceQuote?.unitPrice ?? variant.basePrice)}
                </p>
              )}
              {product.description && <ProductDescription description={product.description} />}

              {purchaseContext && (
                <div className="mt-6 hidden items-start gap-3 rounded-card border border-brand-200 bg-brand-50/70 p-4 lg:flex">
                  <purchaseContext.icon className="mt-0.5 size-5 shrink-0 text-brand-700" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-extrabold text-ink">{purchaseContext.title}</p>
                    <p className="mt-1 truncate text-xs text-ink-muted">{purchaseContext.detail}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openLocationModal()}
                    className="shrink-0 rounded-field px-2 py-1 text-xs font-extrabold text-brand-700 transition-colors hover:bg-white"
                  >
                    Cambiar
                  </button>
                </div>
              )}

              {product.variants.length === 1 && (
                <p className="mt-3 text-sm text-ink-muted">
                  {[...new Set([product.variants[0].name, saleContentLabel(product.variants[0])])]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
              {product.variants.length > 1 && (
                <section
                  className="mt-5 border-t border-line pt-4"
                  aria-labelledby="product-variant-heading"
                >
                  <div className="flex items-end justify-between gap-4">
                    <div>
                      <h2 id="product-variant-heading" className="mt-1 text-xl font-black text-ink">
                        Presentación
                      </h2>
                    </div>
                  </div>
                  <ChoiceGroup
                    variant="tile"
                    columns={
                      product.variants.length >= 3 ? 3 : product.variants.length === 2 ? 2 : 1
                    }
                    ariaLabel="Presentación"
                    className="mt-4"
                    value={variant?.id ?? -1}
                    onChange={setVariantId}
                    options={product.variants.map((entry) => ({
                      value: entry.id,
                      label: entry.name,
                      hint: (
                        <span className="mt-1 block">
                          {entry.servingSize && (
                            <span className="mr-2 text-ink-muted">{saleContentLabel(entry)}</span>
                          )}
                          <strong className="text-brand-700">
                            {formatCurrency(entry.basePrice)}
                          </strong>
                        </span>
                      ),
                    }))}
                  />
                </section>
              )}

              {product.type === 'CUSTOMIZABLE' && variant && (
                <ProductChoices
                  productId={product.id}
                  variantId={variant.id}
                  branchId={branchId}
                  quantity={quantity}
                  initialSelections={
                    editingProduct?.variantId === variant.id ? editingProduct.selections : undefined
                  }
                  onChange={setChoiceState}
                />
              )}
              {details.notes && (
                <details
                  className="mt-4 border-t border-line py-3"
                  aria-label="Indicaciones del producto"
                >
                  <summary className="cursor-pointer text-sm font-medium text-ink">
                    Indicaciones (opcional)
                  </summary>
                  <div className="pt-3">
                    <Textarea
                      label="Indicaciones para este producto (opcional)"
                      value={instructions}
                      onChange={(event) => setInstructions(event.target.value)}
                      rows={3}
                      maxLength={500}
                    />
                  </div>
                </details>
              )}
              {product.relatedProduct && (
                <Button
                  className="mt-4"
                  variant="outline"
                  onClick={() => navigate(productHref(product.relatedProduct!))}
                >
                  También disponible: {product.relatedProduct.name}
                </Button>
              )}
              <p className="mt-4 text-xs text-ink-muted lg:hidden">
                Elige la entrega al finalizar tu compra.
              </p>
              <div className="mt-6 hidden lg:block">
                <ProductAvailabilityPanel
                  item={product.isAvailable ? availabilityItem : null}
                  minLeadHours={product.minLeadHours}
                  readyStock={product.preparationMode === 'READY_STOCK'}
                  initialPreference={editing?.preferredDelivery}
                  onChange={setPreferredDelivery}
                />
              </div>

              <section className="mt-7 hidden rounded-card border border-line bg-white p-5 shadow-e2 lg:block">
                <div className="flex items-center justify-between gap-4 border-b border-line pb-4">
                  <div>
                    <p className="text-xs font-semibold text-ink-muted">Total del pedido</p>
                    <p className="mt-1 text-3xl font-black tracking-tight text-brand-700">
                      <AnimatedNumber value={total} format={formatCurrency} />
                    </p>
                  </div>
                  <QuantityStepper
                    value={quantity}
                    onChange={setQuantity}
                    max={20}
                    size="touch"
                    ariaLabel={product.name}
                  />
                </div>
                <div className="grid gap-3 pt-4">
                  {product.isAvailable ? (
                    <Button
                      size="lg"
                      className="w-full"
                      onClick={handleAdd}
                      disabled={!variant || !choicesReady}
                      leftIcon={<ShoppingBag className="size-4" />}
                    >
                      {editingProduct ? 'Guardar cambios' : 'Agregar al carrito'}
                    </Button>
                  ) : (
                    <AvailabilityAlertButton product={product} fullWidth />
                  )}
                </div>
              </section>
            </section>
          </div>
        </div>

        <details className="mx-auto max-w-8xl border-t border-line px-4 py-4 lg:px-8">
          <summary className="cursor-pointer text-sm font-semibold text-ink">
            Opiniones del producto
          </summary>
          <ProductReviewsSection productId={product.id} />
        </details>

        {relatedProducts.length > 0 && (
          <section
            className="border-t border-line bg-white py-12 sm:py-16"
            aria-labelledby="related-products-heading"
          >
            <div className="mx-auto max-w-8xl px-4 sm:px-6 lg:px-8">
              <p className="text-xs font-extrabold uppercase tracking-[.16em] text-brand-700">
                También podría gustarte
              </p>
              <div className="mt-1 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
                <div>
                  <h2
                    id="related-products-heading"
                    className="text-2xl font-black tracking-tight text-ink sm:text-3xl"
                  >
                    Más opciones del menú
                  </h2>
                  <p className="mt-2 text-sm text-ink-muted">
                    Platos disponibles de la misma categoría.
                  </p>
                </div>
                <Button variant="outline" onClick={() => navigate(ROUTES.menu)}>
                  Ver todo el menú
                </Button>
              </div>
              <div className="mt-7 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
                {relatedProducts.map((entry) => (
                  <ProductCard key={entry.id} product={entry} />
                ))}
              </div>
            </div>
          </section>
        )}
      </div>

      <StickyActionBar hideFrom="lg" className="!px-3 !pt-2">
        <div className="flex w-full min-w-0 items-center gap-2">
          {product.isAvailable && (
            <QuantityStepper
              value={quantity}
              onChange={setQuantity}
              max={20}
              size="touch"
              ariaLabel={product.name}
              className="shrink-0 bg-white"
            />
          )}
          {product.isAvailable ? (
            <Button
              size="lg"
              className="min-w-0 flex-1 !px-3"
              aria-label={editingProduct ? 'Guardar cambios' : 'Agregar al carrito'}
              onClick={handleAdd}
              disabled={!variant || !choicesReady}
            >
              <span className="flex w-full min-w-0 items-center justify-between gap-2">
                <span className="text-xs tabular-nums" aria-live="polite">
                  {formatCurrency(total)}
                </span>
                <span className="text-sm">{editingProduct ? 'Guardar' : 'Agregar'}</span>
              </span>
            </Button>
          ) : (
            <AvailabilityAlertButton product={product} compact />
          )}
        </div>
      </StickyActionBar>
    </>
  );
};

function ProductDescription({ description }: { description: string }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="mt-3 max-w-2xl">
      <p
        id="product-description"
        className={
          expanded
            ? 'text-sm leading-6 text-ink-muted'
            : 'line-clamp-3 text-sm leading-6 text-ink-muted'
        }
      >
        {description}
      </p>
      {description.length > 170 && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls="product-description"
          onClick={() => setExpanded((value) => !value)}
          className="min-h-11 text-xs font-semibold text-brand-700"
        >
          {expanded ? 'Ver menos' : 'Ver más'}
        </button>
      )}
    </div>
  );
}

export default ProductPage;
