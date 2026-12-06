import { useId } from 'react';
import { Check, Globe2, Loader2, Store, TriangleAlert } from 'lucide-react';
import { Select, SelectOption, SelectSummary, selectSummaryAppearance } from '@components/ui/Select';
import type { Branch } from '@features/geo/types';

interface BranchSelectorProps {
  value: number | null;
  branches: Branch[];
  onChange: (branchId: number) => void;
  allowAll?: boolean;
  onSelectAll?: () => void;
  /**
   * true cuando la carga de cocinas fallo (`branchesError` de useActiveBranch).
   * Sin esto la lista vacia decia "Sin cocinas disponibles", que es una mentira
   * distinta a "no pudimos preguntar".
   */
  hasError?: boolean;
  isLoading?: boolean;
  disabled?: boolean;
  label?: string;
  hint?: string;
  appearance?: 'scope' | 'field';
  fullWidth?: boolean;
  /** Presentación horizontal para barras de herramientas con poco alto. */
  compact?: boolean;
}

/** Selector de alcance compartido por todos los módulos administrativos. */
export const BranchSelector = ({
  value, branches, onChange, allowAll = false, onSelectAll, hasError = false,
  isLoading = false, disabled = false, label = 'Sucursal de trabajo', hint,
  appearance = 'scope', fullWidth = appearance === 'field', compact = false,
}: BranchSelectorProps) => {
  const id = useId();
  const hintId = `${id}-hint`;
  const isField = appearance === 'field';
  const canSelectAll = allowAll && Boolean(onSelectAll);
  const isGlobal = canSelectAll && value === null;
  const hasBranches = branches.length > 0;
  const selectedBranch = branches.find((branch) => branch.id === value);
  const selectionName = isLoading ? 'Cargando sucursales…'
    : hasError ? 'Sucursales no disponibles'
      : !hasBranches ? 'Sin sucursales disponibles'
        : isGlobal ? 'Todas las sucursales' : selectedBranch?.name ?? 'Selecciona una sucursal';
  const description = isLoading ? 'Espera mientras se carga la lista.'
    : hasError ? 'No se pudieron cargar las sucursales. Vuelve a intentarlo.'
      : !hasBranches ? 'No hay sucursales disponibles para seleccionar.'
        : hint ?? (isGlobal ? 'Vista global · datos de todas las sucursales.'
          : selectedBranch ? 'Datos de la sucursal seleccionada.' : 'Elige una sucursal para continuar.');
  const ScopeIcon = isLoading ? Loader2 : hasError ? TriangleAlert : isGlobal ? Globe2 : Store;
  const isDisabled = disabled || isLoading || hasError || !hasBranches;
  const showDescription = !compact && (Boolean(hint) || hasError || (!isLoading && !hasBranches));

  return (
  <Select
    id={isField ? id : undefined}
    label={isField ? label : undefined}
    data-ui-branch-selector
    data-branch-state={isLoading ? 'loading' : hasError ? 'error' : !hasBranches ? 'empty' : 'ready'}
    data-branch-scope={isGlobal ? 'global' : 'branch'}
    data-branch-density={compact ? 'compact' : 'comfortable'}
    disabled={isDisabled}
    value={isGlobal ? '__all__' : selectedBranch?.id ?? ''}
    fullWidth={fullWidth}
    wrapValue={isField}
    onChange={(event) => {
      if (isDisabled) return;
      if (event.target.value === '__all__' && canSelectAll) { onSelectAll?.(); return; }
      const nextId = Number(event.target.value);
      if (Number.isSafeInteger(nextId) && branches.some((branch) => branch.id === nextId)) onChange(nextId);
    }}
    sx={isField ? undefined : {
      width: fullWidth ? '100%' : { xs: '100%', sm: compact ? 360 : 260 }, minWidth: 0, maxWidth: '100%', flexShrink: 1,
      ...selectSummaryAppearance(compact),
    }}
    slotProps={{
      input: { error: hasError },
      select: {
        displayEmpty: true,
        SelectDisplayProps: {
          ...(isField ? { title: selectionName } : {
            'aria-label': label, 'aria-labelledby': undefined, 'aria-describedby': hintId,
          }),
          'aria-busy': isLoading || undefined,
          'aria-invalid': hasError || undefined,
        },
        renderValue: () => isField ? selectionName : (
          <SelectSummary
            icon={<ScopeIcon size={compact ? 15 : 17} className={isLoading ? 'animate-spin' : undefined} />}
            label={label}
            value={selectionName}
            compact={compact}
          >
            <span id={hintId} className={showDescription ? 'mt-1 block whitespace-normal text-[12px] leading-4 text-ink-muted' : 'sr-only'}>{description}</span>
          </SelectSummary>
        ),
        MenuProps: {
          slotProps: {
            paper: { sx: { mt: 0.75, width: 'min(420px, calc(100vw - 32px))', maxWidth: 'calc(100vw - 32px)', maxHeight: 'min(380px, calc(100dvh - 32px))', p: 0.5, border: '1px solid var(--color-line)', borderRadius: 'var(--radius-card)' } },
          },
        },
      },
    }}
  >
      {canSelectAll && <SelectOption value="__all__" sx={{ gap: 1.5, alignItems: 'flex-start', whiteSpace: 'normal', py: 1.5, minHeight: 60 }}>
        <Globe2 size={18} className="mt-0.5 shrink-0 text-brand-700" aria-hidden="true" /><span className="min-w-0 flex-1"><span className="block text-[14px] font-bold">Todas las sucursales</span><span className="mt-0.5 block text-[12px] leading-5 text-ink-muted">Consultar los datos de todas las sucursales</span></span>{isGlobal && <Check size={17} className="mt-0.5 shrink-0 text-brand-700" aria-hidden="true" />}
      </SelectOption>}
      {!selectedBranch && !isGlobal && (
        <SelectOption value="" disabled>
          {selectionName}
        </SelectOption>
      )}
      {branches.map((branch) => (
        <SelectOption key={branch.id} value={branch.id} sx={{ gap: 1.5, alignItems: 'flex-start', whiteSpace: 'normal', py: 1.5, minHeight: 60 }}>
          <Store size={18} className="mt-0.5 shrink-0 text-brand-700" aria-hidden="true" /><span className="min-w-0 flex-1"><span className="block break-words text-[14px] font-bold leading-5">{branch.name}</span>{branch.addressLine && <span className="mt-0.5 block break-words text-[12px] leading-5 text-ink-muted">{branch.addressLine}</span>}</span>{value === branch.id && <Check size={17} className="mt-0.5 shrink-0 text-brand-700" aria-hidden="true" />}
        </SelectOption>
      ))}
  </Select>
  );
};
