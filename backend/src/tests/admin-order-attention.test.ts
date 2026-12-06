import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { Op, type FindOptions } from 'sequelize';
import type { OrderStatus } from '@config/constants';
import { CakeProductionTask, KitchenTicket, MobilePaymentClaim, Order, Payment, Refund, registerModels } from '@database/models';
import { adminService } from '@modules/admin/admin.service';
import { zonedParts } from '@shared/utils/datetime';

test('Requieren atención filtra antes de paginar y resume solo los pedidos del alcance solicitado', async (t) => {
  registerModels();
  const now = Date.now();
  const late = new Date(now - 60 * 60_000);
  const today = zonedParts(new Date(now)).isoDate;
  const newOrder = (id: number, status: OrderStatus, placedAt: Date, overrides: Parameters<typeof Order.build>[0] = {}) =>
    Order.build({ id, status, placedAt, orderNumber: `PEDIDO-${id}`, branchId: 1, source: 'WEB', deliveryType: 'PICKUP', subtotal: 100, grandTotal: 100, ...overrides }, {
      include: [{ model: KitchenTicket, as: 'kitchenTicket' }, { model: CakeProductionTask, as: 'cakeTasks' }],
    });
  const orders = [
    newOrder(12, 'READY', late, { kitchenTicket: { notes: 'Producto preparado' } }),
    newOrder(11, 'CONFIRMED', late, { serviceMode: 'SCHEDULED', scheduledAt: new Date(now + 3600_000) }),
    newOrder(10, 'CONFIRMED', new Date(now)),
    newOrder(9, 'CANCELLED', late),
    newOrder(8, 'CONFIRMED', late, { cakeTasks: [{ id: 8, workDate: today, status: 'PENDING' }] }),
    newOrder(7, 'PENDING_PAYMENT', new Date(now)),
    newOrder(6, 'CONFIRMED', new Date(now), { cakeTasks: [{ id: 6, workDate: today, status: 'BLOCKED' }] }),
    newOrder(5, 'PREPARING', late),
    newOrder(4, 'PREPARING', late, { branchId: 2 }),
  ];

  const orderQuery = mock.method(Order, 'findAll', async (options: FindOptions) => {
    const where = options.where as { branchId: number; source: string; id?: { [Op.in]: number[] } };
    assert.equal(options.limit, undefined);
    assert.equal(options.offset, undefined);
    return orders.filter((order) =>
      order.branchId === where.branchId && order.source === where.source &&
      (!where.id || where.id[Op.in].includes(order.id)),
    );
  });
  mock.method(Order, 'findAndCountAll', () => assert.fail('El filtro debe aplicarse antes de consultar la página'));
  mock.method(Payment, 'findAll', async () => [
    { id: 91, payableId: 9, amount: 100, provider: 'culqi', status: 'SUCCEEDED' },
    { id: 71, payableId: 7, amount: 100, provider: 'yape', status: 'PENDING' },
  ]);
  mock.method(MobilePaymentClaim, 'findAll', async () => [{ paymentId: 71, status: 'OBSERVED' }]);
  mock.method(Refund, 'findAll', async () => [{ paymentId: 91, amount: 30 }]);
  t.after(() => mock.restoreAll());

  const filters = { branchId: 1, source: 'WEB', requiresAttention: true, pageSize: 2 } as const;
  const first = await adminService.orderBoard(filters);
  assert.deepEqual(first.orders.map((order) => order.id), [9, 7]);
  assert.deepEqual(first.orders.map((order) => order.paymentSummary.state), ['REFUND_PENDING', 'OBSERVED']);
  assert.deepEqual(first.meta, { total: 4, page: 1, pageSize: 2, totalPages: 2 });
  assert.equal(first.summary.totalAmount, 400);
  assert.equal(first.summary.pendingPaymentAmount, 100);
  assert.equal(first.summary.pendingRefundAmount, 30);

  const second = await adminService.orderBoard({ ...filters, page: 2 });
  assert.deepEqual(second.orders.map((order) => order.id), [6, 5]);
  assert.deepEqual(second.orders.map((order) => order.attention.kind), ['PRODUCTION_BLOCKED', 'ELAPSED']);
  assert.deepEqual(second.summary, first.summary);

  const empty = await adminService.orderBoard({ ...filters, source: 'POS' });
  assert.deepEqual(empty.orders, []);
  assert.equal(empty.meta.total, 0);
  assert.equal(orderQuery.mock.callCount(), 5);
});
