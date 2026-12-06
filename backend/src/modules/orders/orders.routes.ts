import { Router } from 'express';
import { authenticate, optionalAuth } from '@middlewares/auth.middleware';
import { validate } from '@middlewares/validate.middleware';
import { ordersController } from './orders.controller';
import {
  cancelOrderSchema,
  listOrdersSchema,
  orderNumberSchema,
  retryPaymentSchema,
  balancePaymentSchema,
} from './orders.validation';

/**
 * Modulo ORDERS (M09).
 * Prefijo: /api/v1/orders
 *
 * El detalle usa optionalAuth: un invitado puede seguir su pedido con el numero,
 * pero si el pedido pertenece a un cliente, solo ese cliente lo ve.
 */
const router = Router();

router.get('/', authenticate, validate(listOrdersSchema), ordersController.list);
router.get('/:orderNumber', optionalAuth, validate(orderNumberSchema), ordersController.detail);
router.delete('/history', authenticate, ordersController.removeHistory);
router.delete('/:orderNumber', authenticate, validate(orderNumberSchema), ordersController.remove);
router.post('/:orderNumber/whatsapp/stop', optionalAuth, validate(orderNumberSchema), ordersController.stopWhatsapp);

/*
 * Reintento del cobro. Exige sesion y solo lo puede pedir el dueno del pedido: el
 * numero de pedido viaja en correos y pantallas, y quien lo tenga no debe poder
 * abrir un cobro a nombre de otra persona.
 *
 * Sin limitador propio a proposito: el servicio devuelve la sesion que ya existe
 * mientras siga viva, asi que repetir la llamada no genera trabajo en la pasarela.
 */
router.post(
  '/:orderNumber/payment/retry',
  optionalAuth,
  validate(retryPaymentSchema),
  ordersController.retryPayment,
);

router.post('/:orderNumber/payment/reconcile', optionalAuth, validate(orderNumberSchema), ordersController.reconcilePayment);

router.post(
  '/:orderNumber/payment/balance',
  optionalAuth,
  validate(balancePaymentSchema),
  ordersController.balancePayment,
);

router.post(
  '/:orderNumber/cancel',
  optionalAuth,
  validate(cancelOrderSchema),
  ordersController.cancel,
);

export default router;
