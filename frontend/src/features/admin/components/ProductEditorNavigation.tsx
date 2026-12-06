import { Check, Circle, LoaderCircle } from 'lucide-react';
import { cn } from '@lib/cn';
import { useEffect, useRef } from 'react';

export const PRODUCT_EDITOR_STEPS = ['details', 'presentations', 'preparation', 'options', 'review'] as const;
export type ProductEditorStep = typeof PRODUCT_EDITOR_STEPS[number];
export type ProductSaveAction = (() => Promise<boolean>) | null;
export const productEditorStep = (value: string | null): ProductEditorStep =>
  PRODUCT_EDITOR_STEPS.includes(value as ProductEditorStep) ? value as ProductEditorStep : 'details';

export function ProductEditorNavigation({ current, onChange, steps, disabled }: {
  current: ProductEditorStep;
  onChange: (step: ProductEditorStep) => void;
  steps: Array<{ id: ProductEditorStep; label: string; complete: boolean; dirty: boolean; busy?: boolean; disabled?: boolean; status?: string }>;
  disabled: boolean;
}) {
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const container = strip.current;
    if (!container) return;
    const keepCurrentVisible = () => {
      const selected = container.querySelector<HTMLButtonElement>('[aria-current="step"]');
      if (selected && container.scrollWidth > container.clientWidth) container.scrollTo({ left: selected.offsetLeft - (container.clientWidth - selected.clientWidth) / 2 });
    };
    keepCurrentVisible();
    const observer = new ResizeObserver(keepCurrentVisible);
    observer.observe(container);
    return () => observer.disconnect();
  }, [current]);
  return <nav aria-label="Pasos de la ficha del producto" className="product-workspace-navigation min-w-0">
    <div ref={strip} className="product-workspace-steps relative flex gap-2 overflow-x-auto pb-2">
      {steps.map((step, index) => <button key={step.id} type="button" disabled={disabled || step.disabled}
        aria-current={current === step.id ? 'step' : undefined} onClick={() => onChange(step.id)}
        className={cn('flex min-w-36 shrink-0 items-start gap-3 rounded-card border p-3 text-left transition-colors disabled:opacity-60', current === step.id ? 'border-brand-400 bg-brand-50 text-brand-900' : 'border-line bg-white text-ink hover:bg-surface-muted')}>
        <span className="mt-0.5 shrink-0" aria-hidden="true">{step.busy ? <LoaderCircle className="size-4 animate-spin" /> : step.complete && !step.dirty ? <Check className="size-4 text-brand-700" /> : <Circle className="size-4 text-ink-muted" />}</span>
        <span className="min-w-0"><span className="block text-sm font-bold">{index + 1}. {step.label}</span><span className="mt-1 block text-xs text-ink-muted">{step.status ?? (step.dirty ? 'Cambios sin guardar' : step.busy ? 'Comprobando…' : step.complete ? 'Guardado' : 'Pendiente')}</span></span>
      </button>)}
    </div>
  </nav>;
}
