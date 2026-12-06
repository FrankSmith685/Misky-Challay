import { orderDesignImages } from '@modules/cakes/cakeOrderImages.service';
import { Op, Transaction } from 'sequelize';
import {
  Branch,
  CakeProductionTask,
  DiningTable,
  KitchenTicket,
  KitchenTicketEvent,
  Order,
  OrderItem,
  OrderItemCustomization,
  OrderItemReference,
  Payment,
  Product,
  User,
  sequelize,
} from '@database/models';
import {
  TICKET_FLOW,
  TICKET_STATUS,
  type TicketStatus,
} from '@database/models/kitchenTicket.model';
import {
  DELIVERY_TYPE,
  ORDER_STATUS,
  PAYMENT_PROVIDER,
  PAYMENT_STATUS,
  PERMISSIONS,
  PUSH_CHANNEL,
  PUSH_TEMPLATE,
} from '@config/constants';
import { PAYABLE_TYPE } from '@database/models/payment.model';
import { logger } from '@config/logger';
import { ApiError } from '@shared/errors/ApiError';
import type { BranchScopeCheck } from '@shared/utils/scope';
import { ordersService } from '@modules/orders/orders.service';
import { inventoryService } from './inventory.service';
import { cakeProductionService } from '@modules/cakes/cakeProduction.service';
import { kitchenReleaseAtForTasks } from './kitchenSchedule';
import { kitchenProductionFlow, loadKitchenProductionFlow } from './kitchenProductionFlow';
import { publishKitchenEvent } from './kitchenEvents';
import { isReadyStockOnlyOrder } from '@modules/orders/readyStock.logic';
import { kitchenPushService } from './kitchenPush.service';
import { sendMobilePushToStaff } from '@modules/notifications/mobilePush.service';

const TICKET_INCLUDE = [
  {
    model: Order,
    as: 'order',
    include: [
      { model: DiningTable, as: 'diningTable', attributes: ['id', 'code', 'area'] },
      {
        model: OrderItem,
        as: 'items', where: { itemKind: 'PRODUCT' }, required: false,
        include: [{ model: OrderItemCustomization, as: 'customizations' }, { model: OrderItemReference, as: 'designImages', attributes: ['id', 'kind', 'position'] }],
      },
    ],
  },
];

/** El estado del pedido acompana al del ticket (la cocina mueve el pedido). */
const ORDER_STATUS_FOR_TICKET: Partial<Record<TicketStatus, string>> = {
  PREPARING: ORDER_STATUS.PREPARING,
  READY: ORDER_STATUS.READY,
};

/**
 * Techo del tablero. La cola sale ordenada por urgencia, asi que lo que cae fuera
 * del corte es siempre lo menos urgente. Sin tope, una cocina con arrastre devolvia
 * TODOS sus tickets con sus lineas y personalizaciones en cada sondeo de 5 segundos.
 */
const BOARD_LIMIT = 120;
/** Agenda corta que Cocina necesita ver antes de que una comanda sea accionable. */
const SCHEDULED_BOARD_LIMIT = 60;

/** Estados de los que ya no se vuelve: cancelar sobre ellos no tiene sentido. */
const TERMINAL_TICKET_STATUSES: TicketStatus[] = [
  TICKET_STATUS.DISPATCHED,
  TICKET_STATUS.CANCELLED,
];

export const KITCHEN_STATIONS = ['GENERAL', 'HORNO', 'DECORACION', 'FRIO', 'DESPACHO'] as const;
export type KitchenStation = (typeof KITCHEN_STATIONS)[number];

/**
 * Momento en que una comanda programada debe entrar al KDS. La hora elegida por
 * el cliente es la hora de entrega/recojo; Cocina necesita verla antes, con el
 * margen de preparacion propio de la sucursal.
 */
export const kitchenReleaseAt = (
  scheduledAt: Date,
  prepMinutes: number,
): Date => new Date(scheduledAt.getTime() - Math.max(0, prepMinutes) * 60_000);

/**
 * Un pedido solo puede saltarse la preparacion cuando todas sus lineas son
 * productos terminados disponibles en existencias. Las lineas de experiencias,
 * productos eliminados o mezclas desconocidas se mantienen en el flujo normal:
 * es preferible pedir una accion operativa antes que entregar algo sin control.
 */
/**
 * Promueve una comanda antigua que quedo en cola antes de activar el flujo
 * automatico de productos preparados. Es idempotente y solo toca pedidos
 * confirmados, puros de READY_STOCK y fuera de Salon.
 */
const promoteReadyStockTicket = async (
  order: Order,
  ticket: KitchenTicket,
  transaction: Transaction,
): Promise<boolean> => {
  if (ticket.status !== TICKET_STATUS.QUEUED || order.status !== ORDER_STATUS.CONFIRMED || order.deliveryType === DELIVERY_TYPE.DINE_IN) return false;
  if (!await isReadyStockOnlyOrder(order.id, transaction)) return false;

  const { shortages } = await inventoryService.reserveForOrder(order, transaction);
  if (shortages.length > 0) return false;

  await inventoryService.consumeForOrder(order, null, transaction);
  const now = new Date();
  ticket.status = TICKET_STATUS.READY;
  ticket.targetAt = now;
  ticket.readyAt = now;
  ticket.prepMinutesActual = 0;
  ticket.priority = 1;
  ticket.notes = 'Producto preparado validado y descontado de existencias automaticamente';
  await ticket.save({ transaction });
  await KitchenTicketEvent.create({
    ticketId: ticket.id,
    fromStatus: TICKET_STATUS.QUEUED,
    toStatus: TICKET_STATUS.READY,
    actorId: null,
    comment: 'Comanda antigua actualizada automaticamente: producto preparado listo',
  }, { transaction });
  await ordersService.changeStatus(order, ORDER_STATUS.READY, {
    source: 'KITCHEN_AUTO',
    comment: 'Producto preparado disponible; existencias descontadas automaticamente',
    transaction,
  });
  transaction.afterCommit(() => {
    publishKitchenEvent({
      type: 'TICKET_UPDATED',
      branchId: ticket.branchId,
      ticketId: ticket.id,
      orderNumber: order.orderNumber,
      status: ticket.status,
    });
  });
  return true;
};

export const operationsService = {
  /**
   * Se llama cuando el webhook confirma el pago (RN-014 -> RN-016).
   * Crea el ticket y reserva los insumos. Un pedido puro de productos preparados
   * se descuenta y queda READY sin pasar por la cola de preparacion. Si algo falta,
   * el ticket lo avisa: el pedido ya esta pagado, asi que la cocina decide
   * (sustituir o escalar a soporte).
   */
  async openTicketForOrder(
    order: Order,
    transaction: Transaction,
    options: { releaseScheduled?: boolean; now?: Date } = {},
  ): Promise<KitchenTicket | null> {
    const existing = await KitchenTicket.findOne({
      where: { orderId: order.id },
      transaction,
    });
    if (existing) {
      await promoteReadyStockTicket(order, existing, transaction);
      return existing;
    }

    const branch = await Branch.findByPk(order.branchId, { transaction });
    const prepMinutes = branch?.prepMinutes ?? 20;

    const cakeTasks = order.scheduledAt
      ? await CakeProductionTask.findAll({
          where: { orderId: order.id },
          attributes: ['workDate', 'plannedMinutes', 'station'],
          transaction,
        })
      : [];
    // Produccion ve la torta desde la confirmacion. La comanda de cierre entra
    // cuando el trabajo previsto para el dia de entrega ya debe estar en marcha.
    if (
      order.scheduledAt
      && !options.releaseScheduled
      && kitchenReleaseAtForTasks(order.scheduledAt, prepMinutes, cakeTasks) > (options.now ?? new Date())
    ) {
      return null;
    }

    // Hora comprometida: la franja si es programado, o ahora + preparacion si es inmediato.
    const targetAt =
      order.scheduledAt ?? new Date(Date.now() + prepMinutes * 60 * 1000);

    const { shortages } = await inventoryService.reserveForOrder(order, transaction);
    // Un producto preparado ya esta terminado. Solo se automatiza cuando el
    // pedido es homogeneo y no corresponde a una comanda de mesa: una mesa
    // puede ampliarse mientras sigue abierta y necesita conservar su ticket.
    const readyStockOnly = order.deliveryType !== DELIVERY_TYPE.DINE_IN
      && await isReadyStockOnlyOrder(order.id, transaction);
    const autoReady = readyStockOnly && shortages.length === 0;
    const now = new Date();
    if (autoReady) await inventoryService.consumeForOrder(order, null, transaction);

    const ticket = await KitchenTicket.create(
      {
        orderId: order.id,
        branchId: order.branchId,
        status: autoReady ? TICKET_STATUS.READY : TICKET_STATUS.QUEUED,
        priority: shortages.length > 0 ? 2 : 1,
        targetAt: autoReady ? now : targetAt,
        readyAt: autoReady ? now : null,
        prepMinutesActual: autoReady ? 0 : null,
        notes:
          shortages.length > 0
            ? `FALTANTES: ${shortages
                .map((shortage) => `${shortage.item} (faltan ${shortage.missing}${shortage.unit})`)
                .join(', ')}`
            : autoReady ? 'Producto preparado validado y descontado de existencias automaticamente' : null,
      },
      { transaction },
    );

    await KitchenTicketEvent.create(
      {
        ticketId: ticket.id,
        fromStatus: null,
        toStatus: ticket.status,
        actorId: null,
        comment: autoReady
          ? 'Producto preparado listo automaticamente tras confirmarse el pago'
          : 'Ticket creado tras confirmarse el pago',
      },
      { transaction },
    );

    if (autoReady) {
      // El pedido se conserva en READY para que Reparto, Recojo o Salon hagan
      // el handoff correspondiente. No se marca DELIVERED: eso requiere una
      // entrega fisica y sigue siendo una accion humana.
      await ordersService.changeStatus(order, ORDER_STATUS.READY, {
        source: 'KITCHEN_AUTO',
        comment: 'Producto preparado disponible; existencias descontadas automaticamente',
        transaction,
      });
    }

    // Se publica SOLO tras confirmar la transaccion: una pantalla nunca debe
    // anunciar un ticket que finalmente hizo rollback por stock o pago.
    transaction.afterCommit(() => {
      publishKitchenEvent({
        type: 'TICKET_CREATED',
        branchId: order.branchId,
        ticketId: ticket.id,
        orderNumber: order.orderNumber,
        status: ticket.status,
      });
      void kitchenPushService.notifyBranch(order.branchId, {
        title: autoReady ? `Pedido listo ${order.orderNumber}` : `Nuevo pedido ${order.orderNumber}`,
        body: autoReady
          ? 'Producto preparado listo para Reparto, Recojo o Salon; no requiere preparacion en Cocina.'
          : 'La cocina tiene una nueva comanda esperando aceptacion.',
        tag: `kitchen-ticket-${ticket.id}`,
      }).catch((error) => logger.error('Fallo el aviso push de nueva comanda', error));
      void sendMobilePushToStaff({
        branchId: order.branchId,
        permission: PERMISSIONS.KITCHEN_READ,
        title: autoReady ? `Pedido listo ${order.orderNumber}` : `Nuevo pedido ${order.orderNumber}`,
        body: autoReady
          ? 'Producto preparado listo para el siguiente equipo; no requiere preparacion en Cocina.'
          : 'Hay una nueva comanda esperando aceptacion en Cocina.',
        actionUrl: `/staff/kitchen?branchId=${order.branchId}`,
        channel: PUSH_CHANNEL.KITCHEN_OPERATIONS,
        template: PUSH_TEMPLATE.KITCHEN_OPERATION,
        orderId: order.id,
        idempotencyKey: `kitchen-ticket-${ticket.id}-created`,
      }).catch((error) => logger.error('Fallo el aviso móvil de nueva comanda', error));
    });

    if (shortages.length > 0) {
      logger.warn(`Pedido ${order.orderNumber} con faltantes de stock`, shortages);
    }

    return ticket;
  },

  /**
   * Revisa tickets QUEUED de pedidos antiguos para aplicar el mismo automatismo
   * que usan las nuevas confirmaciones de pago.
   */
  async autoReadyQueuedStockOrders(limit = 100): Promise<number> {
    const candidates = await KitchenTicket.findAll({
      where: { status: TICKET_STATUS.QUEUED },
      include: [{ model: Order, as: 'order', required: true, where: { status: ORDER_STATUS.CONFIRMED, deliveryType: { [Op.ne]: DELIVERY_TYPE.DINE_IN } } }],
      order: [['id', 'ASC']],
      limit,
    });
    let promoted = 0;
    for (const candidate of candidates) {
      const changed = await sequelize.transaction(async (transaction) => {
        const ticket = await KitchenTicket.findByPk(candidate.id, { transaction, lock: transaction.LOCK.UPDATE });
        if (!ticket) return false;
        const order = await Order.findByPk(ticket.orderId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!order) return false;
        return promoteReadyStockTicket(order, ticket, transaction);
      });
      if (changed) promoted += 1;
    }
    return promoted;
  },

  /** Cola de cocina: primero lo mas urgente, luego por hora comprometida. */
  async board(branchId: number, statuses?: TicketStatus[]) {
    const tickets = await KitchenTicket.findAll({
      where: {
        branchId,
        status: statuses?.length
          ? { [Op.in]: statuses }
          : {
              [Op.in]: [
                TICKET_STATUS.QUEUED,
                TICKET_STATUS.ACCEPTED,
                TICKET_STATUS.PREPARING,
                TICKET_STATUS.READY,
                TICKET_STATUS.ON_HOLD,
              ],
            },
      },
      include: TICKET_INCLUDE,
      order: [
        ['priority', 'DESC'],
        ['targetAt', 'ASC'],
      ],
      limit: BOARD_LIMIT,
    });

    const orderIds = tickets.map((ticket) => ticket.orderId);
    const assignedIds = [...new Set(tickets.map((ticket) => ticket.assignedTo).filter((id): id is number => id !== null))];
    const [assignedUsers, productionTasks] = await Promise.all([
      assignedIds.length ? User.findAll({ where: { id: assignedIds }, attributes: ['id', 'firstName', 'lastName'] }) : [],
      orderIds.length ? CakeProductionTask.findAll({ where: { orderId: { [Op.in]: orderIds } }, attributes: ['orderId', 'station', 'workDate', 'status', 'assignedTo', 'plannedMinutes'] }) : [],
    ]);
    const assignedNames = new Map(assignedUsers.map((user) => [user.id, [user.firstName, user.lastName].filter(Boolean).join(' ')]));
    const tasksByOrder = new Map<number, CakeProductionTask[]>();
    for (const task of productionTasks) {
      const list = tasksByOrder.get(task.orderId) ?? [];
      list.push(task);
      tasksByOrder.set(task.orderId, list);
    }
    const productIds = [...new Set(tickets.flatMap(ticket => (ticket.order?.items ?? []).map(item => item.productId)).filter((id): id is number => id != null))];
    const productionProducts = productionTasks.length && productIds.length
      ? await Product.findAll({ where: { id: { [Op.in]: productIds } }, attributes: ['id', 'family', 'preparationMode'] })
      : [];
    const pendingCash = orderIds.length > 0
      ? await Payment.findAll({
          where: {
            payableType: PAYABLE_TYPE.ORDER,
            payableId: { [Op.in]: orderIds },
            provider: PAYMENT_PROVIDER.CASH,
            status: PAYMENT_STATUS.PENDING,
          },
          attributes: ['payableId'],
        })
      : [];
    const cashDueOrderIds = new Set(pendingCash.map((payment) => payment.payableId));

    return tickets.map((ticket) => {
      const order = ticket.order;
      return {
        id: ticket.id,
        status: ticket.status,
        priority: ticket.priority,
        createdAt: ticket.createdAt,
        acceptedAt: ticket.acceptedAt,
        targetAt: ticket.targetAt,
        notes: ticket.notes,
        station: ticket.station,
        assignedTo: ticket.assignedTo,
        assignedName: ticket.assignedTo ? assignedNames.get(ticket.assignedTo) ?? null : null,
        pausedFromStatus: ticket.pausedFromStatus,
        incidentReason: ticket.incidentReason,
        ...kitchenProductionFlow(order?.items ?? [], tasksByOrder.get(ticket.orderId) ?? [], productionProducts),
        productionTasks: (tasksByOrder.get(ticket.orderId) ?? []).map((task) => ({
          station: task.station,
          workDate: task.workDate,
          status: task.status,
          assigned: task.assignedTo != null,
          plannedMinutes: task.plannedMinutes,
        })),
        isLate: ticket.status !== TICKET_STATUS.READY && new Date() > ticket.targetAt,
        order: order
          ? {
              id: order.id,
              orderNumber: order.orderNumber,
              deliveryType: order.deliveryType,
              serviceMode: order.serviceMode,
              scheduledAt: order.scheduledAt,
              contactName: order.contactName,
              paymentDueOnDelivery: cashDueOrderIds.has(order.id),
              diningTable: order.get('diningTable') ?? null,
              notes: order.notes,
              items: (order.items ?? []).map((item) => ({
                id: item.id,
                name: item.productNameSnapshot,
                themeSnapshotJson: item.themeSnapshotJson,
                quantity: item.quantity,
                description: item.descriptionSnapshot,
                specialInstructions: item.specialInstructions,
                designImages: orderDesignImages(item),
                // (checkout) y ya viajaban en la fila, pero esta proyeccion no los
                // mapeaba, asi que la cocina preparaba el plato SIN VERLOS.

                customizations: (item.customizations ?? []).map((customization) => ({
                  group: customization.groupNameSnapshot,
                  option: customization.optionNameSnapshot,
                  quantity: customization.quantity,
                })),
              })),
            }
          : null,
      };
    });
  },

  /**
   * Pedidos ya confirmados que todavia no deben ocupar la cola activa.
   *
   * Siguen separados de `KitchenTicket` a proposito: mostrarlos no permite
   * aceptar ni preparar antes del margen configurado por la sucursal. Cuando
   * llega `releaseAt`, el job crea la comanda real y desaparecen de esta agenda.
   */
  async scheduledBoard(branchId: number, now = new Date()) {
    const horizon = new Date(now.getTime() + 7 * 24 * 60 * 60_000);
    const orders = await Order.findAll({
      where: {
        branchId,
        status: ORDER_STATUS.CONFIRMED,
        scheduledAt: { [Op.ne]: null, [Op.gt]: now, [Op.lte]: horizon },
      },
      include: [
        { model: Branch, as: 'branch', attributes: ['id', 'prepMinutes'], required: true },
        { model: KitchenTicket, as: 'kitchenTicket', attributes: ['id'], required: false },
        { model: DiningTable, as: 'diningTable', attributes: ['id', 'code', 'area'] },
        {
          model: OrderItem,
          as: 'items', where: { itemKind: 'PRODUCT' }, required: false,
          include: [{ model: OrderItemCustomization, as: 'customizations' }, { model: OrderItemReference, as: 'designImages', attributes: ['id', 'kind', 'position'] }],
        },
      ],
      order: [['scheduledAt', 'ASC']],
      // Se filtran tickets existentes en memoria para evitar que el JOIN con
      // items convierta el LIMIT en una agenda incompleta.
      limit: SCHEDULED_BOARD_LIMIT * 2,
    });

    const cakeTasks = orders.length ? await CakeProductionTask.findAll({
      where: { orderId: { [Op.in]: orders.map((order) => order.id) } },
      attributes: ['orderId', 'station', 'workDate', 'plannedMinutes', 'status', 'assignedTo'],
      order: [['workDate', 'ASC'], ['sequence', 'ASC']],
    }) : [];
    const tasksByOrder = new Map<number, CakeProductionTask[]>();
    for (const task of cakeTasks) {
      const list = tasksByOrder.get(task.orderId) ?? [];
      list.push(task);
      tasksByOrder.set(task.orderId, list);
    }

    const scheduled = orders
      .filter((order) => !order.get('kitchenTicket'))
      .map((order) => {
        const branch = order.get('branch') as Branch;
        const scheduledAt = order.scheduledAt as Date;
        return {
          id: order.id,
          orderNumber: order.orderNumber,
          deliveryType: order.deliveryType,
          serviceMode: order.serviceMode,
          scheduledAt,
          releaseAt: kitchenReleaseAtForTasks(scheduledAt, branch.prepMinutes, tasksByOrder.get(order.id) ?? []),
          productionTasks: (tasksByOrder.get(order.id) ?? []).map((task) => ({
            station: task.station,
            workDate: task.workDate,
            status: task.status,
            assigned: task.assignedTo != null,
          })),
          contactName: order.contactName,
          diningTable: order.get('diningTable') ?? null,
          notes: order.notes,
          items: (order.items ?? []).map((item) => ({
            id: item.id,
            name: item.productNameSnapshot,
            quantity: item.quantity,
            description: item.descriptionSnapshot,
            specialInstructions: item.specialInstructions,
            designImages: orderDesignImages(item),
            themeSnapshotJson: item.themeSnapshotJson,

            customizations: (item.customizations ?? []).map((customization) => ({
              group: customization.groupNameSnapshot,
              option: customization.optionNameSnapshot,
              quantity: customization.quantity,
            })),
          })),
        };
      })
      .filter((order) => order.releaseAt > now)
      .slice(0, SCHEDULED_BOARD_LIMIT);

    return scheduled;
  },

  /**
   * Libera al KDS los pedidos programados cuyo margen de preparacion ya comenzo.
   * Bloquear el pedido y reutilizar `openTicketForOrder` mantiene idempotencia si
   * dos instancias del backend ejecutan el job al mismo tiempo.
   */
  async releaseDueScheduledOrders(now = new Date()): Promise<number> {
    const horizon = new Date(now.getTime() + 24 * 60 * 60_000);
    const candidates = await Order.findAll({
      where: {
        status: ORDER_STATUS.CONFIRMED,
        scheduledAt: { [Op.ne]: null, [Op.lte]: horizon },
      },
      include: [
        { model: Branch, as: 'branch', attributes: ['id', 'prepMinutes'], required: true },
        { model: KitchenTicket, as: 'kitchenTicket', attributes: ['id'], required: false },
      ],
      order: [['scheduledAt', 'ASC']],
      limit: 200,
    });

    const tasks = candidates.length ? await CakeProductionTask.findAll({
      where: { orderId: { [Op.in]: candidates.map((order) => order.id) } },
      attributes: ['orderId', 'station', 'workDate', 'plannedMinutes'],
    }) : [];
    const tasksByOrder = new Map<number, CakeProductionTask[]>();
    for (const task of tasks) {
      const list = tasksByOrder.get(task.orderId) ?? [];
      list.push(task);
      tasksByOrder.set(task.orderId, list);
    }

    let released = 0;
    for (const candidate of candidates) {
      if (candidate.get('kitchenTicket')) continue;
      const branch = candidate.get('branch') as Branch | undefined;
      if (!candidate.scheduledAt || kitchenReleaseAtForTasks(candidate.scheduledAt, branch?.prepMinutes ?? 20, tasksByOrder.get(candidate.id) ?? []) > now) {
        continue;
      }

      const created = await sequelize.transaction(async (transaction) => {
        const locked = await Order.findByPk(candidate.id, {
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (!locked || locked.status !== ORDER_STATUS.CONFIRMED || !locked.scheduledAt) return null;
        return operationsService.openTicketForOrder(locked, transaction, {
          releaseScheduled: true,
          now,
        });
      });
      if (created) released += 1;
    }

    return released;
  },

  /**
   * Avanza el ticket. Cada paso valida la transicion y arrastra el estado del pedido.
   * Al pasar a PREPARING el consumo de insumos se vuelve definitivo (RN-016).
   */
  async advance(
    ticketId: number,
    next: TicketStatus,
    actorId: number,
    comment?: string,
    scope?: BranchScopeCheck,
  ): Promise<KitchenTicket> {
    let result: KitchenTicket | null = null;
    let orderNumber: string | undefined;
    let branchId: number | undefined;
    await sequelize.transaction(async (transaction) => {
      const ticket = await KitchenTicket.findByPk(ticketId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!ticket) throw ApiError.notFound('Ticket no encontrado');
      scope?.(ticket.branchId);
      const current: TicketStatus = ticket.status;
      const allowed = TICKET_FLOW[current] ?? [];
      const order = await Order.findByPk(ticket.orderId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!order) throw ApiError.notFound('El pedido del ticket no existe');
      const production = (current === TICKET_STATUS.ACCEPTED && next === TICKET_STATUS.READY) || next === TICKET_STATUS.PREPARING
        ? await loadKitchenProductionFlow(order.id, transaction) : null;
      const productionHandoff = current === TICKET_STATUS.ACCEPTED && next === TICKET_STATUS.READY
        && production?.productionOnly === true && production.productionReady;
      if (current === TICKET_STATUS.ACCEPTED && next === TICKET_STATUS.READY && production?.productionOnly && !production.productionReady) {
        throw ApiError.conflict('Completa Producción y Calidad antes de marcar el pedido como listo');
      }
      if (!allowed.includes(next) && !productionHandoff) throw ApiError.unprocessable(`No se puede pasar el ticket de ${current} a ${next}`);
      if (next === TICKET_STATUS.PREPARING && production?.productionOnly) {
        throw ApiError.conflict('Esta torta se elabora en Producción. Revisa sus etapas y márcala lista al completar Calidad');
      }
      if (next === TICKET_STATUS.DISPATCHED && order.deliveryType !== DELIVERY_TYPE.PICKUP) {
        throw ApiError.unprocessable(order.deliveryType === DELIVERY_TYPE.DELIVERY ? 'El retiro lo confirma Reparto cuando recibe el pedido' : 'La salida de cocina se cierra desde Salon al servir y cobrar la mesa');
      }
      const now = new Date();

      if (next === TICKET_STATUS.ACCEPTED) ticket.acceptedAt = now;
      if (next === TICKET_STATUS.PREPARING) ticket.startedAt = now;
      if (next === TICKET_STATUS.READY) {
        await cakeProductionService.assertQualityComplete(order.id, transaction);
        ticket.readyAt = now;
        const reference = ticket.startedAt ?? ticket.acceptedAt ?? ticket.createdAt;
        ticket.prepMinutesActual = productionHandoff ? null : Math.round((now.getTime() - reference.getTime()) / 60000);
      }
      if (next === TICKET_STATUS.ON_HOLD) {
        ticket.pausedFromStatus = current;
        ticket.incidentReason = (comment ?? 'Incidencia operativa').trim().slice(0, 500);
        ticket.incidentAt = now;
        ticket.incidentBy = actorId;
      }
      if (next === TICKET_STATUS.DISPATCHED) ticket.dispatchedAt = now;

      ticket.status = next;
      await ticket.save({ transaction });

      await KitchenTicketEvent.create(
        {
          ticketId: ticket.id,
          fromStatus: current,
          toStatus: next,
          actorId,
          comment: comment ?? (productionHandoff ? 'Producción y Calidad completas; pedido revisado y listo para entregar' : null),
        },
        { transaction },
      );

      // El stock se consume de verdad cuando la cocina empieza a preparar.
      if (next === TICKET_STATUS.PREPARING) {
        await inventoryService.consumeForOrder(order, actorId, transaction);
      }

      // Cancelar en cocina cancela el pedido y devuelve lo reservado.
      if (next === TICKET_STATUS.CANCELLED) {
        order.cancelReason = comment ?? 'Cancelado en cocina';
        await inventoryService.releaseForOrder(order, transaction);
        await ordersService.releaseReservations(order, transaction);
        await ordersService.changeStatus(order, ORDER_STATUS.CANCELLED, {
          actorId,
          source: 'STAFF',
          comment: order.cancelReason,
          transaction,
        });
        return;
      }

      const nextOrderStatus = ORDER_STATUS_FOR_TICKET[next];
      if (nextOrderStatus) {
        await ordersService.changeStatus(order, nextOrderStatus as never, {
          actorId,
          source: 'KITCHEN',
          comment: productionHandoff ? 'Producción completada; revisión final de Cocina' : undefined,
          transaction,
        });
      }

      // Recojo en tienda: cuando esta listo y se entrega en mostrador, se cierra ahi.
      if (next === TICKET_STATUS.DISPATCHED && order.deliveryType === DELIVERY_TYPE.PICKUP) {
        await ordersService.changeStatus(order, ORDER_STATUS.DELIVERED, {
          actorId,
          source: 'STAFF',
          comment: 'Entregado en el local',
          transaction,
        });
      }
      result = ticket;
      orderNumber = order.orderNumber;
      branchId = ticket.branchId;
    });

    if (!result || !branchId) throw ApiError.internal('No se pudo actualizar el ticket');
    const updated = result as KitchenTicket;
    publishKitchenEvent({ type: 'TICKET_UPDATED', branchId, ticketId: updated.id, orderNumber, status: updated.status });

    return updated;
  },

  async resume(ticketId: number, actorId: number, scope?: BranchScopeCheck): Promise<KitchenTicket> {
    let result: KitchenTicket | null = null;
    let branchId: number | undefined;
    await sequelize.transaction(async (transaction) => {
      const ticket = await KitchenTicket.findByPk(ticketId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!ticket) throw ApiError.notFound('Ticket no encontrado');
      scope?.(ticket.branchId);
      if (ticket.status !== TICKET_STATUS.ON_HOLD || !ticket.pausedFromStatus) throw ApiError.conflict('El ticket no esta en incidencia');
      const previous = ticket.pausedFromStatus;
      const order = await Order.findByPk(ticket.orderId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!order) throw ApiError.notFound('El pedido del ticket no existe');
      ticket.status = previous;
      ticket.pausedFromStatus = null;
      ticket.incidentReason = null;
      ticket.incidentAt = null;
      ticket.incidentBy = null;
      await ticket.save({ transaction });
      await KitchenTicketEvent.create({ ticketId: ticket.id, fromStatus: TICKET_STATUS.ON_HOLD, toStatus: previous, actorId, comment: 'Incidencia resuelta y ticket reanudado' }, { transaction });
      result = ticket;
      branchId = ticket.branchId;
    });
    if (!result || !branchId) throw ApiError.internal('No se pudo reanudar el ticket');
    const updated = result as KitchenTicket;
    publishKitchenEvent({ type: 'TICKET_UPDATED', branchId, ticketId: updated.id, status: updated.status });
    return updated;
  },

  async assign(ticketId: number, actorId: number, input: { station?: string | null; assignedTo?: number | null }, scope?: BranchScopeCheck) {
    const result = await sequelize.transaction(async (transaction) => {
      const ticket = await KitchenTicket.findByPk(ticketId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!ticket) throw ApiError.notFound('Ticket no encontrado');
      scope?.(ticket.branchId);
      if (TERMINAL_TICKET_STATUSES.includes(ticket.status)) throw ApiError.conflict('El ticket ya esta cerrado');
      if (input.assignedTo !== undefined && input.assignedTo !== null) {
        const user = await User.findByPk(input.assignedTo, { transaction, attributes: ['id', 'status'] });
        if (!user || user.status !== 'ACTIVE') throw ApiError.unprocessable('El responsable no esta activo');
      }
      if (input.station !== undefined) ticket.station = input.station?.trim().slice(0, 40) || null;
      if (input.assignedTo !== undefined) ticket.assignedTo = input.assignedTo;
      await ticket.save({ transaction });
      await KitchenTicketEvent.create({ ticketId: ticket.id, fromStatus: ticket.status, toStatus: ticket.status, actorId, comment: `Asignacion actualizada${ticket.station ? ` · ${ticket.station}` : ''}` }, { transaction });
      return ticket;
    });
    publishKitchenEvent({ type: 'TICKET_UPDATED', branchId: result.branchId, ticketId: result.id, status: result.status });
    return result;
  },

  async recordPrint(ticketId: number, actorId: number, scope?: BranchScopeCheck) {
    return sequelize.transaction(async (transaction) => {
      const ticket = await KitchenTicket.findByPk(ticketId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!ticket) throw ApiError.notFound('Ticket no encontrado');
      scope?.(ticket.branchId);
      await KitchenTicketEvent.create({ ticketId, fromStatus: ticket.status, toStatus: ticket.status, actorId, comment: 'Comanda impresa' }, { transaction });
      return { id: ticket.id, status: ticket.status };
    });
  },

  /**
   * Cierra la etapa de Cocina cuando el siguiente responsable confirma el
   * handoff. Reparto lo hace al recoger; Salon al cerrar la mesa. Asi Cocina no
   * puede declarar por adelantado una entrega que todavia no ocurrio.
   */
  async dispatchTicketForOrder(
    orderId: number,
    actorId: number | null,
    comment: string,
    transaction: Transaction,
  ): Promise<void> {
    const ticket = await KitchenTicket.findOne({
      where: { orderId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!ticket || ticket.status === TICKET_STATUS.DISPATCHED) return;
    if (ticket.status !== TICKET_STATUS.READY) {
      throw ApiError.unprocessable('Cocina todavia no ha marcado la comanda como lista');
    }

    const from = ticket.status;
    ticket.status = TICKET_STATUS.DISPATCHED;
    ticket.dispatchedAt = new Date();
    await ticket.save({ transaction });
    await KitchenTicketEvent.create({
      ticketId: ticket.id,
      fromStatus: from,
      toStatus: TICKET_STATUS.DISPATCHED,
      actorId,
      comment,
    }, { transaction });

    const order = await Order.findByPk(orderId, {
      attributes: ['orderNumber'],
      transaction,
    });
    transaction.afterCommit(() => {
      publishKitchenEvent({
        type: 'TICKET_UPDATED',
        branchId: ticket.branchId,
        ticketId: ticket.id,
        orderNumber: order?.orderNumber,
        status: ticket.status,
      });
    });
  },

  /**
   * Cierra el ticket de un pedido que muere fuera de la cocina (cancelacion desde
   * el panel o desde la cuenta del cliente).
   *
   * Sin esto la cocina seguia cocinando un pedido muerto y al pulsar "Empezar a
   * preparar" el flujo reventaba con 422, porque el pedido ya estaba en CANCELLED
   * y de ahi solo se sale a REFUNDED: el ticket quedaba inmovil para siempre.
   *
   * IDEMPOTENTE a proposito: quien cancela un pedido no tiene por que saber si
   * habia ticket ni en que estado estaba, y una segunda pasada no debe romper la
   * transaccion de quien llama. No toca inventario ni reservas: de eso ya se
   * encarga el que cancela el pedido (releaseForOrder + releaseReservations), y
   * duplicarlo aqui devolveria el stock dos veces.
   */
  async cancelTicketForOrder(
    orderId: number,
    reason: string,
    transaction?: Transaction,
  ): Promise<void> {
    const ticket = await KitchenTicket.findOne({
      where: { orderId },
      transaction,
      // Con transaccion se bloquea la fila: la cocina puede estar avanzando el mismo
      // ticket en el segundo en que soporte cancela el pedido.
      lock: transaction ? transaction.LOCK.UPDATE : undefined,
    });
    if (!ticket) return;
    // DISPATCHED incluido: el plato ya salio de cocina, no hay nada que parar.
    if (TERMINAL_TICKET_STATUSES.includes(ticket.status)) return;

    const from = ticket.status;
    ticket.status = TICKET_STATUS.CANCELLED;
    await ticket.save({ transaction });

    await KitchenTicketEvent.create(
      {
        ticketId: ticket.id,
        fromStatus: from,
        toStatus: TICKET_STATUS.CANCELLED,
        actorId: null,
        comment: reason.slice(0, 255),
      },
      { transaction },
    );

    logger.warn(`Ticket ${ticket.id} cerrado por cancelacion del pedido ${orderId}: ${reason}`);
  },

  /** Metricas rapidas de la cola, para el encabezado del tablero. */
  async stats(branchId: number) {
    const [queued, preparing, ready, late] = await Promise.all([
      KitchenTicket.count({ where: { branchId, status: TICKET_STATUS.QUEUED } }),
      KitchenTicket.count({ where: { branchId, status: TICKET_STATUS.PREPARING } }),
      KitchenTicket.count({ where: { branchId, status: TICKET_STATUS.READY } }),
      KitchenTicket.count({
        where: {
          branchId,
          status: { [Op.in]: [TICKET_STATUS.QUEUED, TICKET_STATUS.ACCEPTED, TICKET_STATUS.PREPARING] },
          targetAt: { [Op.lt]: new Date() },
        },
      }),
    ]);

    const metricsFrom = new Date(Date.now() - 30 * 24 * 60 * 60_000);
    const rows = await KitchenTicket.findAll({ where: { branchId, createdAt: { [Op.gte]: metricsFrom } }, attributes: ['status', 'createdAt', 'acceptedAt', 'startedAt', 'readyAt', 'incidentAt', 'escalatedAt'], order: [['createdAt', 'DESC']], limit: 5_000 });
    const completedRows = rows.filter((row) => row.status !== TICKET_STATUS.CANCELLED);
    const average = (values: number[]) => values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : 0;
    const acceptedMinutes = completedRows.filter((row) => row.acceptedAt).map((row) => (row.acceptedAt!.getTime() - row.createdAt.getTime()) / 60000);
    const prepMinutes = completedRows.filter((row) => row.startedAt && row.readyAt).map((row) => (row.readyAt!.getTime() - row.startedAt!.getTime()) / 60000);
    return { queued, preparing, ready, late, incidents: rows.filter((row) => row.status === TICKET_STATUS.ON_HOLD).length, escalated: rows.filter((row) => row.escalatedAt !== null).length, acceptedAvgMinutes: average(acceptedMinutes), prepAvgMinutes: average(prepMinutes) };
  },
};

export type OperationsService = typeof operationsService;

/**
 * Suelta y con nombre para quien cancela pedidos (modulos admin y orders): asi el
 * cierre del ticket se lee como un paso mas de la cancelacion y no obliga a
 * importar el servicio entero.
 */
export const cancelTicketForOrder = operationsService.cancelTicketForOrder;
