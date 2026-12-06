import { createHash } from 'node:crypto';
import { Op, type Transaction } from 'sequelize';
import { Product, ProductVariant, CakeProductProfile, Category, ProductCustomizationGroup, CustomizationGroup, CustomizationOption, BuilderRelease, BranchOptionAvailability, OptionIncompatibility } from '@database/models';
import { customerDetailsFor } from '../catalog/customerDetails';

type SourceOption = Partial<CustomizationOption> & { id: number; name: string; branchAvailability?: Array<{ branchId: number; isAvailable: boolean; priceOverride: number | null; availableFrom: string | Date | null; availableUntil: string | Date | null }>; incompatibleWith?: number[] };
type SourceGroup = { id: number; name: string; description?: string | null; variantId?: number | null; minSelection: number; maxSelection: number; freeQuantity: number; sortOrder?: number; isActive?: boolean; options: SourceOption[] };
const isCatalogCakeChoice = (name: string) => {
  const normalized = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('es');
  return ['relleno', 'rellenos', 'adicional', 'adicionales'].includes(normalized)
    || normalized.includes('experien')
    || normalized.includes('invitaci');
};

/** Lee las opciones publicadas del mismo producto que resuelve la entrada «Crea tu torta». */
export const cakeOptionDefaultsService = {
  async read(target: Product, transaction?: Transaction) {
    if (target.family !== 'CAKE' || target.preparationMode !== 'MADE_TO_ORDER') return null;
    const source = await Product.findOne({
      where: { family: 'CAKE', preparationMode: 'MADE_TO_ORDER', type: 'CUSTOMIZABLE', catalogOptionsManaged: false, status: 'ACTIVE', id: { [Op.ne]: target.id } },
      include: [
        { model: CakeProductProfile, as: 'cakeProfile', required: true, where: { isActive: true, saleMode: 'SEMI_CUSTOM' } },
        { model: Category, as: 'category', required: true, where: { isActive: true } },
      ],
      order: [['isFeatured', 'DESC'], ['id', 'ASC']], transaction,
    });
    if (!source) return null;
    const release = await BuilderRelease.findOne({ where: { productId: source.id }, order: [['version', 'DESC']], transaction });
    let groups: SourceGroup[];
    const links = await ProductCustomizationGroup.findAll({ where: { productId: source.id, isActive: true }, include: [{ model: CustomizationGroup, as: 'group', where: { isActive: true }, include: [{ model: CustomizationOption, as: 'options' }] }], order: [['sortOrder', 'ASC'], ['id', 'ASC']], transaction });
    const linkedGroups: SourceGroup[] = links.flatMap(link => {
      const group = link.get('group') as CustomizationGroup | undefined;
      if (!group) return [];
      return [{ id: group.id, name: group.name, description: group.description, variantId: link.variantId, minSelection: link.minSelectionOverride ?? group.minSelection, maxSelection: link.maxSelectionOverride ?? group.maxSelection, freeQuantity: link.freeQuantityOverride ?? group.freeQuantity, sortOrder: link.sortOrder, options: (group.options ?? []).map(option => option.get({ plain: true }) as SourceOption) }];
    });
    const snapshotGroups = Array.isArray(release?.snapshotJson.groups)
      ? release.snapshotJson.groups as SourceGroup[]
      : [];
    const snapshotKeys = new Set(snapshotGroups.map(group => `${group.id}:${group.variantId ?? 'shared'}`));
    // Las migraciones pueden añadir grupos gestionables después de la última
    // publicación. Conserva la versión publicada y agrega solo enlaces activos
    // que todavía no estén representados en esa instantánea.
    const missingLinkedGroups = linkedGroups.filter(group => !snapshotKeys.has(`${group.id}:${group.variantId ?? 'shared'}`));
    groups = snapshotGroups.length ? [...snapshotGroups, ...missingLinkedGroups] : linkedGroups;
    // El sabor pertenece a la torta de catálogo; solo se ofrecen extras opcionales.
    groups = groups.filter(group => group.isActive !== false && isCatalogCakeChoice(group.name));
    const ids = groups.flatMap(group => group.options.map(option => option.id));
    if (!ids.length) return null;
    const live = await CustomizationOption.findAll({ where: { id: { [Op.in]: ids }, status: 'ACTIVE' }, transaction });
    const liveById = new Map(live.map(option => [option.id, option]));
    const branchRows = await BranchOptionAvailability.findAll({ where: { optionId: { [Op.in]: ids } }, order: [['branchId', 'ASC']], transaction });
    const incompatibilities = await OptionIncompatibility.findAll({ where: { [Op.or]: [{ optionId: { [Op.in]: ids } }, { incompatibleOptionId: { [Op.in]: ids } }] }, transaction });
    const sourceVariants = await ProductVariant.findAll({ where: { productId: source.id, isActive: true }, order: [['isDefault', 'DESC'], ['id', 'ASC']], transaction });
    const variants = await ProductVariant.findAll({ where: { productId: target.id, isActive: true }, order: [['sortOrder', 'ASC'], ['id', 'ASC']], transaction });
    const normalized = groups.filter(group => group.isActive !== false).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.id - b.id).map(group => ({
      ...group, minSelection: 0,
      options: group.options.filter(option => option.status !== 'INACTIVE' && liveById.has(option.id)).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.id - b.id).map(option => {
        const current = liveById.get(option.id)!;
        const publishedBranches = option.branchAvailability;
        const liveBranches = branchRows.filter(row => row.optionId === option.id);
        const inheritedBranches = publishedBranches
          ? [...publishedBranches.map(row => ({ ...row, isAvailable: row.isAvailable && liveBranches.find(live => live.branchId === row.branchId)?.isAvailable !== false })), ...liveBranches.filter(row => !row.isAvailable && !publishedBranches.some(branch => branch.branchId === row.branchId)).map(row => ({ branchId: row.branchId, isAvailable: false, priceOverride: null, availableFrom: null, availableUntil: null }))]
          : liveBranches.map(row => ({ branchId: row.branchId, isAvailable: row.isAvailable, priceOverride: row.priceOverride === null ? null : Number(row.priceOverride), availableFrom: row.availableFrom, availableUntil: row.availableUntil }));
        return {
          sourceOptionId: option.id, name: option.name, priceDelta: Number(option.priceDelta ?? current.priceDelta), chargeAlways: option.chargeAlways ?? current.chargeAlways,
          maxPerItem: option.maxPerItem ?? current.maxPerItem, inventoryItemId: current.inventoryItemId, consumptionQuantity: Number(current.consumptionQuantity), cakeScaleWithServings: option.cakeScaleWithServings ?? current.cakeScaleWithServings,
          metadata: {
            ingredientId: current.ingredientId, description: option.description ?? current.description, imageUrl: option.imageUrl ?? current.imageUrl, imageAlt: option.imageAlt ?? current.imageAlt, imagePosition: option.imagePosition ?? current.imagePosition,
            dietaryTags: option.dietaryTags ?? current.dietaryTags,  spiceLevel: option.spiceLevel ?? current.spiceLevel,
            calories: Number(current.calories), protein: Number(current.protein), carbs: Number(current.carbs), fat: Number(current.fat), productionMinutesJson: current.productionMinutesJson,
          },
          branchAvailability: inheritedBranches,
          incompatibilities: Array.isArray(option.incompatibleWith)
            ? option.incompatibleWith.map(id => ({ optionId: id, reason: null as string | null }))
            : incompatibilities.filter(row => row.optionId === option.id || row.incompatibleOptionId === option.id).map(row => ({ optionId: row.optionId === option.id ? row.incompatibleOptionId : row.optionId, reason: row.reason })).sort((a, b) => a.optionId - b.optionId),
        };
      }),
    }));
    const revision = createHash('sha256').update(JSON.stringify({ productId: source.id, releaseId: release?.id ?? null, groups: normalized })).digest('hex');
    const suggestions = variants.flatMap(variant => {
      const matching = sourceVariants.find(row => Number(row.servingSize) === Number(variant.servingSize) && row.servingUnit === variant.servingUnit)
        ?? sourceVariants[0];
      return normalized.filter(group => group.variantId == null || group.variantId === matching?.id).map(group => ({
        sourceGroupId: group.id, variantId: variant.id, name: group.name, description: group.description ?? null, purpose: 'OPTION' as const, minSelection: group.minSelection, maxSelection: group.maxSelection, freeQuantity: group.freeQuantity,
        options: group.options.map(({ metadata, branchAvailability, incompatibilities, ...option }) => option),
      }));
    });
    if (suggestions.some(group => !group.options.length || group.options.length > 30 || group.options.reduce((sum, option) => sum + option.maxPerItem, 0) < group.minSelection)) return null;
    if (!suggestions.length || suggestions.length > 20) return null;
    return { source: { productId: source.id, name: source.name, revision }, customerDetailsJson: customerDetailsFor(source), groups: suggestions, optionMetadata: normalized.flatMap(group => group.options) };
  },
};
