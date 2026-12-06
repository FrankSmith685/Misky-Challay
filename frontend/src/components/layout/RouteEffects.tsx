import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { ROUTES } from '@constants/routes';
import { useStorefront } from '@features/home/content/StorefrontContext';
import { applyStorefrontSeo } from '@features/home/content/storefrontSeo';
import { MENU_SEO } from '@features/home/content/menuSeo';
import { defaultStorefront } from '@features/home/content/storefront.schema';
import { META_PIXEL_CONSENT_CHANGED, trackMetaEvent, trackMetaPageView } from '@services/metaPixel';

const BRAND = 'Misky Challay';
const FALLBACK_CONTENT = defaultStorefront();

/** Titulo por ruta exacta. Se indexa por las constantes para que no se separen del router. */
const EXACT_TITLES: Record<string, string> = {
  '/experiencias/renzo': 'Experiencia web de Renzo',
  '/experiencias/renzo-qr': 'QR de la experiencia de Renzo',
  '/experiencias/renzo-qr/imagen': 'QR de la experiencia de Renzo',
  '/experiencias/patricia-video': 'Video sorpresa para Patricia',
  '/experiencias/patricia-video-qr': 'QR del video de Patricia',
  '/experiencias/patricia-video-qr/imagen': 'QR del video de Patricia',
  '/experiencias/audios-confi': 'Audios de la confi',
  '/experiencias/audios-confi-qr': 'QR de los audios de la confi',
  '/experiencias/audios-confi-qr/imagen': 'QR de los audios de la confi',
  '/experiencias/audio-abril': 'Audio sorpresa para Abril',
  '/experiencias/audio-abril-qr': 'QR del audio de Abril',
  '/experiencias/audio-abril-qr/imagen': 'QR del audio de Abril',
  '/experiencias/audio-gian-franco': 'Audio sorpresa para Gian Franco',
  '/experiencias/audio-gian-franco-qr': 'QR del audio de Gian Franco',
  '/experiencias/audio-gian-franco-qr/imagen': 'QR del audio de Gian Franco',
  [ROUTES.business]: 'Para empresas',
  [ROUTES.howToOrder]: 'Cómo hacer tu pedido',
  [ROUTES.adminHomeContent]: 'Contenido del inicio',
  [ROUTES.customCake]: 'Crea tu torta',
  [ROUTES.specialCake]: 'Solicitar diseño especial',
  [ROUTES.builder]: 'Crea tu torta',
  [ROUTES.designRequests]: 'Mis diseños',
  [ROUTES.adminCakes]: 'Producción de tortas',
  [ROUTES.plans]: 'Planes',
  [ROUTES.coverage]: 'Zonas de entrega',
  [ROUTES.digitalExperiences]: 'Experiencias digitales',
  [ROUTES.cart]: 'Tu carrito',
  [ROUTES.checkout]: 'Finalizar compra',
  [ROUTES.culqiCheckout]: 'Pago seguro',
  [ROUTES.checkoutSuccess]: 'Pedido confirmado',
  [ROUTES.paymentSimulator]: 'Simulador de pago',
  [ROUTES.login]: 'Ingresar',
  [ROUTES.register]: 'Crear cuenta',
  [ROUTES.forgotPassword]: 'Recuperar contraseña',
  [ROUTES.resetPassword]: 'Restablecer contraseña',
  [ROUTES.complaints]: 'Libro de reclamaciones',
  [ROUTES.privacy]: 'Política de privacidad',
  [ROUTES.terms]: 'Términos y condiciones',
  [ROUTES.cookies]: 'Política de cookies',
  [ROUTES.deleteAccount]: 'Eliminar mi cuenta',
  [ROUTES.account]: 'Mi cuenta',
  [ROUTES.accountNotifications]: 'Notificaciones',
  [ROUTES.accountProfile]: 'Mi perfil',
  [ROUTES.accountOrders]: 'Mis pedidos',
  [ROUTES.accountWallet]: 'Mi saldo',
  [ROUTES.accountAddresses]: 'Mis direcciones',
  [ROUTES.accountFavorites]: 'Mis favoritos',
  [ROUTES.accountSavedBowls]: 'Recetas guardadas',
};

/**
 * Rutas con parte variable. El titulo se arma con lo que ya viaja en la URL; las
 * paginas que conocen el dato real (nombre del plato) lo afinan despues, porque su
 * efecto corre por debajo del de este componente.
 */
const PATTERN_TITLES: Array<[RegExp, (match: RegExpMatchArray) => string]> = [
  [/^\/tortas\/[^/]+$/, () => 'Crea tu torta'],
  [/^\/cuenta\/pedidos\/([^/]+)$/, (match) => `Pedido ${decodeURIComponent(match[1])}`],
  [
    /^\/menu\/([^/]+)$/,
    (match) => {
      const words = decodeURIComponent(match[1]).replace(/-/g, ' ').trim();
      return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Menú';
    },
  ],
  [/^\/admin(\/|$)/, () => 'Panel de gestión'],
];

const resolveTitle = (pathname: string, search = ''): string => {
  // Sin la barra final, "/menu/" y "/menu" no son la misma clave.
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (path === ROUTES.home) return FALLBACK_CONTENT.seo.homeTitle;
  if (new URLSearchParams(search).get('solicitud') === 'especial') {
    return `Solicitar diseño especial | ${BRAND}`;
  }
  if (path === ROUTES.menu) return MENU_SEO.title;
  const exact = EXACT_TITLES[path];
  if (exact) return `${exact} | ${BRAND}`;

  for (const [pattern, build] of PATTERN_TITLES) {
    const match = path.match(pattern);
    if (match) return `${build(match)} | ${BRAND}`;
  }

  return `Página no encontrada | ${BRAND}`;
};

/**
 * Efectos al cambiar de ruta:
 *  - Pone el titulo del navegador (pestañas, historial y lo que se comparte).
 *  - Sube el scroll al cambiar de pantalla; los filtros de la misma ruta conservan la posicion.
 *  - Mueve el foco al contenido principal (navegación por teclado / lectores).
 *  - Anuncia la página nueva por una región aria-live.
 */
export const RouteEffects = () => {
  const { pathname, search, hash } = useLocation();
  const { content } = useStorefront();
  const seoContent =
    pathname === ROUTES.home || pathname === ROUTES.howToOrder ? content : FALLBACK_CONTENT;
  const [announcement, setAnnouncement] = useState('');
  const isFirstRender = useRef(true);
  const previousPathname = useRef(pathname);

  useEffect(() => {
    const pathnameChanged = previousPathname.current !== pathname;
    previousPathname.current = pathname;
    if ((pathnameChanged || isFirstRender.current) && !hash) {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    }

    // En la carga inicial no robamos el foco del navegador.
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    let focusFrame: number | null = null;
    let focusAttempts = 0;
    const focusMainAfterModalCleanup = () => {
      const root = document.getElementById('root');
      if (root?.getAttribute('aria-hidden') === 'true') {
        if (focusAttempts < 30) {
          focusAttempts += 1;
          focusFrame = window.requestAnimationFrame(focusMainAfterModalCleanup);
        }
        return;
      }

      const main = document.querySelector('main');
      if (main instanceof HTMLElement) {
        main.setAttribute('tabindex', '-1');
        main.focus({ preventScroll: true });
      }
    };
    focusFrame = window.requestAnimationFrame(focusMainAfterModalCleanup);

    const timer = window.setTimeout(() => {
      const heading = document.querySelector('main h1')?.textContent?.trim();
      setAnnouncement(heading ? `${heading}. Página cargada.` : 'Página cargada.');
    }, 120);
    return () => {
      window.clearTimeout(timer);
      if (focusFrame !== null) {
        window.cancelAnimationFrame(focusFrame);
      }
    };
  }, [hash, pathname, search]);

  useEffect(() => {
    if (!hash) return undefined;

    let frame: number | null = null;
    let attempts = 0;
    const scrollToHash = () => {
      const target = document.getElementById(hash.slice(1));
      if (target) {
        target.scrollIntoView({ behavior: 'auto', block: 'start' });
        return;
      }
      if (attempts < 60) {
        attempts += 1;
        frame = window.requestAnimationFrame(scrollToHash);
      }
    };

    frame = window.requestAnimationFrame(scrollToHash);
    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, [hash, pathname, search]);

  useEffect(() => {
    applyStorefrontSeo(pathname, seoContent, resolveTitle(pathname, search));
  }, [pathname, search, seoContent]);

  useEffect(() => {
    const trackCurrentPage = () => trackMetaPageView(pathname, search);
    trackCurrentPage();
    window.addEventListener(META_PIXEL_CONSENT_CHANGED, trackCurrentPage);
    window.addEventListener('storage', trackCurrentPage);

    const handleWhatsAppClick = (event: MouseEvent) => {
      const target =
        event.target instanceof Element
          ? event.target.closest<HTMLAnchorElement>('a[href*="wa.me"], a[href*="api.whatsapp.com"]')
          : null;
      if (target) trackMetaEvent('Contact', { content_name: 'whatsapp' });
    };
    document.addEventListener('click', handleWhatsAppClick);
    return () => {
      document.removeEventListener('click', handleWhatsAppClick);
      window.removeEventListener(META_PIXEL_CONSENT_CHANGED, trackCurrentPage);
      window.removeEventListener('storage', trackCurrentPage);
    };
  }, [pathname, search]);

  return (
    <div aria-live="polite" aria-atomic="true" className="sr-only">
      {announcement}
    </div>
  );
};
