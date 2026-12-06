import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { Check, ShoppingBag, X } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { ResponsiveImage } from '@components/common/ResponsiveImage';
import { ROUTES } from '@constants/routes';
import { formatCurrency } from '@lib/format';
import type { CartItem } from '@/types/domain';
import { useAppSelector } from '@app/hooks';

const CartFeedback = createContext<(item: CartItem) => void>(() => undefined);
export const useCartFeedback = () => useContext(CartFeedback);

/** Una misma confirmación para productos de catálogo y tortas. */
export function CartFeedbackProvider({ children }: { children: ReactNode }) {
  const [item, setItem] = useState<CartItem | null>(null);
  const { pathname } = useLocation();
  const totalItems = useAppSelector((state) =>
    state.cart.items.reduce((total, entry) => total + entry.quantity, 0),
  );

  useEffect(() => {
    setItem(null);
  }, [pathname]);

  useEffect(() => {
    if (!item) return undefined;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setItem(null);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [item]);

  const feedback = item && typeof document !== 'undefined' ? createPortal(
    <div
      className="fixed inset-0 z-[1600] flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-6"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) setItem(null);
      }}
    >
      <section
        className="relative flex max-h-[min(90svh,720px)] w-full max-w-[520px] flex-col overflow-y-auto rounded-t-[24px] bg-white shadow-[0_24px_80px_rgba(23,50,77,.28)] sm:rounded-[18px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cart-added-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="mx-auto mt-3 h-1 w-10 shrink-0 rounded-full bg-line sm:hidden" aria-hidden="true" />
        <header className="flex items-start gap-3 border-b border-line px-4 pb-4 pt-3 sm:px-8 sm:pt-8">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-700 text-white">
            <ShoppingBag className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="cart-added-title" className="text-lg font-black tracking-tight text-ink sm:text-xl">Producto agregado</h2>
            <p className="mt-1 text-xs leading-5 text-ink-muted">Revisa el producto antes de continuar con tu compra.</p>
          </div>
          <button
            type="button"
            aria-label="Cerrar confirmación"
            onClick={() => setItem(null)}
            className="grid size-11 shrink-0 place-items-center rounded-full text-ink-muted transition hover:bg-surface-muted"
          >
            <X className="size-5" />
          </button>
        </header>

        <div className="p-4 sm:p-8 sm:pt-6">
          <div className="flex min-w-0 items-center gap-3">
            <ResponsiveImage
              src={item.imageUrl || '/images/cakes/custom.svg'}
              sizes="72px"
              variant="thumbnail"
              alt=""
              className="size-20 shrink-0 rounded-xl bg-surface-muted object-cover sm:size-24"
            />
            <div className="min-w-0 flex-1">
              <p className="break-words text-base font-extrabold text-brand-800">{item.name}</p>
              <p className="mt-1 text-xs leading-5 text-ink-muted">{item.variantName}</p>
              <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-brand-800">
                <Check className="size-3.5" /> Agregado al carrito
              </p>
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-brand-100 bg-brand-50 px-3 py-2.5">
            <span className="text-xs font-semibold text-brand-900">
              {item.quantity} {item.quantity === 1 ? 'unidad' : 'unidades'} agregada{item.quantity === 1 ? '' : 's'}
            </span>
            <strong className="text-lg text-brand-800">{formatCurrency(item.lineTotal)}</strong>
          </div>
          <p className="mt-3 rounded-xl border border-line bg-surface-muted px-3 py-2 text-center text-xs font-semibold text-ink-muted">
            Tu carrito tiene {totalItems} {totalItems === 1 ? 'unidad' : 'unidades'} en total.
          </p>
        </div>

        <footer className="mt-auto grid gap-2 border-t border-line bg-white p-4 sm:grid-cols-2 sm:px-8 sm:pb-8">
          <Button component={Link} to={ROUTES.cart} onClick={() => setItem(null)}>
            Ir al carrito
          </Button>
          <Button variant="outline" onClick={() => setItem(null)}>
            Seguir comprando
          </Button>
        </footer>
      </section>
    </div>,
    document.body,
  ) : null;

  return (
    <CartFeedback.Provider value={setItem}>
      {children}
      {feedback}
    </CartFeedback.Provider>
  );
}
