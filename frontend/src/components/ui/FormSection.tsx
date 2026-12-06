import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@lib/cn';

interface FormSectionProps {
  id?: string;
  tabIndex?: number;
  title: string;
  description?: string;
  icon?: LucideIcon;
  children: ReactNode;
  className?: string;
  tone?: 'default' | 'brand';
  density?: 'default' | 'compact';
  headingLevel?: 2 | 3;
}

/** Agrupa campos relacionados y hace escaneables los formularios extensos. */
export const FormSection = ({ id, tabIndex, title, description, icon: Icon, children, className, tone = 'default', density = 'default', headingLevel = 3 }: FormSectionProps) => {
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <section
      id={id}
      tabIndex={tabIndex}
      aria-labelledby={tabIndex !== undefined && id ? `${id}-titulo` : undefined}
      data-ui-form-section
      className={cn(
        'rounded-card border',
        density === 'compact' ? 'p-4 @min-[600px]:p-5' : 'p-5 sm:p-6',
        tone === 'brand' ? 'border-brand-200 bg-brand-50/45' : 'border-line bg-white',
        className,
      )}
    >
      <div data-ui-form-section-header className={cn('flex items-start gap-3', density === 'compact' ? 'mb-4' : 'mb-5')}>
        {Icon && <span className="grid size-9 shrink-0 place-items-center rounded-card bg-brand-50 text-brand-700 ring-1 ring-brand-100"><Icon className="size-4" /></span>}
        <div className="min-w-0">
          <Heading id={tabIndex !== undefined && id ? `${id}-titulo` : undefined} className={cn('font-extrabold text-ink', density === 'compact' ? 'text-[16px]' : 'text-sm')}>{title}</Heading>
          {description && <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">{description}</p>}
        </div>
      </div>
      {children}
    </section>
  );
};

/** Columna de campos con el ritmo vertical oficial de formularios. */
export const FormStack = ({
  children,
  className,
  spacing = 2.5,
}: {
  children: ReactNode;
  className?: string;
  spacing?: number;
}) => (
  <Box
    className={cn('min-w-0', className)}
    data-form-stack
    sx={{ display: 'grid', gap: spacing, alignItems: 'start', minWidth: 0 }}
  >
    {children}
  </Box>
);

/** Rejilla responsiva para campos relacionados, sin apretarlos en movil. */
export const FormGrid = ({
  children,
  className,
  minColumnWidth = 240,
  maxColumns,
}: {
  children: ReactNode;
  className?: string;
  minColumnWidth?: number;
  maxColumns?: 2 | 3 | 4;
}) => (
  <Box
    className={cn('min-w-0', className)}
    sx={(theme) => ({
      display: 'grid',
      '--form-grid-gap': theme.spacing(2.25),
      [theme.breakpoints.up('sm')]: { '--form-grid-gap': theme.spacing(2.5) },
      gridTemplateColumns: maxColumns
        ? `repeat(auto-fit, minmax(min(100%, max(${minColumnWidth}px, calc((100% + var(--form-grid-gap)) / ${maxColumns} - var(--form-grid-gap)))), 1fr))`
        : `repeat(auto-fit, minmax(min(100%, ${minColumnWidth}px), 1fr))`,
      gap: 'var(--form-grid-gap)',
      alignItems: 'start',
      minWidth: 0,
    })}
  >
    {children}
  </Box>
);

export const FormActions = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div
    data-form-actions
    className={cn(
      'sticky -bottom-5 z-10 mt-6 flex flex-col-reverse gap-2.5 rounded-card border border-line bg-white/95 px-4 py-4 shadow-e2 backdrop-blur sm:static sm:flex-row sm:justify-end sm:bg-surface-muted/55 sm:px-5 sm:shadow-none',
      className,
    )}
  >
    {children}
  </div>
);
