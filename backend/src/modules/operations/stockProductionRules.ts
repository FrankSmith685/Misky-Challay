import { ApiError } from '@shared/errors/ApiError';
import type { ProductionLine } from '@database/models/stockProduction.model';

export const isPieceUnit = (unit: string) => ['und', 'unidad', 'unidades', 'pza', 'pzas', 'pieza', 'piezas', 'fatia', 'fatias', 'tajada', 'tajadas', 'porciones', 'torta', 'tortas', 'caja', 'cajas', 'pack', 'paquetes', 'bandeja', 'bandejas', 'bolsa', 'bolsas'].includes(unit.trim().toLowerCase());
export const productionPlan = (recipe: { yieldQuantity: number; itemsJson: ProductionLine[] }, batchCount: number, outputUnit: string, inputUnits: Map<number, string>) => {
  if (!Number.isInteger(batchCount) || batchCount < 1 || batchCount > 10000) throw ApiError.unprocessable('Indica de 1 a 10000 recetas completas');
  const outputQuantity = Number(recipe.yieldQuantity) * batchCount;
  if (!Number.isFinite(outputQuantity) || outputQuantity <= 0 || outputQuantity > 10000000 || isPieceUnit(outputUnit) && !Number.isInteger(outputQuantity)) throw ApiError.unprocessable('El rendimiento debe producir una cantidad válida; las piezas se cuentan sin decimales');
  const items = recipe.itemsJson.map(line => {
    const raw = Number(line.quantity) * (1 + Number(line.wastePercent) / 100) * batchCount;
    const quantity = isPieceUnit(inputUnits.get(line.inventoryItemId) ?? '') ? Math.ceil(raw - 1e-9) : Math.round((raw + Number.EPSILON) * 100) / 100;
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 10000000) throw ApiError.unprocessable('Revisa las cantidades de la receta de producción');
    return { inventoryItemId: line.inventoryItemId, quantity, wastePercent: 0 };
  });
  return { outputQuantity, items };
};
