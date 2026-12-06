import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getApiErrorMessage } from '@services/api/client';

export function useSettingsResource<T>(fetch: () => Promise<T>, enabled = true) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const started = useRef(false);
  const inFlight = useRef<Promise<T | null> | null>(null);

  const reload = useCallback(() => {
    if (inFlight.current) return inFlight.current;
    started.current = true;
    setLoading(true);
    setError('');
    const request = fetch()
      .then((result) => {
        setData(result);
        return result;
      })
      .catch((cause) => {
        setError(getApiErrorMessage(cause));
        return null;
      })
      .finally(() => {
        inFlight.current = null;
        setLoading(false);
      });
    inFlight.current = request;
    return request;
  }, [fetch]);

  useEffect(() => {
    if (enabled && !started.current) void reload();
  }, [enabled, reload]);

  return { data, setData, error, loading: loading || (enabled && !data && !error), reload };
}

type VersionedSettings = { isConfigured?: boolean; version: number };

export function useSettingsEditor<TState extends VersionedSettings, TForm extends object>(
  fetch: () => Promise<TState>,
  toForm: (state: TState) => TForm,
  update: (form: TForm, expectedVersion?: number) => Promise<TState>,
  enabled = true,
) {
  const { data, setData, error, loading, reload } = useSettingsResource(fetch, enabled);
  const baseline = useMemo(() => (data ? toForm(data) : null), [data, toForm]);
  const [draft, setDraft] = useState<TForm | null>(null);
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);
  const form = draft ?? baseline;
  const dirty = useMemo(
    () => draft !== null && JSON.stringify(draft) !== JSON.stringify(baseline),
    [baseline, draft],
  );

  const change = (patch: Partial<TForm> | ((current: TForm) => Partial<TForm>)) => {
    if (!baseline || saveLock.current) return;
    setDraft((previous) => {
      const current = previous ?? baseline;
      return { ...current, ...(typeof patch === 'function' ? patch(current) : patch) };
    });
  };

  const discard = () => {
    setDraft(null);
    setSaveError('');
  };
  const accept = (updated: TState) => {
    setData(updated);
    discard();
  };

  const commit = async (request: () => Promise<TState>): Promise<boolean> => {
    if (saveLock.current) return false;
    saveLock.current = true;
    setSaving(true);
    setSaveError('');
    try {
      accept(await request());
      return true;
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  };

  const save = async (): Promise<boolean> => {
    if (!data || !form) return false;
    try {
      return await commit(() =>
        update(form, data.isConfigured === false ? undefined : data.version),
      );
    } catch (cause) {
      setSaveError(getApiErrorMessage(cause));
      return false;
    }
  };

  return {
    data,
    form,
    dirty,
    saving,
    saveError,
    error,
    loading,
    reload,
    change,
    discard,
    commit,
    save,
  };
}
