import { Op, type Transaction } from 'sequelize';
import { ProductCustomizationGroup, CustomizationGroup, CustomizationOption, InventoryItem, BranchInventory, ProductVariant } from '@database/models';
import { ApiError } from '@shared/errors/ApiError';
import { isPieceUnit } from '../operations/stockProductionRules';
import { isGroupedSaleFormat } from './saleFormats';

/** Los surtidos usan el motor de opciones y sus reservas, con límites propios de cada presentación. */
export async function assortmentFor(productId: number, variantId: number, branchId?: number, transaction?: Transaction) {
  const links = await ProductCustomizationGroup.findAll({ where: { productId, variantId, isActive: true }, include: [{ model: CustomizationGroup, as: 'group', where: { isActive: true, code: { [Op.like]: 'CAT-A-%' } }, include: [{ model: CustomizationOption, as: 'options', where: { status: 'ACTIVE' }, required: false }] }], transaction });
  if (!links.length) return null;
  const group = links[0].get('group') as CustomizationGroup;
  const options = group.options ?? [];
  const ids = options.map(option => option.inventoryItemId).filter((id): id is number => id !== null);
  const items = ids.length ? await InventoryItem.findAll({ where: { id: { [Op.in]: ids }, isActive: true, itemType: 'FINISHED_PRODUCT' }, transaction }) : [];
  const totalUnits = links[0].minSelectionOverride ?? group.minSelection;
  const variant = await ProductVariant.findOne({ where: { id: variantId, productId }, transaction });
  const expectedUnits = variant?.presentationJson?.unitsPerSale ?? Number(variant?.servingSize);
  const ready = Boolean(variant && isGroupedSaleFormat(variant.saleFormat) && variant.servingUnit === 'unidades')
    && totalUnits === expectedUnits && links.length === 1 && totalUnits > 0 && totalUnits === (links[0].maxSelectionOverride ?? group.maxSelection)
    && options.length > 0 && new Set(ids).size === options.length && options.every(option => option.inventoryItemId !== null && items.some(item => item.id === option.inventoryItemId && isPieceUnit(item.unit)) && Number(option.consumptionQuantity) === 1)
    && options.reduce((sum, option) => sum + option.maxPerItem, 0) >= totalUnits;
  const stocks = branchId && ids.length ? await BranchInventory.findAll({ where: { branchId, inventoryItemId: { [Op.in]: ids } }, transaction }) : [];
  const availableUnits = options.reduce((sum, option) => sum + Math.min(option.maxPerItem, Math.max(0, Math.floor(stocks.find(stock => stock.inventoryItemId === option.inventoryItemId)?.available ?? 0))), 0);
  return { totalUnits, ready, available: branchId ? ready && availableUnits >= totalUnits : ready };
}

export async function assertPreparedSelections(productId: number, variantId: number, selections: Array<{ optionId: number; quantity: number }>) {
  const links = await ProductCustomizationGroup.findAll({ where: { productId, variantId, isActive: true }, include: [{ model: CustomizationGroup, as: 'group', where: { isActive: true, code: { [Op.like]: 'CAT-A-%' } }, include: [{ model: CustomizationOption, as: 'options', where: { status: 'ACTIVE' }, required: false }] }] });
  if (links.length !== 1 || new Set(selections.map(line => line.optionId)).size !== selections.length) throw ApiError.unprocessable('Revisa la composición del surtido');
  const group = links[0].get('group') as CustomizationGroup;
  const count = selections.reduce((sum, line) => sum + line.quantity, 0);
  if (count !== group.minSelection || count !== group.maxSelection || selections.some(line => !Number.isInteger(line.quantity) || line.quantity < 1 || !(group.options ?? []).some(option => option.id === line.optionId && option.maxPerItem >= line.quantity))) throw ApiError.unprocessable(`Completa exactamente ${group.maxSelection} piezas del surtido`);
}
