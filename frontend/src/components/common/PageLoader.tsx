import type { ReactNode } from 'react';

import { useEffect, useState } from 'react';
import { ResponsiveImage } from './ResponsiveImage';

interface PageLoaderProps {
  message?: ReactNode;
  label?: string;
  scope?: LoaderScope;
}

export type LoaderScope = 'route' | 'module' | 'table';

/** Loader de ruta compartido por Suspense; ModuleLoader y TableLoader acotan las cargas de datos. */
export const PageLoader = ({
  message = 'Preparando tu experiencia…',
  label = 'Cargando contenido',
  scope = 'route',
}: PageLoaderProps) => (
  <div className={`global-page-loader global-page-loader--${scope}`} role="status" aria-live="polite" aria-busy="true" aria-label={label}>
    <div className="global-page-loader__content">
      <ResponsiveImage
        src="/brand/misky-challay-wordmark.png"
        sizes="(max-width: 639px) 176px, 320px"
        alt="Misky Challay"
        width="640"
        height="160"
        className="global-page-loader__logo"
      />
      <div className="global-page-loader__bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100}>
        <span />
      </div>
      <p>{message}</p>
    </div>
  </div>
);

interface DeferredPageLoaderProps extends Omit<PageLoaderProps, 'scope'> {
  /** Tiempo mínimo antes de mostrar la marca para evitar fogonazos entre vistas. */
  delay?: number;
  scope?: LoaderScope;
}

/**
 * Loader único para transiciones y cargas iniciales.
 *
 * Suspense monta su fallback incluso cuando el chunk llega casi de inmediato.
 * Esperar un instante evita que esa espera corta se convierta en una pantalla
 * completa y, cuando la vista sí tarda, conserva una única señal de carga.
 */
export const DeferredPageLoader = ({ delay = 180, scope = 'route', ...props }: DeferredPageLoaderProps) => {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), delay);
    return () => window.clearTimeout(timer);
  }, [delay]);

  return visible ? <PageLoader {...props} scope={scope} /> : null;
};

/** Carga inicial de una vista después de que su módulo ya fue descargado. */
export const ModuleLoader = (props: Omit<PageLoaderProps, 'scope'>) => (
  <DeferredPageLoader {...props} scope="module" />
);

/** Carga acotada para tablas, listados y paneles que ya tienen contexto visible. */
export const TableLoader = (props: Omit<PageLoaderProps, 'scope'>) => (
  <DeferredPageLoader {...props} scope="table" />
);
