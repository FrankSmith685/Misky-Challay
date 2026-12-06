import type { LucideIcon } from 'lucide-react';
import { cn } from '@lib/cn';

interface OperationMetric {
  label: string;
  value: number | string;
  icon?: LucideIcon;
  tone?: 'neutral' | 'brand' | 'accent' | 'danger';
}

interface OperationsMetricStripProps {
  metrics: OperationMetric[];
  className?: string;
  ariaLabel?: string;
  layout?: 'strip' | 'grid';
}

const TONES: Record<NonNullable<OperationMetric['tone']>, string> = {
  neutral: 'border-line bg-surface text-ink',
  brand: 'border-brand-200 bg-brand-50 text-brand-800',
  accent: 'border-accent-200 bg-accent-50 text-accent-800',
  danger: 'border-red-200 bg-red-50 text-red-700',
};

/** Indicadores compactos reutilizables para tableros que se actualizan en vivo. */
export const OperationsMetricStrip = ({
  metrics,
  className,
  ariaLabel = 'Resumen del tablero',
  layout = 'strip',
}: OperationsMetricStripProps) => (
  <dl
    className={cn(
      'max-w-full gap-2',
      layout === 'grid' ? 'grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,7.5rem),1fr))]' : 'flex overflow-x-auto pb-1',
      className,
    )}
    aria-label={ariaLabel}
  >
    {metrics.map(({ label, value, icon: Icon, tone = 'neutral' }) => (
      <div
        key={label}
        className={cn(
          'rounded-field border px-3 py-2',
          layout === 'grid' ? 'grid min-w-0 content-between gap-1.5' : 'flex min-w-fit items-center gap-2',
          TONES[tone],
        )}
      >
        <dt className={cn('flex items-center gap-2 text-xs font-medium', layout === 'grid' ? 'min-w-0' : 'whitespace-nowrap')}>
          {Icon && <Icon aria-hidden="true" className="size-4 shrink-0 opacity-75" />}
          <span className={cn('opacity-80', layout === 'grid' && 'min-w-0 wrap-anywhere')}>{label}</span>
        </dt>
        <dd className={cn('text-base font-extrabold tabular-nums', layout === 'grid' && 'wrap-anywhere')}>{value}</dd>
      </div>
    ))}
  </dl>
);

