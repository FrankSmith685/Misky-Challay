import { CreditCard } from 'lucide-react';
import { PAYMENT_BRANDS } from '@constants/paymentBrands';

type PaymentMethod = 'ONLINE' | 'YAPE' | 'PLIN';
export function CheckoutPaymentMethods({
  value,
  onChange,
  online,
  yape,
  plin,
  disabled = false,
}: {
  value: PaymentMethod;
  onChange: (value: PaymentMethod) => void;
  online: boolean;
  yape: boolean;
  plin: boolean;
  disabled?: boolean;
}) {
  const methods = [
    ...(online ? [{ value: 'ONLINE' as const, label: 'Tarjeta de crédito o débito' }] : []),
    ...(yape ? [{ value: 'YAPE' as const, label: 'Yape' }] : []),
    ...(plin ? [{ value: 'PLIN' as const, label: 'Plin' }] : []),
  ];
  return (
    <fieldset
      disabled={disabled}
      className="m-0 min-w-0 overflow-hidden rounded-[20px] border border-line p-0 disabled:opacity-60"
    >
      <legend className="sr-only">Método de pago</legend>
      {methods.map((method) => (
        <label
          key={method.value}
          className={`flex min-h-16 cursor-pointer items-center gap-3 border-b border-line px-3 py-3 last:border-0 ${value === method.value ? 'bg-brand-50/50' : 'bg-white'}`}
        >
          {method.value === 'YAPE' || method.value === 'PLIN' ? (
            <img
              src={PAYMENT_BRANDS[method.value].src}
              alt=""
              className="size-10 shrink-0 object-contain"
            />
          ) : (
            <CreditCard className="size-6 shrink-0 text-brand-700" />
          )}
          <span className="min-w-0 flex-1 text-[15px] font-medium leading-5 text-ink lg:text-sm">
            {method.label}
          </span>
          <input
            type="radio"
            name="checkout-payment-method"
            value={method.value}
            checked={value === method.value}
            onChange={() => onChange(method.value)}
            className="size-4 shrink-0 accent-brand-700"
          />
        </label>
      ))}
    </fieldset>
  );
}
