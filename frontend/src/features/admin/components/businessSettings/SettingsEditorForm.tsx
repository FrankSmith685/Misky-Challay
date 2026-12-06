import type { ReactNode } from 'react';
import { Alert } from '@components/ui/Alert';
import { FormSaveBar } from '@components/ui/FormSaveBar';
import { Spinner } from '@components/ui/Spinner';
import { formatDate } from '@lib/format';

interface SettingsEditorFormProps {
  state: { isConfigured: boolean; updatedAt: string | null };
  dirty: boolean;
  saving: boolean;
  saveError: string;
  busy?: boolean;
  onSave: () => void;
  onDiscard: () => void;
  children: ReactNode;
}

export const SettingsLoading = ({ children }: { children: ReactNode }) => (
  <div
    role="status"
    className="flex items-center gap-3 rounded-card border border-line bg-surface px-4 py-5 text-sm text-ink-muted"
  >
    <Spinner size="sm" /> {children}
  </div>
);

export const SettingsEditorForm = ({
  state,
  dirty,
  saving,
  saveError,
  busy = saving,
  onSave,
  onDiscard,
  children,
}: SettingsEditorFormProps) => (
  <form
    className="grid min-w-0 gap-4"
    noValidate
    onSubmit={(event) => {
      event.preventDefault();
      if (!busy && (dirty || !state.isConfigured)) onSave();
    }}
  >
    <fieldset disabled={busy} className="grid min-w-0 gap-4">
      {children}
    </fieldset>
    {saveError && (
      <Alert variant="danger" title="No se pudieron guardar los cambios">
        {saveError}
      </Alert>
    )}
    <FormSaveBar
      dirty={dirty}
      saving={saving}
      initial={!state.isConfigured}
      disabled={busy}
      savedLabel={state.updatedAt ? formatDate(state.updatedAt) : undefined}
      onDiscard={onDiscard}
    />
  </form>
);
