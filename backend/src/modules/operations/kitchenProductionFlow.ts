import type { Transaction } from 'sequelize';
import { Op } from 'sequelize';
import { CakeProductionTask, OrderItem, Product } from '@database/models';

type ProductionTask = { station: string; status: string };
type ProductLine = { productId: number | null };
type ProductionProduct = { id: number; family: string; preparationMode: string };

/** Only a complete cake order can bypass kitchen preparation. Mixed orders keep it. */
export const kitchenProductionFlow = (
  items: ProductLine[], tasks: ProductionTask[], products: ProductionProduct[],
) => {
  const byId = new Map(products.map(product => [product.id, product]));
  const productionOnly = tasks.length > 0 && items.length > 0 && items.every(item => {
    const product = item.productId == null ? undefined : byId.get(item.productId);
    return product?.family === 'CAKE' && product.preparationMode === 'MADE_TO_ORDER';
  });
  // Respect the stages reserved at checkout, including Quality when configured.
  const preparationStages = tasks.filter(task => task.station !== 'DISPATCH');
  const productionReady = preparationStages.length > 0 && preparationStages.every(task => task.status === 'DONE');
  return { productionOnly, productionReady };
};

export const loadKitchenProductionFlow = async (orderId: number, transaction: Transaction) => {
  const [items, tasks] = await Promise.all([
    OrderItem.findAll({ where: { orderId, itemKind: 'PRODUCT' }, attributes: ['productId'], transaction }),
    CakeProductionTask.findAll({ where: { orderId }, attributes: ['station', 'status'], transaction }),
  ]);
  const ids = [...new Set(items.map(item => item.productId).filter((id): id is number => id != null))];
  const products = tasks.length && ids.length
    ? await Product.findAll({ where: { id: { [Op.in]: ids } }, attributes: ['id', 'family', 'preparationMode'], transaction })
    : [];
  return kitchenProductionFlow(items, tasks, products);
};
