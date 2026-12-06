import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { authenticate } from '@middlewares/auth.middleware';
import { requireSuperAdmin } from '@middlewares/rbac.middleware';
import { validate } from '@middlewares/validate.middleware';
import { asyncHandler } from '@shared/utils/asyncHandler';
import { ok } from '@shared/http/ApiResponse';
import { audit } from '@shared/utils/audit';
import { platformBillingService } from './platformBilling.service';

const router = Router();
const idParams = z.object({ id: z.coerce.number().int().positive() });
router.post('/webhook', asyncHandler(async (req: Request, res: Response) => {
  await platformBillingService.webhook(req.body as Buffer, req.headers['stripe-signature'] as string | undefined);
  return ok(res, { received: true });
}));
router.use(authenticate, requireSuperAdmin);
router.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
router.get('/', asyncHandler(async (_req, res) => ok(res, await platformBillingService.overview())));
router.post('/initialize', asyncHandler(async (req, res) => {
  await platformBillingService.initialize();
  await audit(req, { action: 'platform.billing.initialize', entity: 'platform_billing_accounts', entityId: 1 });
  return ok(res, await platformBillingService.overview());
}));
router.post('/close', asyncHandler(async (req, res) => {
  const statements = await platformBillingService.closeDue(req.user!.sub);
  await audit(req, { action: 'platform.billing.close', entity: 'platform_commission_statements', after: { periods: statements.map((statement) => statement.period) } });
  return ok(res, await platformBillingService.overview());
}));
router.get('/statements/:id', validate(z.object({ params: idParams })), asyncHandler(async (req, res) => ok(res, await platformBillingService.detail(Number(req.params.id)))));
router.post('/statements/:id/manual-payment', validate(z.object({ params: idParams, body: z.object({
  method: z.enum(['YAPE', 'PLIN', 'BANK_TRANSFER', 'CARD', 'CASH']), reference: z.string().trim().min(3).max(120),
  amount: z.number().positive().max(100000000), notes: z.string().trim().max(500).optional(), verified: z.literal(true),
}) })), asyncHandler(async (req, res) => {
  const result = await platformBillingService.recordManual(Number(req.params.id), req.body, req.user!.sub);
  await audit(req, { action: 'platform.billing.manual-payment', entity: 'platform_commission_statements', entityId: Number(req.params.id), after: { method: req.body.method, reference: req.body.reference, amount: req.body.amount, verified: true } });
  return ok(res, result);
}));
router.post('/statements/:id/reconcile', validate(z.object({ params: idParams })), asyncHandler(async (req, res) => {
  const detail = await platformBillingService.detail(Number(req.params.id));
  for (const payment of detail.payments.filter((entry) => entry.source === 'AUTOMATIC' && entry.status === 'PENDING')) await platformBillingService.reconcilePayment(payment.id);
  return ok(res, await platformBillingService.detail(Number(req.params.id)));
}));
router.post('/statements/:id/retry', validate(z.object({ params: idParams })), asyncHandler(async (req, res) => {
  const result = await platformBillingService.charge(Number(req.params.id), new Date(), true);
  await audit(req, { action: 'platform.billing.charge', entity: 'platform_commission_statements', entityId: Number(req.params.id) });
  return ok(res, result);
}));
router.post('/card/setup', validate(z.object({ body: z.object({ email: z.string().trim().email().max(160), consent: z.literal(true) }) })), asyncHandler(async (req, res) => {
  const result = await platformBillingService.startCardSetup(req.body.email, req.user!.sub, req.body.consent);
  await audit(req, { action: 'platform.billing.card-consent', entity: 'platform_billing_accounts', entityId: 1, after: { consent: true } });
  return ok(res, result);
}));
router.post('/card/complete', validate(z.object({ body: z.object({ sessionId: z.string().regex(/^cs_(test_|live_)?[A-Za-z0-9_]+$/).max(255) }) })), asyncHandler(async (req, res) => {
  await platformBillingService.completeCardSetup(req.body.sessionId);
  return ok(res, await platformBillingService.overview());
}));
router.post('/card/disable', asyncHandler(async (req, res) => {
  await platformBillingService.disableAutomatic();
  await audit(req, { action: 'platform.billing.automatic-disabled', entity: 'platform_billing_accounts', entityId: 1 });
  return ok(res, await platformBillingService.overview());
}));
export default router;
