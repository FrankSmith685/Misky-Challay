import { Router } from 'express';
import { validate } from '@middlewares/validate.middleware';
import { optionalAuth } from '@middlewares/auth.middleware';
import { couponLimiter, quoteLimiter } from '@middlewares/rateLimit.middleware';
import { checkoutController } from './checkout.controller';
import { placeSchema, quoteSchema } from './checkout.validation';

/**
 * Modulo CHECKOUT (M08).
 * Prefijo: /api/v1/checkout
 *
 * La sesión es opcional. Al confirmar como invitado se solicitan los datos
 * de contacto y se emite una credencial privada para consultar el pedido.
 */
const router = Router();

router.post(
  '/quote',
  quoteLimiter,
  couponLimiter,
  optionalAuth,
  validate(quoteSchema),
  checkoutController.quote,
);
router.post('/place', couponLimiter, optionalAuth, validate(placeSchema), checkoutController.place);
router.post('/availability', quoteLimiter, optionalAuth, validate(quoteSchema), checkoutController.availability);

export default router;
