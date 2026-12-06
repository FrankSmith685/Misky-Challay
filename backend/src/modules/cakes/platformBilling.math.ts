export const cents = (amount: number): number => {
  if (!Number.isFinite(Number(amount))) throw new Error('Importe monetario inválido');
  return Math.round((Number(amount) + Number.EPSILON) * 100);
};
export const money = (amount: number): number => cents(amount) / 100;
export const monthInLima = (date = new Date()): string => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Lima', year: 'numeric', month: '2-digit',
}).format(date).replace(/^(\d{2})\/(\d{4})$/, '$2-$1');

export const validPeriod = (period: string): boolean => /^20\d{2}-(0[1-9]|1[0-2])$/.test(period);
export const shiftMonth = (period: string, shift: number): string => {
  if (!validPeriod(period)) throw new Error('Período inválido');
  const date = new Date(Date.UTC(Number(period.slice(0, 4)), Number(period.slice(5)) - 1 + shift, 1));
  return date.toISOString().slice(0, 7);
};
export const periodEnd = (period: string): Date => new Date(`${shiftMonth(period, 1)}-01T00:00:00-05:00`);
export const dueForPeriod = (period: string, day = 5): Date => new Date(`${shiftMonth(period, 1)}-${String(day).padStart(2, '0')}T23:59:59-05:00`);

export type MovementKind = 'PAYMENT' | 'REFUND' | 'ADJUSTMENT' | 'PREVIOUS_PAYMENT';
export type MovementValue = { kind: MovementKind; baseAmount: number; commissionAmount: number; method: string };
export const statementTotals = (movements: MovementValue[], availableCredit = 0) => {
  const baseAmount = movements.reduce((sum, entry) => sum + cents(entry.baseAmount), 0);
  const commissionAmount = movements.filter((entry) => entry.kind !== 'PREVIOUS_PAYMENT').reduce((sum, entry) => sum + cents(entry.commissionAmount), 0);
  const previousPayments = -movements.filter((entry) => entry.kind === 'PREVIOUS_PAYMENT').reduce((sum, entry) => sum + cents(entry.commissionAmount), 0);
  const net = commissionAmount - previousPayments;
  const creditApplied = Math.min(Math.max(net, 0), Math.max(cents(availableCredit), 0));
  const creditGenerated = Math.max(-net, 0);
  return { baseAmount: baseAmount / 100, commissionAmount: commissionAmount / 100, previousPayments: previousPayments / 100,
    creditApplied: creditApplied / 100, creditGenerated: creditGenerated / 100, amountDue: Math.max(0, net - creditApplied) / 100,
    creditBalance: (cents(availableCredit) - creditApplied + creditGenerated) / 100 };
};

export const normalizedReference = (reference: string): string => reference.trim().toLocaleUpperCase('es-PE').replace(/\s+/g, ' ');
export const retryAt = (attemptNumber: number, now: Date): Date | null => attemptNumber >= 3 ? null
  : new Date(now.getTime() + (attemptNumber === 1 ? 2 : 3) * 24 * 60 * 60 * 1000);

export type AccrualInput = { sourceKey: string; amount: number; occurredAt: Date; method: string; description: string };
/** Cumulative rounding keeps deposits + balance equal to exactly one commission. */
export const paymentAccruals = (base: number, collectible: number, rate: number, receipts: AccrualInput[]) => {
  let paid = 0;
  let priorBase = 0;
  let priorFee = 0;
  return receipts.map((receipt) => {
    paid += cents(receipt.amount);
    const cumulativeBase = cents(base * (collectible > 0 ? Math.min(1, paid / cents(collectible)) : 1));
    const cumulativeFee = Math.round(cumulativeBase * rate);
    const entry = { ...receipt, kind: 'PAYMENT' as const, baseAmount: (cumulativeBase - priorBase) / 100, commissionAmount: (cumulativeFee - priorFee) / 100 };
    priorBase = cumulativeBase; priorFee = cumulativeFee;
    return entry;
  });
};
