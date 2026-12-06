import type { CheckoutInput, OrderQuote } from './types';

export function priceConfirmation(quote: OrderQuote): NonNullable<CheckoutInput['priceConfirmation']> {
  return {
    items: quote.items.map(({ productId, variantId, quantity, unitPrice, lineTotal }) =>
      ({ productId, variantId, quantity, unitPrice, lineTotal })),
    subtotal: quote.subtotal, deliveryFee: quote.deliveryFee, discountTotal: quote.discountTotal,
    walletAmount: quote.walletAmount, grandTotal: quote.grandTotal,
    paymentPlan: quote.paymentPlan ?? 'FULL',
    amountDueNow: quote.paymentPlan === 'DEPOSIT_BALANCE' ? quote.depositAmount! : quote.grandTotal,
  };
}
