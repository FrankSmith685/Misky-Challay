import { useEffect, useId, useRef, type ReactNode } from 'react';
import { ArrowLeft, Package } from 'lucide-react';
import { Button } from '@components/ui/Button';

/** Área de trabajo compartida por el alta y la ficha dentro del panel administrativo. */
export function ProductWorkspace({ title, description, eyebrow, onClose, busy = false, actions, headerAside, children }: {
  title: string;
  description: string;
  eyebrow: string;
  onClose: () => void;
  busy?: boolean;
  actions: ReactNode;
  headerAside?: ReactNode;
  children: ReactNode;
}) {
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo({ top: 0 });
    heading.current?.focus({ preventScroll: true });
  }, []);

  return <div data-product-workspace className="product-workspace flex min-w-0 flex-col rounded-card border border-line bg-brand-50/40" aria-labelledby={headingId}>
    <header className="rounded-t-card border-b border-line bg-gradient-to-r from-brand-50 via-white to-accent-50 p-4 sm:px-5">
      <div className="flex w-full min-w-0 items-start gap-3 sm:items-center sm:gap-4">
        <span aria-hidden="true" className="hidden size-11 shrink-0 place-items-center rounded-card bg-brand-600 text-white shadow-e1 sm:grid"><Package className="size-6" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-extrabold uppercase tracking-widest text-brand-900">{eyebrow}</p>
          <h1 ref={heading} id={headingId} tabIndex={-1} className="mt-0.5 break-words text-xl font-black leading-tight text-ink outline-none sm:text-2xl">{title}</h1>
          <p className="mt-1 text-xs leading-5 text-ink-muted sm:text-sm">{description}</p>
        </div>
        {headerAside}
        <Button size="sm" variant="outline" disabled={busy} onClick={onClose} aria-label="Volver al catálogo" leftIcon={<ArrowLeft className="size-4" />} className="shrink-0">
          <span className="hidden sm:inline">Catálogo</span>
        </Button>
      </div>
    </header>
    <div className="w-full min-w-0 flex-1 px-3 py-4 sm:p-5">{children}</div>
    <footer className="sticky bottom-0 z-20 shrink-0 rounded-b-card border-t border-line bg-white px-3 py-3 shadow-e1 sm:px-5 sm:py-4" style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}>
      <div className="w-full min-w-0">{actions}</div>
    </footer>
  </div>;
}
