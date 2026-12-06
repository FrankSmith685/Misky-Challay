import { randomUUID } from 'node:crypto';
import { Op } from 'sequelize';
import { z } from 'zod';
import { Product, ProductVariant, CustomizationGroup, CustomizationOption, ProductCustomizationGroup, InventoryItem, CakeProductProfile, Recipe, BranchOptionAvailability, OptionIncompatibility, sequelize } from '@database/models';
import { ApiError } from '@shared/errors/ApiError';

import { isPieceUnit } from '../operations/stockProductionRules';
import { isGroupedSaleFormat } from '../catalog/saleFormats';
import { customerDetailsSchema, validateCustomerDetails } from '../catalog/customerDetails';
import { cakeOptionDefaultsService } from './cakeOptionDefaults.service';

export const productChoicesSchema = z.object({ expectedVersion: z.number().int().positive(), customerDetailsJson: customerDetailsSchema.nullable().optional(), templateSource: z.object({ productId: z.number().int().positive(), revision: z.string().regex(/^[a-f0-9]{64}$/) }).optional(), groups: z.array(z.object({
  sourceGroupId: z.number().int().positive().optional(), freeQuantity: z.number().int().min(0).max(1000).optional(), description: z.string().max(255).nullable().optional(),
  id: z.number().int().positive().optional(), variantId: z.number().int().positive(), name: z.string().trim().min(2).max(80),
  purpose: z.enum(['OPTION', 'ASSORTMENT']), minSelection: z.number().int().min(0).max(1000), maxSelection: z.number().int().min(1).max(1000),
  options: z.array(z.object({ id: z.number().int().positive().optional(), sourceOptionId: z.number().int().positive().optional(), chargeAlways: z.boolean().optional(), name: z.string().trim().min(2).max(80), priceDelta: z.number().min(0).max(100000), maxPerItem: z.number().int().min(1).max(1000), inventoryItemId: z.number().int().positive().nullable(), consumptionQuantity: z.number().min(0).max(100000).multipleOf(0.01), cakeScaleWithServings: z.boolean().optional() })).min(1).max(30),
})).max(20).optional() });

export const catalogOptionsService = {
  async defaults(productId: number) {
    const product = await Product.findByPk(productId);
    if (!product) throw ApiError.notFound('Producto no encontrado');
    const template = await cakeOptionDefaultsService.read(product);
    if (!template) return null;
    const { optionMetadata, ...proposal } = template;
    return proposal;
  },
  async read(productId: number) {
    const product = await Product.findByPk(productId);
    if (!product) throw ApiError.notFound('Producto no encontrado');
    const links = await ProductCustomizationGroup.findAll({ where: { productId }, include: [{ model: CustomizationGroup, as: 'group', include: [{ model: CustomizationOption, as: 'options' }] }], order: [['sortOrder', 'ASC'], ['id', 'ASC']] });
    return {
      customerDetailsJson: product.customerDetailsJson ?? null,
      legacyManaged: links.some(link => !(link.get('group') as CustomizationGroup)?.code.startsWith('CAT-')),
      groups: links.filter(link => link.isActive && (link.get('group') as CustomizationGroup)?.code.startsWith('CAT-')).map(link => {
        const group = link.get('group') as CustomizationGroup;
        return { id: group.id, variantId: link.variantId, name: group.name, description: group.description, purpose: group.code.startsWith('CAT-A-') ? 'ASSORTMENT' : 'OPTION', minSelection: group.minSelection, maxSelection: group.maxSelection, freeQuantity: group.freeQuantity,
          options: (group.options ?? []).filter(option => option.status === 'ACTIVE').sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id).map(option => ({ id: option.id, name: option.name, priceDelta: Number(option.priceDelta), chargeAlways: option.chargeAlways, maxPerItem: option.maxPerItem, inventoryItemId: option.inventoryItemId, consumptionQuantity: Number(option.consumptionQuantity), cakeScaleWithServings: Boolean(option.cakeScaleWithServings) })) };
      }),
      inventoryItems: await InventoryItem.findAll({ where: { isActive: true }, attributes: ['id', 'name', 'unit', 'itemType'] }),
    };
  },
  async save(productId: number, input: z.infer<typeof productChoicesSchema>) {
    const groupIds = input.groups?.flatMap(group => group.id ? [group.id] : []) ?? [];
    if (new Set(groupIds).size !== groupIds.length || input.groups?.some(group => { const ids = group.options.flatMap(option => option.id ? [option.id] : []); return new Set(ids).size !== ids.length; })) throw ApiError.unprocessable('No repitas grupos ni identificadores de opciones');
    await sequelize.transaction(async transaction => {
      const product = await Product.findByPk(productId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!product) throw ApiError.notFound('Producto no encontrado');
      if (product.version !== input.expectedVersion) throw ApiError.conflict('El producto cambió. Actualiza su ficha antes de guardar las opciones');
      validateCustomerDetails(product, input.customerDetailsJson);
      if (input.customerDetailsJson !== undefined) product.customerDetailsJson = input.customerDetailsJson;
      if (!input.groups) {
        if (input.templateSource) throw ApiError.unprocessable('Incluye las opciones que deseas copiar');
        await product.update({ customerDetailsJson: product.customerDetailsJson, version: product.version + 1 }, { transaction });
        return;
      }
      const links = await ProductCustomizationGroup.findAll({ where: { productId }, include: [{ model: CustomizationGroup, as: 'group' }], transaction });
      if (links.some(link => !(link.get('group') as CustomizationGroup)?.code.startsWith('CAT-'))) throw ApiError.unprocessable('Este producto tiene un configurador existente. Administra sus opciones desde Constructor');
      const variants = await ProductVariant.findAll({ where: { productId }, transaction });
      const template = input.templateSource ? await cakeOptionDefaultsService.read(product, transaction) : null;
      if (input.templateSource && (!template || template.source.productId !== input.templateSource.productId || template.source.revision !== input.templateSource.revision)) throw ApiError.conflict('Las opciones de Crea tu torta cambiaron. Vuelve a cargarlas y revisa sus precios antes de guardar.');
      const copies: Array<{ variantId: number; id: number; sourceOptionId: number }> = [];
      const sourceGroups = new Set<string>();
      const usedGroups = new Set<number>();
      const assortmentVariants = new Set<number>();
      for (const [index, config] of input.groups.entries()) {
        const variant = variants.find(entry => entry.id === config.variantId);
        if (!variant) throw ApiError.unprocessable('La presentación no pertenece al producto');
        const sourceGroup = config.sourceGroupId ? template?.groups.find(group => group.sourceGroupId === config.sourceGroupId && group.variantId === variant.id) : null;
        if (config.sourceGroupId && (config.id || !sourceGroup || config.purpose !== 'OPTION' || sourceGroups.has(`${variant.id}:${config.sourceGroupId}`))) throw ApiError.unprocessable('Revisa los grupos copiados de Crea tu torta');
        if (config.sourceGroupId) sourceGroups.add(`${variant.id}:${config.sourceGroupId}`);
        const sourceIds = config.options.flatMap(option => option.sourceOptionId ? [option.sourceOptionId] : []);
        if (new Set(sourceIds).size !== sourceIds.length || config.options.some(option => option.sourceOptionId && (option.id || !sourceGroup?.options.some(row => row.sourceOptionId === option.sourceOptionId)))) throw ApiError.unprocessable('La opción no pertenece al grupo de Crea tu torta que estás copiando');
        if ((config.freeQuantity ?? 0) > config.maxSelection) throw ApiError.unprocessable('Las elecciones incluidas no pueden superar el máximo del grupo');
        if (config.maxSelection < config.minSelection || config.options.reduce((sum, option) => sum + option.maxPerItem, 0) < config.minSelection) throw ApiError.unprocessable('Las opciones no alcanzan el mínimo de selección');
        if (new Set(config.options.map(option => option.name.toLocaleLowerCase('es-PE'))).size !== config.options.length) throw ApiError.unprocessable('No repitas variedades en un grupo');
        if (product.preparationMode === 'READY_STOCK' && config.purpose !== 'ASSORTMENT') throw ApiError.unprocessable('Los productos preparados admiten surtidos de piezas disponibles; la personalización de elaboración corresponde a productos por pedido');
        if (config.options.some(option => option.cakeScaleWithServings) && (product.family !== 'CAKE' || product.preparationMode !== 'MADE_TO_ORDER')) throw ApiError.unprocessable('El ajuste por porciones corresponde a las opciones de tortas por encargo');
        const stockIds = [...new Set(config.options.flatMap(option => option.inventoryItemId ? [option.inventoryItemId] : []))];
        const items = stockIds.length ? await InventoryItem.findAll({ where: { id: { [Op.in]: stockIds }, isActive: true }, transaction }) : [];
        if (items.length !== stockIds.length || config.options.some(option => option.inventoryItemId && option.consumptionQuantity <= 0)) throw ApiError.unprocessable('Completa el artículo y el consumo de cada opción');
        if (config.purpose === 'ASSORTMENT') {
          if (product.preparationMode !== 'READY_STOCK') throw ApiError.unprocessable('Los surtidos elegidos por el cliente se arman con productos preparados. Elige venta según existencias para esta ficha');
          const units = variant.presentationJson?.unitsPerSale ?? Number(variant.servingSize);
          if (!isGroupedSaleFormat(variant.saleFormat) || variant.servingUnit !== 'unidades' || config.minSelection !== units || config.maxSelection !== units || assortmentVariants.has(variant.id)) throw ApiError.unprocessable('Un surtido debe completar exactamente las unidades de su caja, pack, bandeja o bolsa, con un solo grupo por presentación');
          if (config.options.some(option => !option.inventoryItemId || option.consumptionQuantity !== 1) || items.some(item => item.itemType !== 'FINISHED_PRODUCT' || !isPieceUnit(item.unit))) throw ApiError.unprocessable('Cada variedad del surtido debe descontar una pieza de un producto terminado');
          if (stockIds.length !== config.options.length) throw ApiError.unprocessable('Cada variedad del surtido debe usar un producto terminado distinto');
          assortmentVariants.add(variant.id);
          // La composición elegida sustituye la conexión fija; nunca se descuenta dos veces.
          await Recipe.update({ isActive: false }, { where: { variantId: variant.id }, transaction });
        }
        let group = config.id ? (links.find(link => link.groupId === config.id)?.get('group') as CustomizationGroup | undefined) : undefined;
        if (config.id && !group) throw ApiError.unprocessable('El grupo no pertenece a este producto');
        const values = { name: config.name, description: config.description ?? group?.description ?? null, code: group?.code ?? `CAT-${config.purpose === 'ASSORTMENT' ? 'A' : 'O'}-${productId}-${randomUUID().slice(0, 8)}`, selectionType: config.maxSelection === 1 ? 'SINGLE' as const : 'MULTIPLE' as const, minSelection: config.minSelection, maxSelection: config.maxSelection, freeQuantity: config.freeQuantity ?? group?.freeQuantity ?? config.maxSelection, isActive: true, sortOrder: index };
        if (group) {
          if (group.code.startsWith('CAT-A-') !== (config.purpose === 'ASSORTMENT')) throw ApiError.unprocessable('Crea un grupo nuevo para cambiar entre surtido y opciones');
          await group.update({ ...values, version: group.version + 1 }, { transaction });
          await ProductCustomizationGroup.update({ variantId: variant.id, isActive: true, sortOrder: index, minSelectionOverride: null, maxSelectionOverride: null, freeQuantityOverride: null }, { where: { productId, groupId: group.id }, transaction });
        } else {
          group = await CustomizationGroup.create(values, { transaction });
          await ProductCustomizationGroup.create({ productId, groupId: group.id, variantId: variant.id, isActive: true, sortOrder: index }, { transaction });
        }
        usedGroups.add(group.id);
        const oldOptions = await CustomizationOption.findAll({ where: { groupId: group.id }, transaction });
        const usedOptions = new Set<number>();
        for (const [optionIndex, option] of config.options.entries()) {
          const old = option.id ? oldOptions.find(entry => entry.id === option.id) : null;
          if (option.id && !old) throw ApiError.unprocessable('La opción no pertenece al grupo');
          const inherited = option.sourceOptionId ? template?.optionMetadata.find(row => row.sourceOptionId === option.sourceOptionId) : null;
          const { sourceOptionId, ...editable } = option;
          const values = { ...inherited?.metadata, ...editable, groupId: group.id, chargeAlways: option.chargeAlways ?? old?.chargeAlways ?? true, cakeScaleWithServings: Boolean(option.cakeScaleWithServings), status: 'ACTIVE' as const, sortOrder: optionIndex };
          const saved = old ? await old.update({ ...values, version: old.version + 1 }, { transaction }) : await CustomizationOption.create(values, { transaction });
          if (inherited) {
            copies.push({ variantId: variant.id, id: saved.id, sourceOptionId: inherited.sourceOptionId });
            if (inherited.branchAvailability.length) await BranchOptionAvailability.bulkCreate(inherited.branchAvailability.map(row => ({ optionId: saved.id, branchId: row.branchId, isAvailable: row.isAvailable, priceOverride: row.priceOverride, availableFrom: row.availableFrom ? new Date(row.availableFrom) : null, availableUntil: row.availableUntil ? new Date(row.availableUntil) : null })), { transaction });
          }
          usedOptions.add(saved.id);
        }
        for (const old of oldOptions) if (!usedOptions.has(old.id)) await old.update({ status: 'INACTIVE' }, { transaction });
      }
      const copiedPairs = new Set<string>();
      for (const copy of copies) for (const incompatible of template?.optionMetadata.find(option => option.sourceOptionId === copy.sourceOptionId)?.incompatibilities ?? []) {
        const other = copies.find(option => option.variantId === copy.variantId && option.sourceOptionId === incompatible.optionId);
        if (!other) continue;
        const pair = [copy.id, other.id].sort((a, b) => a - b);
        const key = pair.join(':');
        if (copiedPairs.has(key)) continue;
        copiedPairs.add(key);
        await OptionIncompatibility.create({ optionId: pair[0], incompatibleOptionId: pair[1], reason: incompatible.reason }, { transaction });
      }
      for (const link of links) if (!usedGroups.has(link.groupId)) {
        await link.update({ isActive: false }, { transaction });
        await CustomizationGroup.update({ isActive: false }, { where: { id: link.groupId }, transaction });
      }
      if (product.preparationMode === 'READY_STOCK' && input.groups.some(group => group.purpose !== 'ASSORTMENT')) throw ApiError.unprocessable('Revisa los surtidos de productos preparados');
      await CakeProductProfile.update({ saleMode: input.groups.length ? 'SEMI_CUSTOM' : 'STANDARD' }, { where: { productId }, transaction });
      await product.update({ customerDetailsJson: product.customerDetailsJson ?? null, catalogOptionsManaged: true, type: input.groups.length ? 'CUSTOMIZABLE' : 'FIXED', status: product.status === 'ACTIVE' ? 'INACTIVE' : product.status, version: product.version + 1 }, { transaction });

    });
    return this.read(productId);
  },
};
