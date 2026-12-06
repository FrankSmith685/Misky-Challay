import { api } from '@services/api/client';
import type { ApiSuccess } from '@/types/api';

export interface CommissionMovement {
  id: number; orderId: number; orderNumber: string; branchId: number; kind: 'PAYMENT' | 'REFUND' | 'ADJUSTMENT' | 'PREVIOUS_PAYMENT';
  method: string; baseAmount: number; commissionAmount: number; rate: number; occurredAt: string; description: string;
}
export interface MonthlyStatement {
  id: number; period: string; status: 'ISSUED' | 'PAID' | 'CREDITED'; baseAmount: number; commissionAmount: number;
  previousPayments: number; creditApplied: number; creditGenerated: number; amountDue: number; dueAt: string; issuedAt: string; paidAt: string | null;
  isOverdue?: boolean; paymentPending?: boolean; autoChargeEligible?: boolean;
}
export interface MonthlyPayment {
  id: number; source: 'MANUAL' | 'AUTOMATIC'; method: string; status: 'PENDING' | 'SUCCEEDED' | 'FAILED'; amount: number;
  reference: string | null; providerReference: string | null; failureReason: string | null; attemptNumber: number;
  nextRetryAt: string | null; verifiedBy: number | null; notes: string | null; paidAt: string | null; createdAt: string;
}
export interface MonthlyStatementDetail { statement: MonthlyStatement; movements: CommissionMovement[]; payments: MonthlyPayment[] }
export interface MonthlyBillingOverview {
  initialized: boolean; hasClosablePeriods: boolean; rate: number; timezone: string; currency: string; billingDay: number; jobsEnabled: boolean;
  provider: { provider: string; configured: boolean; mode: 'live' | 'test' | 'disabled' };
  account: { autoChargeEnabled: boolean; autoChargeFromPeriod: string | null; cardBrand: string | null; cardLast4: string | null; email: string | null; consentAcceptedAt: string | null; consentVersion: string };
  creditBalance: number;
  draft: { period: string; baseAmount: number; commissionAmount: number; previousPayments: number; creditApplied: number; creditGenerated: number; amountDue: number; movements: CommissionMovement[] };
  statements: MonthlyStatement[];
}
const root = '/platform-billing';
const unwrap = <T>(response: { data: ApiSuccess<T> }): T => response.data.data;
export const platformBillingApi = {
  overview: async () => unwrap(await api.get<ApiSuccess<MonthlyBillingOverview>>(root)),
  initialize: async () => unwrap(await api.post<ApiSuccess<MonthlyBillingOverview>>(`${root}/initialize`)),
  close: async () => unwrap(await api.post<ApiSuccess<MonthlyBillingOverview>>(`${root}/close`)),
  detail: async (id: number) => unwrap(await api.get<ApiSuccess<MonthlyStatementDetail>>(`${root}/statements/${id}`)),
  manual: async (id: number, input: { method: string; reference: string; amount: number; notes: string; verified: true }) => unwrap(await api.post<ApiSuccess<MonthlyStatementDetail>>(`${root}/statements/${id}/manual-payment`, input)),
  reconcile: async (id: number) => unwrap(await api.post<ApiSuccess<MonthlyStatementDetail>>(`${root}/statements/${id}/reconcile`)),
  retry: async (id: number) => unwrap(await api.post<ApiSuccess<MonthlyStatementDetail>>(`${root}/statements/${id}/retry`)),
  setup: async (email: string, consent: true) => unwrap(await api.post<ApiSuccess<{ url: string }>>(`${root}/card/setup`, { email, consent })),
  complete: async (sessionId: string) => unwrap(await api.post<ApiSuccess<MonthlyBillingOverview>>(`${root}/card/complete`, { sessionId })),
  disable: async () => unwrap(await api.post<ApiSuccess<MonthlyBillingOverview>>(`${root}/card/disable`)),
};
