import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ShoppingBag } from 'lucide-react';
import { AppLogo } from '@components/common/AppLogo';
import { useAppSelector } from '@app/hooks';
import { ROUTES } from '@constants/routes';

export function ProductHeader() {
  const navigate = useNavigate();
  const count = useAppSelector((state) =>
    state.cart.items.reduce((total, item) => total + item.quantity, 0),
  );
  const handleBack = () => {
    const detail = { handled: false };
    window.dispatchEvent(new CustomEvent('misky:product-back', { detail }));
    if (!detail.handled) {
      if (window.history.state?.idx > 0) navigate(-1);
      else navigate(ROUTES.menu);
    }
  };
  return (
    <header
      className="sticky top-0 z-30 border-b border-line bg-white/95 shadow-[0_1px_8px_rgba(23,50,77,0.06)] backdrop-blur lg:hidden"
      style={{ paddingTop: 'env(safe-area-inset-top)' }}
    >
      <div className="relative grid h-14 grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-3 px-3 sm:px-4">
        <button
          type="button"
          aria-label="Volver"
          className="grid size-11 place-items-center rounded-full text-ink transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
          onClick={handleBack}
        >
          <ArrowLeft className="size-5" />
        </button>
        <AppLogo className="relative z-10 justify-self-center [&>span]:h-11 [&>span]:w-36 [&>span]:max-w-[calc(100vw-8rem)]" />
        <Link
          to={ROUTES.cart}
          aria-label={`Ver carrito, ${count} productos`}
          className="relative grid size-11 place-items-center rounded-full text-ink transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
        >
          <ShoppingBag className="size-5" />
          {count > 0 && (
            <span className="absolute right-[-2px] top-[-2px] grid min-h-[18px] min-w-[18px] place-items-center rounded-full border-2 border-white bg-brand-700 px-1 text-[10px] font-bold leading-none text-white">
              {count}
            </span>
          )}
        </Link>
      </div>
    </header>
  );
}
