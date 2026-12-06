import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Archive, CheckCircle2, ClipboardCheck, ImageOff, Package, Plus, Store, Trash2, Wallet } from 'lucide-react';
import toast from '@components/mui/MuiToast';
import { ProductWorkspace } from './ProductWorkspace';
import { ProductDetailsLayout } from './ProductDetailsLayout';
import { Badge } from '@components/ui/Badge';
import { Button } from '@components/ui/Button';
import { Input } from '@components/ui/Input';
import { Select, SelectOption } from '@components/ui/Select';
import { Switch } from '@components/ui/Switch';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { FormGrid, FormSection, FormStack } from '@components/ui/FormSection';
import { Textarea } from '@components/ui/Textarea';
import { LoadError } from '@components/common/LoadError';
import { api, getApiErrorMessage } from '@services/api/client';
import { usePermissions } from '@hooks/usePermissions';
import { PERM } from '@constants/permissions';
import { ROUTES } from '@constants/routes';
import { formatCurrency } from '@lib/format';
import { cn } from '@lib/cn';
import type { ApiSuccess } from '@/types/api';
import {
  catalogAdminApi,
  type AdminProduct,
  type AdminVariant,
  type CatalogMeta,
} from '../services/catalogAdmin.service';
import { useActiveBranch } from '../hooks/useActiveBranch';
import { MediaPicker } from './MediaPicker';
import { isGroupedSaleFormat, type SaleFormat } from '@features/catalog/salePresentation';
import { ProductSaleFields } from './ProductSaleFields';
import { PRODUCT_PROFILES, PROFILE_FAMILIES, profileFor, presentationError, presentationForProfileChange, presentationContent, type ProductProfile, type Presentation } from '@features/catalog/productProfiles';
import { ReadyStockInventoryProvider, ReadyStockInventoryScope, ReadyStockVariantConnection, useReadyStockInventory } from './ReadyStockVariantConnection';
import { cakesApi, type CakeCustomServings, type CakeSizeGuide, type PreparationEditorState } from '@features/cakes/cakes.service';
import { ProductPreparation } from './ProductPreparation';
import { ProductOptionsEditor } from './ProductOptionsEditor';
import { ProductEditorNavigation, PRODUCT_EDITOR_STEPS, type ProductEditorStep, type ProductSaveAction } from './ProductEditorNavigation';
import { stockConnectionPreview } from '../services/readyStockInventory.service';
import { isCakeConfigurator, PREPARATION_MODES, productHref, type PreparationMode, type ProductFamily } from '@features/catalog/pastry';

interface ProductEditorProps {
  product: AdminProduct;
  step?: ProductEditorStep;
  onStepChange?: (step: ProductEditorStep) => void;
  meta: CatalogMeta;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
  onDraftStateChange?: (state: { dirty: boolean; busy: boolean }) => void;
  onToggleStatus?: () => Promise<void>;
  onDeleteDraft?: () => Promise<void>;
  onArchive?: () => Promise<void>;
  archiveChanging?: boolean;
  deleteChanging?: boolean;
  statusChanging?: boolean;
}

/**
 * Permisos que hacen EDITABLE alguno de los bloques de este editor.
 *
 * Vive aqui y no en la pantalla porque es la misma lista que decide si la ficha
 * tiene algo que guardar: el boton del catalogo dice "Editar" o "Ver ficha"
 * segun esto, y asi no puede quedarse desfasado de los bloques reales.
 */
// eslint-disable-next-line react-refresh/only-export-components
export const PRODUCT_EDITOR_WRITE_PERMISSIONS = [
  PERM.CATALOG_PRODUCT_WRITE,
  PERM.CATALOG_AVAILABILITY_WRITE,
  PERM.CATALOG_CUSTOMIZATION_WRITE,
];

/** Etiquetas del estado del producto. Las comparte la tarjeta del catalogo. */
// eslint-disable-next-line react-refresh/only-export-components
export const PRODUCT_STATUS_LABEL: Record<AdminProduct['status'], string> = {
  DRAFT: 'Borrador',
  ACTIVE: 'Publicado',
  INACTIVE: 'Retirado',
};

interface BranchAvailabilityRow {
  branchId: number;
  isAvailable: boolean;
  unavailableReason: string | null;
}

/* La LECTURA de la disponibilidad por sucursal no esta en `catalogAdmin.service`
   (que solo expone la escritura), y el interruptor necesita saber como esta hoy
   antes de ofrecer cambiarlo. */
const availabilityApi = {
  async list(productId: number): Promise<BranchAvailabilityRow[]> {
    const { data } = await api.get<ApiSuccess<BranchAvailabilityRow[]>>(
      `/admin/catalog/products/${productId}/availability`,
    );
    return data.data;
  },
};

/** Conserva lo tecleado (`mine`) salvo que siga siendo lo que trajo el servidor. */
const keepEdited = <T,>(base: T, mine: T, incoming: T): T => (mine === base ? incoming : mine);

const emptyNewVariant = (family: ProductFamily) => ({
  name: '',
  servingSize: family === 'CAKE' ? '' : '1',
  servingUnit: family === 'CAKE' ? 'porciones' : 'unidades',
  basePrice: '',
  saleFormat: 'UNIT' as SaleFormat,
  presentationJson: null as Presentation | null,
});

/**
 * F20: guardar UNA presentacion no puede borrar lo tecleado en las otras.
 *
 * `onSaved` recarga el catalogo entero y el producto vuelve con los valores del
 * servidor. Antes se volcaban tal cual sobre el estado local y los cambios de
 * una presentacion podian borrar lo que se habia escrito en las otras. El arbitro del
 * merge es la foto ANTERIOR del servidor: campo que difiere de ella es del
 * usuario y se respeta; el resto se refresca.
 */
const mergeVariants = (
  base: AdminVariant[],
  mine: AdminVariant[],
  incoming: AdminVariant[],
): AdminVariant[] =>
  incoming.map((server) => {
    const local = mine.find((variant) => variant.id === server.id);
    const previous = base.find((variant) => variant.id === server.id);
    // Presentacion que este editor todavia no habia visto: se toma tal cual.
    if (!local || !previous) return server;

    return {
      ...server,
      name: keepEdited(previous.name, local.name, server.name),
      basePrice: keepEdited(previous.basePrice, local.basePrice, server.basePrice),
      servingSize: keepEdited(previous.servingSize, local.servingSize, server.servingSize),
      servingUnit: keepEdited(previous.servingUnit, local.servingUnit, server.servingUnit),
      saleFormat: keepEdited(previous.saleFormat, local.saleFormat, server.saleFormat),
      presentationJson: JSON.stringify(local.presentationJson) === JSON.stringify(previous.presentationJson) ? server.presentationJson : local.presentationJson,
    };
  });

/**
 * Editor del producto.
 *
 * Cada bloque se muestra segun los permisos; el gestor de catalogo ve los datos
 * Aunque alguien forzara la UI, el backend rechaza lo que no le corresponde.
 *
 * Lo que el rol NO puede escribir se pinta igual, en solo lectura. El auditor y el
 * administrador de sucursal abrían esta ficha y encontraban el título, el slug y
 * NADA debajo: eso no parece un 403, parece la aplicacion rota.
 */
export const ProductEditor = (props: ProductEditorProps) => (
  <ReadyStockInventoryProvider product={props.product} onSaved={props.onSaved}>
    <ProductEditorForm {...props} />
  </ReadyStockInventoryProvider>
);

const ProductEditorForm = ({ product, step, onStepChange, meta, onClose, onSaved, onDraftStateChange, onToggleStatus, onDeleteDraft, onArchive, archiveChanging = false, deleteChanging = false, statusChanging = false }: ProductEditorProps) => {
  const { can } = usePermissions();
  const inventory = useReadyStockInventory();
  const confirm = useConfirm();
  const canEditProduct = can(PERM.CATALOG_PRODUCT_WRITE);
  const canConfigureCake = can(PERM.CATALOG_PRODUCT_WRITE, PERM.CATALOG_CUSTOMIZATION_WRITE);
  const canEditAvailability = can(PERM.CATALOG_AVAILABILITY_WRITE);
  const canEditPreparation = can(PERM.CATALOG_CUSTOMIZATION_WRITE);
  const hasPreparationEditor = Boolean(product.cakeProfile && product.preparationMode !== 'READY_STOCK' && canEditPreparation);
  const [preparationState, setPreparationState] = useState<PreparationEditorState>({ dirty: false, busy: true, ready: false });
  const [optionsState, setOptionsState] = useState<PreparationEditorState>({ dirty: false, busy: true, ready: false });
  const optionsBusy = canEditPreparation && optionsState.busy;
  const preparationBusy = hasPreparationEditor && preparationState.busy;
  const preparationRef = useRef<HTMLDivElement>(null);
  const preparationSave = useRef<ProductSaveAction>(null);
  const optionsSave = useRef<ProductSaveAction>(null);
  const [localStep, setLocalStep] = useState<ProductEditorStep>(step ?? 'details');
  const currentStep = localStep;
  useEffect(() => { if (step) setLocalStep(step); }, [step]);
  const [continuing, setContinuing] = useState(false);
  const continuingRef = useRef(false);
  const chooseStep = (next: ProductEditorStep, afterSaving = false) => {
    if (categoryMismatch && next !== 'details') { toast.error('Aplica el tipo de la categoría o elige una categoría compatible antes de continuar.'); return; }
    if (classificationChanged && !afterSaving && !['details', 'presentations'].includes(next)) { toast.error('Guarda la categoría y revisa sus presentaciones antes de continuar.'); return; }
    setLocalStep(next); onStepChange?.(next);
    window.scrollTo({ top: 0 });
  };
  const showPreparation = () => chooseStep('preparation');
  // El producto personalizable puede conservar un perfil de torta antiguo o
  // todavía no tenerlo cargado en el listado. El tipo CUSTOMIZABLE es la fuente
  // La familia comercial es la fuente de verdad para decidir si el producto
  // usa porciones de torta. Algunos postres antiguos conservan un perfil de
  // torta historico, pero no deben mostrar campos ni reglas de torta.
  const canEditAnything = canEditProduct || canEditAvailability || can(PERM.CATALOG_CUSTOMIZATION_WRITE);

  /** Categoria que el servidor da por buena hoy. Sirve de origen del estado sucio. */
  const serverCategoryId = product.category?.id ?? meta.categories[0]?.id ?? 0;

  const [name, setName] = useState(product.name);
  const [description, setDescription] = useState(product.description ?? '');
  const [imageUrl, setImageUrl] = useState(product.imageUrl ?? '');
  const [imageAlt, setImageAlt] = useState(product.name);
  const [categoryId, setCategoryId] = useState(serverCategoryId);
  const [family, setFamily] = useState(product.family ?? 'CAKE');
  const [productProfile, setProductProfile] = useState<ProductProfile>(() => profileFor(product));
  const selectedCategory = meta.categories.find(category => category.id === categoryId);
  const categoryProfile = selectedCategory && (selectedCategory.productProfile || selectedCategory.family) ? profileFor(selectedCategory) : null;
  const categoryMismatch = Boolean(categoryProfile && categoryProfile !== productProfile);
  const classificationChanged = productProfile !== profileFor(product);
  const isCakeProduct = productProfile === 'CAKE';
  const cakeProfile = isCakeProduct ? product.cakeProfile : null;
  const publicPurchase = { ...product, cakeSaleMode: product.cakeProfile?.saleMode };
  const publicProductPath = productHref(publicPurchase);
  const [linkedProductId, setLinkedProductId] = useState<number | null>(product.linkedProductId ?? null);
  const [relatedCandidates, setRelatedCandidates] = useState<AdminProduct[]>([]);
  useEffect(() => {
    if (!canEditProduct) return;
    let active = true;
    catalogAdminApi.products().then(rows => { if (active) setRelatedCandidates(rows.filter(row => row.id !== product.id)); }).catch(() => undefined);
    return () => { active = false; };
  }, [canEditProduct, product.id]);
  const [preparationMode, setPreparationMode] = useState(product.preparationMode ?? 'MADE_TO_ORDER');
  const [isFeatured, setIsFeatured] = useState(product.isFeatured);
  const [nameError, setNameError] = useState('');
  const [descriptionError, setDescriptionError] = useState('');

  const [variants, setVariants] = useState(product.variants);
  const [newVariant, setNewVariant] = useState(() => emptyNewVariant(product.family));
  const [newVariantAttempted, setNewVariantAttempted] = useState(false);
  const profileDrafts = useRef(new Map<ProductProfile, { variants: AdminVariant[]; newVariant: typeof newVariant }>());
  useEffect(() => { profileDrafts.current.clear(); }, [product.productProfile]);
  const changeProfile = (next: ProductProfile) => {
    if (next === productProfile) return;
    if (preparationState.dirty && hasPreparationEditor || optionsState.dirty && canEditPreparation || inventory?.dirty) {
      toast.error('Guarda o descarta los cambios de preparación, existencias y opciones antes de cambiar el tipo.'); return;
    }
    profileDrafts.current.set(productProfile, { variants, newVariant });
    const cached = profileDrafts.current.get(next);
    setProductProfile(next); setFamily(PROFILE_FAMILIES[next]);
    setVariants(cached?.variants ?? variants.map(variant => {
      const presentationJson = presentationForProfileChange(next, variant);
      const content = presentationContent(next, presentationJson, variant.saleFormat);
      return { ...variant, presentationJson, servingSize: content.quantity === '' ? null : Number(content.quantity), servingUnit: content.unit };
    }));
    if (cached) setNewVariant(cached.newVariant);
    else if (newVariant.name.trim() || newVariant.basePrice.trim() || newVariant.presentationJson) {
      const presentationJson = presentationForProfileChange(next, { ...newVariant, servingSize: Number(newVariant.servingSize) || null });
      const content = presentationContent(next, presentationJson, newVariant.saleFormat);
      setNewVariant({ ...newVariant, presentationJson, servingSize: String(content.quantity), servingUnit: content.unit });
    } else setNewVariant(emptyNewVariant(PROFILE_FAMILIES[next]));
  };
  const changeCategory = (nextCategoryId: number) => {
    const category = meta.categories.find(row => row.id === nextCategoryId);
    if (!category) return;
    const nextProfile = profileFor(category);
    if (nextProfile !== productProfile && (preparationState.dirty && hasPreparationEditor || optionsState.dirty && canEditPreparation || inventory?.dirty)) {
      toast.error('Guarda o descarta los cambios de preparación, existencias y opciones antes de cambiar el tipo.'); return;
    }
    setCategoryId(nextCategoryId);
    changeProfile(nextProfile);
  };
  const [customRule, setCustomRule] = useState<CakeCustomServings | null>(null);
  const activeCakeVariants = [...variants].filter((variant) => variant.isActive && variant.servingUnit === 'porciones' && variant.servingSize && (!variant.saleFormat || variant.saleFormat === 'UNIT')).sort((a, b) => Number(a.servingSize) - Number(b.servingSize));
  const sizeGuidesEnabled = Boolean(customRule?.sizeGuides?.some((guide) => guide.minServings !== guide.maxServings || guide.diameterCm !== null));
  const largestCakeVariant = activeCakeVariants.at(-1);
  const editableSizeGuides: CakeSizeGuide[] = activeCakeVariants.map((variant) => {
    const saved = customRule?.sizeGuides?.find((guide) => guide.variantId === variant.id);
    return saved ?? {
      variantId: variant.id,
      diameterCm: variant.presentationJson?.diameterCm ?? null,
      minServings: Number(variant.servingSize),
      maxServings: Number(variant.servingSize),
    };
  });
  const sizeGuidesValid = (!sizeGuidesEnabled || editableSizeGuides.length === activeCakeVariants.length
    && editableSizeGuides.every((guide, index) => (guide.diameterCm === null || Number.isFinite(guide.diameterCm) && guide.diameterCm >= 8 && guide.diameterCm <= 80 && Number.isInteger(guide.diameterCm * 2)) && Number.isInteger(guide.minServings) && Number.isInteger(guide.maxServings) && guide.minServings >= 1 && guide.minServings <= guide.maxServings && (!index || guide.minServings > editableSizeGuides[index - 1].maxServings && guide.maxServings > editableSizeGuides[index - 1].maxServings)))
    && (!customRule?.enabled || (largestCakeVariant && customRule.baseVariantId === largestCakeVariant.id
      && Number.isInteger(customRule.minServings) && customRule.minServings === (editableSizeGuides.find((guide) => guide.variantId === largestCakeVariant.id)?.maxServings ?? Number(largestCakeVariant.servingSize)) + 1
      && Number.isInteger(customRule.maxServings) && customRule.maxServings >= customRule.minServings && customRule.maxServings <= 500
      && Number.isFinite(customRule.pricePerExtraServing) && customRule.pricePerExtraServing > 0 && customRule.pricePerExtraServing <= 10000));
  const editSizeGuide = (variantId: number, patch: Partial<CakeSizeGuide>) => setCustomRule((rule) => {
    if (!rule) return rule;
    const sizeGuides = editableSizeGuides.map((guide) => guide.variantId === variantId ? { ...guide, ...patch } : guide);
    const largestGuide = sizeGuides.find((guide) => guide.variantId === largestCakeVariant?.id);
    const customStart = largestGuide ? largestGuide.maxServings + 1 : rule.minServings;
    return { ...rule, sizeGuides, ...(rule.enabled && largestGuide ? { minServings: customStart, maxServings: Math.max(rule.maxServings, customStart) } : {}) };
  });

  const [savingBlock, setSavingBlock] = useState<string | null>(null);

  /** Foto anterior del servidor: es el arbitro del merge, no lo que se pinta. */
  const serverVariantsRef = useRef(product.variants);
  const savedCustomRuleRef = useRef<CakeCustomServings | null>(null);

  useEffect(() => {
    if (!isCakeProduct || product.preparationMode !== 'MADE_TO_ORDER' || !cakeProfile || cakeProfile.saleMode === 'ADVANCED' || !canEditProduct) return;
    let active = true;
    cakesApi.getCustomServings(product.id).then((rule) => {
      if (!active) return;
      const largest = [...product.variants].filter((row) => row.isActive && row.servingUnit === 'porciones' && row.servingSize && (!row.saleFormat || row.saleFormat === 'UNIT')).sort((a, b) => Number(b.servingSize) - Number(a.servingSize))[0];
      const largestGuide = rule?.sizeGuides?.find((guide) => guide.variantId === largest?.id);
      const normalized = { ...rule, baseVariantId: rule?.baseVariantId ?? largest?.id ?? null,
        ...(!rule?.enabled && !rule?.baseVariantId && largest ? { minServings: (largestGuide?.maxServings ?? Number(largest.servingSize)) + 1, maxServings: Math.max(rule?.maxServings ?? 60, (largestGuide?.maxServings ?? Number(largest.servingSize)) + 1) } : {}) };
      const previous = savedCustomRuleRef.current;
      savedCustomRuleRef.current = normalized;
      setCustomRule(current => current && previous && JSON.stringify(current) !== JSON.stringify(previous) ? current : normalized);
    }).catch((cause) => { if (active) toast.error(getApiErrorMessage(cause)); });
    return () => { active = false; };
  }, [canEditProduct, product.id, isCakeProduct, product.preparationMode, cakeProfile?.saleMode, product.variants]);

  useEffect(() => {
    const previous = serverVariantsRef.current;
    serverVariantsRef.current = product.variants;
    setVariants((current) => mergeVariants(previous, current, product.variants));
  }, [product.variants]);

  /** Identifica los bloques pendientes sin confundirlos con preparación faltante. */
  const unsavedBlocks = useMemo(() => {
    const blocks: string[] = [];
    if (hasPreparationEditor && preparationState.dirty) blocks.push('Preparación e insumos');
    if (canEditPreparation && optionsState.dirty) blocks.push('Opciones del cliente');
    if (inventory?.dirty) blocks.push('Conexión con Inventario');
    const newVariantDefaults = emptyNewVariant(family);
    if (customRule && savedCustomRuleRef.current && JSON.stringify(customRule) !== JSON.stringify(savedCustomRuleRef.current)) blocks.push('Tamaños y porciones');
    if (
      canEditProduct
      && (name !== product.name
        || description !== (product.description ?? '')
        || imageUrl !== (product.imageUrl ?? '')
        || categoryId !== serverCategoryId
        || family !== (product.family ?? 'CAKE')
        || productProfile !== profileFor(product)
        || linkedProductId !== (product.linkedProductId ?? null)
        || preparationMode !== (product.preparationMode ?? 'MADE_TO_ORDER')
        || isFeatured !== product.isFeatured)
    ) {
      blocks.push('Datos del producto');
    }
    if (canEditProduct && (newVariant.name.trim() !== ''
      || newVariant.servingSize.trim() !== newVariantDefaults.servingSize
      || newVariant.servingUnit !== newVariantDefaults.servingUnit
      || newVariant.saleFormat !== newVariantDefaults.saleFormat
      || newVariant.basePrice.trim() !== '' || newVariant.presentationJson !== null)) blocks.push('Nueva opción de venta');

    const variantEdited = product.variants.some((server) => {
      const local = variants.find((variant) => variant.id === server.id);
      if (!local) return false;
      if (canEditProduct && (local.name !== server.name || local.basePrice !== server.basePrice || local.servingSize !== server.servingSize || local.servingUnit !== server.servingUnit || local.saleFormat !== server.saleFormat || JSON.stringify(local.presentationJson) !== JSON.stringify(server.presentationJson))) {
        return true;
      }
      return false;
    });
    if (variantEdited) blocks.push('Presentaciones');
    return blocks;
  }, [
    canEditProduct,
    customRule,
    family,
    productProfile,
    linkedProductId,
    canEditPreparation,
    optionsState.dirty,
    preparationMode,
    categoryId,
    description,
    imageUrl,
    isFeatured,
    name,
    newVariant,
    product,
    serverCategoryId,
    variants,
    inventory?.dirty,
    hasPreparationEditor,
    preparationState.dirty,
  ]);
  const isDirty = unsavedBlocks.length > 0;
  const unsavedMessage = `Cambios sin guardar: ${unsavedBlocks.join('; ')}.`;
  useEffect(() => {
    if (!isDirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isDirty]);

  /** Salir de la ficha conserva únicamente los bloques que ya se guardaron. */
  const handleClose = async () => {
    if (savingBlock || statusChanging || inventory?.busy || preparationBusy || optionsBusy) return;
    if (!isDirty) return onClose();

    const { confirmed } = await confirm({
      title: 'Salir sin guardar',
      message:
        'Hay cambios escritos que todavía no se han guardado. Cada bloque se guarda con su propio botón: si sales ahora, se pierden.',
      confirmLabel: 'Salir y descartar',
      cancelLabel: 'Seguir editando',
      tone: 'danger',
    });
    if (confirmed) onClose();
  };

  const run = async (block: string, action: () => Promise<void>, message: string) => {
    setSavingBlock(block);
    try {
      await action();
      toast.success(message);
      await onSaved();
      return true;
    } catch (error) {
      toast.error(getApiErrorMessage(error));
      return false;
    } finally {
      setSavingBlock(null);
    }
  };

  const patchVariant = (variantId: number, patch: Partial<(typeof variants)[number]>) => {
    setVariants((current) =>
      current.map((variant) => (variant.id === variantId ? { ...variant, ...patch } : variant)),
    );
  };

  const toggleVariant = async (variant: AdminVariant, next: boolean) => {
    if (!next && product.status === 'ACTIVE' && variants.filter((row) => row.isActive).length <= 1) {
      toast.error('Activa otra presentación o retira el producto antes de desactivar la última.');
      return;
    }
    const { confirmed } = await confirm({
      title: `${next ? 'Activar' : 'Desactivar'} ${variant.name}`,
      message: next
        ? 'Esta presentación podrá elegirse en los canales donde el producto se vende. Si es una torta, completa su receta y datos antes de ofrecerla.'
        : 'Esta presentación dejará de ofrecerse para pedidos nuevos. Las demás presentaciones seguirán disponibles y los pedidos ya registrados no cambian.',
      confirmLabel: next ? 'Activar presentación' : 'Desactivar presentación',
      cancelLabel: 'Volver a la ficha',
      tone: next ? 'default' : 'danger',
    });
    if (!confirmed) return;
    await run(`availability-${variant.id}`, () => catalogAdminApi.updateVariant(variant.id, { isActive: next, expectedVersion: variant.version }), next ? 'Presentación activada' : 'Presentación desactivada');
  };

  const saveVariant = async (variant: AdminVariant, price: number) => {
    if (categoryMismatch) { toast.error('Corrige primero el tipo y la categoría en Datos del producto.'); return false; }
    if (classificationChanged) return saveDetails();
    const previous = product.variants.find((row) => row.id === variant.id);
    const servingSize = isCakeProduct
      ? variant.servingSize === null || variant.servingSize === undefined ? null : Number(variant.servingSize)
      : variant.servingSize === null || variant.servingSize === undefined ? 1 : Number(variant.servingSize);
    const contentChanged = previous && (servingSize !== previous.servingSize || variant.servingUnit !== previous.servingUnit || variant.saleFormat !== previous.saleFormat || JSON.stringify(variant.presentationJson) !== JSON.stringify(previous.presentationJson));
    if (product.preparationMode === 'READY_STOCK' && contentChanged) {
      const { confirmed } = await confirm({
        title: 'Revisar equivalencia de Inventario',
        message: `Cambiar el contenido requiere confirmar cuánto se descuenta por venta. Se conservará la conexión anterior para revisarla.${product.status === 'ACTIVE' && variant.isActive ? ' El producto se retirará de la venta hasta que revises la conexión y vuelvas a activarlo.' : ''} Las existencias y los pedidos registrados se conservan.`,
        confirmLabel: 'Guardar contenido y revisar', cancelLabel: 'Seguir editando',
      });
      if (!confirmed) return false;
    }
    if (product.preparationMode !== 'READY_STOCK' && isCakeProduct && product.status === 'ACTIVE' && variant.isActive && contentChanged) {
      toast.error('Desactiva esta presentación, guarda el cambio, actualiza su receta e insumos y luego vuelve a activarla.');
      return false;
    }
    if (product.status === 'ACTIVE' && previous && Number(previous.basePrice) !== price) {
      const { confirmed } = await confirm({
        title: `Cambiar precio de ${variant.name}`,
        message: `El nuevo precio ${formatCurrency(price)} se aplicará a los pedidos nuevos cuando esta presentación esté disponible. Los pedidos existentes conservan su precio. El cambio quedará en la bitácora.`,
        confirmLabel: 'Guardar nuevo precio',
        cancelLabel: 'Revisar precio',
      });
      if (!confirmed) return false;
    }
    return run(`variant-${variant.id}`, async () => {
      const normalizedName = variant.name.trim();
      await catalogAdminApi.updateVariant(variant.id, { name: normalizedName, basePrice: price, servingSize, servingUnit: variant.servingUnit ?? 'unidades', saleFormat: variant.saleFormat, presentationJson: variant.presentationJson, expectedVersion: variant.version });
      patchVariant(variant.id, { name: normalizedName, servingSize, version: variant.version + 1 });
    }, 'Presentación actualizada');
  };

  const saveDetails = async () => {
                  if (categoryMismatch) { toast.error('El tipo debe corresponder a la categoría. Aplica su tipo o elige otra categoría.'); return false; }
                  if (classificationChanged && product.status === 'ACTIVE') {
                    toast.error('Retira primero el producto de la venta para guardar el cambio de tipo.');
                    return false;
                  }
                  if (name.trim().length < 3 || name.trim().length > 120) {
                    setNameError('El nombre debe tener entre 3 y 120 caracteres.');
                    return false;
                  }
                  if (description.trim().length > 2000) {
                    setDescriptionError('La descripción admite hasta 2000 caracteres.');
                    return false;
                  }
                  if (!meta.categories.some(row => row.id === categoryId)) { toast.error('Elige una categoría válida.'); return false; }
                  if (productProfile !== profileFor(meta.categories.find(row => row.id === categoryId)!)) { toast.error('El tipo debe corresponder a la categoría elegida.'); return false; }
                  if (classificationChanged) {
                    const invalid = variants.find(variant => !variant.presentationJson || presentationError(productProfile, variant.presentationJson, variant.saleFormat)
                      || variant.name.trim().length < 2 || variant.name.trim().length > 80 || !(Number(variant.basePrice) > 0) || !Number.isFinite(Number(variant.basePrice)));
                    if (invalid) { chooseStep('presentations'); toast.error(`Revisa «${invalid.name}»: completa los campos del tipo ${PRODUCT_PROFILES[productProfile].toLocaleLowerCase('es')}.`); return false; }
                    if (variants.some(variant => Number(variant.basePrice) !== Number(product.variants.find(row => row.id === variant.id)?.basePrice))) {
                      const { confirmed } = await confirm({ title: 'Guardar categoría y precios', message: 'Se guardarán el nuevo tipo, sus presentaciones y los precios modificados. Los pedidos existentes conservarán sus datos.', confirmLabel: 'Guardar cambios', cancelLabel: 'Seguir editando' });
                      if (!confirmed) return false;
                    }
                  }
                  return run(
                    'product',
                    async () => {
                      const normalizedName = name.trim();
                      const normalizedDescription = description.trim();
                      await catalogAdminApi.updateProduct(product.id, {
                        name: normalizedName,
                        description: normalizedDescription || null,
                        categoryId,
                        family,
                        productProfile,
                        linkedProductId,
                        preparationMode,
                        isFeatured,
                        imageUrl: imageUrl || null,
                        imageAlt: imageAlt.trim() || normalizedName,
                        expectedVersion: product.version,
                        ...(classificationChanged ? { presentations: variants.map(variant => ({ id: variant.id, expectedVersion: variant.version,
                          name: variant.name.trim(), basePrice: Number(variant.basePrice), saleFormat: variant.saleFormat, presentationJson: variant.presentationJson! })) } : {}),
                      });
                      setName(normalizedName);
                      setDescription(normalizedDescription);
                    },
                    'Producto actualizado',
                  );
  };
  const addVariant = async () => {
                      if (categoryMismatch) { toast.error('Corrige primero el tipo y la categoría en Datos del producto.'); return false; }
                      if (classificationChanged) { toast.error('Guarda primero el cambio de categoría y sus presentaciones actuales.'); return false; }
                      preparationRef.current?.querySelector<HTMLDetailsElement>('[data-new-presentation]')?.setAttribute('open', '');
                      setNewVariantAttempted(true);
                      const servingSize = Number(newVariant.servingSize);
                      const price = Number(newVariant.basePrice);
                      if (presentationError(productProfile, newVariant.presentationJson, newVariant.saleFormat)) return false;
                      if (newVariant.name.trim().length < 2 || newVariant.name.trim().length > 80 || !newVariant.servingSize.trim() || !Number.isFinite(servingSize) || servingSize <= 0 || servingSize > 100000 || !newVariant.basePrice.trim() || !Number.isFinite(price) || !(price > 0)) return false;
                      return run(
                        'new-variant',
                        async () => {
                          await catalogAdminApi.addVariant(product.id, {
                            name: newVariant.name.trim(),
                            basePrice: price,
                            servingSize,
                            servingUnit: newVariant.servingUnit,
                            saleFormat: newVariant.saleFormat,
                            presentationJson: newVariant.presentationJson,
                          });
                          setNewVariant(emptyNewVariant(product.family));
                          setNewVariantAttempted(false);
                        },
                        product.status === 'ACTIVE' && cakeProfile?.isActive
                          ? 'Presentación agregada como inactiva. Completa su receta en Producción > Recetas e insumos antes de activarla.'
                          : 'Presentación agregada',
                      );
  };
  const savePresentations = async () => {
    if (classificationChanged) {
      const saved = await saveDetails();
      if (saved && unsavedBlocks.includes('Nueva opción de venta')) {
        toast('Tipo actualizado. Revisa y guarda la nueva opción de venta antes de continuar.');
        return false;
      }
      return saved;
    }
    for (const variant of variants) {
      const original = product.variants.find(row => row.id === variant.id);
      if (original && (variant.name !== original.name || Number(variant.basePrice) !== Number(original.basePrice) || variant.servingSize !== original.servingSize || variant.servingUnit !== original.servingUnit || variant.saleFormat !== original.saleFormat || JSON.stringify(variant.presentationJson) !== JSON.stringify(original.presentationJson))) {
        if (variant.name.trim().length < 2 || variant.name.trim().length > 80 || !Number.isFinite(Number(variant.basePrice)) || Number(variant.basePrice) <= 0 || !Number.isFinite(Number(variant.servingSize)) || Number(variant.servingSize) <= 0 || Number(variant.servingSize) > 100000 || presentationError(profileFor(product), variant.presentationJson, variant.saleFormat)) { toast.error('Completa el nombre, contenido y precio de cada presentación.'); return false; }
        if (!await saveVariant(variant, Number(variant.basePrice))) return false;
      }
    }
    if (unsavedBlocks.includes('Nueva opción de venta') && !await addVariant()) return false;
    if (unsavedBlocks.includes('Tamaños y porciones') && !await saveSizes()) return false;
    return true;
  };
  const saveSizes = async () => {
    if (!customRule?.baseVariantId || !sizeGuidesValid) { toast.error('Revisa los tamaños y rangos de porciones.'); return false; }
    return run('custom-servings', async () => {
      const updated = await cakesApi.updateCustomServings(product.id, { ...customRule, baseVariantId: customRule.baseVariantId!, sizeGuides: sizeGuidesEnabled ? editableSizeGuides : [] });
      savedCustomRuleRef.current = updated.customServingsJson; setCustomRule(updated.customServingsJson);
    }, 'Tamaños y porciones guardados');
  };
  const prepared = product.preparationMode === 'READY_STOCK';
  const busy = continuing || (step !== undefined && step !== localStep) || savingBlock !== null || statusChanging || Boolean(inventory?.busy || inventory?.loading) || preparationBusy || optionsBusy;
  useLayoutEffect(() => { onDraftStateChange?.({ dirty: isDirty, busy }); }, [isDirty, busy, onDraftStateChange]);
  const preparationReady = prepared ? Boolean(inventory && !inventory.loading && !inventory.error && !inventory.missing) : hasPreparationEditor ? preparationState.ready : Boolean(product.cakeProfile?.isActive);
  const canActivate = !categoryMismatch && !isDirty && !busy && preparationReady && (!canEditPreparation || optionsState.ready);
  const steps = [
    { id: 'details' as const, label: 'Datos', complete: !categoryMismatch, dirty: unsavedBlocks.includes('Datos del producto'), ...(categoryMismatch ? { status: 'Tipo incompatible' } : {}) },
    { id: 'presentations' as const, label: 'Presentaciones', complete: product.variants.some(row => row.isActive), dirty: unsavedBlocks.some(block => ['Presentaciones', 'Nueva opción de venta', 'Tamaños y porciones'].includes(block)) },
    { id: 'preparation' as const, label: prepared ? 'Existencias' : 'Preparación', complete: preparationReady, dirty: Boolean(inventory?.dirty || preparationState.dirty && hasPreparationEditor), busy: prepared ? inventory?.loading : preparationBusy },
    { id: 'options' as const, label: 'Opciones del cliente', complete: !canEditPreparation || optionsState.ready, dirty: optionsState.dirty, busy: optionsBusy },
    { id: 'review' as const, label: 'Revisión', complete: product.status === 'ACTIVE', dirty: false },
  ];
  const continueStep = async () => {
    if (continuingRef.current || busy) return;
    continuingRef.current = true; setContinuing(true);
    try {
      let saved = true;
      if (currentStep === 'details' && unsavedBlocks.includes('Datos del producto')) saved = await saveDetails();
      if (currentStep === 'presentations' && canEditProduct) saved = await savePresentations();
      if (currentStep === 'preparation') {
        if (prepared && inventory) saved = await inventory.saveChanges();
        else if (hasPreparationEditor) saved = await preparationSave.current?.() ?? preparationReady;
        if (saved && !prepared && !hasPreparationEditor && !preparationReady) saved = false;
      }
      if (currentStep === 'options' && canEditPreparation) saved = await optionsSave.current?.() ?? optionsState.ready;
      if (!saved) return;
      const next = PRODUCT_EDITOR_STEPS[PRODUCT_EDITOR_STEPS.indexOf(currentStep) + 1];
      if (next) chooseStep(next, true);
    } finally { continuingRef.current = false; setContinuing(false); }
  };

  /* El admin de sucursal entra aqui a una sola cosa: agotar un plato en SU cocina.
     Si no puede editar la ficha, su interruptor va primero y no detras de dos
     bloques que solo puede mirar. */
  const availabilityBlock = canEditAvailability ? (
    <BranchAvailabilitySection product={product} />
  ) : null;

  return (
    <ProductWorkspace
      onClose={() => void handleClose()}
      title={product.name}
      description={
        product.status === 'DRAFT' ? 'Borrador guardado. Completa los pasos y revisa el producto antes de activarlo.' : 'Administra los datos, la preparación y la disponibilidad de este producto.'
      }
      eyebrow={(canEditAnything ? PRODUCT_STATUS_LABEL[product.status] : 'Consulta') + ' · ' + (prepared ? 'Producto preparado' : 'Por encargo')}
      busy={busy}
      actions={
        <div className="grid w-full min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
          <p role="status" className="min-w-0 text-xs text-ink-muted">{isDirty ? unsavedMessage : 'Cambios guardados. Puedes cerrar y retomar esta ficha.'}</p>
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2 sm:flex sm:flex-wrap sm:justify-end">
            <Button size="sm" variant="ghost" className="hidden sm:inline-flex" disabled={busy} onClick={() => void handleClose()}>Cerrar ficha</Button>
            {currentStep !== 'details' && <Button size="sm" variant="outline" disabled={busy} onClick={() => chooseStep(PRODUCT_EDITOR_STEPS[PRODUCT_EDITOR_STEPS.indexOf(currentStep) - 1])}>Anterior</Button>}
            {currentStep !== 'review' ? <Button size="sm" className={currentStep === 'details' ? 'col-span-2 sm:col-auto' : undefined} isLoading={continuing} disabled={busy} onClick={() => void continueStep()}>Guardar y continuar</Button> : onToggleStatus && <Button size="sm" disabled={product.status === 'ACTIVE' ? isDirty || busy : !canActivate} isLoading={statusChanging} onClick={() => void onToggleStatus()}>{product.status === 'ACTIVE' ? 'Retirar de la venta' : 'Activar producto'}</Button>}
          </div>
        </div>
      }
      headerAside={imageUrl ? (
        <div className="hidden items-center gap-3 rounded-card border border-white/70 bg-white/75 p-1.5 pr-3 shadow-e1 sm:flex">
          <img src={imageUrl} alt="" className="size-14 rounded-field object-cover" />
          <div className="max-w-32"><p className="text-label-xs font-bold uppercase tracking-wide text-ink-muted">Imagen seleccionada</p><p className="truncate text-xs font-bold text-ink">{name}</p></div>
        </div>
      ) : undefined}
    >
      <div className="product-workspace-layout">
        <ProductEditorNavigation current={currentStep} onChange={chooseStep} steps={steps.map(item => {
          const pending = categoryMismatch && item.id !== 'details' || classificationChanged && !['details', 'presentations'].includes(item.id);
          return { ...item, disabled: pending, ...(pending ? { complete: false, status: 'Después de guardar el cambio' } : {}) };
        })} disabled={busy} />
        <div className="min-w-0" ref={preparationRef}>
        {categoryMismatch && categoryProfile && <section aria-label="Tipo distinto de la categoría" className="mb-5 space-y-3 rounded-card border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p>La categoría <strong>{selectedCategory?.name}</strong> utiliza el tipo <strong>{PRODUCT_PROFILES[categoryProfile]}</strong>. Esta ficha conserva el tipo <strong>{PRODUCT_PROFILES[productProfile]}</strong>.</p>
          <p>Corrige esta combinación antes de guardar o activar el producto.</p>
          {canEditProduct && <Button size="sm" variant="outline" disabled={busy} onClick={() => { changeProfile(categoryProfile); chooseStep('details'); }}>Usar opciones de la categoría</Button>}
        </section>}
        {classificationChanged && <section aria-label="Cambio de tipo pendiente" className="mb-5 space-y-3 rounded-card border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-bold">Cambio pendiente: {PRODUCT_PROFILES[profileFor(product)]} → {PRODUCT_PROFILES[productProfile]}</p>
          <p>Los campos ya corresponden a {PRODUCT_PROFILES[productProfile].toLocaleLowerCase('es')}. Revisa todas las presentaciones: la categoría y su contenido se guardarán juntos. Después deberás revisar {preparationMode === 'READY_STOCK' ? 'las conexiones de existencias' : 'las reglas, tiempos y recetas'} antes de publicar.</p>
          {product.status === 'ACTIVE' && <p className="font-semibold">Este producto sigue publicado con su configuración guardada. Retíralo de la venta antes de aplicar el cambio de tipo.</p>}
          <div className="flex flex-wrap gap-2">
            {currentStep !== 'presentations' && <Button size="sm" variant="outline" disabled={busy} onClick={() => chooseStep('presentations')}>Revisar presentaciones</Button>}
            {product.status === 'ACTIVE' && onToggleStatus && <Button size="sm" disabled={busy} isLoading={statusChanging} onClick={() => void onToggleStatus()}>Retirar para cambiar el tipo</Button>}
            {product.status === 'ACTIVE' && !onToggleStatus && <p>Solicita a alguien con permiso de publicación que retire el producto.</p>}
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => { changeProfile(profileFor(product)); setCategoryId(serverCategoryId); }}>Descartar cambio de tipo</Button>
          </div>
        </section>}
        <div hidden={currentStep !== 'details'} className="min-w-0 space-y-5" role="region" aria-label="Datos del producto">
          <p className="rounded-card border border-brand-100 bg-brand-50 p-3 text-sm leading-6 text-brand-900">{prepared ? 'Este producto se vende según las existencias de cada sucursal. Vincula el artículo terminado en el paso Existencias.' : 'Este producto se elabora para cada pedido. Completa sus etapas, tiempos y receta en el paso Preparación.'} <Button size="sm" variant="ghost" onClick={showPreparation}>{prepared ? 'Configurar existencias' : preparationReady ? 'Revisar preparación e insumos' : 'Completar preparación e insumos'}</Button></p>
        {/* --- Datos comerciales (gestor de catalogo) --- */}
        {canEditProduct ? (
          <FormSection
            title="Datos del producto"
            description="Cambia el nombre, la categoría, el texto y la foto de la ficha. Pulsa «Guardar datos» para aplicar este bloque."
            icon={Package}
          >
            <ProductDetailsLayout media={layout => <MediaPicker
              label="Imagen del producto"
              layout={layout}
              value={imageUrl}
              altText={imageAlt}
              category="products"
              imagePurpose={isCakeProduct ? 'cake' : 'product'}
              subjectName={name}
              subjectDescription={description}
              aspect={4 / 3}
              hint={isCakeConfigurator(publicPurchase) && publicPurchase.cakeSaleMode === 'SEMI_CUSTOM' ? 'Se comparte con «Crea tu torta» y su tarjeta del inicio. Formato 4:3, bien iluminada y sin texto.' : 'Formato 4:3, bien iluminada y sin texto.'}
              onChange={(image) => {
                setImageUrl(image.url);
                setImageAlt(image.altText);
              }}
            />}>
              <FormStack className="min-w-0">
                <FormGrid minColumnWidth={180}>
                  <Select label="Tipo de producto" value={productProfile} disabled hint="Se define con la categoría. Para cambiarlo, elige otra categoría.">
                    <SelectOption value={productProfile}>{PRODUCT_PROFILES[productProfile]}</SelectOption>
                  </Select>
                  <Select label="Forma de preparación" value={preparationMode} disabled={product.status === 'ACTIVE' || hasPreparationEditor && preparationState.dirty} hint={hasPreparationEditor && preparationState.dirty ? 'Guarda o descarta los cambios de preparación antes de cambiar este modo.' : undefined} onChange={(event) => setPreparationMode(event.target.value as PreparationMode)}>{Object.entries(PREPARATION_MODES).map(([value, label]) => <SelectOption key={value} value={value}>{label}</SelectOption>)}</Select>
                </FormGrid>
                <FormGrid minColumnWidth={240}>
                  <Input
                    label="Nombre"
                    value={name}
                    error={nameError}
                    hint="Entre 3 y 120 caracteres."
                    onChange={(e) => {
                      setName(e.target.value);
                      setNameError('');
                    }}
                  />

                  <Select
                    id="cat"
                    label="Categoría"
                    value={categoryId ? String(categoryId) : ''}
                    onChange={(event) => changeCategory(Number(event.target.value))}
                    hint="Al elegir una categoría se actualizan el tipo de producto, sus presentaciones y sus campos."
                  >
                    {meta.categories.map((category) => (
                      <SelectOption key={category.id} value={String(category.id)}>
                        {category.name}
                      </SelectOption>
                    ))}
                  </Select>
                </FormGrid>

                <Textarea
                  label="Descripción para el cliente"
                  value={description}
                  onChange={(e) => { setDescription(e.target.value); setDescriptionError(''); }}
                  error={descriptionError}
                  hint="Explica qué incluye y qué recibirá el cliente. Hasta 2000 caracteres."
                  rows={2}
                  maxLength={2000}
                />
                <Select label="Producto relacionado (opcional)" value={linkedProductId ?? ''} hint="Vincula, por ejemplo, la torta entera con su fatia. Cada ficha conserva su modalidad e inventario." onChange={event => setLinkedProductId(event.target.value ? Number(event.target.value) : null)}><SelectOption value="">Sin producto relacionado</SelectOption>{relatedCandidates.map(row => <SelectOption key={row.id} value={row.id}>{row.name}</SelectOption>)}</Select>
                <Switch
                  id={`featured-${product.id}`}
                  checked={isFeatured}
                  onChange={setIsFeatured}
                  label="Destacar en el menú"
                  description="Los productos destacados se ordenan antes en el catálogo web de tortas cuando ya son visibles allí."
                />
              </FormStack>

            </ProductDetailsLayout>
            <p className="pt-3 text-xs leading-5 text-ink-muted">Elegir o subir una imagen la selecciona en este formulario. Para asociarla a la ficha pulsa «Guardar datos»; si sales antes, el producto conserva su foto anterior.</p>

            <div className="pt-5">
              <Button
                size="sm"
                isLoading={savingBlock === 'product'}
                onClick={() => void saveDetails()}
              >
                Guardar datos
              </Button>
            </div>
          </FormSection>
        ) : (
          <FormSection
            title="Ficha del producto"
            description="Solo lectura: el nombre, la categoría y la foto los mantiene el gestor de catálogo."
            icon={Package}
          >
            <div className="grid min-w-0 gap-5 md:grid-cols-[minmax(0,1fr)_240px]">
              <Facts
                items={[
                  { label: 'Categoría', value: product.category?.name ?? 'Sin categoría' },
                  { label: 'Estado', value: PRODUCT_STATUS_LABEL[product.status] },
                  { label: 'Destacado', value: product.isFeatured ? 'Sí' : 'No' },
                  {
                    label: 'Tipo',
                    value: isCakeConfigurator(publicPurchase) ? 'Configurador de tortas' : product.type === 'CUSTOMIZABLE' ? 'Producto con opciones del cliente' : 'Sin personalización',
                  },
                  { label: 'Ficha en cat?logo web', value: product.status === 'ACTIVE' && (!isCakeProduct || cakeProfile?.isActive) ? <Link className="font-bold text-brand-700 underline" to={publicProductPath}>Ver ficha p?blica ?</Link> : `A?n no disponible ? ${publicProductPath}` },
                  {
                    label: 'Descripción',
                    value: product.description || 'Sin descripción',
                    wide: true,
                  },
                ]}
              />

              <figure className="m-0 overflow-hidden rounded-card border border-line bg-surface-muted">
                {product.imageUrl ? (
                  <img
                    src={product.imageUrl}
                    alt={product.name}
                    loading="lazy"
                    className="aspect-4/3 w-full object-cover"
                  />
                ) : (
                  <div className="flex aspect-4/3 flex-col items-center justify-center gap-1.5 text-xs font-semibold text-ink-muted">
                    <ImageOff className="size-7 text-brand-300" />
                    Sin imagen
                  </div>
                )}
              </figure>
            </div>
          </FormSection>
        )}

        {/* --- Precios (solo gestor de catalogo). --- */}
        </div>
        <div hidden={currentStep !== 'presentations'} className="min-w-0 space-y-5" role="region" aria-label="Presentaciones del producto">
        {canEditProduct ? (
          <FormSection
            title="Opciones de venta y precios"
            description="Indica qué recibirá el cliente y cuánto pagará. Cada tamaño, caja o producto individual puede tener su propio precio."
            icon={Wallet}
          >
            <div className="grid min-w-0 gap-4">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-ink">Lo que vendes</h4>
                  <p className="mt-0.5 text-xs text-ink-muted">Estos nombres y precios aparecerán en la tienda.</p>
                </div>
                <Badge variant="neutral">{variants.length} {variants.length === 1 ? 'opción' : 'opciones'}</Badge>
              </div>
              {variants.map((variant) => {
                const price = Number(variant.basePrice);
                const servings = variant.servingSize === null || variant.servingSize === undefined ? null : Number(variant.servingSize);
                const content = isCakeProduct || isGroupedSaleFormat(variant.saleFormat) ? servings : (servings ?? 1);
                const servingsValid = Number.isFinite(content) && Number(content) > 0 && Number(content) <= 100000;
                const isValid = variant.name.trim().length >= 2 && variant.name.trim().length <= 80 && servingsValid && Number.isFinite(price) && price > 0 && !presentationError(productProfile, variant.presentationJson, variant.saleFormat);
                const original = product.variants.find((row) => row.id === variant.id);
                const hasChanges = Boolean(original && (variant.name !== original.name || price !== Number(original.basePrice) || variant.servingSize !== original.servingSize || variant.servingUnit !== original.servingUnit || variant.saleFormat !== original.saleFormat || JSON.stringify(variant.presentationJson) !== JSON.stringify(original.presentationJson)));
                return (
                  <article
                    key={variant.id}
                    className="rounded-card border border-line bg-white p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
                      <div>
                        <h5 className="text-sm font-bold text-ink">{variant.name || 'Opción sin nombre'}</h5>
                        <p className="break-all text-xs text-ink-muted">{variant.isDefault ? 'Opción principal' : 'Opción adicional'} · SKU {variant.sku}</p>
                      </div>
                      <Badge variant={variant.isActive ? 'brand' : 'neutral'}>{variant.isActive ? 'Activa' : 'Inactiva'}</Badge>
                    </div>

                    <div className="mt-4">
                      <ProductSaleFields
                        family={family}
                        productProfile={productProfile}
                        value={{ name: variant.name, price: variant.basePrice, quantity: isCakeProduct || isGroupedSaleFormat(variant.saleFormat) ? variant.servingSize ?? '' : variant.servingSize ?? 1, unit: variant.servingUnit ?? 'unidades', saleFormat: variant.saleFormat, presentationJson: variant.presentationJson }}
                        errors={{
                          name: variant.name.trim().length < 2 || variant.name.trim().length > 80 ? 'Usa entre 2 y 80 caracteres.' : undefined,
                          price: price > 0 && Number.isFinite(price) ? undefined : 'Ingresa un precio mayor que cero.',
                          quantity: !servingsValid ? 'Ingresa una cantidad mayor que cero.' : undefined,
                        }}
                        onChange={(patch) => patchVariant(variant.id, {
                          ...(patch.name !== undefined ? { name: patch.name } : {}),
                          ...(patch.price !== undefined ? { basePrice: Number(patch.price) } : {}),
                          ...(patch.quantity !== undefined ? { servingSize: patch.quantity === '' ? null : Number(patch.quantity) } : {}),
                          ...(patch.unit !== undefined ? { servingUnit: patch.unit } : {}),
                          ...(patch.saleFormat ? { saleFormat: patch.saleFormat } : {}),
                          ...(patch.presentationJson !== undefined ? { presentationJson: patch.presentationJson } : {}),
                        })}
                      />
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                      <p className={cn('text-xs', hasChanges ? 'font-semibold text-accent-700' : 'text-ink-muted')}>
                        {hasChanges ? 'Cambios pendientes en esta presentación.' : 'Presentación guardada.'}
                      </p>
                      {hasChanges && !classificationChanged && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={!isValid || savingBlock !== null || inventory?.busy}
                          isLoading={savingBlock === `variant-${variant.id}`}
                          onClick={() => void saveVariant(variant, price)}
                        >
                          Guardar cambios
                        </Button>
                      )}
                    </div>

                    <div className="mt-4 overflow-hidden rounded-field">
                      <Switch
                        id={`variant-active-${variant.id}`}
                        checked={variant.isActive}
                        disabled={classificationChanged || savingBlock !== null || inventory?.busy}
                        label="Ofrecer esta presentación"
                        description={variant.isActive ? 'Se puede elegir en pedidos nuevos cuando el producto esté activo y disponible en la cocina.' : 'No se puede elegir en pedidos nuevos. Actívala cuando esté lista.'}
                        onChange={(next) => void toggleVariant(variant, next)}
                      />
                    </div>
                  </article>
                );
              })}

              <details data-new-presentation className="rounded-card border border-brand-200 bg-brand-50/45 p-4">
                <summary className="cursor-pointer text-sm font-bold text-ink">Agregar otra opción de venta</summary>
                <div className="mt-3 flex items-start gap-2">
                  <span className="grid size-8 shrink-0 place-items-center rounded-field bg-white text-brand-700"><Plus className="size-4" /></span>
                  <div>
                    <p className="mt-0.5 text-xs leading-5 text-ink-muted">Por ejemplo, otro tamaño de torta o una caja con más unidades, con su propio precio.</p>
                  </div>
                </div>
                <div className="mt-4 grid min-w-0 gap-4">
                  <ProductSaleFields
                    family={family}
                    productProfile={productProfile}
                    value={{ name: newVariant.name, price: newVariant.basePrice, quantity: newVariant.servingSize, unit: newVariant.servingUnit, saleFormat: newVariant.saleFormat, presentationJson: newVariant.presentationJson }}
                    errors={{
                      name: newVariantAttempted && (newVariant.name.trim().length < 2 || newVariant.name.trim().length > 80) ? 'Usa entre 2 y 80 caracteres.' : undefined,
                      price: newVariantAttempted && (!newVariant.basePrice.trim() || !Number.isFinite(Number(newVariant.basePrice)) || Number(newVariant.basePrice) <= 0) ? 'Ingresa un precio mayor que cero.' : undefined,
                      quantity: newVariantAttempted && (!newVariant.servingSize.trim() || !Number.isFinite(Number(newVariant.servingSize)) || Number(newVariant.servingSize) <= 0 || Number(newVariant.servingSize) > 100000) ? 'Ingresa una cantidad mayor que cero.' : undefined,
                    }}
                    onChange={(patch) => setNewVariant((current) => ({
                      ...current,
                      ...(patch.name !== undefined ? { name: patch.name } : {}),
                      ...(patch.price !== undefined ? { basePrice: String(patch.price) } : {}),
                      ...(patch.quantity !== undefined ? { servingSize: String(patch.quantity) } : {}),
                      ...(patch.unit !== undefined ? { servingUnit: patch.unit } : {}),
                      ...(patch.saleFormat ? { saleFormat: patch.saleFormat } : {}),
                      ...(patch.presentationJson !== undefined ? { presentationJson: patch.presentationJson } : {}),
                    }))}
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    className="justify-self-start"
                    leftIcon={<Plus className="size-4" />}
                    disabled={savingBlock !== null}
                    isLoading={savingBlock === 'new-variant'}
                    onClick={() => void addVariant()}
                  >
                    Agregar opción de venta
                  </Button>
                </div>
                {isCakeProduct && <p className="mt-3 text-xs leading-5 text-ink-muted">Después de agregarla, configura su receta e insumos antes de ofrecerla.</p>}
              </details>
            </div>
          </FormSection>
        ) : (
          <FormSection
            title="Opciones de venta y precios"
            description="Solo lectura: el precio de venta lo fija el gestor de catálogo."
            icon={Wallet}
          >
            {product.variants.length === 0 ? (
              <p className="text-sm text-ink-muted">
                Este producto todavía no tiene ninguna presentación, así que no se puede vender.
              </p>
            ) : (
              <ul className="grid gap-2">
                {product.variants.map((variant) => (
                  <li
                    key={variant.id}
                    className="min-w-0 rounded-card border border-line px-3.5 py-2.5"
                  >
                    <span className="min-w-0 truncate text-sm font-semibold text-ink">
                      {variant.name}
                      {isCakeProduct && variant.servingSize && <span className="ml-2 text-xs font-normal text-ink-muted">· {variant.servingSize} {variant.servingUnit ?? 'porciones'}</span>}
                      {!variant.isActive && (
                        <Badge variant="neutral" className="ml-2">
                          Inactiva
                        </Badge>
                      )}
                    </span>
                    <span className="shrink-0 text-sm font-bold text-brand-700">
                      {formatCurrency(variant.basePrice)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </FormSection>
        )}

        {isCakeProduct && product.preparationMode === 'MADE_TO_ORDER' && cakeProfile?.saleMode !== 'ADVANCED' && customRule && <FormSection title="Tamaños y porciones" description="Define rangos como 8-14 y 15-26. El diametro es un dato unico de la torta y se configura en la presentacion." icon={Wallet}>
          <label className="mb-4 flex items-center gap-2 text-sm font-semibold text-ink"><input type="checkbox" checked={sizeGuidesEnabled} onChange={event => setCustomRule(rule => {
            if (!rule) return rule;
            const sizeGuides = event.target.checked ? editableSizeGuides : [];
            const largestGuide = sizeGuides.find((guide) => guide.variantId === largestCakeVariant?.id);
            return { ...rule, sizeGuides, ...(event.target.checked && rule.enabled && largestGuide ? { minServings: largestGuide.maxServings + 1, maxServings: Math.max(rule.maxServings, largestGuide.maxServings + 1) } : {}) };
          })} disabled={!canEditProduct || busy} />Mostrar diámetros y rangos de porciones (opcional)</label>
          {sizeGuidesEnabled && <div className="grid gap-3">
            {editableSizeGuides.map((guide) => {
              const variant = activeCakeVariants.find((row) => row.id === guide.variantId)!;
              return <div key={guide.variantId} className="grid gap-3 rounded-card border border-line bg-surface-muted p-4 sm:grid-cols-[minmax(0,1fr)_130px_150px_150px] sm:items-center">
                <div className="min-w-0"><p className="text-sm font-semibold text-ink">{variant.name}</p><p className="mt-1 text-xs text-ink-muted">Rinde de {guide.minServings || '—'} a {guide.maxServings} porciones · referencia de receta: {variant.servingSize}</p></div>
                <Input label="Diámetro (cm, opcional)" type="number" min="8" max="80" step="0.5" value={guide.diameterCm ?? ''} onChange={(event) => editSizeGuide(guide.variantId, { diameterCm: event.target.value ? Number(event.target.value) : null })} disabled={!canEditProduct} />
                <Input label="Desde (porciones)" type="number" min="1" max="500" step="1" value={guide.minServings || ''} onChange={(event) => editSizeGuide(guide.variantId, { minServings: Number(event.target.value) })} disabled={!canEditProduct} />
                <Input label="Hasta (porciones)" type="number" min="1" max="500" step="1" value={guide.maxServings || ''} onChange={(event) => editSizeGuide(guide.variantId, { maxServings: Number(event.target.value) })} disabled={!canEditProduct} />
              </div>;
            })}
          </div>}
          <p className="mt-3 text-xs leading-5 text-ink-muted">El rango visible es independiente de la porción de referencia usada por la receta y el precio. Evita rangos superpuestos.</p>
          {!sizeGuidesValid && <p role="alert" className="mt-3 rounded-card border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">Revisa que cada mínimo no supere su máximo, que los rangos crezcan con el tamaño anterior y que las porciones personalizadas comiencen después del rango mayor.</p>}
          <div className="mt-5 border-t border-line pt-4"><h4 className="text-sm font-semibold text-ink">Cuarta tarjeta: Personalizado</h4><p className="mt-1 text-xs leading-5 text-ink-muted">Por defecto abre el formulario a medida para esta torta: porciones, ocasión, sabor, relleno, diseño y fecha. Revisas la solicitud antes de enviar el precio.</p></div>
          <label className="my-4 flex items-start gap-2 text-sm font-semibold text-ink"><input className="mt-1" type="checkbox" checked={!customRule.enabled && customRule.quoteEnabled !== false} onChange={event => setCustomRule(rule => rule && ({ ...rule, enabled: false, quoteEnabled: event.target.checked }))} disabled={!canEditProduct || busy} />Ofrecer Personalizado por cotización</label>
          <label className="my-4 flex items-center gap-2 text-sm font-semibold text-ink"><input type="checkbox" checked={customRule.enabled} onChange={(event) => setCustomRule((rule) => rule && ({ ...rule, enabled: event.target.checked, quoteEnabled: false }))} disabled={!canEditProduct || busy || !largestCakeVariant} />Ofrecer porciones personalizadas con precio automático</label>
          {customRule.enabled && <div className="grid gap-3 sm:grid-cols-2">
            <Select label="Presentación base para calcular extras" value={String(customRule.baseVariantId ?? '')} onChange={(event) => setCustomRule((rule) => { if (!rule) return rule; const variant = variants.find((row) => row.id === Number(event.target.value)); const guide = editableSizeGuides.find((row) => row.variantId === Number(event.target.value)); const minServings = Math.max(rule.minServings, (guide?.maxServings ?? Number(variant?.servingSize ?? 0)) + 1); return { ...rule, baseVariantId: Number(event.target.value), minServings, maxServings: Math.max(rule.maxServings, minServings) }; })} disabled={!canEditProduct}>
              {activeCakeVariants.map((variant) => <SelectOption key={variant.id} value={String(variant.id)}>{variant.name} · {variant.servingSize} porciones</SelectOption>)}
            </Select>
            <Input label="Precio por cada porción adicional (S/)" type="number" min="0.01" step="0.01" value={customRule.pricePerExtraServing} onChange={(event) => setCustomRule((rule) => rule && ({ ...rule, pricePerExtraServing: Number(event.target.value) }))} disabled={!canEditProduct} />
            <Input label="Desde (porciones)" type="number" min="2" max="500" value={customRule.minServings} onChange={(event) => setCustomRule((rule) => rule && ({ ...rule, minServings: Number(event.target.value) }))} disabled={!canEditProduct} />
            <Input label="Hasta (porciones)" hint="Las porciones personalizadas empiezan después del rango estándar más grande." type="number" min="2" max="500" value={customRule.maxServings} onChange={(event) => setCustomRule((rule) => rule && ({ ...rule, maxServings: Number(event.target.value) }))} disabled={!canEditProduct} />
          </div>}
          {customRule.enabled && <p className="mt-2 text-xs text-ink-muted">Precio base + porciones adicionales × tarifa. La tarjeta «Personalizable» aparece junto a los tamaños guardados cuando habilitas esta opción y existe la receta base.</p>}
          {canEditProduct && <Button className="mt-4" disabled={!customRule.baseVariantId || !sizeGuidesValid || savingBlock === 'custom-servings'} isLoading={savingBlock === 'custom-servings'} onClick={() => void saveSizes()}>Guardar tamaños y porciones</Button>}
          <div className="mt-5 flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between"><p className="text-sm text-ink-muted">Los rellenos y adicionales se configuran por presentación en Opciones del cliente.</p><Button variant="outline" onClick={() => chooseStep('options')}>Configurar rellenos y adicionales</Button></div>
        </FormSection>}

        </div>
        <div hidden={currentStep !== 'preparation'} className="min-w-0 space-y-5" role="region" aria-label={prepared ? 'Existencias del producto' : 'Preparación del producto'}>
        {prepared && <FormSection title="Existencias y descuento por venta" description="Vincula cada presentación con un producto terminado. Crear la ficha no genera existencias; registra la cantidad física real o una producción." icon={Store}>
          <ReadyStockInventoryScope />
          <div className="mt-4 grid gap-4">{variants.map(variant => {
            const original = product.variants.find(row => row.id === variant.id) ?? variant;
            const changed = JSON.stringify(variant) !== JSON.stringify(original);
            return <article key={variant.id} className="min-w-0 rounded-card border border-line bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-base font-bold">{variant.name}</h4><span className="text-sm font-semibold">{formatCurrency(Number(variant.basePrice))}</span></div>
              {!variant.isActive && <p className="mt-1 text-sm text-ink-muted">Presentación inactiva.</p>}
              {changed && <Button size="sm" variant="outline" className="mt-2" onClick={() => chooseStep('presentations')}>Guardar primero la presentación</Button>}
              <ReadyStockVariantConnection product={product} variant={variant} savedVariant={original} presentationDirty={changed || savingBlock !== null} />
            </article>;
          })}</div>
        </FormSection>}
        {hasPreparationEditor && <div className="min-w-0 scroll-mt-4">
          <ProductPreparation saveRef={preparationSave} product={product} disabled={savingBlock !== null || statusChanging || deleteChanging || archiveChanging || preparationMode !== product.preparationMode} onSaved={onSaved} onStateChange={setPreparationState} />
        </div>}
        {product.cakeProfile && product.preparationMode !== 'READY_STOCK' && !canEditPreparation && <FormSection title="Preparación e insumos" description="Reglas, tiempos y receta por presentación." icon={Package}>
          <p className="text-sm text-ink-muted">Anticipación actual: {product.cakeProfile.minLeadHours} horas. Para editar las reglas de preparación y los insumos necesitas el permiso de configuración de productos.</p>
        </FormSection>}
        {isCakeProduct && !cakeProfile && canConfigureCake && <FormSection title="Completar preparación" description="Este producto antiguo todavía necesita un perfil de producción." icon={Package}><Button component={Link} variant="outline" disabled={isDirty || busy} to={`${ROUTES.adminCakes}?producto=${product.id}&seccion=overview&accion=completar`}>Completar perfil y receta</Button></FormSection>}
        </div>
        <div hidden={currentStep !== 'options'} className="min-w-0 space-y-5" role="region" aria-label="Opciones del cliente">
        {canEditPreparation && <ProductOptionsEditor active={currentStep === 'options'} saveRef={optionsSave} product={product} disabled={savingBlock !== null || statusChanging || deleteChanging || archiveChanging || preparationMode !== product.preparationMode} onSaved={onSaved} onStateChange={setOptionsState} />}
        {!canEditPreparation && <p className="rounded-card border border-line bg-white p-4 text-sm">Las opciones las administra el responsable de configuración de productos.</p>}

        </div>
        <div hidden={currentStep !== 'review'} className="min-w-0 space-y-5" role="region" aria-label="Revisión y publicación">
          <FormSection title="Revisa el producto antes de publicarlo" description="Configuración y existencias tienen estados independientes. Una ficha completa puede estar agotada." icon={ClipboardCheck}>
            <div className="grid gap-3 sm:grid-cols-2">
              {steps.filter(item => item.id !== 'review').map(item => <button key={item.id} type="button" onClick={() => chooseStep(item.id)} className="flex min-w-0 items-start gap-3 rounded-card border border-line p-4 text-left hover:bg-surface-muted">
                <CheckCircle2 className={cn('mt-0.5 size-5 shrink-0', item.complete && !item.dirty ? 'text-brand-700' : 'text-amber-700')} />
                <span><strong className="block text-sm">{item.label}</strong><span className="mt-1 block text-sm text-ink-muted">{item.dirty ? 'Guarda los cambios pendientes' : item.busy ? 'Comprobando…' : item.complete ? 'Configuración guardada' : 'Falta completar este paso'}</span></span>
              </button>)}
            </div>
            {prepared && inventory?.data && <div className="mt-4 grid gap-2">{product.variants.filter(row => row.isActive).map(variant => {
              const connection = inventory.data!.connections.find(row => row.variantId === variant.id);
              const preview = connection?.recipe ? stockConnectionPreview(connection.recipe, inventory.data!.inventoryItems, Number(variant.basePrice), inventory.data!.commissionRate) : null;
              const configured = connection?.assortment?.ready ?? Boolean(connection?.recipe?.isActive && preview?.valid);
              return <p key={variant.id} className="rounded-field bg-surface-muted p-3 text-sm"><strong>{variant.name}</strong> · {configured ? 'Conexión configurada' : 'Conexión pendiente'} · {connection?.assortment ? connection.assortment.available ? 'Piezas disponibles' : 'Sin piezas suficientes en esta sucursal' : preview?.available ? preview.available + ' presentaciones disponibles' : 'Agotado en esta sucursal'}</p>;
            })}</div>}
            {isDirty && <p role="status" className="mt-4 text-sm font-semibold text-amber-900">{unsavedMessage} Guarda o descarta esos cambios antes de activar el producto.</p>}
            {!isDirty && !preparationReady && <p role="status" className="mt-4 text-sm text-amber-900">Completa {prepared ? 'las conexiones de inventario de cada presentación activa' : 'las reglas, tiempos y recetas'} para activar el producto.</p>}
          </FormSection>
          {availabilityBlock}
          {(onDeleteDraft || onArchive) && <details className="rounded-card border border-line bg-white p-4"><summary className="cursor-pointer text-sm font-bold">Administrar producto</summary><div className="mt-3 flex flex-wrap gap-2">
            {onDeleteDraft && product.status === 'DRAFT' && <Button size="sm" variant="danger" disabled={isDirty || busy} isLoading={deleteChanging} leftIcon={<Trash2 className="size-4" />} onClick={() => void onDeleteDraft()}>Eliminar borrador</Button>}
            {onArchive && product.status === 'INACTIVE' && <Button size="sm" variant="outline" disabled={isDirty || busy} isLoading={archiveChanging} leftIcon={<Archive className="size-4" />} onClick={() => void onArchive()}>Archivar producto</Button>}
          </div></details>}
        </div>



        </div>
      </div>
    </ProductWorkspace>
  );
};

/**
 * DISPONIBILIDAD POR SUCURSAL (RN-005)
 * ---------------------------------------------------------------------------
 * `catalog.availability.write` existia en el backend con endpoint, notificacion
 * de reposicion y todo, y era el UNICO permiso de escritura de catalogo del
 * administrador de sucursal... sin una sola pantalla desde donde ejercerlo.
 *
 * Vive en su propio componente para que `useActiveBranch` (que pide las cocinas
 * al servidor) no se monte para quien no tiene el permiso.
 */
const BranchAvailabilitySection = ({ product }: { product: AdminProduct }) => {
  const confirm = useConfirm();
  const inventory = useReadyStockInventory();
  const fallbackBranch = useActiveBranch();
  const { branchId, branches, setBranchId, isLoadingBranches, branchesError, reloadBranches } =
    inventory ?? fallbackBranch;

  const [rows, setRows] = useState<BranchAvailabilityRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows(await availabilityApi.list(product.id));
      setLoadError(null);
    } catch (error) {
      setRows(null);
      setLoadError(getApiErrorMessage(error));
    }
  }, [product.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const branchName = branches.find((branch) => branch.id === branchId)?.name ?? 'esta cocina';
  const current = rows?.find((row) => row.branchId === branchId);
  // Sin fila, disponible: el estado por defecto es que el plato SI se vende.
  const isAvailable = current ? current.isAvailable : true;

  const toggle = async (next: boolean) => {
    if (!branchId) return;

    let reason = '';
    if (!next) {
      const result = await confirm({
        title: `Agotar ${product.name} en ${branchName}`,
        message:
          'En el menú de esa cocina seguirá visible como «Temporalmente no disponible» y no se podrá comprar hasta que lo repongas. El resto de locales no cambia.',
        confirmLabel: 'Marcar como agotado',
        tone: 'danger',
        reasonLabel: 'Motivo (queda en la bitácora)',
        reasonRequired: true,
        reasonMinLength: 3,
        reasonMaxLength: 255,
        reasonHint: 'Explica por qué esta cocina no puede ofrecerlo; será visible para el siguiente turno.',
      });
      if (!result.confirmed) return;
      reason = result.reason;
    }

    setIsSaving(true);
    try {
      await catalogAdminApi.setAvailability(product.id, branchId, next, reason || undefined);
      toast.success(
        next
          ? `Disponible otra vez en ${branchName}. Avisamos a quien pidió alerta de reposición.`
          : `Marcado como agotado en ${branchName}`,
      );
      await load();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <FormSection
      title="Disponibilidad por cocina"
      description="Usa este control cuando una cocina no puede vender el producto. El cambio se guarda en cuanto lo confirmas y solo afecta a esa cocina."
      icon={Store}
    >
      <p className="mb-3 text-xs leading-5 text-ink-muted">Marca «agotado» para bloquear pedidos nuevos allí; el cliente lo seguirá viendo como no disponible. Vuelve a activar el interruptor cuando puedas venderlo. Esto no modifica las cantidades de insumos en Inventario.</p>
      {branchesError ? (
        <LoadError
          title="No pudimos cargar las cocinas"
          message={branchesError}
          onRetry={() => void reloadBranches()}
        />
      ) : loadError ? (
        <LoadError
          title="No pudimos consultar la disponibilidad"
          message={loadError}
          onRetry={() => void load()}
        />
      ) : isLoadingBranches || rows === null ? (
        <p className="py-4 text-center text-sm text-ink-muted">Consultando cocinas…</p>
      ) : branches.length === 0 ? (
        <p className="py-4 text-center text-sm text-ink-muted">
          No tienes ninguna cocina asignada, así que no hay disponibilidad que ajustar.
        </p>
      ) : (
        <div className="grid min-w-0 gap-3">
          {/* Con una sola cocina asignada el desplegable sobra: ya se nombra en el
              interruptor. Con varias, es la unica forma de saber sobre cual se opera. */}
          {branches.length > 1 && (
            <Select
              id="availability-branch"
              label="Cocina"
              value={branchId ? String(branchId) : ''}
              onChange={(event) => setBranchId(Number(event.target.value))}
            >
              {branches.map((branch) => (
                <SelectOption key={branch.id} value={String(branch.id)}>
                  {branch.name}
                </SelectOption>
              ))}
            </Select>
          )}

          <Switch
            id="availability-switch"
            checked={isAvailable}
            disabled={isSaving || !branchId}
            label={`Disponible en ${branchName}`}
            description={
              isAvailable
                ? 'Podrá comprarse aquí cuando el producto esté publicado.'
                : `No se puede comprar en esta cocina${current?.unavailableReason ? `: ${current.unavailableReason}` : ''}`
            }
            onChange={(next) => void toggle(next)}
          />
        </div>
      )}
    </FormSection>
  );
};

/** Pares etiqueta/valor de la ficha de solo lectura. */
const Facts = ({
  items,
  columns = 2,
}: {
  items: Array<{ label: string; value: ReactNode; wide?: boolean }>;
  columns?: 2 | 3;
}) => (
  <dl className={cn('grid min-w-0 gap-2.5', columns === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
    {items.map((item) => (
      <div
        key={item.label}
        className={cn(
          'rounded-card border border-line bg-surface-muted/40 px-3.5 py-2.5',
          item.wide && (columns === 3 ? 'sm:col-span-3' : 'sm:col-span-2'),
        )}
      >
        <dt className="text-label font-semibold uppercase tracking-wide text-ink-muted">
          {item.label}
        </dt>
        <dd className="mt-0.5 text-sm font-semibold text-ink">{item.value}</dd>
      </div>
    ))}
  </dl>
);
