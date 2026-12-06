import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import type { ApiErrorBody } from '@/types/api';
import { getApiErrorMessage } from '@services/api/client';
import { cakesApi, type CakeVisualPreviewInput } from '../cakes.service';

type Phase = 'incomplete' | 'idle' | 'waiting' | 'generating' | 'ready' | 'error' | 'unavailable';
const images = new Map<string, { dataUrl: string; expiresAt: number }>();
const pending = new Map<string, ReturnType<typeof cakesApi.visualPreview>>();
type Capabilities = Awaited<ReturnType<typeof cakesApi.visualPreviewCapabilities>>;

/** Only an explicit click starts AI. Recipe changes update the local illustration.
 * A running proposal can finish and be cached, but never replaces a different
 * recipe. No provider calls occur on mount, option changes or cache expiration.
 */
export const useCakeVisualPreview = (input: CakeVisualPreviewInput, enabled: boolean, { actorId, visible, saved }: {
  actorId?: number;
  visible: boolean;
  saved?: { dataUrl: string; input: CakeVisualPreviewInput };
}) => {
  const key = JSON.stringify([actorId, input]);
  const current = useRef({ key, enabled, actorId, input });
  current.current = { key, enabled, actorId, input };
  const mounted = useRef(true);
  const locked = useRef(false);
  const [capabilityState, setCapabilityState] = useState<{ actorId: number; value: Capabilities } | null>(null);
  const capability = capabilityState && capabilityState.actorId === actorId ? capabilityState.value : null;
  const quota = capability?.quota;
  const [inFlightKey, setInFlightKey] = useState<string | null>(null);
  const [lastProposalKey, setLastProposalKey] = useState<string | null>(null);
  const [result, setResult] = useState<{ key: string; phase: Phase; dataUrl?: string; error?: string }>({ key: '', phase: 'incomplete' });
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const refreshCapability = useCallback(() => {
    if (!actorId || locked.current) return;
    void cakesApi.visualPreviewCapabilities().then((value) => {
      if (mounted.current && current.current.actorId === actorId && !locked.current) {
        setCapabilityState({ actorId, value });
      }
    }).catch(() => {
      // A click can recheck availability if this background request fails.
    });
  }, [actorId]);

  useEffect(() => {
    if (!actorId || !visible) return;
    refreshCapability();
    window.addEventListener('focus', refreshCapability);
    return () => window.removeEventListener('focus', refreshCapability);
  }, [actorId, refreshCapability, visible]);

  useEffect(() => {
    if (!visible || !quota) return;
    const delay = Date.parse(quota.resetsAt) - Date.now();
    if (delay <= 0) return;
    const timer = window.setTimeout(refreshCapability, delay);
    return () => window.clearTimeout(timer);
  }, [quota, refreshCapability, visible]);

  const quotaExhausted = Boolean(quota && quota.remaining === 0 && Date.parse(quota.resetsAt) > Date.now());
  const generate = async (regenerate = false) => {
    const { key: selectedKey, enabled: allowed, actorId: selectedActor, input: selected } = current.current;
    if (locked.current || !allowed || !selectedActor || quotaExhausted) return;
    if (!selected.flavor || !selected.filling) return;
    const cached = images.get(selectedKey);
    if (!regenerate && cached && cached.expiresAt > Date.now()) {
      setResult({ key: selectedKey, phase: 'ready', dataUrl: cached.dataUrl });
      return;
    }
    locked.current = true;
    setInFlightKey(selectedKey);
    setResult({ key: selectedKey, phase: 'waiting' });
    const relevant = () => mounted.current && current.current.enabled && current.current.key === selectedKey;
    const updateCapability = (value: Capabilities) => {
      if (mounted.current && current.current.actorId === selectedActor) setCapabilityState({ actorId: selectedActor, value });
    };
    try {
      const limits = await cakesApi.visualPreviewCapabilities();
      updateCapability(limits);
      // The customer may have changed options while capabilities were loading.
      if (!relevant()) return;
      if (!limits.enabled) { setResult({ key: selectedKey, phase: 'unavailable' }); return; }
      if (!limits.quota?.remaining) return;
      setResult({ key: selectedKey, phase: 'generating' });
      let task = pending.get(selectedKey);
      if (!task) {
        task = cakesApi.visualPreview(selected, regenerate);
        pending.set(selectedKey, task);
        void task.then((value) => {
          images.delete(selectedKey); images.set(selectedKey, { dataUrl: value.dataUrl, expiresAt: Date.now() + 15 * 60_000 });
          let bytes = [...images.values()].reduce((total, image) => total + image.dataUrl.length * 2, 0);
          while (images.size > 8 || bytes > 24 * 1024 * 1024) {
            const oldest = images.keys().next().value!;
            bytes -= images.get(oldest)!.dataUrl.length * 2;
            images.delete(oldest);
          }
          pending.delete(selectedKey);
        }, () => { pending.delete(selectedKey); });
      }
      const value = await task;
      updateCapability({ enabled: true, quota: value.quota });
      if (mounted.current) setLastProposalKey(selectedKey);
      if (relevant()) setResult({ key: selectedKey, phase: 'ready', dataUrl: value.dataUrl });
    } catch (cause) {
      const reachedLimit = axios.isAxiosError<ApiErrorBody>(cause) && cause.response?.data?.code === 'CAKE_PREVIEW_DAILY_LIMIT';
      if (reachedLimit && quota) {
        updateCapability({ enabled: true, quota: { ...quota, remaining: 0 } });
      }
      if (relevant() && !reachedLimit) {
        setResult({ key: selectedKey, phase: 'error', error: getApiErrorMessage(cause) });
      }
      if (current.current.actorId === selectedActor) {
        await cakesApi.visualPreviewCapabilities().then(updateCapability).catch(() => {});
      }
    } finally {
      locked.current = false;
      if (mounted.current) {
        setInFlightKey(null);
        setResult((previous) => previous.key === selectedKey && (previous.phase === 'waiting' || previous.phase === 'generating') ? { key: selectedKey, phase: 'idle' } : previous);
      }
    }
  };

  const cached = images.get(key);
  const restoredImage = saved && JSON.stringify([actorId, saved.input]) === key ? saved.dataUrl : null;
  const cachedImage = cached && cached.expiresAt > Date.now() ? cached.dataUrl : restoredImage;
  const eligible = enabled && Boolean(input.flavor && input.filling);
  const phase: Phase = !eligible ? 'incomplete' : cachedImage ? 'ready' : capability?.enabled === false ? 'unavailable' : result.key === key ? result.phase : 'idle';
  const generatedDataUrl = phase === 'ready' ? cachedImage ?? (result.key === key ? result.dataUrl ?? null : null) : null;
  return {
    phase,
    generatedDataUrl,
    generating: eligible && inFlightKey === key,
    finishingPrevious: Boolean(inFlightKey && inFlightKey !== key),
    proposalOutdated: Boolean(lastProposalKey && lastProposalKey !== key && !generatedDataUrl),
    generationError: result.key === key && result.phase === 'error' ? result.error ?? '' : '',
    canGenerate: eligible && Boolean(actorId) && !inFlightKey && !quotaExhausted && capability?.enabled !== false,
    quotaMessage: quotaExhausted
      ? 'Usaste tus 3 intentos de hoy. Se renuevan a medianoche, hora de Lima.'
      : quota && quota.remaining > 0
        ? `Hoy te ${quota.remaining === 1 ? 'queda' : 'quedan'} ${quota.remaining} de ${quota.dailyLimit} intentos.`
        : 'Hasta 3 intentos al día.',
    generate,
  };
};
