import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { CakeProductionTask, Delivery, KitchenTicket, KitchenTicketEvent, Order, OrderItem, OrderStatusHistory, Payment, Product, sequelize } from '../database/models';
import { cakeProductionService } from '../modules/cakes/cakeProduction.service';
import { CustomerOrderCase } from '../database/models/customerJourney.model';
import { inventoryService } from '../modules/operations/inventory.service';
import { kitchenProductionFlow } from '../modules/operations/kitchenProductionFlow';
import { operationsService } from '../modules/operations/operations.service';
import { ordersService } from '../modules/orders/orders.service';

const cake = { id: 2, family: 'CAKE', preparationMode: 'MADE_TO_ORDER' };
const food = { id: 3, family: 'OTHER', preparationMode: 'MADE_TO_ORDER' };
const completedTasks = () => ['BAKING', 'COOLING', 'FILLING', 'DECORATING', 'QA', 'DISPATCH'].map(station => ({ orderId: 81, station, status: 'DONE', workDate: '2026-11-23', plannedMinutes: 15, assignedTo: 7 }));
let tasks: ReturnType<typeof completedTasks>;
let items: Array<{ productId: number | null }>;
let products: typeof cake[];
let ticket: KitchenTicket;
let order: Order;
let consume: ReturnType<typeof mock.method>;
let events: Array<Record<string, unknown>>;
let history: Array<Record<string, unknown>>;
const transaction = { LOCK: { UPDATE: 'UPDATE' }, afterCommit: () => undefined };

beforeEach(() => {
  tasks = completedTasks(); items = [{ productId: 2 }]; products = [cake]; events = []; history = [];
  order = Order.build({ id: 81, orderNumber: 'PRODUCTION-FLOW', branchId: 1, status: 'CONFIRMED', serviceMode: 'SCHEDULED', scheduledAt: new Date('2026-11-23T17:00:00Z'), deliveryType: 'DELIVERY', subtotal: 145, grandTotal: 145 });
  ticket = KitchenTicket.build({ id: 19, orderId: 81, branchId: 1, status: 'ACCEPTED', targetAt: order.scheduledAt!, createdAt: new Date(), acceptedAt: new Date(), startedAt: null, assignedTo: null });
  mock.method(sequelize, 'transaction', async (callback: (tx: unknown) => Promise<unknown>) => callback(transaction));
  mock.method(Order, 'findByPk', async () => order);
  mock.method(order, 'save', async () => order);
  mock.method(KitchenTicket, 'findByPk', async () => ticket);
  mock.method(ticket, 'save', async () => ticket);
  mock.method(OrderItem, 'findAll', async () => items);
  mock.method(Product, 'findAll', async () => products);
  mock.method(CakeProductionTask, 'findAll', async () => tasks);
  mock.method(CakeProductionTask, 'count', async ({ where }: { where: { station: unknown; status?: unknown } }) => tasks.filter(task =>
    (typeof where.station === 'string' ? task.station === where.station : task.station !== 'DISPATCH')
    && (!where.status || task.status !== 'DONE')).length);
  mock.method(CustomerOrderCase, 'count', async () => 0);
  mock.method(Delivery, 'findOne', async () => null);
  mock.method(KitchenTicketEvent, 'create', async (input: Record<string, unknown>) => { events.push(input); return input; });
  mock.method(OrderStatusHistory, 'create', async (input: Record<string, unknown>) => { history.push(input); return input; });
  consume = mock.method(inventoryService, 'consumeForOrder', async () => undefined);
});
afterEach(() => mock.restoreAll());

test('una torta elaborada y revisada pasa de aceptada a lista sin repetir preparación ni consumo', async () => {
  const scheduled = order.scheduledAt!.toISOString();
  await operationsService.advance(ticket.id, 'READY', 7);
  assert.equal(ticket.status, 'READY'); assert.equal(order.status, 'READY');
  assert.equal(ticket.startedAt, null); assert.equal(ticket.prepMinutesActual, null);
  assert.equal(consume.mock.callCount(), 0);
  assert.equal(order.scheduledAt!.toISOString(), scheduled);
  assert.deepEqual(events.map(event => [event.fromStatus, event.toStatus]), [['ACCEPTED', 'READY']]);
  assert.deepEqual(history.map(event => [event.fromStatus, event.toStatus]), [['CONFIRMED', 'READY']]);
});

test('una torta con Calidad pendiente no puede saltar a lista', async () => {
  tasks.find(task => task.station === 'QA')!.status = 'IN_PROGRESS';
  await assert.rejects(operationsService.advance(ticket.id, 'READY', 7), /Completa Producción y Calidad/);
  assert.equal(events.length, 0); assert.equal(consume.mock.callCount(), 0);
});

test('el backend rechaza iniciar otra preparación de la torta incluso desde un cliente antiguo', async () => {
  await assert.rejects(operationsService.advance(ticket.id, 'PREPARING', 7), /se elabora en Producción/);
  assert.equal(consume.mock.callCount(), 0); assert.equal(events.length, 0);
});

test('un pedido mixto conserva su preparación y no puede saltar de aceptado a listo', async () => {
  items.push({ productId: 3 }); products.push(food);
  await assert.rejects(operationsService.advance(ticket.id, 'READY', 7), /No se puede pasar el ticket/);
  await operationsService.advance(ticket.id, 'PREPARING', 7);
  assert.equal(consume.mock.callCount(), 1); assert.equal(order.status, 'PREPARING');
});

test('una comanda sin plan de producción conserva el flujo habitual', async () => {
  tasks = [];
  await assert.rejects(operationsService.advance(ticket.id, 'READY', 7), /No se puede pasar el ticket/);
  await operationsService.advance(ticket.id, 'PREPARING', 7);
  assert.equal(consume.mock.callCount(), 1); assert.equal(ticket.status, 'PREPARING');
});

test('una comanda antigua en preparación puede cerrar sin repetir consumo', async () => {
  ticket.status = 'PREPARING'; order.status = 'PREPARING';
  await operationsService.advance(ticket.id, 'READY', 7);
  assert.equal(order.status, 'READY'); assert.equal(consume.mock.callCount(), 0);
});

test('el atajo de estado del pedido solo se permite desde Cocina y con producción completa', async () => {
  await assert.rejects(ordersService.changeStatus(order, 'READY', { source: 'STAFF', transaction: transaction as never }), /No se puede pasar/);
  items.push({ productId: 3 }); products.push(food);
  await assert.rejects(ordersService.changeStatus(order, 'READY', { source: 'KITCHEN', transaction: transaction as never }), /Completa Producción y Calidad/);
  assert.equal(history.length, 0); assert.equal(order.status, 'CONFIRMED');
});

test('el cierre no omite la aprobación pendiente del cliente', async () => {
  mock.method(CustomerOrderCase, 'count', async () => 1);
  await assert.rejects(ordersService.changeStatus(order, 'READY', { source: 'KITCHEN', transaction: transaction as never }), /espera la aprobación/);
  assert.equal(order.status, 'CONFIRMED'); assert.equal(history.length, 0);
});

test('Despacho pendiente no obliga a repetir producción y se mantiene como control de salida', () => {
  tasks.find(task => task.station === 'DISPATCH')!.status = 'PENDING';
  assert.deepEqual(kitchenProductionFlow(items, tasks, products), { productionOnly: true, productionReady: true });
});

test('Cocina puede revisar una torta terminada pero la salida aún exige completar Despacho', async () => {
  tasks.find(task => task.station === 'DISPATCH')!.status = 'PENDING';
  await operationsService.advance(ticket.id, 'READY', 7);
  await assert.rejects(cakeProductionService.assertDispatchComplete(order.id, transaction as never), /despacho/);
});

test('el tablero comunica que una torta aceptada solo requiere el cierre de producción', async () => {
  ticket.order = order;
  const item = OrderItem.build({ id: 1, orderId: order.id, productId: 2, quantity: 1, productNameSnapshot: 'Torta terminada', unitPrice: 145, lineTotal: 145 });
  item.customizations = [];
  order.items = [item];
  mock.method(KitchenTicket, 'findAll', async () => [ticket]);
  mock.method(Payment, 'findAll', async () => []);
  const board = await operationsService.board(1);
  assert.equal(board[0].productionOnly, true); assert.equal(board[0].productionReady, true);
  assert.equal(board[0].productionTasks.length, 6);
});

test('un producto de existencias o eliminado no habilita el atajo de producción', () => {
  assert.equal(kitchenProductionFlow(items, tasks, [{ ...cake, preparationMode: 'READY_STOCK' }]).productionOnly, false);
  assert.equal(kitchenProductionFlow([{ productId: null }], tasks, products).productionOnly, false);
  assert.equal(kitchenProductionFlow([], tasks, products).productionOnly, false);
});

test('la preparación o Calidad pendientes o bloqueadas impiden el cierre', () => {
  tasks[0].status = 'BLOCKED'; assert.equal(kitchenProductionFlow(items, tasks, products).productionReady, false);
  tasks = completedTasks(); tasks.find(task => task.station === 'QA')!.status = 'PENDING';
  assert.equal(kitchenProductionFlow(items, tasks, products).productionReady, false);
});

test('se respeta un plan que no incluye una etapa de Calidad', () => {
  tasks = completedTasks().filter(task => task.station !== 'QA');
  assert.equal(kitchenProductionFlow(items, tasks, products).productionReady, true);
  assert.equal(kitchenProductionFlow(items, [{ station: 'DISPATCH', status: 'DONE' }], products).productionReady, false);
});
