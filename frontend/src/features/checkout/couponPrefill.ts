export const PENDING_COUPON_STORAGE = 'dulceflow:pending-coupon:v1';

export const rememberPendingCoupon = (code: string): void => {
  try {
    window.localStorage.setItem(PENDING_COUPON_STORAGE, code.trim().toUpperCase());
  } catch {
    // La compra sigue funcionando con ingreso manual si el navegador bloquea storage.
  }
};

export const takePendingCoupon = (): string | null => {
  try {
    const code = window.localStorage.getItem(PENDING_COUPON_STORAGE)?.trim().toUpperCase() ?? '';
    window.localStorage.removeItem(PENDING_COUPON_STORAGE);
    return code || null;
  } catch {
    return null;
  }
};
