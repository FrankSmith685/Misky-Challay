import { useId, useRef, type ComponentProps, type ReactNode } from 'react';
import { ChevronDown, RotateCcw, Search, X } from 'lucide-react';
import { cn } from '@lib/cn';
import { FilterPills, type FilterPillsProps } from './FilterPills';

interface ListToolbarProps {
  ariaLabel: string;
  search: {
    label: string;
    placeholder: string;
    value: string;
    onChange: (value: string) => void;
    className?: string;
    wrapPlaceholder?: boolean;
  };
  beforeSearch?: ReactNode;
  children?: ReactNode;
  filters?: ReactNode;
  results?: ReactNode;
  hint?: string;
  onReset?: () => void;
  className?: string;
  compact?: boolean;
}

const fieldClassName = 'h-[44px] w-full min-w-0 rounded-field border border-line bg-surface px-3 text-[16px] leading-normal text-ink transition-colors placeholder:text-ink-muted hover:border-brand-300 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100 sm:text-[14px]';
const labelClassName = 'text-[14px] font-semibold leading-5 text-ink';

/**
 * Patrón compartido para los listados administrativos:
 * búsqueda y controles arriba; grupos de filtros debajo; resultados y limpieza al final.
 * Mantiene etiquetas visibles y controles de 44 px en todos los tamaños de pantalla.
 */
export const ListToolbar = ({
  ariaLabel, search, beforeSearch, children, filters, results, hint, onReset, className, compact = false,
}: ListToolbarProps) => {
  const searchId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <section
      aria-label={ariaLabel}
      data-ui-list-toolbar
      className={cn('min-w-0 rounded-card border border-line bg-surface shadow-e1', compact ? 'p-2' : 'p-4 sm:p-5', className)}
    >
      <div className={cn('flex min-w-0 flex-wrap', compact ? 'gap-2' : 'gap-4', compact && beforeSearch ? 'items-center' : 'items-end')}>
        {beforeSearch}
        <div className={cn('flex min-w-0 flex-col gap-2', compact ? 'flex-1 basis-36' : 'basis-full sm:flex-[2_1_18rem]', search.className)}>
          <label htmlFor={searchId} className={compact ? 'sr-only' : labelClassName}>{search.label}</label>
          <div className={cn('relative', search.wrapPlaceholder && 'max-sm:grid max-sm:grid-cols-1')}>
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-[18px] -translate-y-1/2 text-ink-muted" />
            <input
              ref={inputRef}
              id={searchId}
              type="search"
              value={search.value}
              onChange={(event) => search.onChange(event.target.value)}
              placeholder={search.placeholder}
              className={cn(
                fieldClassName,
                'pl-10 [&::-webkit-search-cancel-button]:appearance-none',
                (!compact || search.value) && 'pr-11',
                search.wrapPlaceholder && 'max-sm:col-start-1 max-sm:row-start-1 max-sm:h-full max-sm:min-h-[44px] max-sm:placeholder:text-transparent',
              )}
            />
            {search.wrapPlaceholder && (
              // Mantiene el alto del campo al escribir, incluso si la ayuda ocupa dos líneas.
              <span
                aria-hidden="true"
                data-ui-search-placeholder
                className={cn(
                  'pointer-events-none relative col-start-1 row-start-1 flex min-h-[44px] min-w-0 items-center border border-transparent py-2 pl-10 pr-3 text-[16px] leading-normal text-ink-muted sm:hidden',
                  search.value && 'invisible',
                )}
              >
                <span className="min-w-0 wrap-anywhere">{search.placeholder}</span>
              </span>
            )}
            {search.value && (
              <button
                type="button"
                aria-label="Limpiar búsqueda"
                className="absolute right-0 top-1/2 flex size-[44px] -translate-y-1/2 items-center justify-center rounded-field text-ink-muted transition-colors hover:bg-brand-50 hover:text-brand-700"
                onClick={() => { search.onChange(''); inputRef.current?.focus(); }}
              >
                <X aria-hidden="true" className="size-[18px]" />
              </button>
            )}
          </div>
        </div>
        {children}
      </div>

      {filters && <div className={cn('flex min-w-0 flex-wrap gap-x-6 gap-y-4 border-t border-line', compact ? 'mt-2.5 px-1 pt-3' : 'mt-5 pt-4')}>{filters}</div>}

      {(results != null || hint || onReset) && (
        <div className="mt-4 flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line pt-3">
          <div className="min-w-0 flex-1 basis-48">
            {results != null && <p role="status" aria-live="polite" className="text-[14px] font-semibold leading-5 text-ink">{results}</p>}
            {hint && <p className="mt-1 text-[13px] leading-5 text-ink-muted">{hint}</p>}
          </div>
          {onReset && (
            <button
              type="button"
              onClick={onReset}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-field px-3 text-[14px] font-semibold text-brand-700 transition-colors hover:bg-brand-50"
            >
              <RotateCcw aria-hidden="true" className="size-4" />
              Limpiar filtros
            </button>
          )}
        </div>
      )}
    </section>
  );
};

interface ListToolbarSelectProps<T extends string | number> {
  label: string;
  ariaLabel?: string;
  value: T;
  onChange: (value: string) => void;
  options: ReadonlyArray<{ value: T; label: string }>;
  className?: string;
  wrapValue?: boolean;
}

/** Etiqueta visible y el mismo alto que el buscador, incluso en móvil. */
export const ListToolbarSelect = <T extends string | number,>({
  label, ariaLabel, value, onChange, options, className, wrapValue = false,
}: ListToolbarSelectProps<T>) => {
  const id = useId();
  const selected = wrapValue ? options.find((option) => String(option.value) === String(value)) ?? options[0] : undefined;

  return (
    <div className={cn('flex min-w-0 flex-[1_1_10rem] flex-col gap-2', className)}>
      <label htmlFor={id} className={labelClassName}>{label}</label>
      <div className={cn('relative', wrapValue && 'grid')}>
        <select
          id={id}
          aria-label={ariaLabel}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={cn(fieldClassName, 'appearance-none pr-10', wrapValue && 'absolute inset-0 h-full')}
        >
          {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
        {/* El selector nativo conserva las opciones y la interacción. Esta capa permite ajustar el valor visible a varias líneas. */}
        {wrapValue && (
          <span aria-hidden="true" data-ui-selected-option className="pointer-events-none relative m-px flex min-h-[42px] min-w-0 items-center rounded-field bg-surface py-2 pl-3 pr-10 text-[16px] leading-normal text-ink sm:text-[14px]">
            <span className="min-w-0 wrap-anywhere">{selected?.label}</span>
          </span>
        )}
        <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 size-[18px] -translate-y-1/2 text-ink-muted" />
      </div>
    </div>
  );
};

export const ListToolbarFilterGroup = <T extends string,>({
  label, ...props
}: FilterPillsProps<T> & { label: string }) => (
  <div className="flex min-w-0 flex-col gap-2">
    <p className={labelClassName}>{label}</p>
    <FilterPills {...props} wrap />
  </div>
);

/** Fechas y otros campos adicionales con la misma etiqueta y altura del buscador. */
export const ListToolbarInput = ({ label, onChange, className, ...props }: Omit<ComponentProps<'input'>, 'onChange'> & {
  label: string;
  onChange: (value: string) => void;
}) => {
  const id = useId();
  return <div className={cn('flex min-w-0 flex-[1_1_10rem] flex-col gap-2', className)}>
    <label htmlFor={id} className={labelClassName}>{label}</label>
    <input {...props} id={id} className={fieldClassName} onChange={(event) => onChange(event.target.value)} />
  </div>;
};

export const ListToolbarCheckbox = ({ label, checked, onChange }: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) => (
  <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-field px-2 text-[14px] font-medium text-ink">
    <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="size-4 shrink-0 accent-brand-600" />
    {label}
  </label>
);
