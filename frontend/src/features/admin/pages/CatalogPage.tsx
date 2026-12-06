import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useBlocker, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Archive,
  ChartNoAxesColumn,
  ChevronDown,
  Download,
  RotateCcw,
  Eye,
  EyeOff,
  ImageOff,
  Package,
  Pencil,
  Palette,
  Plus,
  SlidersHorizontal,
  Tags,
  Trash2,
} from 'lucide-react';
import toast from '@components/mui/MuiToast';
import { Badge } from '@components/ui/Badge';
import { Card } from '@components/ui/Card';
import { ProductMedia } from '@components/ui/ProductMedia';
import { Button } from '@components/ui/Button';
import { Input } from '@components/ui/Input';
import { ListToolbar, ListToolbarSelect } from '@components/ui/ListToolbar';
import { ResponsiveSectionNav } from '@components/ui/ResponsiveSectionNav';
import { Textarea } from '@components/ui/Textarea';
import { Select, SelectOption } from '@components/ui/Select';
import { Modal } from '@components/ui/Modal';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { FormGrid, FormSection, FormStack } from '@components/ui/FormSection';
import { Tooltip } from '@components/ui/Tooltip';
import { TableLoader } from '@components/common/PageLoader';
import { AdminPageHeader } from '@features/admin/components/AdminPageHeader';
import { LoadError } from '@components/common/LoadError';
import { EmptyState } from '@components/common/EmptyState';
import { getApiErrorMessage } from '@services/api/client';
import { usePermissions } from '@hooks/usePermissions';
import { PERM } from '@constants/permissions';
import { ROUTES } from '@constants/routes';
import { formatCurrency } from '@lib/format';
import { cn } from '@lib/cn';
import {
  catalogAdminApi,
  type AdminProduct,
  type CatalogMeta,
} from '../services/catalogAdmin.service';
import {
  ProductEditor,
  PRODUCT_EDITOR_WRITE_PERMISSIONS,
  PRODUCT_STATUS_LABEL,
} from '../components/ProductEditor';
import { ProductEditorNavigation, productEditorStep, type ProductEditorStep } from '../components/ProductEditorNavigation';
import { ProductWorkspace } from '../components/ProductWorkspace';
import { ProductDetailsLayout } from '../components/ProductDetailsLayout';
import { MediaPicker } from '../components/MediaPicker';
import type { SaleFormat } from '@features/catalog/salePresentation';
import { ProductSaleFields } from '../components/ProductSaleFields';
import { CakeInitialPresentations, initialCakeSizes, cakeSizeError } from '../components/CakeInitialPresentations';
import { CustomerDetailsFields } from '../components/CustomerDetailsFields';
import type { CustomerDetails } from '@features/catalog/customerDetails';
import { StatusBadge, type StatusMap } from '@components/ui/StatusBadge';
import { PREPARATION_MODES, productHref, type ProductFamily, type PreparationMode } from '@features/catalog/pastry';
import { PRODUCT_PROFILES, PROFILE_FAMILIES, initialPresentation, presentationForProfileChange, presentationContent, presentationError, profileFor, type ProductProfile, type Presentation } from '@features/catalog/productProfiles';

const PRODUCT_STATUS: StatusMap = {
  DRAFT: { label: PRODUCT_STATUS_LABEL.DRAFT, variant: 'neutral' },
  ACTIVE: { label: PRODUCT_STATUS_LABEL.ACTIVE, variant: 'brand' },
  INACTIVE: { label: PRODUCT_STATUS_LABEL.INACTIVE, variant: 'danger' },
  ARCHIVED: { label: 'Archivado', variant: 'neutral' },
};

const EMPTY_NEW = {
  name: '',
  categoryId: 0,
  description: '',
  imageUrl: '',
  imageAlt: '',
  variantName: '',
  basePrice: '',
  family: 'CAKE' as ProductFamily,
  preparationMode: 'MADE_TO_ORDER' as PreparationMode,
  minLeadHours: '24',
  servingSize: '8',
  servingUnit: 'porciones',
  saleFormat: 'UNIT' as SaleFormat,
  productProfile: 'CAKE' as ProductProfile,
  presentationJson: initialPresentation('CAKE') as Presentation | null,
  customerDetailsJson: null as CustomerDetails | null,
  cakeSizesEnabled: true,
  cakeSizes: initialCakeSizes(),
  cakeQuoteEnabled: true,
};

type NewProductForm = typeof EMPTY_NEW;
type NewProductErrors = Partial<Record<keyof NewProductForm, string>>;
const NEW_DETAILS_FIELDS: Array<keyof NewProductForm> = ['name', 'categoryId', 'minLeadHours', 'description'];
const usesCakeSizes = (form: NewProductForm) => form.productProfile === 'CAKE' && form.cakeSizesEnabled;

/**
 * Valida el alta ANTES de llamar al API.
 *
 * El backend tambien valida —es quien manda—, pero un 422 solo dice "revisa los
 * datos": aqui se señala el campo concreto y el motivo, sin perder lo escrito.
 */
const validateNewProduct = (form: NewProductForm, categories: CatalogMeta['categories']): NewProductErrors => {
  const price = Number(form.basePrice);
  const category = categories.find(row => row.id === form.categoryId);
  return {
    ...(form.name.trim().length < 3 || form.name.trim().length > 120 ? { name: 'Usa entre 3 y 120 caracteres.' } : {}),
    ...(!form.categoryId ? { categoryId: 'Elige la categoría del producto.' } : {}),
    ...(form.categoryId && (!category || category.isActive === false || profileFor(category) !== form.productProfile) ? { categoryId: 'El tipo debe corresponder a la categoría. Vuelve a elegir una categoría válida.' } : {}),
    ...(form.preparationMode === 'MADE_TO_ORDER' && (!Number.isInteger(Number(form.minLeadHours)) || Number(form.minLeadHours) < 0 || Number(form.minLeadHours) > 720) ? { minLeadHours: 'Usa entre 0 y 720 horas.' } : {}),
    ...(!usesCakeSizes(form) && (!form.servingSize.trim() || !Number.isFinite(Number(form.servingSize)) || Number(form.servingSize) <= 0 || Number(form.servingSize) > 100000) ? { servingSize: 'Ingresa una cantidad mayor que cero.' } : {}),
    ...(!usesCakeSizes(form) && presentationError(form.productProfile, form.presentationJson, form.saleFormat) ? { servingSize: presentationError(form.productProfile, form.presentationJson, form.saleFormat) } : {}),
    ...(usesCakeSizes(form) && cakeSizeError(form.cakeSizes) ? { cakeSizes: cakeSizeError(form.cakeSizes) } : {}),
    ...(form.description.trim().length > 2000 ? { description: 'La descripción admite hasta 2000 caracteres.' } : {}),
    ...(!usesCakeSizes(form) && (form.variantName.trim().length < 2 || form.variantName.trim().length > 80)
      ? { variantName: 'Describe lo que vas a vender usando entre 2 y 80 caracteres.' }
      : {}),
    ...(!usesCakeSizes(form) && (!form.basePrice.trim() || !Number.isFinite(price) || price <= 0)
      ? { basePrice: 'Ingresa un precio mayor que cero.' }
      : {}),
  };
};

type StatusFilter = 'ALL' | 'ACTIVE' | 'DRAFT' | 'INACTIVE' | 'ARCHIVED';
type CatalogSection = 'products' | 'categories' | 'summary';

/** ABM de catalogo para productos, presentaciones, precios y disponibilidad. */
const CatalogPage = () => {
  const { can, canAny, isSuperAdmin } = usePermissions();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedProductId = Number(searchParams.get('producto'));
  const isCreating = searchParams.get('nuevo') === '1' && !linkedProductId;
  const editorStep = productEditorStep(searchParams.get('paso'));
  const creationStep = editorStep === 'presentations' ? 'presentations' : 'details';
  const allowNavigation = useRef(false);
  const navigationPrompt = useRef(false);
  const workspaceKey = isCreating ? 'new' : linkedProductId > 0 ? String(linkedProductId) : '';
  useEffect(() => { allowNavigation.current = false; }, [workspaceKey]);
  const openEditor = (product: AdminProduct, step: ProductEditorStep = 'details') => {
    setEditorDraftState({ dirty: false, busy: false });
    setEditing(product);
    setSearchParams(current => { const next = new URLSearchParams(current); next.set('producto', String(product.id)); next.set('paso', step); return next; });
  };
  const changeEditorStep = (step: ProductEditorStep) => setSearchParams(current => {
    const next = new URLSearchParams(current); next.set('paso', step); return next;
  }, { replace: true });
  const confirm = useConfirm();
  const canWrite = can(PERM.CATALOG_PRODUCT_WRITE);
  const canPublish = can(PERM.CATALOG_PRODUCT_PUBLISH);
  const canCreateCategory = can(PERM.CATALOG_CATEGORY_WRITE);
  /** Decide si la ficha del producto trae algo editable o es una consulta. */
  const canEditSomething = canAny(...PRODUCT_EDITOR_WRITE_PERMISSIONS);

  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [archivedProducts, setArchivedProducts] = useState<AdminProduct[]>([]);
  const [meta, setMeta] = useState<CatalogMeta | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<AdminProduct | null>(null);

  const [query, setQuery] = useState('');
  const [section, setSection] = useState<CatalogSection>('products');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<number | ''>('');
  const [attentionFilter, setAttentionFilter] = useState<'ALL' | 'NO_IMAGE'>('ALL');

  const [editorDraftState, setEditorDraftState] = useState({ dirty: false, busy: false });
  const [form, setForm] = useState<NewProductForm>(EMPTY_NEW);
  const [formBaseline, setFormBaseline] = useState<NewProductForm>(EMPTY_NEW);
  const [formErrors, setFormErrors] = useState<NewProductErrors>({});
  const [isSaving, setIsSaving] = useState(false);
  useEffect(() => {
    if (!isCreating) return;
    const category = meta?.categories.find(row => row.id === form.categoryId);
    if (!category) return;
    const productProfile = profileFor(category);
    if (form.productProfile === productProfile && form.family === PROFILE_FAMILIES[productProfile]) return;
    setForm(current => {
      const presentationJson = presentationForProfileChange(productProfile, { presentationJson: current.presentationJson,
        servingSize: Number(current.servingSize) || null, servingUnit: current.servingUnit });
      const content = presentationContent(productProfile, presentationJson, current.saleFormat);
      return { ...current, productProfile, family: PROFILE_FAMILIES[productProfile], presentationJson,
        servingSize: String(content.quantity), servingUnit: content.unit };
    });
    setFormErrors(current => ({ ...current, categoryId: undefined }));
  }, [isCreating, meta?.categories, form.categoryId, form.productProfile, form.family]);
  const createInFlight = useRef(false);
  const newErrors = validateNewProduct(form, meta?.categories ?? []);
  const newDetailsValid = !NEW_DETAILS_FIELDS.some(field => newErrors[field]);
  const newPresentationValid = !Object.keys(newErrors).some(field => !NEW_DETAILS_FIELDS.includes(field as keyof NewProductForm));
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [deletingProductId, setDeletingProductId] = useState<number | null>(null);
  const [changingArchiveId, setChangingArchiveId] = useState<number | null>(null);
  const [purgingProductId, setPurgingProductId] = useState<number | null>(null);
  const [duplicatingProductId, setDuplicatingProductId] = useState<number | null>(null);

  const [isCreatingCategory, setIsCreatingCategory] = useState(false);
  const [categoryName, setCategoryName] = useState('');
  const [categoryFamily, setCategoryFamily] = useState<ProductFamily>('CAKE');
  const [categoryProfile, setCategoryProfile] = useState<ProductProfile>('CAKE');
  const [categoryImageUrl, setCategoryImageUrl] = useState('');
  const [categorySortOrder, setCategorySortOrder] = useState('0');
  const [categoryIsActive, setCategoryIsActive] = useState(true);
  const [editingCategoryId, setEditingCategoryId] = useState<number | null>(null);
  const [categoryError, setCategoryError] = useState('');
  const [deletingCategoryId, setDeletingCategoryId] = useState<number | null>(null);

  const formDirty = JSON.stringify(form) !== JSON.stringify(formBaseline);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (!workspaceKey || allowNavigation.current) return false;
    const nextParams = new URLSearchParams(nextLocation.search);
    const sameWorkspace = currentLocation.pathname === nextLocation.pathname && (isCreating
      ? nextParams.get('nuevo') === '1' && !nextParams.get('producto')
      : Number(nextParams.get('producto')) === linkedProductId);
    return !sameWorkspace && (isCreating ? formDirty || isSaving : editorDraftState.dirty || editorDraftState.busy);
  });
  useEffect(() => {
    if (blocker.state !== 'blocked' || navigationPrompt.current) return;
    if (isCreating ? isSaving : editorDraftState.busy) { blocker.reset(); return; }
    navigationPrompt.current = true;
    void confirm({
      title: isCreating ? 'Descartar el producto nuevo' : 'Salir sin guardar',
      message: isCreating ? 'El producto aún no se ha creado. Si sales ahora, se perderán los datos escritos en este formulario.' : 'Hay cambios que todavía no se han guardado. Si sales ahora, se perderán.',
      confirmLabel: 'Salir y descartar', cancelLabel: 'Seguir editando', tone: 'danger',
    }).then(({ confirmed }) => {
      if (confirmed) {
        if (isCreating) { setForm(EMPTY_NEW); setFormBaseline(EMPTY_NEW); setFormErrors({}); }
        allowNavigation.current = true;
        blocker.proceed();
      }
      else blocker.reset();
    }).finally(() => { navigationPrompt.current = false; });
  }, [blocker, confirm, editorDraftState.busy, isCreating, isSaving]);
  useEffect(() => {
    if (!isCreating || !formDirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [formDirty, isCreating]);

  /**
   * Productos y catalogos auxiliares.
   *
   * `allSettled` y no `all`: iban juntos, asi que un fallo en cualquiera de los
   * dos dejaba la pantalla girando para siempre (el `catch` solo lanzaba un toast
   * que se iba en segundos). Ahora lo que llega se pinta y lo que falla se dice.
   */
  const load = useCallback(async (focusProductId?: number) => {
    const [productsResult, archivedResult, metaResult] = await Promise.allSettled([
      catalogAdminApi.products(),
      catalogAdminApi.products({ archived: true }),
      catalogAdminApi.meta(),
    ]);

    if (productsResult.status === 'fulfilled') {
      const productRows = productsResult.value;
      setProducts(productRows);
      // El editor abierto se refresca con los datos nuevos.
      setEditing((current) => {
        const targetId = focusProductId ?? current?.id;
        return targetId ? (productRows.find((row) => row.id === targetId) ?? null) : null;
      });
    }
    if (archivedResult.status === 'fulfilled') setArchivedProducts(archivedResult.value);
    if (metaResult.status === 'fulfilled') setMeta(metaResult.value);

    const failed = [productsResult, archivedResult, metaResult].find(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    setLoadError(failed ? getApiErrorMessage(failed.reason) : null);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void load(Number.isInteger(linkedProductId) && linkedProductId > 0 ? linkedProductId : undefined);
  }, [load, linkedProductId]);

  const closeEditor = () => {
    allowNavigation.current = true;
    setEditing(null);
    if (searchParams.has('producto')) {
      const next = new URLSearchParams(searchParams);
      next.delete('producto');
      next.delete('paso');
      setSearchParams(next, { replace: true });
    }
  };

  const patchForm = (partial: Partial<NewProductForm>) => {
    setForm((current) => ({ ...current, ...partial }));
    // El error se retira en cuanto el gestor toca el campo, no al reenviar.
    setFormErrors((current) => {
      const next = { ...current };
      (Object.keys(partial) as Array<keyof NewProductForm>).forEach((key) => delete next[key]);
      return next;
    });
  };

  const openCreate = (categories: CatalogMeta['categories']) => {
    const selectedCategory = categoryFilter === ''
      ? categories.length === 1 ? categories[0] : undefined
      : categories.find((category) => category.id === categoryFilter);
    const productProfile = selectedCategory ? profileFor(selectedCategory) : 'CAKE';
    const requestedFamily = PROFILE_FAMILIES[productProfile];
    const presentation = initialPresentation(productProfile);
    const content = presentationContent(productProfile, presentation);
    const initial = {
      ...EMPTY_NEW,
      family: requestedFamily,
      categoryId: selectedCategory?.id ?? 0,
      productProfile,
      presentationJson: presentation,
      servingSize: String(content.quantity),
      servingUnit: content.unit,
    };
    setForm(initial);
    setFormBaseline(initial);
    setFormErrors({});
    setSearchParams(current => { const next = new URLSearchParams(current); next.delete('producto'); next.set('nuevo', '1'); next.set('paso', 'details'); return next; });
  };

  /* La salida explícita y Atrás protegen los datos que aún no se guardaron. */
  const closeCreate = async () => {
    if (isSaving) return false;
    if (JSON.stringify(form) !== JSON.stringify(formBaseline)) {
      const { confirmed } = await confirm({
        title: 'Descartar el producto nuevo',
        message: 'El producto aún no se ha creado. Si sales ahora, se perderán los datos escritos en este formulario.',
        confirmLabel: 'Descartar',
        cancelLabel: 'Seguir escribiendo',
        tone: 'danger',
      });
      if (!confirmed) return false;
    }
    allowNavigation.current = true;
    setSearchParams(current => { const next = new URLSearchParams(current); next.delete('nuevo'); next.delete('paso'); return next; }, { replace: true });
    setForm(EMPTY_NEW);
    setFormBaseline(EMPTY_NEW);
    setFormErrors({});
    return true;
  };

  const chooseCreationStep = (next: ProductEditorStep) => {
    if (isSaving || !['details', 'presentations'].includes(next)) return;
    if (next === 'presentations' && !newDetailsValid) {
      setFormErrors(Object.fromEntries(Object.entries(validateNewProduct(form, meta?.categories ?? [])).filter(([field]) => NEW_DETAILS_FIELDS.includes(field as keyof NewProductForm))));
      changeEditorStep('details');
      toast.error('Completa los datos del producto antes de continuar.');
      return;
    }
    changeEditorStep(next);
    window.scrollTo({ top: 0 });
  };

  const handleCreate = async () => {
    if (createInFlight.current) return;
    const errors = validateNewProduct(form, meta?.categories ?? []);
    setFormErrors(errors);
    if (Object.keys(errors).length) {
      changeEditorStep(NEW_DETAILS_FIELDS.some(field => errors[field]) ? 'details' : 'presentations');
      toast.error('Revisa los campos señalados antes de crear el borrador.');
      return;
    }

    createInFlight.current = true;
    setIsSaving(true);
    try {
      const created = await catalogAdminApi.createProduct({
        name: form.name.trim(),
        categoryId: form.categoryId,
        type: 'FIXED',
        family: form.family,
        productProfile: form.productProfile,
        presentationJson: usesCakeSizes(form) ? { kind: 'WHOLE', unitsPerSale: 1, servings: Number(form.cakeSizes[0].servings), flavor: '' } : form.presentationJson,
        preparationMode: form.preparationMode,
        customerDetailsJson: form.customerDetailsJson,
        minLeadHours: form.preparationMode === 'READY_STOCK' ? 0 : Number(form.minLeadHours),
        servingSize: usesCakeSizes(form) ? Number(form.cakeSizes[0].servings) : Number(form.servingSize),
        servingUnit: usesCakeSizes(form) ? 'porciones' : form.servingUnit,
        saleFormat: usesCakeSizes(form) ? 'UNIT' : form.saleFormat,
        description: form.description.trim() || undefined,
        imageUrl: form.imageUrl || null,
        imageAlt: form.imageAlt.trim() || form.name.trim(),
        variantName: usesCakeSizes(form) ? form.cakeSizes[0].name.trim() : form.variantName.trim(),
        basePrice: usesCakeSizes(form) ? Number(form.cakeSizes[0].price) : Number(form.basePrice),
        ...(usesCakeSizes(form) ? { cakePresentations: form.cakeSizes.map(row => ({ name: row.name.trim(), servings: Number(row.servings), basePrice: Number(row.price) })) } : {}),
        ...(form.productProfile === 'CAKE' && form.preparationMode === 'MADE_TO_ORDER' ? { cakeQuoteEnabled: form.cakeQuoteEnabled } : {}),
      });

      await load(created.id);
      toast.success('Borrador creado. Completa ahora su ficha.');
      setForm(EMPTY_NEW);
      setFormBaseline(EMPTY_NEW);
      setFormErrors({});
      setQuery('');
      setStatusFilter('ALL');
      setCategoryFilter('');
      setAttentionFilter('ALL');
      allowNavigation.current = true;
      setSearchParams({ producto: String(created.id), paso: 'preparation' }, { replace: true });
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      createInFlight.current = false;
      setIsSaving(false);
    }
  };

  /**
   * CRUD de categoria.
   *
   * `catalog.category.write` estaba en el rol del gestor de catalogo y el cliente
   * HTTP escrito, pero no se invocaba desde ningun sitio: no habia forma de crear
   * una categoria teniendo el permiso para hacerlo.
   */
  const handleCreateCategory = async () => {
    const name = categoryName.trim();
    const sortOrder = Number(categorySortOrder);
    if (name.length < 3 || name.length > 80) {
      setCategoryError('Usa entre 3 y 80 caracteres.');
      return;
    }
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 10000) {
      setCategoryError('El orden debe ser un número entero entre 0 y 10000.');
      return;
    }

    setIsSaving(true);
    try {
      if (editingCategoryId) {
        await catalogAdminApi.updateCategory(editingCategoryId, {
          name,
          family: categoryFamily,
          productProfile: categoryProfile,
          imageUrl: categoryImageUrl || null,
          sortOrder,
          isActive: categoryIsActive,
          expectedVersion: meta?.categories.find((row) => row.id === editingCategoryId)?.version,
        });
        toast.success('Categoría actualizada');
      } else {
        await catalogAdminApi.createCategory({
          name,
          family: categoryFamily,
          productProfile: categoryProfile,
          imageUrl: categoryImageUrl || null,
          sortOrder,
          isActive: categoryIsActive,
        });
        toast.success(`Categoría "${name}" creada`);
      }
      setIsCreatingCategory(false);
      setCategoryName('');
      setCategoryImageUrl('');
      setCategorySortOrder('0');
      setCategoryIsActive(true);
      setEditingCategoryId(null);
      setCategoryError('');
      await load();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  const openNewCategory = () => {
    setCategoryName('');
    setCategoryFamily('CAKE');
    setCategoryProfile('CAKE');
    setCategoryImageUrl('');
    setCategorySortOrder('0');
    setCategoryIsActive(true);
    setEditingCategoryId(null);
    setCategoryError('');
    setIsCreatingCategory(true);
  };

  const openCategoryEditor = (categoryId: number) => {
    const category = meta?.categories.find((row) => row.id === categoryId);
    if (!category) return;
    setEditingCategoryId(category.id);
    setCategoryName(category.name);
    setCategoryFamily(category.family);
    setCategoryProfile(profileFor(category));
    setCategoryImageUrl(category.imageUrl ?? '');
    setCategorySortOrder(String(category.sortOrder));
    setCategoryIsActive(category.isActive);
    setCategoryError('');
    setIsCreatingCategory(true);
  };

  const handleDeleteCategory = async (category: CatalogMeta['categories'][number]) => {
    if (category.productCount > 0) {
      toast.error(`No se puede eliminar: ${category.name} tiene ${category.productCount} producto${category.productCount === 1 ? '' : 's'} asociado${category.productCount === 1 ? '' : 's'}.`);
      return;
    }

    const { confirmed } = await confirm({
      title: `Eliminar «${category.name}»`,
      message: 'Solo se eliminará esta categoría vacía. Los productos, pedidos y el historial no se verán afectados.',
      confirmLabel: 'Eliminar categoría',
      cancelLabel: 'Conservar',
      tone: 'danger',
    });
    if (!confirmed) return;

    setDeletingCategoryId(category.id);
    try {
      await catalogAdminApi.deleteCategory(category.id);
      if (categoryFilter === category.id) setCategoryFilter('');
      toast.success(`Categoría «${category.name}» eliminada`);
      await load();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setDeletingCategoryId(null);
    }
  };

  const closeCreateCategory = async () => {
    if (isSaving) return;
    const currentCategory = meta?.categories.find((category) => category.id === editingCategoryId);
    const categoryChanged = editingCategoryId !== null && (
      categoryName.trim() !== (currentCategory?.name ?? '')
      || categoryImageUrl !== (currentCategory?.imageUrl ?? '')
      || categoryFamily !== (currentCategory?.family ?? 'CAKE')
      || categoryProfile !== (currentCategory ? profileFor(currentCategory) : 'CAKE')
      || categorySortOrder !== String(currentCategory?.sortOrder ?? 0)
      || categoryIsActive !== (currentCategory?.isActive ?? true)
    );
    if (editingCategoryId ? categoryChanged : Boolean(categoryName.trim() || categoryFamily !== 'CAKE' || categoryImageUrl || categorySortOrder !== '0')) {
      const { confirmed } = await confirm({
        title: editingCategoryId ? 'Descartar cambios de categoría' : 'Descartar la categoría',
        message: editingCategoryId ? 'Los cambios de esta categoría aún no se guardaron.' : 'La categoría aún no se creó. Si sales, se perderán los datos escritos.',
        confirmLabel: 'Descartar',
        cancelLabel: 'Seguir escribiendo',
        tone: 'danger',
      });
      if (!confirmed) return;
    }
    setIsCreatingCategory(false);
    setCategoryName('');
    setCategoryFamily('CAKE');
    setCategoryProfile('CAKE');
    setCategoryImageUrl('');
    setCategorySortOrder('0');
    setCategoryIsActive(true);
    setEditingCategoryId(null);
    setCategoryError('');
  };

  const handleToggleStatus = async (product: AdminProduct) => {
    const next = product.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    const publishing = next === 'ACTIVE';
    if (publishing && editing?.id !== product.id) {
      openEditor(product, 'review');
      return;
    }
    if (publishing && product.cakeProfile && !product.cakeProfile.isActive) {
      openEditor(product, 'preparation');
      toast.error('Completa «Preparación e insumos» en la ficha antes de activar este producto.');
      return;
    }
    const { confirmed } = await confirm({
      title: `${publishing ? 'Activar' : 'Retirar'} ${product.name}`,
      message: publishing
        ? product.preparationMode === 'READY_STOCK'
          ? 'Cada presentación activa debe estar conectada con un artículo de tipo Producto terminado en Inventario. Revisa la cantidad a descontar por venta y registra las existencias reales en la sucursal antes de ofrecerlo.'
          : product.cakeProfile?.isActive
          ? 'El servidor comprobará que las reglas de preparación y la receta de cada presentación activa estén completos. Al publicarlo, podrá ofrecerse en el catálogo donde esté disponible. Cada cocina puede agotarlo por separado.'
          : 'Este producto aún no tiene perfil de torta ni receta. Si quieres venderlo en la web, cancela esta activación y pulsa «Completar perfil y receta» en su ficha; conservarás el mismo producto. Activarlo ahora solo lo habilita para otros canales.'
        : 'El producto dejará de ofrecerse en los canales de venta de todas las sucursales. Los pedidos ya registrados se conservan. Puedes volver a activarlo después.',
      confirmLabel: publishing ? 'Activar producto' : 'Retirar producto',
      cancelLabel: 'Volver al catálogo',
      tone: publishing ? 'default' : 'danger',
    });
    if (!confirmed) return;
    setTogglingId(product.id);
    try {
      await catalogAdminApi.changeStatus(product.id, next, product.version);
      toast.success(publishing
        ? product.cakeProfile?.isActive ? 'Producto publicado. Comprueba su disponibilidad por cocina.' : 'Producto activado. Sin reglas de preparación activas no aparece en el catálogo público.'
        : 'Producto retirado de la venta');
      await load();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setTogglingId(null);
    }
  };
  const handleDuplicateProduct = async (product: AdminProduct) => {
    setDuplicatingProductId(product.id);
    try {
      const created = await catalogAdminApi.duplicateProduct(product.id);
      toast.success('Producto duplicado como borrador');
      await load(created.id);
      setSearchParams({ producto: String(created.id), paso: 'details' });
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setDuplicatingProductId(null);
    }
  };

  const handleDeleteDraftProduct = async (product: AdminProduct) => {
    if (product.status !== 'DRAFT') return;
    const { confirmed } = await confirm({
      title: `Eliminar borrador «${product.name}»`,
      message: 'Se eliminará este producto y su configuración incompleta. Esta acción no afecta pedidos porque el producto todavía no se ha publicado.',
      confirmLabel: 'Eliminar borrador',
      cancelLabel: 'Conservar borrador',
      tone: 'danger',
    });
    if (!confirmed) return;

    setDeletingProductId(product.id);
    try {
      await catalogAdminApi.deleteDraftProduct(product.id);
      if (editing?.id === product.id) closeEditor();
      toast.success(`Borrador «${product.name}» eliminado`);
      await load();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setDeletingProductId(null);
    }
  };

  const handleArchiveProduct = async (product: AdminProduct) => {
    if (product.status !== 'INACTIVE' || product.archivedAt) return;
    const { confirmed } = await confirm({
      title: `Archivar «${product.name}»`,
      message: 'Desaparecerá del catálogo habitual. Sus pedidos e historial se conservan y podrás restaurarlo desde el filtro «Archivados».',
      confirmLabel: 'Archivar producto',
      cancelLabel: 'Conservar producto',
      tone: 'danger',
    });
    if (!confirmed) return;
    setChangingArchiveId(product.id);
    try {
      await catalogAdminApi.archiveProduct(product.id);
      if (editing?.id === product.id) closeEditor();
      setQuery('');
      setCategoryFilter('');
      setAttentionFilter('ALL');
      setStatusFilter('ARCHIVED');
      toast.success(`«${product.name}» archivado`);
      await load();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setChangingArchiveId(null);
    }
  };

  const handleRestoreProduct = async (product: AdminProduct) => {
    if (!product.archivedAt) return;
    const { confirmed } = await confirm({
      title: `Restaurar «${product.name}»`,
      message: 'Volverá al catálogo administrativo con estado Retirado. No se publicará para clientes.',
      confirmLabel: 'Restaurar producto',
      cancelLabel: 'Conservar archivado',
    });
    if (!confirmed) return;
    setChangingArchiveId(product.id);
    try {
      await catalogAdminApi.restoreProduct(product.id);
      setQuery('');
      setCategoryFilter('');
      setAttentionFilter('ALL');
      setStatusFilter('INACTIVE');
      toast.success(`«${product.name}» restaurado como retirado`);
      await load();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setChangingArchiveId(null);
    }
  };

  const handlePurgeDemoProduct = async (product: AdminProduct) => {
    if (!import.meta.env.DEV || !isSuperAdmin || !product.archivedAt || purgingProductId !== null) return;
    setPurgingProductId(product.id);
    try {
      const plan = await catalogAdminApi.previewDemoProductPurge(product.id);
      if (plan.product.id !== product.id || plan.product.slug !== product.slug) {
        throw new Error('La ficha cambió. Actualiza el catálogo antes de borrarla.');
      }
      const historyCount = plan.productAuditLogs + plan.variantAuditLogs;
      const { confirmed } = await confirm({
        title: `Eliminar definitivamente «${product.name}»`,
        message: `Se borrarán esta ficha, ${plan.variants.length} presentaciones y ${historyCount} registros de su historial. Se creará un respaldo completo de la base local antes de borrar. Los pedidos, las imágenes y los insumos compartidos no se eliminarán. Esta acción no se puede deshacer desde el panel. Escribe ${product.slug} para confirmar.`,
        confirmLabel: 'Eliminar definitivamente',
        cancelLabel: 'Conservar archivado',
        requireTypedText: product.slug,
        tone: 'danger',
      });
      if (!confirmed) return;
      const result = await catalogAdminApi.purgeDemoProduct(product.id, product.slug);
      toast.success(`Ficha eliminada. Respaldo: ${result.backup}`);
      await load();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setPurgingProductId(null);
    }
  };

  const catalogSource = statusFilter === 'ARCHIVED' ? archivedProducts : products;
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return catalogSource.filter((product) => {
      if (statusFilter !== 'ALL' && statusFilter !== 'ARCHIVED' && product.status !== statusFilter) return false;
      if (categoryFilter !== '' && product.category?.id !== categoryFilter) return false;
      if (attentionFilter === 'NO_IMAGE' && product.imageUrl) return false;
      if (!needle) return true;
      return `${product.name} ${product.category?.name ?? ''} ${product.variants.map((variant) => variant.sku).join(' ')}`.toLowerCase().includes(needle);
    });
  }, [catalogSource, query, statusFilter, categoryFilter, attentionFilter]);

  const stats = useMemo(
    () => ({
      total: products.length,
      published: products.filter((product) => product.status === 'ACTIVE').length,
      withoutImage: products.filter((product) => !product.imageUrl).length,
    }),
    [products],
  );
  const exportCatalog = () => {
    const quote = (value: unknown) => `"${String(value ?? '').replaceAll('"', '""')}"`;
    const rows = [
      ...filtered.map((product) => [
        product.name,
        product.variants.map((variant) => variant.sku).join(' | '),
        product.category?.name ?? '',
        PRODUCT_STATUS[product.status]?.label ?? product.status,
        product.variants.filter((variant) => variant.isActive).map((variant) => variant.basePrice).sort((a, b) => a - b)[0] ?? '',
        product.variants.filter((variant) => variant.isActive).length,
        product.imageUrl ? 'Sí' : 'No',
      ]),
    ];
    const blob = new Blob([rows.map((row) => row.map(quote).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `catalogo-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  if (isLoading) return <TableLoader message="Cargando catálogo…" label="Cargando catálogo" />;

  /* Sin `meta` no hay categorias con las que filtrar ni crear: la pantalla no se
     puede montar y lo dice, con un boton para reintentar. Antes se quedaba
     girando indefinidamente. */
  if (!meta) {
    return (
      <div>
        <AdminPageHeader
          eyebrow="Oferta comercial"
          title="Catálogo"
          description="Los productos nuevos nacen como borrador: no aparecen en el catálogo hasta publicarlos."
          icon={Package}
        />
        <LoadError
          title="No pudimos cargar el catálogo"
          message={loadError ?? 'El servidor no respondió con los datos del catálogo.'}
          onRetry={() => void load()}
        />
      </div>
    );
  }

  if (editing && editing.id === linkedProductId) return (
        <ProductEditor
          key={editing.id}
          product={editing}
          step={editorStep}
          onStepChange={changeEditorStep}
          meta={meta}
          onClose={closeEditor}
          onSaved={() => load()}
          onDraftStateChange={setEditorDraftState}
          onToggleStatus={canPublish ? () => handleToggleStatus(editing) : undefined}
          onDeleteDraft={canWrite && editing.status === 'DRAFT' ? () => handleDeleteDraftProduct(editing) : undefined}
          onArchive={canWrite && editing.status === 'INACTIVE' && !editing.archivedAt ? () => handleArchiveProduct(editing) : undefined}
          archiveChanging={changingArchiveId === editing.id}
          deleteChanging={deletingProductId === editing.id}
          statusChanging={togglingId === editing.id}
        />
      );

  if (isCreating && canWrite) return (
    <ProductWorkspace title="Nuevo producto" eyebrow="Alta de catálogo"
      description="Completa los datos y las presentaciones. Después continuarás con la preparación o las existencias."
      onClose={() => void closeCreate()} busy={isSaving}
      actions={<div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <p role="status" className="text-xs text-ink-muted">{isSaving ? 'Guardando el borrador…' : 'Todavía no se ha creado. Se guardará como borrador al completar las presentaciones.'}</p>
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 sm:flex sm:justify-end">
          {creationStep === 'presentations'
            ? <Button size="sm" variant="outline" disabled={isSaving} onClick={() => changeEditorStep('details')}>Anterior</Button>
            : <Button size="sm" variant="outline" disabled={isSaving} onClick={() => void closeCreate()}>Cancelar</Button>}
          {creationStep === 'details'
            ? <Button size="sm" onClick={() => chooseCreationStep('presentations')}>Continuar a presentaciones</Button>
            : <Button size="sm" isLoading={isSaving} onClick={() => void handleCreate()}>Crear borrador y continuar</Button>}
        </div>
      </div>}
    >
      <div className="product-workspace-layout">
        <ProductEditorNavigation current={creationStep} onChange={chooseCreationStep} disabled={isSaving} steps={[
          { id: 'details', label: 'Datos', complete: newDetailsValid, dirty: false, status: newDetailsValid ? 'Listo para guardar' : 'Pendiente' },
          { id: 'presentations', label: 'Presentaciones', complete: newDetailsValid && newPresentationValid, dirty: false, status: newDetailsValid && newPresentationValid ? 'Listo para guardar' : 'Pendiente' },
          { id: 'preparation', label: form.preparationMode === 'READY_STOCK' ? 'Existencias' : 'Preparación', complete: false, dirty: false, disabled: true, status: 'Después de crear el borrador' },
          { id: 'options', label: 'Opciones del cliente', complete: false, dirty: false, disabled: true, status: 'Después de crear el borrador' },
          { id: 'review', label: 'Revisión', complete: false, dirty: false, disabled: true, status: 'Después de crear el borrador' },
        ]} />
        <div className="min-w-0 space-y-5">
          <p className="rounded-card border border-brand-100 bg-brand-50 p-3 text-sm leading-6 text-brand-900">{form.preparationMode === 'READY_STOCK'
            ? 'Producto preparado: después conectarás sus existencias de producto terminado por sucursal.'
            : 'Por encargo: después configurarás las etapas, tiempos y receta de cada presentación.'}</p>
          <div hidden={creationStep !== 'details'} role="region" aria-label="Datos del producto" className="min-w-0">
          <section aria-labelledby="new-product-details-title" className="rounded-card border border-line bg-white p-5 sm:p-6">
            <h3 id="new-product-details-title" className="mb-4 text-sm font-extrabold text-ink">Datos del producto</h3>
            <ProductDetailsLayout media={layout => <MediaPicker
              label="Imagen del producto (opcional)"
              layout={layout}
              value={form.imageUrl}
              altText={form.imageAlt}
              category="products"
              imagePurpose="product"
              subjectName={form.name}
              subjectDescription={form.description}
              aspect={4 / 3}
              hint="Formato 4:3. Puedes añadirla después."
              onChange={(image) => patchForm({ imageUrl: image.url, imageAlt: image.altText })}
            />}>
              <FormStack className="min-w-0" spacing={2.5}>
                <Input
                  label="Nombre"
                  value={form.name}
                  onChange={(event) => patchForm({ name: event.target.value })}
                  placeholder="Nombre del producto"
                  error={formErrors.name}
                  hint="Nombre visible para el cliente."
                />

                <Select
                  id="newcat"
                  label="Categoría"
                  value={form.categoryId ? String(form.categoryId) : ''}
                  onChange={(event) => {
                    const categoryId = Number(event.target.value);
                    const category = meta.categories.find((category) => category.id === categoryId);
                    const productProfile = category ? profileFor(category) : 'CAKE';
                    const presentationJson = initialPresentation(productProfile);
                    const content = presentationContent(productProfile, presentationJson);
                    patchForm({ categoryId, productProfile, family: PROFILE_FAMILIES[productProfile], servingSize: String(content.quantity), servingUnit: content.unit, saleFormat: 'UNIT', presentationJson, customerDetailsJson: null });
                  }}
                  error={formErrors.categoryId}
                  hint="La categoría define el tipo de producto y sus presentaciones disponibles."
                >
                  <SelectOption value="" disabled>Selecciona una categoría</SelectOption>
                  {meta.categories.map((category) => (
                    <SelectOption key={category.id} value={String(category.id)}>
                      {category.name}
                    </SelectOption>
                  ))}
                </Select>

                <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                  <Select label="Tipo de producto" value={form.categoryId ? form.productProfile : ''} disabled hint="Se define con la categoría. Para cambiarlo, elige otra categoría.">
                    {!form.categoryId && <SelectOption value="">Elige una categoría</SelectOption>}
                    {form.categoryId > 0 && <SelectOption value={form.productProfile}>{PRODUCT_PROFILES[form.productProfile]}</SelectOption>}
                  </Select>
                  <Select label="Forma de preparación" value={form.preparationMode} disabled={!form.categoryId} onChange={(event) => patchForm({ preparationMode: event.target.value as PreparationMode, customerDetailsJson: null })}>
                    {Object.entries(PREPARATION_MODES).map(([value, label]) => <SelectOption key={value} value={value}>{label}</SelectOption>)}
                  </Select>
                </div>

                {form.preparationMode === 'READY_STOCK' ? (
                  <p className="rounded-card border border-brand-200 bg-brand-50 px-3 py-2.5 text-sm leading-6 text-brand-800">
                    <strong className="block">Venta según existencias</strong>
                    Ya está elaborado. Después de crear el borrador, registra sus existencias como Producto terminado en Inventario y conecta la cantidad que se descuenta por presentación. Se vende según el stock y el horario de la sucursal; la entrega incluye despacho y traslado.
                  </p>
                ) : (
                  <Input
                    label="Anticipación mínima (horas)"
                    type="number"
                    min="0"
                    max="720"
                    step="1"
                    value={form.minLeadHours}
                    disabled={!form.categoryId}
                    error={formErrors.minLeadHours}
                    onChange={(event) => patchForm({ minLeadHours: event.target.value })}
                    hint="Tiempo de elaboración antes de la entrega. Ej.: 24 horas equivalen a un día. La fecha también depende de la capacidad disponible."
                  />
                )}
          <section aria-label="Descripción del producto">
            <Textarea
              label="Descripción para el cliente (opcional)"
              value={form.description}
              onChange={(event) => patchForm({ description: event.target.value })}
              placeholder="Cuenta qué incluye, para qué ocasión es o qué la hace especial."
              hint="Aparecerá en la ficha del producto. Hasta 2000 caracteres."
              rows={2}
              maxLength={2000}
              error={formErrors.description}
            />
          </section>
              </FormStack>

            </ProductDetailsLayout>
            <div className="mt-5"><CustomerDetailsFields product={form} value={form.customerDetailsJson} onChange={customerDetailsJson => patchForm({ customerDetailsJson })} disabled={!form.categoryId || isSaving} /></div>
          </section>


          </div>
          <div hidden={creationStep !== 'presentations'} role="region" aria-label="Presentaciones iniciales" className="min-w-0">
          <section aria-labelledby="new-product-presentation-title" className="rounded-card border border-line bg-white p-5 sm:p-6">
            <h3 id="new-product-presentation-title" className="text-sm font-extrabold text-ink">¿Qué vendes y a qué precio?</h3>
            <p className="mb-4 mt-1 text-xs leading-5 text-ink-muted">Define las presentaciones y sus precios para esta ficha.</p>
            {form.productProfile === 'CAKE' && <label className="mb-4 flex items-start gap-2 text-sm font-semibold text-ink"><input className="mt-1" type="checkbox" checked={form.cakeSizesEnabled} onChange={event => patchForm({ cakeSizesEnabled: event.target.checked })} />Preparar los tamaños Pequeña, Mediana y Grande</label>}
            {usesCakeSizes(form) ? <CakeInitialPresentations sizes={form.cakeSizes} onChange={cakeSizes => patchForm({ cakeSizes })} quoteEnabled={form.cakeQuoteEnabled} onQuoteChange={cakeQuoteEnabled => patchForm({ cakeQuoteEnabled })} madeToOrder={form.preparationMode === 'MADE_TO_ORDER'} error={formErrors.cakeSizes} /> : <ProductSaleFields
              key={form.family}
              family={form.family}
              productProfile={form.productProfile}
              value={{ name: form.variantName, price: form.basePrice, quantity: form.servingSize, unit: form.servingUnit, saleFormat: form.saleFormat, presentationJson: form.presentationJson }}
              disabled={!form.categoryId}
              errors={{ name: formErrors.variantName, price: formErrors.basePrice, quantity: formErrors.servingSize }}
              onChange={(patch) => patchForm({
                ...(patch.name !== undefined ? { variantName: patch.name } : {}),
                ...(patch.price !== undefined ? { basePrice: String(patch.price) } : {}),
                ...(patch.quantity !== undefined ? { servingSize: String(patch.quantity) } : {}),
                ...(patch.unit !== undefined ? { servingUnit: patch.unit } : {}),
                ...(patch.saleFormat ? { saleFormat: patch.saleFormat } : {}),
                ...(patch.presentationJson !== undefined ? { presentationJson: patch.presentationJson } : {}),
              })}
            />}
          </section>


          </div>
        </div>
      </div>
    </ProductWorkspace>
  );

  if (workspaceKey) return <ProductWorkspace title={isCreating ? 'Nuevo producto' : 'Ficha del producto'} eyebrow="Catálogo"
    description={isCreating ? 'Necesitas permiso para crear productos.' : 'No se pudo abrir el producto solicitado.'}
    onClose={() => isCreating ? void closeCreate() : closeEditor()}
    actions={<Button variant="outline" onClick={() => isCreating ? void closeCreate() : closeEditor()}>Volver al catálogo</Button>}
  ><LoadError title={isCreating ? 'No tienes permiso para crear productos' : loadError ? 'No pudimos cargar el producto' : 'Producto no disponible'}
    message={loadError ?? (isCreating ? 'Solicita el acceso al responsable del catálogo.' : 'Puede haberse eliminado o no estar disponible con tus permisos.')}
    onRetry={isCreating ? undefined : () => void load(linkedProductId)} /></ProductWorkspace>;

  const hasFilters = Boolean(query.trim()) || statusFilter !== 'ALL' || categoryFilter !== '' || attentionFilter !== 'ALL';
  const clearFilters = () => {
    setQuery('');
    setStatusFilter('ALL');
    setCategoryFilter('');
    setAttentionFilter('ALL');
  };
  const showProducts = (status: StatusFilter = 'ALL', attention: typeof attentionFilter = 'ALL') => {
    clearFilters();
    setStatusFilter(status);
    setAttentionFilter(attention);
    setFiltersOpen(false);
    setSection('products');
  };

  return (
    <div className="grid min-w-0 gap-4">
      <AdminPageHeader className="mb-0" eyebrow="Oferta comercial" title="Catálogo" icon={Package} />

      <ResponsiveSectionNav
        variant="sidebar"
        label="Sección del catálogo"
        navigationLabel="Secciones del catálogo"
        value={section}
        groups={[
          { label: 'Catálogo', items: [
            { value: 'products', label: 'Productos', icon: Package },
            { value: 'categories', label: 'Categorías', icon: Tags },
          ] },
          { label: 'Seguimiento', items: [
            { value: 'summary', label: 'Resumen', icon: ChartNoAxesColumn },
            { value: 'designs', label: 'Diseños para empresas', icon: Palette, to: ROUTES.adminCakeThemes },
          ] },
        ]}
        onChange={(value) => {
          if (value === 'designs') {
            navigate(ROUTES.adminCakeThemes);
          } else {
            setSection(value as CatalogSection);
          }
        }}
      >
        <div className="@container grid min-w-0 gap-4">
          {section === 'products' && (
            <FormSection
              title={statusFilter === 'ARCHIVED' ? 'Productos archivados' : 'Productos'}
              icon={Package}
              density="compact"
              headingLevel={2}
              className="min-w-0 p-3.5 [&>[data-ui-form-section-header]]:mb-3"
            >
              <div className="mb-3 flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  aria-expanded={filtersOpen}
                  aria-controls="catalog-product-filters"
                  className="flex min-h-11 min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-field border border-line bg-surface px-2.5 py-2 text-left hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-brand-600"
                  onClick={() => setFiltersOpen((open) => !open)}
                >
                  <span className="flex items-center gap-1.5 text-sm font-semibold">
                    <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0 text-brand-700" />
                    <span className="hidden min-[400px]:inline">Buscar y filtrar</span>
                    <span className="min-[400px]:hidden">Filtros</span>
                  </span>
                  <span className="flex items-center gap-1">
                    {!loadError && <Badge variant={hasFilters ? 'brand' : 'neutral'}>{filtered.length} {filtered.length === 1 ? 'producto' : 'productos'}</Badge>}
                    <ChevronDown aria-hidden="true" className={cn('size-4 shrink-0 text-ink-muted', filtersOpen && 'rotate-180')} />
                  </span>
                </button>
                {canWrite && (
                  <Tooltip content="Nuevo producto">
                    <Button
                      size="sm"
                      aria-label="Nuevo producto"
                      disabled={!meta.categories.length}
                      onClick={() => openCreate(meta.categories)}
                      sx={{ minWidth: 44, minHeight: 44, gap: 1 }}
                    >
                      <Plus aria-hidden="true" className="size-4" />
                      <span className="hidden min-[460px]:inline">Nuevo producto</span>
                    </Button>
                  </Tooltip>
                )}
              </div>

              <div id="catalog-product-filters" hidden={!filtersOpen} className="mb-3">
                <ListToolbar
                  className="shadow-none"
                  ariaLabel="Buscar y filtrar catálogo"
                  search={{ label: 'Buscar producto', placeholder: 'Nombre, categoría o SKU', value: query, onChange: setQuery, wrapPlaceholder: true }}
                  results={`Mostrando ${filtered.length} de ${catalogSource.length} productos${statusFilter === 'ARCHIVED' ? ' archivados' : ''}`}
                  onReset={hasFilters ? clearFilters : undefined}
                >
                  <ListToolbarSelect
                    className="@max-[720px]:flex-[1_1_224px]"
                    label="Categoría"
                    value={categoryFilter}
                    onChange={(value) => setCategoryFilter(value ? Number(value) : '')}
                    options={[
                      { value: '', label: 'Todas las categorías' },
                      ...meta.categories.map(({ id, name }) => ({ value: id, label: name })),
                    ]}
                  />
                  <ListToolbarSelect<StatusFilter>
                    label="Estado"
                    className="@max-[720px]:flex-[1_1_224px]"
                    value={statusFilter}
                    onChange={(value) => setStatusFilter(value as StatusFilter)}
                    options={[
                      { value: 'ALL', label: 'No archivados' },
                      { value: 'ACTIVE', label: 'Publicados' },
                      { value: 'DRAFT', label: 'Borradores' },
                      { value: 'INACTIVE', label: 'Retirados' },
                      { value: 'ARCHIVED', label: `Archivados (${archivedProducts.length})` },
                    ]}
                  />
                  <ListToolbarSelect<'ALL' | 'NO_IMAGE'>
                    label="Imagen"
                    value={attentionFilter}
                    onChange={(value) => setAttentionFilter(value as typeof attentionFilter)}
                    options={[{ value: 'ALL', label: 'Todas' }, { value: 'NO_IMAGE', label: 'Sin imagen' }]}
                  />
                  <Button size="sm" variant="outline" disabled={!filtered.length} onClick={exportCatalog} leftIcon={<Download className="size-4" />}>
                    Exportar CSV
                  </Button>
                </ListToolbar>
              </div>

              {!loadError && meta.categories.length === 0 && (
                <p role="status" className="mb-3 rounded-card border border-accent-300 bg-accent-50 p-3 text-sm text-accent-800">
                  Crea una categoría para registrar productos.{' '}
                  {canCreateCategory ? (
                    <button type="button" className="font-bold underline" onClick={() => setSection('categories')}>Ir a Categorías</button>
                  ) : 'Pide a alguien con permisos que la cree.'}
                </p>
              )}
              {loadError ? (
                <LoadError
                  title="No pudimos cargar los productos"
                  message={loadError}
                  onRetry={() => void load()}
                />
              ) : filtered.length === 0 ? (
                  <EmptyState
                    variant="inset"
                  icon={hasFilters ? SlidersHorizontal : Package}
                  title={hasFilters ? 'Ningún producto coincide' : 'Todavía no hay productos'}
                  description={
                    hasFilters
                      ? 'Ajusta la búsqueda, el estado o la categoría para volver a verlos.'
                      : 'Crea el primer producto del catálogo. Nacerá como borrador y podrás publicarlo cuando esté listo.'
                  }
                  action={
                    hasFilters ? (
                      <Button
                        variant="outline"
                        onClick={clearFilters}
                      >
                        Quitar filtros
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <div role="list" aria-label="Productos del catálogo" className="grid gap-3 @min-[530px]:grid-cols-2 @min-[960px]:grid-cols-3">
                  {filtered.map((product) => {
                    const activeVariants = product.variants.filter((variant) => variant.isActive);
                    const priceFrom = activeVariants.length
                      ? Math.min(...activeVariants.map((variant) => variant.basePrice))
                      : 0;
                    const publicPath = productHref({ ...product, cakeSaleMode: product.cakeProfile?.saleMode });

                    return (
                      <Card key={product.id} role="listitem" shadow="none" className="flex min-w-0 flex-col gap-2.5 p-3 @min-[600px]:p-4">
                        <div className="flex min-w-0 items-start gap-3">
                          <ProductMedia
                            src={product.imageUrl}
                            alt={product.imageAlt || product.name}
                            ratio="square"
                            sizes="72px"
                            imageVariant="thumbnail"
                            compact
                            zoom={false}
                            className="size-[4.5rem] shrink-0 rounded-field [&_[role=img]>div]:p-0 [&_[role=img]_span]:size-11 [&_[role=img]_svg]:size-6"
                          />
                          <div className="min-w-0">
                            <h3 className="text-sm font-extrabold wrap-anywhere text-ink sm:text-base">{product.name}</h3>
                            <p className="mt-0.5 text-xs wrap-anywhere text-ink-muted">
                              {product.category?.name ?? PRODUCT_PROFILES[profileFor(product)]}
                              {product.type === 'CUSTOMIZABLE' && ' · personalizable'}
                            </p>
                            <p className="mt-1 text-sm font-extrabold wrap-anywhere tabular-nums text-brand-800">
                              {activeVariants.length ? `Desde ${formatCurrency(priceFrom)}` : 'Sin presentación activa'}
                            </p>
                            <StatusBadge
                              status={product.archivedAt ? 'ARCHIVED' : product.status}
                              map={PRODUCT_STATUS}
                              fallback={PRODUCT_STATUS.DRAFT}
                              className="mt-1"
                            />
                          </div>
                        </div>
                        <details className="group text-xs text-ink-muted">
                          <summary className="inline-flex cursor-pointer items-center gap-1 rounded-field font-semibold text-ink-muted focus-visible:outline-2 focus-visible:outline-brand-600 [&::-webkit-details-marker]:hidden">
                            Datos de publicación
                            <ChevronDown aria-hidden="true" className="size-3.5 group-open:rotate-180" />
                          </summary>
                          <div className="mt-1.5 grid gap-1 leading-relaxed">
                            {product.category && <p>Tipo de producto · {PRODUCT_PROFILES[profileFor(product)]}</p>}
                            {product.variants.length > 1 && <p>{product.variants.length} presentaciones</p>}
                            {product.archivedAt ? (
                              <p>El producto archivado conserva los pedidos y el historial.</p>
                            ) : product.family === 'CAKE' && (
                              <p>{product.cakeProfile?.isActive
                                ? 'Reglas de torta activas. Requiere publicación y disponibilidad.'
                                : 'Completa las reglas de torta en Producción antes de ofrecerlo.'}</p>
                            )}
                            {product.isFeatured && <p>Destacado en el catálogo</p>}
                            <p className="wrap-anywhere">Ruta de la ficha · {publicPath}</p>
                          </div>
                        </details>
                        {product.status === 'ACTIVE' && (product.family !== 'CAKE' || product.cakeProfile?.isActive) && (
                          <Link className="text-xs font-bold text-brand-700 hover:underline" to={publicPath}>Ver ficha como cliente →</Link>
                        )}
                        <div className="catalog-product-card-actions mt-auto flex flex-wrap items-center gap-1.5 border-t border-line pt-2 [&_.MuiButton-root]:min-h-11 [&_.MuiButton-root]:px-2.5 sm:[&_.MuiButton-root]:min-h-10">
                          {/* "Editar" prometia una edicion que el auditor y el admin de
                              sucursal no tienen: para ellos la ficha es una consulta y
                              el boton lo dice desde fuera. */}
                          {!product.archivedAt && <Button
                            size="sm"
                            variant="outline"
                            aria-label={`${canEditSomething ? 'Abrir ficha de' : 'Ver ficha de'} ${product.name}`}
                            onClick={() => openEditor(product)}
                          >
                            {canEditSomething ? 'Abrir ficha' : 'Ver ficha'}
                          </Button>}

                          {canWrite && !product.archivedAt && (
                            <Button
                              size="sm"
                              variant="ghost"
                              isLoading={duplicatingProductId === product.id}
                              disabled={duplicatingProductId !== null}
                              onClick={() => void handleDuplicateProduct(product)}
                              aria-label={`Duplicar ${product.name}`}
                            >
                              Copiar
                            </Button>
                          )}

                          {canWrite && product.status === 'DRAFT' && (
                            <Button
                              size="sm"
                              variant="ghost"
                              sx={{ color: 'error.dark' }}
                              isLoading={deletingProductId === product.id}
                              onClick={() => void handleDeleteDraftProduct(product)}
                              aria-label={`Eliminar borrador ${product.name}`}
                              leftIcon={<Trash2 className="size-4" />}
                            >
                              Eliminar
                            </Button>
                          )}

                          {canWrite && product.status === 'INACTIVE' && !product.archivedAt && (
                            <Button size="sm" variant="outline" isLoading={changingArchiveId === product.id} onClick={() => void handleArchiveProduct(product)} aria-label={`Archivar ${product.name}`}>
                              <Archive className="size-4" /> Archivar
                            </Button>
                          )}

                          {canWrite && product.archivedAt && (
                            <Button size="sm" variant="outline" isLoading={changingArchiveId === product.id} onClick={() => void handleRestoreProduct(product)} aria-label={`Restaurar ${product.name}`}>
                              <RotateCcw className="size-4" /> Restaurar
                            </Button>
                          )}

                          {import.meta.env.DEV && isSuperAdmin && product.archivedAt && (
                            <Button size="sm" variant="danger" isLoading={purgingProductId === product.id} onClick={() => void handlePurgeDemoProduct(product)} aria-label={`Eliminar definitivamente ${product.name}`}>
                              <Trash2 className="size-4" /> Eliminar definitivamente
                            </Button>
                          )}

                          {canPublish && !product.archivedAt && (
                            <Button
                              size="sm"
                              variant="ghost"
                              isLoading={togglingId === product.id}
                              onClick={() => void handleToggleStatus(product)}
                              leftIcon={product.status === 'ACTIVE' ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                              aria-label={
                                product.status === 'ACTIVE'
                                  ? `Retirar ${product.name} del catálogo`
                                  : `Publicar ${product.name} en el catálogo`
                              }
                            >
                              {product.status === 'ACTIVE' ? 'Retirar' : product.preparationMode === 'READY_STOCK' ? 'Revisar y activar' : 'Activar'}
                            </Button>
                          )}
                        </div>
                      </Card>
                    );
                  })}
                </div>
              )}
            </FormSection>
          )}

          {section === 'categories' && (
            <FormSection title="Categorías" icon={Tags} density="compact" headingLevel={2} className="min-w-0">
              {canCreateCategory && (
                <Button className="mb-3" size="sm" leftIcon={<Plus className="size-4" />} onClick={openNewCategory}>
                  Nueva categoría
                </Button>
              )}
              <div className="grid gap-3">
                {meta.categories.length === 0 ? (
                  <EmptyState
                    variant="inset"
                    icon={Tags}
                    title="Todavía no hay categorías"
                    description="Crea la primera categoría para organizar tus productos."
                  />
                ) : meta.categories.map((category) => (
                  <div key={category.id} className="flex min-w-0 flex-wrap items-center gap-3 rounded-card border border-line bg-white p-3">
                    <div className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-field border border-line bg-surface-muted text-ink-muted">
                      {category.imageUrl ? (
                        <img src={category.imageUrl} alt="" className="size-full object-cover" />
                      ) : <ImageOff className="size-5" aria-hidden="true" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="min-w-0 font-bold wrap-anywhere text-ink">{category.name}</h3>
                        <span className={cn(
                          'rounded-full px-2 py-0.5 text-label font-bold',
                          category.isActive ? 'bg-brand-50 text-brand-700' : 'bg-surface-muted text-ink-muted',
                        )}>
                          {category.isActive ? 'Activa' : 'Inactiva'}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-ink-muted">
                        {category.productCount} producto{category.productCount === 1 ? '' : 's'} asociado{category.productCount === 1 ? '' : 's'}
                        {' · '}{PRODUCT_PROFILES[profileFor(category)]}
                        {' · '}{category.imageUrl ? 'Con imagen' : 'Sin imagen'}
                      </p>
                      {canCreateCategory && category.productCount > 0 && (
                        <p className="mt-1 text-xs font-semibold text-amber-700">Reasigna los productos antes de eliminar esta categoría.</p>
                      )}
                    </div>
                    <div className="flex w-full flex-wrap items-center gap-2 @min-[620px]:w-auto @min-[620px]:justify-end">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          clearFilters();
                          setCategoryFilter(category.id);
                          setFiltersOpen(false);
                          setSection('products');
                        }}
                      >
                        Ver productos
                      </Button>
                      {canCreateCategory && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            leftIcon={<Pencil className="size-4" />}
                            onClick={() => openCategoryEditor(category.id)}
                          >
                            Editar
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            leftIcon={<Trash2 className="size-4" />}
                            disabled={category.productCount > 0 || deletingCategoryId === category.id}
                            isLoading={deletingCategoryId === category.id}
                            title={category.productCount > 0 ? 'Reasigna los productos antes de eliminar la categoría' : 'Eliminar categoría'}
                            onClick={() => void handleDeleteCategory(category)}
                          >
                            Eliminar
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </FormSection>
          )}

          {section === 'summary' && (
            <>
              <FormSection title="Resumen del catálogo" icon={ChartNoAxesColumn} density="compact" headingLevel={2} className="min-w-0">
                <div className="grid gap-2 @min-[420px]:grid-cols-2 @min-[800px]:grid-cols-4">
                  <CatalogStat icon={Package} label="No archivados" value={stats.total} onClick={() => showProducts()} active={!hasFilters} />
                  <CatalogStat icon={Eye} label="Publicados" value={stats.published} tone="brand" onClick={() => showProducts('ACTIVE')} active={statusFilter === 'ACTIVE' && attentionFilter === 'ALL'} />
                  <CatalogStat
                    icon={ImageOff}
                    label="Sin imagen"
                    value={stats.withoutImage}
                    tone={stats.withoutImage ? 'warning' : 'default'}
                    onClick={() => showProducts('ALL', 'NO_IMAGE')}
                    active={attentionFilter === 'NO_IMAGE'}
                  />
                  <CatalogStat
                    icon={Archive}
                    label="Archivados"
                    value={archivedProducts.length}
                    onClick={() => showProducts('ARCHIVED')}
                    active={statusFilter === 'ARCHIVED'}
                  />
                </div>
                {meta.health && meta.health.withoutActiveVariant > 0 && (
                  <p className="mt-3 rounded-card border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                    {meta.health.withoutActiveVariant} {meta.health.withoutActiveVariant === 1 ? 'producto sin presentación activa' : 'productos sin presentación activa'}.
                  </p>
                )}
              </FormSection>
              <FormSection title="Cómo funciona el catálogo" icon={Package} density="compact" headingLevel={2} className="min-w-0">
                <ol className="grid gap-3 @min-[720px]:grid-cols-3">
                  <li className="rounded-card border border-line bg-white p-3"><strong className="text-sm text-ink">1. Crea un borrador</strong><p className="mt-1 text-xs leading-5 text-ink-muted">Elige categoría, nombre, presentaciones y precios. El borrador todavía no se vende.</p></li>
                  <li className="rounded-card border border-line bg-white p-3"><strong className="text-sm text-ink">2. Completa la ficha</strong><p className="mt-1 text-xs leading-5 text-ink-muted">Al crear el borrador se abrirá su ficha. Añade imagen, presentaciones, receta y disponibilidad. Guarda cada bloque que cambies.</p></li>
                  <li className="rounded-card border border-line bg-white p-3"><strong className="text-sm text-ink">3. Activa cuando esté listo</strong><p className="mt-1 text-xs leading-5 text-ink-muted">Publicar habilita el producto. Para aparecer en el catálogo web de tortas necesita además un perfil activo, tiempos y receta en Producción.</p></li>
                </ol>
                <p className="mt-3 rounded-field bg-white px-3 py-2 text-xs leading-5 text-ink-muted"><strong>Estados y efecto:</strong> Borrador aún no se vende; Publicado lo habilita en los canales donde esté configurado; Retirado deja de ofrecerse en todas las sucursales; Archivado se oculta de la lista habitual y se puede consultar o restaurar desde «Archivados». «Agotado» se configura dentro de la ficha y afecta solo a la cocina elegida. Crear o editar una ficha no la publica automáticamente.</p>
                <p className="mt-2 text-xs leading-5 text-ink-muted"><strong>Cómo se relaciona:</strong> Compras registra la adquisición de insumos; Inventario controla sus cantidades; este Catálogo define qué productos se ofrecen y a qué precio; Pedidos usa la oferta vigente y Cocina prepara los pedidos recibidos. Producción conecta las recetas y tiempos de preparación; los productos preparados se conectan con existencias de producto terminado.</p>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 border-t border-brand-200 pt-3 text-xs font-bold">
                  {canAny(PERM.KITCHEN_READ, PERM.KITCHEN_OPERATE, PERM.CATALOG_CUSTOMIZATION_WRITE) && <Link className="text-brand-700 hover:underline" to={ROUTES.adminCakes}>Abrir Producción →</Link>}
                  {can(PERM.PROCUREMENT_READ) && <Link className="text-brand-700 hover:underline" to={ROUTES.adminProcurement}>Ver Compras →</Link>}
                  {can(PERM.INVENTORY_READ) && <Link className="text-brand-700 hover:underline" to={ROUTES.adminInventory}>Ver insumos →</Link>}
                  {can(PERM.ORDER_READ) && <Link className="text-brand-700 hover:underline" to={ROUTES.adminOrders}>Ver Pedidos →</Link>}
                  {can(PERM.KITCHEN_READ) && <Link className="text-brand-700 hover:underline" to={ROUTES.adminKitchen}>Ver Cocina →</Link>}
                  {can(PERM.CATALOG_CUSTOMIZATION_WRITE) && <Link className="text-brand-700 hover:underline" to={ROUTES.adminBuilder}>Configurar opciones del constructor →</Link>}
                  <Link className="text-brand-700 hover:underline" to={ROUTES.menu}>Ver catálogo como cliente →</Link>
                </div>
              </FormSection>
            </>
          )}
        </div>
      </ResponsiveSectionNav>

      <Modal
        isOpen={isCreatingCategory}
        onClose={() => void closeCreateCategory()}
        title={editingCategoryId ? 'Editar categoría' : 'Nueva categoría'}
        description="Administra la familia, el nombre, el orden, el estado y la imagen que identifican esta categoría."
        icon={Tags}
        eyebrow="Gestión de catálogo"
        maxWidth="md"
        fullScreenAt="md"
        disableBackdropClose
        actions={
          <>
            <Button
              variant="outline"
              disabled={isSaving}
              onClick={() => void closeCreateCategory()}
            >
              Cancelar
            </Button>
            <Button isLoading={isSaving} onClick={() => void handleCreateCategory()}>
              {editingCategoryId ? 'Guardar cambios' : 'Crear categoría'}
            </Button>
          </>
        }
      >
        <div className="mb-4 rounded-card border border-brand-200 bg-brand-50 p-3 text-xs leading-5 text-brand-800">
          <strong>¿Para qué sirve?</strong> Agrupa productos en el catálogo. Su imagen ayuda a reconocer el grupo, pero la categoría solo aparece públicamente cuando contiene productos publicados.
        </div>
        <FormStack spacing={3}>
          <Input
            label="Nombre"
            value={categoryName}
            onChange={(event) => {
              setCategoryName(event.target.value);
              setCategoryError('');
            }}
            placeholder="Tortas de temporada"
            error={categoryError}
            hint="Aparecerá en el catálogo web cuando contenga productos publicados y esté activa."
          />
        </FormStack>
        <FormGrid className="mt-4" minColumnWidth={180}>
          <Select
            id="category-family"
            label="Tipo de producto de la categoría"
            value={categoryProfile}
            onChange={(event) => { const next = event.target.value as ProductProfile; setCategoryProfile(next); setCategoryFamily(PROFILE_FAMILIES[next]); }}
            hint="Todos los productos de esta categoría usan este tipo. Para cambiarlo, sus productos deben ser compatibles."
          >
            {Object.entries(PRODUCT_PROFILES).map(([value, label]) => (
              <SelectOption key={value} value={value}>{label}</SelectOption>
            ))}
          </Select>
          <Input
            label="Orden"
            type="number"
            min="0"
            max="10000"
            step="1"
            value={categorySortOrder}
            onChange={(event) => {
              setCategorySortOrder(event.target.value);
              setCategoryError('');
            }}
            hint="Las categorías con menor número aparecen primero."
          />
          <Select
            id="category-status"
            label="Estado"
            value={categoryIsActive ? 'ACTIVE' : 'INACTIVE'}
            onChange={(event) => setCategoryIsActive(event.target.value === 'ACTIVE')}
          >
            <SelectOption value="ACTIVE">Activa</SelectOption>
            <SelectOption value="INACTIVE">Inactiva</SelectOption>
          </Select>
        </FormGrid>
        <div className="mt-4">
          <MediaPicker
            label="Imagen de la categoría (opcional)"
            value={categoryImageUrl}
            altText={editingCategoryId ? meta?.categories.find((category) => category.id === editingCategoryId)?.name ?? '' : categoryName}
            category="categories"
            imagePurpose="category"
            subjectName={editingCategoryId ? meta?.categories.find((category) => category.id === editingCategoryId)?.name ?? '' : categoryName}
            aspect={4 / 3}
            hint="Puedes subir una foto, elegirla de la biblioteca o generar una propuesta con IA. Revisa que represente los productos de este grupo."
            onChange={(image) => setCategoryImageUrl(image.url)}
          />
        </div>
      </Modal>
    </div>
  );
};

const CatalogStat = ({
  icon: Icon,
  label,
  value,
  tone = 'default',
  onClick,
  active = false,
}: {
  icon: typeof Package;
  label: string;
  value: number;
  tone?: 'default' | 'brand' | 'warning';
  onClick: () => void;
  active?: boolean;
}) => (
  <button
    type="button"
    onClick={onClick}
    aria-pressed={active}
    aria-label={`Mostrar ${label.toLowerCase()}: ${value}`}
    className={cn(
      'flex items-center gap-3 rounded-card border p-3.5 text-left transition hover:shadow-e2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700',
      tone === 'brand' && 'border-brand-200 bg-brand-50/55',
      tone === 'warning' && 'border-amber-200 bg-amber-50/60',
      tone === 'default' && 'border-line bg-white',
      active && 'ring-2 ring-brand-500',
    )}
  >
    <span
      className={cn(
        'grid size-9 shrink-0 place-items-center rounded-card',
        tone === 'brand' && 'bg-brand-700 text-white',
        tone === 'warning' && 'bg-amber-500 text-white',
        tone === 'default' && 'bg-surface-muted text-brand-700',
      )}
    >
      <Icon className="size-4" />
    </span>
    <div className="min-w-0">
      <p className="text-lg font-black leading-none text-ink">{value}</p>
      <p className="mt-1 truncate text-label font-semibold text-ink-muted">{label}</p>
    </div>
  </button>
);

export default CatalogPage;
