import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@lib/cn';

interface Props {
  title: string;
  icon: LucideIcon;
  description?: string;
  action?: ReactNode;
  headingLevel?: 2 | 3;
  className?: string;
}

export function CommunicationsSectionHeader({ title, icon: Icon, description, action, headingLevel = 2, className }: Props) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3';

  return (
    <header className={cn('flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-card border border-line bg-surface px-4 py-3', className)}>
      <div className="flex min-w-0 items-start gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-field bg-brand-50 text-brand-700">
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 self-center">
          <Heading className="text-base leading-tight font-extrabold wrap-anywhere text-ink">{title}</Heading>
          {description && <p className="mt-1 text-xs leading-relaxed text-ink-muted">{description}</p>}
        </div>
      </div>
      {action}
    </header>
  );
}
