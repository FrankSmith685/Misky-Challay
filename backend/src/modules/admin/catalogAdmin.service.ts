import { Op, type Transaction } from 'sequelize';
import { customerDetailsFor, validateCustomerDetails, type CustomerDetails } from '../catalog/customerDetails';
import {

  BranchProductAvailability,
  Category,
  DietaryTag,
  Product,

  ProductDietaryTag,
  ProductVariant,
  CakeProductProfile,
  CustomizationGroup,
  CustomizationOption,
  Recipe,
  RecipeItem,
  InventoryItem,
  Branch,
  ProductCustomizationGroup,
  ProductReview,
  OrderItem,
  CakeDesignRequest,
  sequelize,
} from '@database/models';
import { PRODUCT_STATUS, type ProductStatus, type ProductFamily, type PreparationMode } from '@database/models/product.model';
import { PRODUCT_TYPE, type ProductType } from '@config/constants';
import { ApiError } from '@shared/errors/ApiError';
import { availabilityAlertsService } from '@modules/catalog/availabilityAlerts.service';
import { logger } from '@config/logger';

import { SALE_FORMATS, type SaleFormat } from '@database/models/productVariant.model';
import { PROFILE_FAMILIES, profileFor, presentationContent, validatePresentation, validateCategoryProfile, type ProductProfile, type Presentation } from '../catalog/productProfiles';
import { assortmentFor } from '../catalog/productChoices';
import { isGroupedSaleFormat } from '../catalog/saleFormats';
import { resolveCakeCustomServings } from '../cakes/cakeCustomServings';
import { cakePresentationsSchema, type CatalogCakeSize } from './catalogCakeSizes';

const assertSaleContent = (format: SaleFormat | null | undefined, size: number | null | undefined, unit: string | null | undefined) => {
  if (!format) return; // Los registros anteriores conservan su significado.
  if (!SALE_FORMATS.includes(format)) throw ApiError.unprocessable('Elige un formato de venta válido.');
  if (['cajas', 'paquetes', 'bandejas', 'bolsas'].includes(unit ?? '')) throw ApiError.unprocessable('El envase es el formato de venta. Indica su contenido en unidades, peso o volumen.');
  if (isGroupedSaleFormat(format) && (!(Number(size) > 0) || !unit)) {
    throw ApiError.unprocessable('Indica cuánto contiene cada caja, pack, bandeja o bolsa y su medida.');
  }
};

/**
 * CATALOGO desde el panel (M04 / seccion 9.7).
 *
 * Cada operacion es independiente para que los permisos puedan serlo tambien.
 */

const slugify = (value: string): string =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const assertFinishedRecipe = async (recipeId: number, yieldQuantity = 1, transaction?: Transaction) => {
  const lines = await RecipeItem.findAll({ where: { recipeId }, transaction });
  const itemIds = [...new Set(lines.map((line) => line.inventoryItemId))];
  const finished = await InventoryItem.count({ where: { id: { [Op.in]: itemIds }, itemType: 'FINISHED_PRODUCT', isActive: true }, transaction });
  if (!itemIds.length || finished !== itemIds.length) throw ApiError.unprocessable('Para venta de productos preparados, conecta la receta con artículos de Inventario clasificados como Producto terminado');
  if (!Number.isInteger(yieldQuantity) || yieldQuantity < 1 || lines.some(line => !Number.isFinite(Number(line.quantity)) || Number(line.quantity) <= 0
    || !Number.isFinite(Number(line.wastePercent)) || Number(line.wastePercent) < 0 || Number(line.wastePercent) > 100
    || Math.round(Number(line.quantity) * (1 + Number(line.wastePercent) / 100) / yieldQuantity * 100) <= 0)) {
    throw ApiError.unprocessable('Revisa la equivalencia de Inventario: cada presentación debe descontar una cantidad válida de producto terminado.');
  }
};

export const catalogAdminService = {
  async health() {
    const rows = await Product.findAll({
      attributes: ['id', 'status', 'imageUrl'],
      include: [{ model: ProductVariant, as: 'variants', attributes: ['id', 'isActive'] }],
    });
    return {
      total: rows.length,
      active: rows.filter((row) => row.status === PRODUCT_STATUS.ACTIVE).length,
      drafts: rows.filter((row) => row.status === PRODUCT_STATUS.DRAFT).length,
      inactive: rows.filter((row) => row.status === PRODUCT_STATUS.INACTIVE).length,
      withoutImage: rows.filter((row) => !row.imageUrl).length,
      withoutActiveVariant: rows.filter((row) => !(row.variants ?? []).some((variant) => variant.isActive)).length,
    };
  },
  /** Listado del panel: incluye borradores e inactivos (a diferencia del menu publico). */
  async listProducts(filters: { search?: string; categoryId?: number; status?: string; archived?: boolean }) {
    const where: Record<string, unknown> = {};

    if (filters.categoryId) where.categoryId = filters.categoryId;
    if (filters.status) where.status = filters.status;
    if (filters.search) where.name = { [Op.like]: `%${filters.search}%` };
    if (filters.archived) where.deletedAt = { [Op.not]: null };

    const products = await Product.findAll({
      where,
      paranoid: !filters.archived,
      include: [
        {
          model: ProductVariant,
          as: 'variants',
          required: false,
          include: [],
        },
        { model: Category, as: 'category', attributes: ['id', 'name'] },
        { model: CakeProductProfile, as: 'cakeProfile', attributes: ['isActive', 'saleMode', 'minLeadHours'], required: false },
        { model: DietaryTag, as: 'dietaryTags', through: { attributes: [] } },

      ],
      order: [
        ['sortOrder', 'ASC'],
        ['name', 'ASC'],
      ],
    });

    return products.map((product) => ({
      id: product.id,
      name: product.name,
      slug: product.slug,
      description: product.description,
      type: product.type,
      catalogOptionsManaged: Boolean(product.catalogOptionsManaged),
      customerDetailsJson: product.customerDetailsJson ?? null,
      family: product.family,
      productProfile: profileFor(product),
      linkedProductId: product.linkedProductId,
      preparationMode: product.preparationMode,
      status: product.status,
      archivedAt: product.deletedAt,

      isFeatured: product.isFeatured,
      imageUrl: product.imageUrl,
      imageAlt: product.imageAlt,
      version: product.version,
      category: product.get('category') as { id: number; name: string } | undefined,
      cakeProfile: (() => {
        const profile = product.get('cakeProfile') as CakeProductProfile | undefined;
        return profile ? { isActive: profile.isActive, saleMode: profile.saleMode, minLeadHours: profile.minLeadHours } : null;
      })(),
      variants: (product.variants ?? []).map((variant) => ({
        id: variant.id,
        name: variant.name,
        sku: variant.sku,
        basePrice: Number(variant.basePrice),
          servingSize: variant.servingSize === null ? (product.family === 'CAKE' ? null : 1) : Number(variant.servingSize),
        servingUnit: variant.servingUnit,
        saleFormat: variant.saleFormat,
        presentationJson: variant.presentationJson,
        isDefault: variant.isDefault,
        isActive: variant.isActive,
        version: variant.version,
      })),
      dietaryTags: ((product.get('dietaryTags') as DietaryTag[] | undefined) ?? []).map((tag) => ({
        id: tag.id,
        code: tag.code,
        name: tag.name,
      })),

    }));
  },

  /** Crea el producto con su primera variante (un producto sin variante no se puede vender). */
  async createProduct(input: {
    customerDetailsJson?: CustomerDetails | null;
    name: string;
    categoryId: number;
    type: ProductType;
    family?: ProductFamily;
    productProfile?: ProductProfile;
    linkedProductId?: number | null;
    preparationMode?: PreparationMode;
    minLeadHours?: number;
    servingSize?: number | null;
    servingUnit?: string;
    saleFormat?: SaleFormat | null;
    presentationJson?: Presentation | null;
    description?: string;
    imageUrl?: string | null;
    imageAlt?: string | null;
    variantName: string;
    basePrice: number;
    cakePresentations?: CatalogCakeSize[];
    cakeQuoteEnabled?: boolean;
  }) {
    if (!input.presentationJson) assertSaleContent(input.saleFormat, input.servingSize, input.servingUnit);
    const slug = slugify(input.name);
    const category = await Category.findOne({ where: { id: input.categoryId, isActive: true } });
    if (!category) throw ApiError.unprocessable('Elige una categoría activa');
    const productProfile = input.productProfile ?? profileFor(category);
    validateCategoryProfile(category, productProfile);
    const family = input.productProfile || category.productProfile ? PROFILE_FAMILIES[productProfile] : category.family;
    if (input.family !== undefined && input.family !== family) throw ApiError.unprocessable('La familia debe coincidir con el tipo de producto seleccionado');
    if ((input.cakePresentations || input.cakeQuoteEnabled !== undefined) && productProfile !== 'CAKE') throw ApiError.unprocessable('Los tamaños de torta corresponden a las categorías de tortas.');
    if (input.cakeQuoteEnabled && input.preparationMode === 'READY_STOCK') throw ApiError.unprocessable('Las solicitudes a medida corresponden a tortas por encargo.');
    const sizes = input.cakePresentations === undefined ? undefined : cakePresentationsSchema.safeParse(input.cakePresentations);
    if (sizes && !sizes.success) throw ApiError.unprocessable(sizes.error.issues[0].message);
    validatePresentation(productProfile, input.presentationJson, input.saleFormat);
    if (input.presentationJson) Object.assign(input, presentationContent(productProfile, input.presentationJson, input.saleFormat));
    assertSaleContent(input.saleFormat, input.servingSize, input.servingUnit);
    if (input.linkedProductId && !await Product.findByPk(input.linkedProductId)) throw ApiError.unprocessable('El producto relacionado no existe');
    if (input.preparationMode === 'READY_STOCK' && input.type !== 'FIXED') throw ApiError.unprocessable('Los productos listos para venta se ofrecen sin personalización');
    validateCustomerDetails({ family, preparationMode: input.preparationMode }, input.customerDetailsJson);

    const existing = await Product.findOne({ where: { slug }, paranoid: false });
    if (existing) throw ApiError.conflict(existing.deletedAt
      ? 'Ya existe un producto archivado con ese nombre. Restáuralo desde Archivados.'
      : 'Ya existe un producto con ese nombre');

    return sequelize.transaction(async (transaction) => {
      const product = await Product.create(
        {
          name: input.name,
          slug,
          categoryId: input.categoryId,
          type: input.type,
          family,
          productProfile,
          linkedProductId: input.linkedProductId ?? null,
          customerDetailsJson: input.customerDetailsJson ?? null,
          preparationMode: input.preparationMode ?? 'MADE_TO_ORDER',
          description: input.description ?? null,
          // Nace como BORRADOR: publicarlo es un permiso aparte (catalog.product.publish).
          status: PRODUCT_STATUS.DRAFT,
          imageUrl: input.imageUrl ?? null,
          imageAlt: input.imageAlt?.trim() || input.name.trim(),
          sortOrder: 0,
        },
        { transaction },
      );

      const isCake = family === 'CAKE';

      const initialVariants = sizes?.success ? [...sizes.data].sort((a, b) => a.servings - b.servings).map(size => ({
        name: size.name, basePrice: size.basePrice, servingSize: size.servings, servingUnit: 'porciones', saleFormat: 'UNIT' as const,
        presentationJson: { kind: 'WHOLE' as const, unitsPerSale: 1, servings: size.servings, flavor: '' },
      })) : [{ name: input.variantName, basePrice: input.basePrice, servingSize: input.servingSize ?? (isCake ? null : 1),
        servingUnit: input.servingUnit ?? (isCake ? 'porciones' : 'unidades'), saleFormat: input.saleFormat ?? null, presentationJson: input.presentationJson ?? null }];
      const createdVariants: ProductVariant[] = [];
      for (const [index, initial] of initialVariants.entries()) createdVariants.push(await ProductVariant.create(
        {
          productId: product.id,
          ...initial,
          sku: `${slug.toUpperCase().slice(0, 20)}-${product.id}${index ? `-${index + 1}` : ''}`,
          isDefault: index === 0,
        },
        { transaction },
      ));

      const largest = createdVariants.at(-1)!;
      const minServings = Math.min(500, Math.max(2, Number(largest.servingSize || 20) + 1));

      await CakeProductProfile.create({ productId: product.id, saleMode: input.type === 'CUSTOMIZABLE' ? 'SEMI_CUSTOM' : 'STANDARD',
        ...(isCake && product.preparationMode === 'MADE_TO_ORDER' ? { customServingsJson: { enabled: false, quoteEnabled: input.cakeQuoteEnabled ?? true,
          baseVariantId: largest.id, minServings, maxServings: Math.max(60, minServings), pricePerExtraServing: 0 } } : {}),
        minLeadHours: product.preparationMode === 'READY_STOCK' ? 0 : (input.minLeadHours ?? 24), baseEffortJson: {}, stationOffsetsJson: {}, isActive: true }, { transaction });
      return product;
    });
  },

  /** Duplica una ficha como borrador para acelerar altas de productos similares. */
  async duplicateProduct(productId: number) {
    return sequelize.transaction(async (transaction) => {
      const source = await Product.findByPk(productId, {
        include: [{ model: ProductVariant, as: 'variants' }],
        transaction,
      });
      if (!source) throw ApiError.notFound('Producto no encontrado');
      const category = await Category.findByPk(source.categoryId, { transaction });
      if (!category || !category.isActive) throw ApiError.unprocessable('Elige una categoría activa antes de duplicar el producto');
      validateCategoryProfile(category, profileFor(source));
      const baseSlug = `${source.slug}-copia`;
      let slug = baseSlug.slice(0, 120);
      let suffix = 2;
      while (await Product.findOne({ where: { slug }, paranoid: false, transaction })) {
        const ending = `-${suffix++}`;
        slug = `${baseSlug.slice(0, 120 - ending.length)}${ending}`;
      }
      const product = await Product.create(
        {
          categoryId: source.categoryId,
          type: source.type,
          family: source.family,
          productProfile: source.productProfile,
          customerDetailsJson: source.customerDetailsJson ?? null,
          linkedProductId: source.linkedProductId,
          preparationMode: source.preparationMode,
          name: `${source.name} (copia)`.slice(0, 120),
          slug,
          description: source.description,
          imageUrl: source.imageUrl,
          imageAlt: source.imageAlt,
          status: PRODUCT_STATUS.DRAFT,
          isFeatured: false,
          sortOrder: source.sortOrder,

        },
        { transaction },
      );
      for (const [index, variant] of (source.variants ?? []).entries()) {
        await ProductVariant.create(
          {
            productId: product.id,
            name: variant.name,
            sku: `${slug.toUpperCase().slice(0, 45)}-V${index + 1}`,
            basePrice: variant.basePrice,
            servingSize: variant.servingSize,
            servingUnit: variant.servingUnit,
            saleFormat: variant.saleFormat,
            presentationJson: variant.presentationJson,
            isDefault: index === 0,
            isActive: false,
            sortOrder: variant.sortOrder,
          },
          { transaction },
        );
      }
      const sourceProfile = await CakeProductProfile.findByPk(source.id, { transaction });
      if (sourceProfile) {
        await CakeProductProfile.create({
          productId: product.id,
          saleMode: sourceProfile.saleMode,
          minLeadHours: source.preparationMode === 'READY_STOCK' ? 0 : sourceProfile.minLeadHours,
          baseEffortJson: sourceProfile.baseEffortJson,
          stationOffsetsJson: sourceProfile.stationOffsetsJson,
          customServingsJson: sourceProfile.customServingsJson,
          isActive: false,
        }, { transaction });
      }
      return product;
    });
  },

  async getProductOrFail(productId: number, transaction?: Transaction) {
    const product = await Product.findByPk(productId, { transaction });
    if (!product) throw ApiError.notFound('Producto no encontrado');
    return product;
  },

  /** Datos comerciales del producto (nombre, descripcion, categoria, destacado). */
  async updateProduct(
    productId: number,
    input: {
      name?: string;
      description?: string | null;
      categoryId?: number;
      family?: ProductFamily;
      productProfile?: ProductProfile;
      linkedProductId?: number | null;
      preparationMode?: PreparationMode;
      isFeatured?: boolean;
      imageUrl?: string | null;
      imageAlt?: string | null;
      expectedVersion?: number;
      presentations?: Array<{ id: number; expectedVersion: number; name: string; basePrice: number; saleFormat?: SaleFormat | null; presentationJson: Presentation }>;
    },
  ) {
    return sequelize.transaction(async (transaction) => {
      const product = await Product.findByPk(productId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!product) throw ApiError.notFound('Producto no encontrado');
      if (input.expectedVersion !== undefined && product.version !== input.expectedVersion)
        throw ApiError.conflict('El producto cambió. Actualiza la ficha antes de guardar.');
      if (((input.family !== undefined && input.family !== product.family) || (input.productProfile !== undefined && input.productProfile !== profileFor(product)) || (input.preparationMode !== undefined && input.preparationMode !== product.preparationMode)) && product.status === PRODUCT_STATUS.ACTIVE) {
        throw ApiError.unprocessable('Retira primero el producto para cambiar su familia o forma de preparación; revisa su receta antes de publicarlo de nuevo');
      }
      const category = input.categoryId !== undefined
        ? await Category.findOne({ where: { id: input.categoryId, isActive: true }, transaction })
        : await Category.findByPk(product.categoryId, { transaction });
      if (!category) throw ApiError.unprocessable('Elige una categoría activa');
      const categoryChanged = input.categoryId !== undefined && input.categoryId !== product.categoryId;
      const categoryProfile = profileFor(category);
      if (input.productProfile) validateCategoryProfile(category, input.productProfile);
      const productProfile = categoryChanged ? categoryProfile : input.productProfile ?? profileFor(product);
      validateCategoryProfile(category, productProfile);
      const family = input.productProfile || product.productProfile || category.productProfile ? PROFILE_FAMILIES[productProfile] : category.family;
      const profileChanged = productProfile !== profileFor(product);
      if (profileChanged && product.status === PRODUCT_STATUS.ACTIVE) throw ApiError.unprocessable('Retira primero el producto para cambiar su categoría y tipo; revisa sus presentaciones antes de publicarlo de nuevo');
      if (input.family !== undefined && input.family !== family) throw ApiError.unprocessable('La familia debe coincidir con el tipo de producto seleccionado');
      if (input.linkedProductId && (input.linkedProductId === productId || !await Product.findByPk(input.linkedProductId, { transaction }))) throw ApiError.unprocessable('Elige otro producto existente como relacionado');
      if (input.presentations && !profileChanged) throw ApiError.unprocessable('La revisión conjunta de presentaciones corresponde a un cambio de tipo de producto.');
      const variants = profileChanged ? await ProductVariant.findAll({ where: { productId }, order: [['id', 'ASC']], transaction, lock: transaction.LOCK.UPDATE }) : [];
      if (profileChanged) {
        const supplied = input.presentations ?? [];
        if (supplied.length !== variants.length || new Set(supplied.map(row => row.id)).size !== supplied.length || supplied.some(row => !variants.some(variant => variant.id === row.id))) {
          throw ApiError.unprocessable('Revisa y confirma todas las presentaciones al cambiar el tipo de producto.');
        }
        for (const variant of variants) {
          const next = supplied.find(row => row.id === variant.id)!;
          if (next.expectedVersion !== variant.version) throw ApiError.conflict('Una presentación cambió. Actualiza la ficha antes de guardar la categoría.');
          if (!next.name?.trim() || next.name.trim().length < 2 || next.name.trim().length > 80 || !Number.isFinite(next.basePrice) || next.basePrice <= 0 || !next.presentationJson) throw ApiError.unprocessable('Completa el nombre, precio y contenido de cada presentación.');
          validatePresentation(productProfile, next.presentationJson, next.saleFormat !== undefined ? next.saleFormat : variant.saleFormat);
          const format = next.saleFormat !== undefined ? next.saleFormat : variant.saleFormat;
          const content = presentationContent(productProfile, next.presentationJson, format);
          assertSaleContent(format, content.servingSize, content.servingUnit);
        }
      }
      if (input.preparationMode === 'READY_STOCK' && product.preparationMode !== 'READY_STOCK' && product.type !== 'FIXED') throw ApiError.unprocessable('Los productos listos para venta se ofrecen sin personalización');
      if (family !== 'CAKE' || input.preparationMode === 'READY_STOCK' && product.preparationMode !== 'READY_STOCK') {
        const profile = await CakeProductProfile.findByPk(productId, { transaction });
        if (profile?.saleMode === 'ADVANCED' || profile?.customServingsJson?.enabled) throw ApiError.unprocessable('Desactiva las porciones libres o el diseño por cotización antes de cambiar la familia o vender esta torta como producto preparado');
      }
      const before = {
        name: product.name,
        description: product.description,
        categoryId: product.categoryId,
        family: product.family,
        productProfile: product.productProfile,
        preparationMode: product.preparationMode,
        isFeatured: product.isFeatured,
        ...(profileChanged ? { presentations: variants.map(variant => ({ id: variant.id, name: variant.name, basePrice: variant.basePrice, presentationJson: variant.presentationJson })) } : {}),
      };

      if (profileChanged) {
        for (const variant of variants) {
          const next = input.presentations!.find(row => row.id === variant.id)!;
          const format = next.saleFormat !== undefined ? next.saleFormat : variant.saleFormat;
          await variant.update({ name: next.name.trim(), basePrice: next.basePrice, saleFormat: format,
            presentationJson: next.presentationJson, ...presentationContent(productProfile, next.presentationJson, format), version: variant.version + 1 }, { transaction });
        }
        // Se conservan las líneas y tiempos para revisarlos; no se autoriza su uso anterior.
        if (variants.length) await Recipe.update({ isActive: false }, { where: { variantId: { [Op.in]: variants.map(row => row.id) } }, transaction });
        if ((input.preparationMode ?? product.preparationMode) !== 'READY_STOCK') await CakeProductProfile.update({ isActive: false }, { where: { productId }, transaction });
      }

      if (input.name !== undefined) product.name = input.name;
      if (input.description !== undefined) product.description = input.description;
      if (input.categoryId !== undefined) product.categoryId = input.categoryId;
      product.family = family;
      product.productProfile = productProfile;
      if (product.customerDetailsJson) product.customerDetailsJson = customerDetailsFor({ family, preparationMode: input.preparationMode ?? product.preparationMode, customerDetailsJson: product.customerDetailsJson });
      if (input.linkedProductId !== undefined) product.linkedProductId = input.linkedProductId;
      if (input.preparationMode !== undefined) product.preparationMode = input.preparationMode;
      if (input.isFeatured !== undefined) product.isFeatured = input.isFeatured;
      if (input.imageUrl !== undefined) product.imageUrl = input.imageUrl;
      if (input.imageAlt !== undefined) product.imageAlt = input.imageAlt;
      product.version += 1;

      await product.save({ transaction });
      return { product, before };
    });
  },

  /** Publicar / despublicar. Permiso aparte: no todo el que edita puede publicar. */
  async changeStatus(productId: number, status: ProductStatus, expectedVersion?: number) {
    if (status === PRODUCT_STATUS.DRAFT) throw ApiError.conflict('Un producto existente no puede volver a borrador');
    const product = await catalogAdminService.getProductOrFail(productId);
    if (expectedVersion !== undefined && product.version !== expectedVersion)
      throw ApiError.conflict('El producto cambió. Actualiza la ficha antes de publicarlo.');
    const before = { status: product.status };

    if (status === PRODUCT_STATUS.ACTIVE && !await ProductVariant.count({ where: { productId, isActive: true } })) {
      throw ApiError.unprocessable('Activa al menos una presentación con precio antes de publicar el producto');
    }

    if (status === PRODUCT_STATUS.ACTIVE) {
      const category = await Category.findByPk(product.categoryId);
      if (!category || !category.isActive) throw ApiError.unprocessable('Elige una categoría activa antes de publicar el producto');
      validateCategoryProfile(category, profileFor(product));
    }

    const preparationProfile = status === PRODUCT_STATUS.ACTIVE ? await CakeProductProfile.findByPk(productId) : null;
    if (status === PRODUCT_STATUS.ACTIVE && product.preparationMode === 'READY_STOCK' && !preparationProfile) {
      throw ApiError.unprocessable('Completa el perfil de preparación y las conexiones de Inventario antes de publicar este producto preparado.');
    }
    if (status === PRODUCT_STATUS.ACTIVE && preparationProfile) {
      const profile = preparationProfile;
      if (!profile?.isActive || (product.preparationMode !== 'READY_STOCK' && !Object.values(profile.baseEffortJson ?? {}).some((minutes) => Number(minutes) > 0))) {
        throw ApiError.unprocessable('Configura las reglas y tiempos de producción antes de publicar este producto');
      }
      if (product.preparationMode === 'READY_STOCK' && profile.saleMode !== 'STANDARD' && profile.saleMode !== 'SEMI_CUSTOM') throw ApiError.unprocessable('Los productos preparados admiten composiciones de surtido; no diseño por cotización');
      if (product.preparationMode === 'READY_STOCK' && profile.saleMode === 'SEMI_CUSTOM' && !product.catalogOptionsManaged) throw ApiError.unprocessable('Configura los surtidos de productos preparados desde Opciones del cliente');
      const variants = await ProductVariant.findAll({ where: { productId, isActive: true } });
      if (!variants.length) throw ApiError.unprocessable('La torta necesita una presentacion activa');
      for (const variant of variants) {
        validatePresentation(profileFor(product), variant.presentationJson, variant.saleFormat);
        const assortment = product.preparationMode === 'READY_STOCK' && product.type === 'CUSTOMIZABLE' ? await assortmentFor(productId, variant.id) : null;
        if (assortment) {
          if (!assortment.ready) throw ApiError.unprocessable(`Completa las variedades del surtido ${variant.name}`);
          continue;
        }
        const recipe = await Recipe.findOne({ where: { variantId: variant.id, isActive: true } });
        if (!recipe || !await RecipeItem.count({ where: { recipeId: recipe.id } })) {
          throw ApiError.unprocessable(product.preparationMode === 'READY_STOCK'
            ? `Conecta las existencias de la presentación «${variant.name}» con su producto terminado en esta ficha de Catálogo antes de publicar`
            : `Completa la receta de ${variant.name} antes de publicar`);
        }
        if (product.preparationMode === 'READY_STOCK') {
          await assertFinishedRecipe(recipe.id, Number(recipe.yieldQuantity ?? 1));
        }
      }
      if (profile.customServingsJson?.enabled) await resolveCakeCustomServings(productId, profile.customServingsJson.baseVariantId!, profile.customServingsJson.minServings);
      if (profile.saleMode === 'SEMI_CUSTOM') {
        const links = await ProductCustomizationGroup.findAll({ where: { productId, isActive: true }, attributes: ['groupId', 'minSelectionOverride'] });
        if (!links.length) throw ApiError.unprocessable('Conecta al menos un grupo de opciones antes de publicar esta torta personalizable');
        for (const link of links) {
          const group = await CustomizationGroup.findOne({ where: { id: link.groupId, isActive: true } });
          if (product.preparationMode === 'READY_STOCK' && !group?.code.startsWith('CAT-A-')) throw ApiError.unprocessable('Los productos preparados solo admiten grupos de surtido');
          const activeOptions = await CustomizationOption.findAll({ where: { groupId: link.groupId, status: 'ACTIVE' }, attributes: ['maxPerItem'] });
          if (!group || !activeOptions.length || activeOptions.reduce((total, option) => total + option.maxPerItem, 0) < Math.max(1, link.minSelectionOverride ?? group.minSelection)) {
            throw ApiError.unprocessable('Cada grupo de la torta necesita suficientes opciones activas antes de publicar');
          }
        }
      }
      // La publicación depende de la receta, los tiempos y la disponibilidad.
      // La clasificación opcional de ingredientes no bloquea la venta.
    }

    const [updated] = await Product.update({ status, version: product.version + 1 }, { where: { id: productId, version: product.version } });
    if (!updated) throw ApiError.conflict('El producto cambió durante la revisión. Actualiza la ficha antes de publicarlo.');
    product.status = status;
    product.version += 1;

    return { product, before };
  },

  /** El borrado físico solo está permitido para borradores sin trazabilidad. */
  async deleteDraftProduct(productId: number) {
    return sequelize.transaction(async (transaction) => {
      const product = await Product.findByPk(productId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!product) throw ApiError.notFound('Producto no encontrado');
      if (product.status !== PRODUCT_STATUS.DRAFT) {
        throw ApiError.conflict('Solo se pueden eliminar productos que todavía están en borrador');
      }

      const [reviewCount, designRequestCount, orderCount] = await Promise.all([
        ProductReview.count({ where: { productId }, transaction }),
        CakeDesignRequest.count({ where: { productId }, transaction }),
        OrderItem.count({ where: { productId }, transaction }),
      ]);
      if (reviewCount > 0 || designRequestCount > 0 || orderCount > 0) {
        throw ApiError.conflict('Este borrador ya tiene historial asociado. Retíralo del catálogo para conservar la trazabilidad.');
      }

      // El perfil de torta es configuración editable y puede quedar creado
      // durante un alta incompleta; se limpia junto con el borrador.
      await CakeProductProfile.destroy({ where: { productId }, transaction, force: true });
      const deleted = { id: product.id, name: product.name, status: product.status };
      await product.destroy({ transaction, force: true });
      return deleted;
    });
  },

  /** Oculta un producto retirado de las listas sin perder sus relaciones históricas. */
  async archiveProduct(productId: number) {
    return sequelize.transaction(async (transaction) => {
      const product = await Product.findByPk(productId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!product) throw ApiError.notFound('Producto no encontrado');
      if (product.status !== PRODUCT_STATUS.INACTIVE) {
        throw ApiError.conflict('Retira el producto antes de archivarlo');
      }
      const archived = { id: product.id, name: product.name, status: product.status };
      await product.destroy({ transaction });
      return archived;
    });
  },

  /** Recupera la ficha archivada como retirada; nunca vuelve a publicarla. */
  async restoreProduct(productId: number) {
    return sequelize.transaction(async (transaction) => {
      const product = await Product.findByPk(productId, {
        paranoid: false, transaction, lock: transaction.LOCK.UPDATE,
      });
      if (!product) throw ApiError.notFound('Producto no encontrado');
      if (!product.deletedAt || product.status !== PRODUCT_STATUS.INACTIVE) {
        throw ApiError.conflict('Solo se pueden restaurar productos retirados y archivados');
      }
      await product.restore({ transaction });
      return { id: product.id, name: product.name, status: product.status };
    });
  },

  /** PRECIO: cambio sensible, siempre auditado (RN-021). */
  async updateVariant(
    variantId: number,
    input: { name?: string; basePrice?: number; servingSize?: number | null; servingUnit?: string; saleFormat?: SaleFormat | null; presentationJson?: Presentation | null; isActive?: boolean; expectedVersion?: number },
  ) {
    return sequelize.transaction(async transaction => {
      const variant = await ProductVariant.findByPk(variantId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!variant) throw ApiError.notFound('Variante no encontrada');
      if (input.expectedVersion !== undefined && variant.version !== input.expectedVersion)
        throw ApiError.conflict('La presentación cambió. Actualiza la ficha antes de guardar.');

      const effectivePresentation = input.presentationJson !== undefined ? input.presentationJson : variant.presentationJson;
      if (effectivePresentation && (input.presentationJson !== undefined || input.saleFormat !== undefined)) {
        const owner = await Product.findByPk(variant.productId, { transaction });
        if (!owner) throw ApiError.notFound('Producto no encontrado');
        const effectiveFormat = input.saleFormat !== undefined ? input.saleFormat : variant.saleFormat;
        validatePresentation(profileFor(owner), effectivePresentation, effectiveFormat);
        Object.assign(input, presentationContent(profileFor(owner), effectivePresentation, effectiveFormat));
      }

      const format = input.saleFormat !== undefined ? input.saleFormat : variant.saleFormat;
      assertSaleContent(format, input.servingSize !== undefined ? input.servingSize : variant.servingSize, input.servingUnit ?? variant.servingUnit);
      if ((input.servingSize !== undefined && input.servingSize !== Number(variant.servingSize)) || (input.servingUnit !== undefined && input.servingUnit !== variant.servingUnit)
        || (input.saleFormat !== undefined && input.saleFormat !== (variant.saleFormat ?? null))
        || (input.presentationJson !== undefined && JSON.stringify(input.presentationJson) !== JSON.stringify(variant.presentationJson))) {
        const product = await Product.findByPk(variant.productId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!product) throw ApiError.notFound('Producto no encontrado');
        const cakeProfile = await CakeProductProfile.findOne({ where: { productId: product.id, isActive: true }, transaction });
        if (product.preparationMode === 'READY_STOCK') {
          // El contenido cambia la equivalencia; conservar las líneas permite revisarla
          // sin autorizar descuentos de stock con una configuración anterior.
          await Recipe.update({ isActive: false }, { where: { variantId }, transaction });
          await product.update({
            status: product.status === PRODUCT_STATUS.ACTIVE && (variant.isActive || input.isActive === true) ? PRODUCT_STATUS.INACTIVE : product.status,
            version: product.version + 1,
          }, { transaction });
        } else if (product.family === 'CAKE' && product.status === PRODUCT_STATUS.ACTIVE && cakeProfile && variant.isActive) {
          throw ApiError.unprocessable('Desactiva primero esta presentación y actualiza su receta antes de cambiar las porciones');
        }
      }

      if (input.isActive !== undefined && input.isActive !== variant.isActive) {
        const product = await Product.findByPk(variant.productId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!product) throw ApiError.notFound('Producto no encontrado');
        if (product.status === PRODUCT_STATUS.ACTIVE
          && input.isActive === false
          && await ProductVariant.count({ where: { productId: variant.productId, isActive: true }, transaction }) <= 1) {
          throw ApiError.unprocessable('Retira primero el producto o activa otra presentación antes de desactivar la última');
        }
        if (product.status === PRODUCT_STATUS.ACTIVE && input.isActive === true
          && await CakeProductProfile.findOne({ where: { productId: product.id, isActive: true }, transaction })) {
          const assortment = product.preparationMode === 'READY_STOCK' && product.type === 'CUSTOMIZABLE' ? await assortmentFor(product.id, variantId, undefined, transaction) : null;
          if (assortment) {
            if (!assortment.ready) throw ApiError.unprocessable('Completa las variedades de este surtido antes de activar su presentación');
          } else {
            const recipe = await Recipe.findOne({ where: { variantId, isActive: true }, transaction });
            if (!recipe || !await RecipeItem.count({ where: { recipeId: recipe.id }, transaction })) {
              throw ApiError.unprocessable(product.preparationMode === 'READY_STOCK'
                ? 'Conecta las existencias de esta presentación con su producto terminado en esta ficha de Catálogo antes de activarla'
                : 'Completa la receta de esta presentación en Producción de tortas antes de activarla');
            }
            if (product.preparationMode === 'READY_STOCK') await assertFinishedRecipe(recipe.id, Number(recipe.yieldQuantity ?? 1), transaction);
          }
        }
      }

      const before = {
        name: variant.name,
        basePrice: Number(variant.basePrice),
        servingSize: variant.servingSize === null ? null : Number(variant.servingSize),
        servingUnit: variant.servingUnit,
        saleFormat: variant.saleFormat,
        isActive: variant.isActive,
      };

      if (input.name !== undefined) variant.name = input.name;
      if (input.basePrice !== undefined) variant.basePrice = input.basePrice;
      if (input.servingSize !== undefined) {
        variant.servingSize = input.servingSize;
      }
      if (input.servingUnit !== undefined) variant.servingUnit = input.servingUnit;
      if (input.saleFormat !== undefined) variant.saleFormat = input.saleFormat;
      if (input.presentationJson !== undefined) variant.presentationJson = input.presentationJson;
      if (input.isActive !== undefined) variant.isActive = input.isActive;
      variant.version += 1;

      await variant.save({ transaction });
      return { variant, before };
    });
  },

  async addVariant(productId: number, input: { name: string; basePrice: number; servingSize?: number | null; servingUnit?: string; saleFormat?: SaleFormat | null; presentationJson?: Presentation | null }) {
    if (!input.presentationJson) assertSaleContent(input.saleFormat, input.servingSize, input.servingUnit);
    const product = await catalogAdminService.getProductOrFail(productId);

    validatePresentation(profileFor(product), input.presentationJson, input.saleFormat);
    if (input.presentationJson) Object.assign(input, presentationContent(profileFor(product), input.presentationJson, input.saleFormat));
    assertSaleContent(input.saleFormat, input.servingSize, input.servingUnit);

    const count = await ProductVariant.count({ where: { productId } });
    const needsRecipeFirst = product.status === PRODUCT_STATUS.ACTIVE
      && Boolean(await CakeProductProfile.findOne({ where: { productId, isActive: true } }));
    const isCake = product.family === 'CAKE';

    return sequelize.transaction(async (transaction) => {
      const variant = await ProductVariant.create(
        {
          productId,
          name: input.name,
          sku: `${product.slug.toUpperCase().slice(0, 20)}-V${count + 1}`,
          basePrice: input.basePrice,
          isDefault: count === 0,
          isActive: !needsRecipeFirst,
          servingSize: input.servingSize ?? (isCake ? null : 1),
          servingUnit: input.servingUnit ?? (isCake ? 'porciones' : 'unidades'),
          saleFormat: input.saleFormat ?? null,
          presentationJson: input.presentationJson ?? null,
        },
        { transaction },
      );

      return variant;
    });
  },

  /** Etiquetas dietarias: alimentan los filtros del menu. */
  async setDietaryTags(productId: number, tagIds: number[]) {
    const available = await DietaryTag.findAll({ attributes: ['id'] });
    const validIds = new Set(available.map((row) => row.id));
    if (new Set(tagIds).size !== tagIds.length || tagIds.some((id) => !validIds.has(id))) {
      throw ApiError.unprocessable('La selección contiene etiquetas repetidas o inexistentes');
    }

    const before = (await ProductDietaryTag.findAll({ where: { productId } })).map(
      (row) => row.dietaryTagId,
    );

    await sequelize.transaction(async (transaction) => {
      await ProductDietaryTag.destroy({ where: { productId }, transaction });

      for (const dietaryTagId of tagIds) {
        await ProductDietaryTag.create({ productId, dietaryTagId }, { transaction });
      }
    });

    return { before, after: tagIds };
  },

  /** RN-005: sacar un plato del menu de UNA sucursal sin tocar el catalogo global. */
  async setBranchAvailability(
    productId: number,
    branchId: number,
    isAvailable: boolean,
    reason?: string,
  ) {
    await catalogAdminService.getProductOrFail(productId);

    const [row, created] = await BranchProductAvailability.findOrCreate({
      where: { branchId, productId },
      defaults: { branchId, productId, isAvailable, unavailableReason: reason ?? null },
    });

    // Si la fila acaba de nacer, el estado anterior no es el que trae `row` —que
    // ya son los valores nuevos— sino el implicito: sin fila = disponible. La
    // bitacora registraba "de disponible a disponible" en el caso mas comun.
    const before = created
      ? { isAvailable: true, unavailableReason: null }
      : { isAvailable: row.isAvailable, unavailableReason: row.unavailableReason };

    await row.update({ isAvailable, unavailableReason: isAvailable ? null : (reason ?? null) });
    if (isAvailable) {
      void availabilityAlertsService.notifyWaiting(productId, branchId).catch((error) => {
        logger.error(`No se pudieron procesar alertas para producto ${productId} y local ${branchId}`, error);
      });
    }
    return { row, before };
  },

  /**
   * Estado por sucursal del producto.
   *
   * Proyeccion explicita (y no la fila entera) porque esto alimenta el interruptor
   * "Disponible en <cocina>" del panel: sin fila, disponible. Las cocinas que no
   * aparecen aqui no estan retiradas, simplemente nunca se tocaron.
   */
  async listBranchAvailability(productId: number) {
    const [rows, branches] = await Promise.all([
      BranchProductAvailability.findAll({
      where: { productId },
      order: [['branchId', 'ASC']],
      }),
      Branch.findAll({ where: { isActive: true }, attributes: ['id', 'name'], order: [['name', 'ASC']] }),
    ]);
    const byBranch = new Map(rows.map((row) => [row.branchId, row]));
    return branches.map((branch) => {
      const row = byBranch.get(branch.id);
      return {
        branchId: branch.id,
        branchName: branch.name,
        isAvailable: row?.isAvailable ?? true,
        unavailableReason: row?.unavailableReason ?? null,
        updatedAt: row?.updatedAt ?? null,
      };
    });
  },

  // --- Categorias ---
  async listCategories() {
    const [categories, productCounts] = await Promise.all([
      Category.findAll({ order: [['sortOrder', 'ASC']] }),
      Product.findAll({
        attributes: ['categoryId', [sequelize.fn('COUNT', sequelize.col('id')), 'productCount']],
        group: ['categoryId'],
        // A category cannot be removed while it is referenced by a product,
        // even when that product is already archived.
        paranoid: false,
        raw: true,
      }) as unknown as Promise<Array<{ categoryId: number; productCount: string | number }>>,
    ]);

    const countByCategory = new Map(
      productCounts.map((row) => [Number(row.categoryId), Number(row.productCount)]),
    );

    return categories.map((category) => ({
      ...category.toJSON(),
      version: category.version,
      productCount: countByCategory.get(category.id) ?? 0,
    }));
  },

  async createCategory(input: { name: string; family: ProductFamily; productProfile?: ProductProfile; sortOrder?: number; imageUrl?: string | null; isActive?: boolean }) {
    if (input.productProfile && input.family !== PROFILE_FAMILIES[input.productProfile]) throw ApiError.unprocessable('La familia debe coincidir con el tipo de producto de la categoría');
    const name = input.name.trim();
    const slug = slugify(name);
    if (!slug) throw ApiError.badRequest('El nombre de la categoria no es valido');

    const existing = await Category.findOne({ where: { slug } });
    if (existing) throw ApiError.conflict('Ya existe una categoria con ese nombre');

    return Category.create({
      name,
      slug,
      family: input.productProfile ? PROFILE_FAMILIES[input.productProfile] : input.family,
      productProfile: input.productProfile ?? profileFor({ family: input.family }),
      sortOrder: input.sortOrder ?? 0,
      parentId: null,
      description: null,
      imageUrl: input.imageUrl ?? null,
      isActive: input.isActive ?? true,
    });
  },

  async updateCategory(categoryId: number, input: { name?: string; family?: ProductFamily; productProfile?: ProductProfile; isActive?: boolean; sortOrder?: number; imageUrl?: string | null; expectedVersion?: number }) {
    const category = await Category.findByPk(categoryId);
    if (!category) throw ApiError.notFound('Categoria no encontrada');
    if (input.expectedVersion !== undefined && category.version !== input.expectedVersion)
      throw ApiError.conflict('La categoría cambió. Actualiza la pantalla antes de guardar.');

    const nextProfile = input.productProfile ?? (input.family !== undefined && input.family !== category.family ? profileFor({ family: input.family }) : profileFor(category));
    if (input.family !== undefined && input.family !== PROFILE_FAMILIES[nextProfile]) throw ApiError.unprocessable('La familia debe coincidir con el tipo de producto de la categoría');
    if (nextProfile !== profileFor(category)) {
      const products = await Product.findAll({ where: { categoryId }, attributes: ['productProfile', 'family'], paranoid: false });
      if (products.some(product => profileFor(product) !== nextProfile)) throw ApiError.unprocessable('Esta categoría contiene productos de otro tipo. Muévelos a una categoría compatible antes de cambiar su tipo.');
    }

    if (input.name !== undefined) {
      const name = input.name.trim();
      const slug = slugify(name);
      const existing = await Category.findOne({
        where: { slug, id: { [Op.ne]: categoryId } },
        paranoid: false,
      });
      if (existing) throw ApiError.conflict('Ya existe una categoria con ese nombre');
      category.name = name;
      category.slug = slug;
    }
    if (input.family !== undefined || input.productProfile !== undefined) {
      category.productProfile = nextProfile;
      category.family = PROFILE_FAMILIES[nextProfile];
    }
    if (input.isActive !== undefined) category.isActive = input.isActive;
    if (input.sortOrder !== undefined) category.sortOrder = input.sortOrder;
    if (input.imageUrl !== undefined) category.imageUrl = input.imageUrl;
    category.version += 1;

    await category.save();
    return category;
  },

  /** Elimina una categoría solo cuando no conserva productos ni subcategorías. */
  async deleteCategory(categoryId: number) {
    return sequelize.transaction(async (transaction) => {
      const category = await Category.findByPk(categoryId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!category) throw ApiError.notFound('Categoria no encontrada');

      const [productCount, childCount] = await Promise.all([
        Product.count({
          where: { categoryId },
          // Product is paranoid; archived products still keep the FK alive.
          paranoid: false,
          transaction,
        }),
        Category.count({
          where: { parentId: categoryId },
          paranoid: false,
          transaction,
        }),
      ]);

      if (productCount > 0) {
        throw ApiError.conflict(
          `No se puede eliminar «${category.name}» porque tiene ${productCount} producto${productCount === 1 ? '' : 's'} asociado${productCount === 1 ? '' : 's'}. Reasigna esos productos a otra categoría y vuelve a intentarlo.`,
        );
      }
      if (childCount > 0) {
        throw ApiError.conflict('No se puede eliminar una categoria que tiene subcategorias');
      }

      const deleted = { id: category.id, name: category.name };
      // No quedan FKs que conservar, por lo que se elimina tambien la fila
      // archivada y el slug queda disponible para volver a usarlo.
      await category.destroy({ transaction, force: true });
      return deleted;
    });
  },
};

export const PRODUCT_STATUSES = Object.values(PRODUCT_STATUS);
export const PRODUCT_TYPES = Object.values(PRODUCT_TYPE);

export type CatalogAdminService = typeof catalogAdminService;
