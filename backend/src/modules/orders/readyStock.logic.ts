import { Op, type Transaction } from 'sequelize';
import { OrderItem, Product } from '@database/models';

/**
 * Un pedido solo evita elaboracion cuando todas sus lineas son productos
 * preparados y no contiene experiencias u otros conceptos sin producto.
 * La regla se comparte entre Cocina y las comunicaciones para que el cliente
 * reciba el mismo flujo que ve el equipo operativo.
 */
export const isReadyStockOnlyOrder = async (orderId: number, transaction?: Transaction): Promise<boolean> => {
  const items = await OrderItem.findAll({
    where: { orderId },
    attributes: ['itemKind', 'productId'],
    transaction,
  });
  if (!items.length || items.some((item) => item.itemKind !== 'PRODUCT' || item.productId == null)) return false;

  const productIds = [...new Set(items.map((item) => item.productId).filter((id): id is number => id != null))];
  const products = await Product.findAll({
    where: { id: { [Op.in]: productIds } },
    attributes: ['id', 'preparationMode'],
    transaction,
  });
  const productsById = new Map(products.map((product) => [product.id, product]));
  return items.every((item) => productsById.get(item.productId!)?.preparationMode === 'READY_STOCK');
};
