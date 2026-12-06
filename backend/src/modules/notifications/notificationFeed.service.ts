import { Op, type WhereOptions } from 'sequelize';
import { Notification, Order, OrderItem, Product } from '@database/models';
import type { TokenPayload } from '@shared/utils/jwt';
import { ApiError } from '@shared/errors/ApiError';

export type FeedAudience = 'CUSTOMER' | 'STAFF' | 'ALL';

const readyStockOrderIds = async (orderIds: number[]): Promise<Set<number>> => {
  if (!orderIds.length) return new Set();
  const items = await OrderItem.findAll({
    where: { orderId: { [Op.in]: orderIds } },
    attributes: ['orderId', 'itemKind', 'productId'],
  });
  const productIds = [...new Set(items.map((item) => item.productId).filter((id): id is number => id != null))];
  if (!productIds.length) return new Set();
  const products = await Product.findAll({ where: { id: { [Op.in]: productIds } }, attributes: ['id', 'preparationMode'] });
  const productsById = new Map(products.map((product) => [product.id, product]));
  const grouped = new Map<number, typeof items>();
  for (const item of items) grouped.set(item.orderId, [...(grouped.get(item.orderId) ?? []), item]);
  return new Set([...grouped.entries()]
    .filter(([, lines]) => lines.length > 0 && lines.every((line) => line.itemKind === 'PRODUCT' && line.productId != null && productsById.get(line.productId)?.preparationMode === 'READY_STOCK'))
    .map(([orderId]) => orderId));
};

export function feedWhere(actor: TokenPayload, audience: FeedAudience = 'ALL'): WhereOptions {
  const staff: WhereOptions = { audience: 'STAFF', ...(!actor.isSuperAdmin ? { [Op.and]: [
      { [Op.or]: [{ permissionCode: null }, { permissionCode: actor.permissions }] },
      ...(actor.branchIds.length ? [{ [Op.or]: [{ branchId: null }, { branchId: actor.branchIds }] }] : []),
    ] } : {}) };
  return { userId: actor.sub, channel: 'IN_APP', status: 'SENT', dismissedAt: null, ...(audience === 'STAFF' ? staff : audience === 'CUSTOMER' ? { audience: 'CUSTOMER' } : { [Op.or]: [{ audience: 'CUSTOMER' }, staff] }) };
}
export const notificationFeed = {
  async list(actor: TokenPayload, audience: FeedAudience, page = 1, pageSize = 15) {
    const where = feedWhere(actor, audience);
    const [result, unreadCount, readCount, newestId] = await Promise.all([
      Notification.findAndCountAll({ where, order: [['id', 'DESC']], limit: pageSize, offset: (page - 1) * pageSize, include: [{ model: Order, as: 'order', attributes: ['orderNumber', 'status'] }] }),
      Notification.count({ where: { [Op.and]: [where, { readAt: null }] } }),
      Notification.count({ where: { [Op.and]: [where, { readAt: { [Op.not]: null } }] } }),
      Notification.max('id', { where }),
    ]);
    const readyIds = await readyStockOrderIds(result.rows
      .filter((row) => row.audience === 'CUSTOMER' && row.template === 'ORDER_CONFIRMED' && row.orderId != null)
      .map((row) => row.orderId!));
    for (const row of result.rows) {
      if (row.audience !== 'CUSTOMER' || row.template !== 'ORDER_CONFIRMED' || row.orderId == null || !readyIds.has(row.orderId)) continue;
      const order = row.get('order') as { orderNumber?: string } | undefined;
      row.set({
        subject: `Tu pedido ${order?.orderNumber ?? ''} está confirmado`,
        body: 'Este pedido corresponde a productos listos para venta y no requiere diseño ni elaboración personalizada. Te avisaremos cuando esté disponible para entrega o recojo.',
      });
    }
    return { items: result.rows, unreadCount, readCount, newestId: Number(newestId) || 0, page, pageSize, total: result.count, totalPages: Math.max(1, Math.ceil(result.count / pageSize)) };
  },
  async read(actor: TokenPayload, input: { ids?: number[]; all?: boolean; throughId?: number; audience?: FeedAudience }) {
    if (!input.all && !input.ids?.length) return;
    await Notification.update({ readAt: new Date() }, { individualHooks: true, where: { [Op.and]: [
      feedWhere(actor, input.audience), { readAt: null },
      ...(input.ids?.length ? [{ id: input.ids }] : []),
      ...(input.throughId ? [{ id: { [Op.lte]: input.throughId } }] : []),
    ] } });
  },
  async remove(actor: TokenPayload, id: number, audience: FeedAudience = 'CUSTOMER') {
    const notification = await Notification.findOne({ where: { [Op.and]: [feedWhere(actor, audience), { id }] } });
    if (!notification) throw ApiError.notFound('Notificación no encontrada');
    if (!notification.readAt) throw ApiError.conflict('Marca la notificación como leída antes de ocultarla');
    await notification.update({ dismissedAt: new Date() });
  },
  async clearRead(actor: TokenPayload, audience: FeedAudience = 'CUSTOMER') {
    const [dismissedCount] = await Notification.update(
      { dismissedAt: new Date() },
      { where: { [Op.and]: [feedWhere(actor, audience), { readAt: { [Op.not]: null } }] } },
    );
    return dismissedCount;
  },
};
