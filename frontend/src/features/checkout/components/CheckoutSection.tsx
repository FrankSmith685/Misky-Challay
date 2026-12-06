import { useEffect, useState, type ReactNode } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';

export function CheckoutSection({
  title,
  number,
  icon: Icon,
  children,
}: {
  title: string;
  number: number;
  icon?: LucideIcon;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="min-w-0 py-5 lg:rounded-2xl lg:border lg:border-line lg:bg-white lg:p-6"
    >
      <h2 className="mb-4 flex items-center gap-2.5 text-[20px] font-bold text-ink lg:text-lg">
        {Icon && (
          <Icon className="size-[20px] shrink-0 text-brand-800 lg:hidden" aria-hidden="true" />
        )}
        <span className="hidden size-7 shrink-0 place-items-center rounded-full bg-brand-50 text-sm text-brand-700 lg:grid">
          {number}
        </span>
        {title}
      </h2>
      <div className="min-w-0 divide-y divide-line">{children}</div>
    </section>
  );
}

export function CheckoutEditableRow({
  id,
  title,
  summary,
  icon: Icon,
  defaultOpen = false,
  bordered = false,
  children,
}: {
  id?: string;
  title: string;
  summary?: string;
  icon?: LucideIcon;
  defaultOpen?: boolean;
  bordered?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    if (defaultOpen) setOpen(true);
  }, [defaultOpen]);
  return (
    <details
      id={id}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className={`group min-w-0 scroll-mt-20 ${bordered ? 'my-4 rounded-[20px] border border-line px-3 lg:rounded-none lg:border-0 lg:px-0' : ''}`}
    >
      <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 py-3 [&::-webkit-details-marker]:hidden">
        {Icon && <Icon className="size-5 shrink-0 text-brand-700" aria-hidden="true" />}
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold leading-5 text-ink lg:text-sm">
            {title}
          </span>
          {summary && (
            <span className="mt-1 block break-words text-[14px] leading-5 text-ink-muted lg:text-xs">
              {summary}
            </span>
          )}
        </span>
        <span className="hidden text-xs font-semibold text-brand-700 lg:inline">
          {open ? 'Cerrar' : 'Cambiar'}
        </span>
        <ChevronDown
          className={`size-4 shrink-0 text-ink-muted transition-transform ${open ? '' : '-rotate-90'}`}
        />
      </summary>
      <div className="min-w-0 pb-4 pt-1">{children}</div>
    </details>
  );
}

/** Abre también los controles plegados antes de dirigir al cliente a un error. */
export function revealCheckoutSection(id: string) {
  const target = document.getElementById(id);
  let element: HTMLElement | null = target;
  while (element) {
    if (element instanceof HTMLDetailsElement) element.open = true;
    element = element.parentElement;
  }
  target?.scrollIntoView({
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    block: 'center',
  });
}
