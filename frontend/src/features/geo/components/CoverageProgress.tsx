import { Check } from 'lucide-react';

interface CoverageProgressProps {
  steps: Array<{ label: string; ready: boolean }>;
  activeStep?: number;
  onStepClick?: (step: number) => void;
}

/** Progreso compacto reutilizable para el verificador de dirección. */
export const CoverageProgress = ({ steps, activeStep = 1, onStepClick }: CoverageProgressProps) => {
  return (
    <div className="coverage-progress min-w-0">
      <ol className="coverage-progress__desktop flex flex-wrap items-center gap-x-5 gap-y-2" aria-label="Pasos de ubicación">
        {steps.map((step, index) => (
          <li
            key={step.label}
            className={`flex items-center gap-2 text-sm font-semibold ${step.ready ? 'text-brand-800' : 'text-ink-muted'}`}
          >
            <span
              className={`grid size-7 shrink-0 place-items-center rounded-pill text-xs font-bold ${
                step.ready ? 'bg-brand-100 text-brand-800' : 'border border-line bg-white'
              }`}
              aria-hidden="true"
            >
              {step.ready ? <Check className="size-3.5" /> : index + 1}
            </span>
            {step.label}
            {step.ready && <span className="sr-only">completado</span>}
          </li>
        ))}
      </ol>
      <div className="coverage-progress__mobile" aria-label="Pasos de ubicación">
        {steps.map((step, index) => (
          <span
            key={step.label}
            className={index + 1 === activeStep ? 'is-active' : step.ready && index + 1 < activeStep ? 'is-complete' : ''}
            aria-current={index + 1 === activeStep ? 'step' : undefined}
            role={onStepClick && index + 1 < activeStep ? 'button' : undefined}
            tabIndex={onStepClick && index + 1 < activeStep ? 0 : undefined}
            onClick={onStepClick && index + 1 < activeStep ? () => onStepClick(index + 1) : undefined}
            onKeyDown={onStepClick && index + 1 < activeStep ? (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onStepClick(index + 1);
              }
            } : undefined}
          >
            <span className="coverage-progress__mobile-number">
              {step.ready && index + 1 < activeStep ? <Check className="size-3" /> : index + 1}
            </span>
            <strong>{index === 2 ? 'Mapa' : step.label}</strong>
          </span>
        ))}
      </div>
    </div>
  );
};
