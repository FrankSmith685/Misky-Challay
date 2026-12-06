import { useEffect, useRef } from 'react';
import { Save } from 'lucide-react';
import { cn } from '@lib/cn';
import { Badge } from './Badge';
import { Button } from './Button';

interface FormSaveBarProps {
  dirty: boolean;
  saving: boolean;
  initial?: boolean;
  disabled?: boolean;
  savedLabel?: string;
  saveLabel?: string;
  onDiscard?: () => void;
}

/** Acciones de formularios largos. El guardado usa el submit del formulario. */
export const FormSaveBar = ({
  dirty,
  saving,
  initial = false,
  disabled = false,
  savedLabel,
  saveLabel = 'Guardar cambios',
  onDiscard,
}: FormSaveBarProps) => {
  const barRef = useRef<HTMLDivElement>(null);
  const sticky = dirty || saving || initial;
  const showDiscard = dirty && Boolean(onDiscard);

  useEffect(() => {
    const bar = barRef.current;
    const form = bar?.closest('form');
    if (!bar || !form || !sticky) return;

    let frame = 0;
    const revealFocusedControl = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const field = document.activeElement;
        if (!(field instanceof HTMLElement) || field.tabIndex < 0 || !form.contains(field) || bar.contains(field)) return;
        const actions = bar.getBoundingClientRect();
        const control = field.getBoundingClientRect();
        if (
          actions.height > 0 &&
          control.bottom > actions.top - 8 &&
          control.top < actions.bottom
        ) {
          field.scrollIntoView({ block: 'center', inline: 'nearest' });
        }
      });
    };
    form.addEventListener('focusin', revealFocusedControl);
    const viewport = window.visualViewport;
    viewport?.addEventListener('resize', revealFocusedControl);
    revealFocusedControl();
    return () => {
      cancelAnimationFrame(frame);
      form.removeEventListener('focusin', revealFocusedControl);
      viewport?.removeEventListener('resize', revealFocusedControl);
    };
  }, [sticky]);

  return (
    <div
      ref={barRef}
      data-ui-form-save-bar
      className={cn(
        'z-10 grid gap-2 rounded-card border border-line bg-surface p-3 sm:flex sm:flex-wrap sm:items-center sm:justify-between',
        sticky && 'sticky bottom-[max(0.5rem,env(safe-area-inset-bottom))] shadow-e2',
      )}
    >
      <div role="status" className="flex min-w-0 flex-wrap items-center gap-2">
        <Badge variant={dirty ? 'warning' : initial || saving ? 'neutral' : 'success'}>
          {saving
            ? 'Guardando…'
            : dirty
              ? 'Cambios pendientes'
              : initial
                ? 'Configuración inicial'
                : 'Guardado'}
        </Badge>
        {!dirty && !initial && !saving && savedLabel && (
          <span className="text-xs text-ink-muted">{savedLabel}</span>
        )}
      </div>
      <div
        className={cn(
          'grid min-w-0 gap-2 sm:flex sm:flex-wrap',
          showDiscard && 'grid-cols-[minmax(0,2fr)_minmax(0,3fr)]',
        )}
      >
        {showDiscard && (
          <Button
            type="button"
            variant="ghost"
            onClick={onDiscard}
            disabled={saving || disabled}
            sx={{ whiteSpace: 'normal' }}
          >
            Descartar
          </Button>
        )}
        <Button
          type="submit"
          leftIcon={<Save className="size-4" />}
          isLoading={saving}
          disabled={disabled || (!dirty && !initial)}
          sx={{ whiteSpace: 'normal' }}
        >
          {saveLabel}
        </Button>
      </div>
    </div>
  );
};
