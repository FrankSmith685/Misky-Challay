import { ApiError } from '@shared/errors/ApiError';

/** The server still prices the order; this records the amounts the buyer reviewed. */
export interface PriceConfirmation {
  items: Array<{ productId: number; variantId: number; quantity: number; unitPrice: number; lineTotal: number }>;
  subtotal: number;
  deliveryFee: number;
  discountTotal: number;
  walletAmount: number;
  grandTotal: number;
  paymentPlan: 'FULL' | 'DEPOSIT_BALANCE';
  amountDueNow: number;
}

type PricedOrder = Omit<PriceConfirmation, 'paymentPlan' | 'amountDueNow'>;
type PaymentPlan = { paymentPlan: 'FULL' | 'DEPOSIT_BALANCE'; depositAmount: number };
const cents = (value: number) => Math.round((value + Number.EPSILON) * 100);

export function assertPriceConfirmation(
  expected: PriceConfirmation | undefined,
  quote: PricedOrder,
  plan: PaymentPlan,
): void {
  // Older clients may omit it. Current web and native checkouts always send it.
  if (!expected) return;
  const totals = ['subtotal', 'deliveryFee', 'discountTotal', 'walletAmount', 'grandTotal'] as const;
  const amountDueNow = plan.paymentPlan === 'DEPOSIT_BALANCE' ? plan.depositAmount : quote.grandTotal;
  const matches = totals.every((key) => cents(expected[key]) === cents(quote[key])) &&
    expected.paymentPlan === plan.paymentPlan && cents(expected.amountDueNow) === cents(amountDueNow) &&
    expected.items.length === quote.items.length && expected.items.every((line, index) => {
      const current = quote.items[index];
      return line.productId === current.productId && line.variantId === current.variantId &&
        line.quantity === current.quantity && cents(line.unitPrice) === cents(current.unitPrice) &&
        cents(line.lineTotal) === cents(current.lineTotal);
    });
  if (!matches) {
    throw new ApiError(409,
      'El importe del pedido cambió. Revisa el nuevo desglose y confirma nuevamente. No se creó ni cobró el pedido.',
      'PRICE_CHANGED');
  }
}
