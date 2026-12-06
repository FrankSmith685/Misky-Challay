import { useEffect, useId, useRef, useState, type MutableRefObject } from 'react';
import { CalendarClock, CheckCircle2, ClipboardList } from 'lucide-react';
import { FormSection } from '@components/ui/FormSection';
import { LoadError } from '@components/common/LoadError';
import { cn } from '@lib/cn';
import { ProductionSettings } from '@features/cakes/components/ProductionSettings';
import RecipeEditor from '@features/cakes/components/RecipeEditor';
import type { PreparationEditorState } from '@features/cakes/cakes.service';
import type { AdminProduct } from '../services/catalogAdmin.service';
import { useActiveBranch } from '../hooks/useActiveBranch';
import type { ProductSaveAction } from './ProductEditorNavigation';

const initialState: PreparationEditorState = { dirty: false, busy: true, ready: false };

/** Los dos editores siguen montados: cambiar de paso no descarta sus borradores. */
export function ProductPreparation({ product, disabled, onSaved, onStateChange, saveRef }: {
  product: AdminProduct;
  disabled: boolean;
  onSaved: () => void | Promise<void>;
  onStateChange: (state: PreparationEditorState) => void;
  saveRef?: MutableRefObject<ProductSaveAction>;
}) {
  const id = useId();
  const branch = useActiveBranch();
  const [step, setStep] = useState<'rules' | 'recipe'>('rules');
  const [rules, setRules] = useState(initialState);
  const [recipe, setRecipe] = useState(initialState);
  const [rulesRevision, setRulesRevision] = useState(0);
  const [recipeRevision, setRecipeRevision] = useState(0);
  const dirty = rules.dirty || recipe.dirty;
  const busy = rules.busy || recipe.busy;
  const ready = rules.ready && recipe.ready;
  const rulesSave = useRef<ProductSaveAction>(null);
  const recipeSave = useRef<ProductSaveAction>(null);
  if (saveRef) saveRef.current = async () => {
    if (busy || disabled) return false;
    if (step === 'rules') {
      if (!await rulesSave.current?.()) return false;
      if (!recipe.ready || recipe.dirty) { setStep('recipe'); return false; }
      return true;
    }
    if (!await recipeSave.current?.()) return false;
    if (!rules.ready || rules.dirty) { setStep('rules'); return false; }
    return true;
  };
  const version = `${product.id}:${product.version}:${product.variants.map(variant => `${variant.id}:${variant.version}:${variant.isActive}`).join(',')}`;
  useEffect(() => { onStateChange({ dirty, busy, ready }); }, [dirty, busy, ready, onStateChange]);

  return <FormSection title="Preparación e insumos" description="Define cómo se elabora y qué insumos utiliza cada presentación." icon={ClipboardList} className="p-3 sm:p-4">
    <div role="tablist" aria-label="Configuración de preparación" className="grid min-w-0 grid-cols-2 gap-2">
      {([
        { key: 'rules', title: '1. Reglas y tiempos', detail: 'Anticipación y trabajo por etapa', Icon: CalendarClock, state: rules },
        { key: 'recipe', title: '2. Receta e insumos', detail: 'Rendimiento, cantidades y merma', Icon: ClipboardList, state: recipe },
      ] as const).map(({ key, title, detail, Icon, state }) => <button key={key} id={`${id}-${key}-tab`} type="button" role="tab" tabIndex={step === key ? 0 : -1} aria-selected={step === key} aria-controls={`${id}-${key}-panel`} disabled={disabled || busy} onClick={() => setStep(key)}
        onKeyDown={event => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          const next = event.key === 'Home' ? 'rules' : event.key === 'End' ? 'recipe' : step === 'rules' ? 'recipe' : 'rules';
          setStep(next);
          event.currentTarget.ownerDocument.getElementById(`${id}-${next}-tab`)?.focus();
        }}
        className={cn('flex min-w-0 items-start gap-3 rounded-card border p-3 text-left transition-colors disabled:cursor-wait focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700', step === key ? 'border-brand-500 bg-brand-50' : 'border-line bg-white hover:bg-surface-muted')}>
        <Icon className="mt-0.5 hidden size-5 shrink-0 text-brand-700 sm:block" aria-hidden="true" />
        <span className="min-w-0"><span className="block text-sm font-bold text-ink">{title}</span><span className="mt-1 hidden text-xs text-ink-muted sm:block">{detail}</span><span className={cn('mt-2 block text-xs font-semibold', state.dirty ? 'text-amber-800' : state.ready ? 'text-brand-700' : 'text-ink-muted')}>{state.busy ? 'Cargando o guardando…' : state.dirty ? 'Cambios sin guardar' : state.ready ? 'Completo' : 'Pendiente de completar'}</span></span>
      </button>)}
    </div>
    <p role="status" className="my-3 flex items-start gap-2 rounded-card bg-surface-muted p-3 text-sm leading-6 text-ink-muted">
      {ready && !dirty && <CheckCircle2 className="mt-1 size-4 shrink-0 text-brand-700" />}
      {busy ? 'Comprobando la preparación…' : dirty ? 'Hay cambios pendientes en este paso.' : ready ? 'Preparación guardada. Continúa con las opciones del cliente.' : 'Completa las reglas y la receta antes de activar.'}
    </p>
    <div id={`${id}-rules-panel`} role="tabpanel" aria-labelledby={`${id}-rules-tab`} hidden={step !== 'rules'}>
      <ProductionSettings saveRef={rulesSave} selectedProductId={product.id} embedded disabled={disabled || recipe.busy}
        refreshKey={`${version}:${rulesRevision}`} onStateChange={setRules}
        onSaved={async () => { setRecipeRevision(value => value + 1); await onSaved(); }} />
    </div>
    <div id={`${id}-recipe-panel`} role="tabpanel" aria-labelledby={`${id}-recipe-tab`} hidden={step !== 'recipe'}>
      {branch.branchesError && <LoadError className="mb-3" message={branch.branchesError} onRetry={branch.reloadBranches} />}
      <RecipeEditor saveRef={recipeSave} selectedProductId={product.id} branchId={branch.branchId} branches={branch.branches} embedded disabled={disabled || rules.busy}
        refreshKey={`${version}:${recipeRevision}`} onStateChange={setRecipe}
        onSaved={async () => { setRulesRevision(value => value + 1); await onSaved(); }} />
    </div>
  </FormSection>;
}
