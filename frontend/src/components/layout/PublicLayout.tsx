import { Outlet, useLocation } from 'react-router-dom';
import { Header } from './Header';
import { Footer } from './Footer';
import { LocationModal } from '@features/geo/components/LocationModal';
import { RouteEffects } from './RouteEffects';
import { CookieConsent } from './CookieConsent';
import { ActiveOrderPill } from './ActiveOrderPill';
import { ROUTES } from '@constants/routes';
import { ProductHeader } from './ProductHeader';
import { CartFeedbackProvider } from '@features/cart/components/CartFeedbackProvider';

const AUTH_PATHS: Set<string> = new Set([
  ROUTES.login,
  ROUTES.register,
  ROUTES.forgotPassword,
  ROUTES.resetPassword,
  ROUTES.mobileResetPassword,
]);

export const PublicLayout = () => {
  const { pathname } = useLocation();
  const normalizedPathname = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const isHome = normalizedPathname === ROUTES.home;
  const isAuthRoute = AUTH_PATHS.has(normalizedPathname);
  const isCheckout =
    normalizedPathname === ROUTES.checkout || normalizedPathname.startsWith(`${ROUTES.checkout}/`);
  const isCart = normalizedPathname === ROUTES.cart;
  const isPlans = normalizedPathname === ROUTES.plans;
  const isCakeFlow =
    normalizedPathname === ROUTES.customCake ||
    normalizedPathname === ROUTES.specialCake ||
    normalizedPathname.startsWith('/tortas/');
  const isProduct =
    /^\/menu\/[^/]+$/.test(normalizedPathname) ||
    (/^\/tortas\/[^/]+$/.test(normalizedPathname) && normalizedPathname !== ROUTES.specialCake);

  if (isAuthRoute) {
    return (
      <div className="auth-public-shell flex min-h-screen flex-col bg-surface-muted">
        <RouteEffects />
        <a href="#main-content" className="skip-link">
          Saltar al contenido
        </a>
        <main id="main-content" className="flex-1" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    );
  }

  return (
    <CartFeedbackProvider>
      <div className="public-shell flex min-h-screen flex-col">
        <RouteEffects />
        <a href="#main-content" className="skip-link">
          Saltar al contenido
        </a>
        {isCheckout || isCakeFlow ? (
          <Header />
        ) : isProduct ? (
          <>
            <ProductHeader />
            <div className="hidden lg:contents">
              <Header />
            </div>
          </>
        ) : (
          <Header />
        )}
        {!isHome && !isCheckout && !isCart && !isPlans && (
          <div className={isProduct ? 'hidden lg:contents' : 'contents'}>
            <ActiveOrderPill />
          </div>
        )}
        <main
          id="main-content"
          className={isProduct ? 'flex-1 bg-white lg:bg-surface-muted' : 'flex-1'}
          tabIndex={-1}
        >
          <Outlet />
        </main>
        {!isCheckout && !isCart && (
          <div className={isProduct ? 'hidden lg:contents' : 'contents'}>
            <Footer />
          </div>
        )}
        <LocationModal />
        <CookieConsent />
      </div>
    </CartFeedbackProvider>
  );
};
