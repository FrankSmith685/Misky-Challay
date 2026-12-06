import { ROUTES } from '@constants/routes';

type MetaPixelFunction = {
  (...args: unknown[]): void;
  callMethod?: (...args: unknown[]) => void;
  push?: MetaPixelFunction;
  queue?: unknown[][];
  loaded?: boolean;
  version?: string;
};

declare global {
  interface Window {
    fbq?: MetaPixelFunction;
    _fbq?: MetaPixelFunction;
  }
}

const pixelId = import.meta.env.VITE_META_PIXEL_ID?.trim() ?? '';
const consentKey = 'misky:meta-pixel-consent';
export const META_PIXEL_CONSENT_CHANGED = 'meta-pixel-consent';
export const hasMetaPixel = /^\d+$/.test(pixelId);
export type MetaPixelConsent = 'accepted' | 'rejected' | null;

let pixelLoad: Promise<boolean> | undefined;
let consentGranted = false;
let lastPageView = '';

const trackedPages = new Set<string>([
  ROUTES.home,
  ROUTES.menu,
  ROUTES.customCake,
  ROUTES.howToOrder,
  ROUTES.business,
  ROUTES.coverage,
  ROUTES.branches,
  ROUTES.plans,
  ROUTES.digitalExperiences,
  ROUTES.cakeAr,
  ROUTES.cart,
  ROUTES.checkout,
  ROUTES.checkoutSuccess,
]);
const accessLink = /^\/(admin|cuenta|mesa|vista-3d|experiencias|restablecer-clave)(\/|$)/;
const sensitiveKey = /token|secret|pass(word|code)|session|email|phone|tel[eé]fono/i;

const hasPrivateUrl = (url: URL): boolean =>
  accessLink.test(url.pathname) ||
  [...url.searchParams.keys()].some((key) => sensitiveKey.test(key)) ||
  url.hash.includes('=');

export const getMetaPixelConsent = (): MetaPixelConsent => {
  try {
    const value = localStorage.getItem(consentKey);
    return value === 'accepted' || value === 'rejected' ? value : null;
  } catch {
    return null;
  }
};

const syncPixelConsent = (granted: boolean): void => {
  if (consentGranted === granted || !window.fbq) return;
  window.fbq('consent', granted ? 'grant' : 'revoke');
  consentGranted = granted;
};

export const setMetaPixelConsent = (value: Exclude<MetaPixelConsent, null>): void => {
  try {
    localStorage.setItem(consentKey, value);
  } catch {
    // Si no se guardó la elección, la medición de Meta permanece desactivada.
  }
  if (value === 'rejected') syncPixelConsent(false);
  window.dispatchEvent(new Event(META_PIXEL_CONSENT_CHANGED));
};

const mayTrackPage = (): boolean => {
  if (!hasMetaPixel || typeof window === 'undefined' || getMetaPixelConsent() !== 'accepted') return false;
  const url = new URL(window.location.href);
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  if (hasPrivateUrl(url) || !(trackedPages.has(pathname) || /^\/(menu|tortas)\/[^/]+$/.test(pathname))) return false;
  // El SDK también recoge la URL de referencia de la página inicial.
  return !document.referrer || !hasPrivateUrl(new URL(document.referrer));
};

export const initMetaPixel = (): boolean => {
  if (!mayTrackPage()) return false;
  if (pixelLoad) return true;

  const queued: unknown[][] = [];
  const fbq = ((...args: unknown[]) => {
    if (fbq.callMethod) fbq.callMethod(...args);
    else queued.push(args);
  }) as MetaPixelFunction;
  fbq.queue = queued;
  fbq.push = fbq;
  fbq.loaded = true;
  fbq.version = '2.0';
  window.fbq = fbq;
  window._fbq = fbq;

  fbq('consent', 'revoke');
  fbq('set', 'autoConfig', false, pixelId);
  fbq('init', pixelId);

  const script = document.createElement('script');
  script.async = true;
  script.src = 'https://connect.facebook.net/en_US/fbevents.js';
  script.referrerPolicy = 'origin';
  script.dataset.metaPixel = 'true';
  pixelLoad = new Promise((resolve) => {
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
  });
  document.head.appendChild(script);
  return true;
};

export const trackMetaEvent = (
  eventName: string,
  parameters?: Record<string, string | number | boolean>,
): boolean => {
  if (!initMetaPixel()) return false;
  const source = window.location.href;
  void pixelLoad?.then((loaded) => {
    // Un cambio de ruta durante la descarga puede llevar a una pantalla con una URL privada.
    if (!loaded || window.location.href !== source || !mayTrackPage()) return;
    syncPixelConsent(true);
    window.fbq?.('track', eventName, parameters ?? {});
  });
  return true;
};

export const trackMetaPageView = (pathname: string, search = ''): void => {
  if (!mayTrackPage()) {
    lastPageView = '';
    syncPixelConsent(false);
    return;
  }
  const key = `${pathname}${search}`;
  if (key === lastPageView) return;
  if (trackMetaEvent('PageView')) lastPageView = key;
};
