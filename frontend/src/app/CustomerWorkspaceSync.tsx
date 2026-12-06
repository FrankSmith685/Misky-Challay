import { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { store } from './store';
import { useAppSelector } from './hooks';
import { replaceCartItems } from '@features/cart/cartSlice';
import { replaceFavorites } from '@features/favorites/favoritesSlice';
import { api, getApiErrorMessage } from '@services/api/client';
import { useLiveRefresh } from '@services/realtime';
import { Button } from '@components/ui/Button';
import type { CartItem } from '@/types/domain';
import type { FavoriteItem } from '@features/favorites/favoritesSlice';

interface Workspace {
  revision: number;
  cart: CartItem[];
  favorites: FavoriteItem[];
  drafts: Record<string, unknown>;
  updatedAt?: string | null;
}
const markerKey = 'dulceflow:customer-workspace:v1';
const draftKey = (key: string) =>
  key.startsWith('cake-visual:v1:') || key.startsWith('dulceflow:cake-builder:');
let activeWorkspaceFlush: (() => Promise<void>) | null = null;

/** Espera a que el carrito local se refleje en la cuenta antes de cambiar de página. */
export const flushCustomerWorkspace = async (): Promise<void> => {
  await activeWorkspaceFlush?.();
};
function localData() {
  const drafts: Record<string, unknown> = {};
  try {
    for (const key of Object.keys(sessionStorage).filter(draftKey))
      drafts[key] = JSON.parse(sessionStorage.getItem(key) ?? 'null');
  } catch {
    /* Persistence warning is displayed separately. */
  }
  return { cart: store.getState().cart.items, favorites: store.getState().favorites.items, drafts };
}
async function transform(
  value: unknown,
  upload: boolean,
  active: () => boolean,
  cache: Map<string, Promise<unknown>>,
): Promise<unknown> {
  if (!active()) throw new Error('La sesión cambió.');
  if (upload && typeof value === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(value)) {
    if (!cache.has(value))
      cache.set(
        value,
        api
          .post('/customer/media', { dataUrl: value })
          .then(({ data }) => ({ $media: data.data.mediaId }))
          .catch((error) => {
            cache.delete(value);
            throw error;
          }),
      );
    return cache.get(value);
  }
  if (!upload && value && typeof value === 'object' && '$media' in value) {
    const id = String(value.$media);
    if (!cache.has(id))
      cache.set(
        id,
        api
          .get(`/customer/media/${encodeURIComponent(id)}`)
          .then(({ data }) => data.data.dataUrl)
          .catch((error) => {
            cache.delete(id);
            throw error;
          }),
      );
    return cache.get(id);
  }
  if (Array.isArray(value))
    return Promise.all(value.map((entry) => transform(entry, upload, active, cache)));
  if (value && typeof value === 'object')
    return Object.fromEntries(
      await Promise.all(
        Object.entries(value).map(async ([key, entry]) => [
          key,
          await transform(entry, upload, active, cache),
        ]),
      ),
    );
  return value;
}

/** Account data is authoritative; CAS revisions prevent stale writes from replacing it. */
export function CustomerWorkspaceSync() {
  const userId = useAppSelector((state) => state.auth.user?.id);
  const controller = useRef<{
    refresh: () => void;
    retry: () => void;
    flush: () => Promise<void>;
  }>();
  const [issue, setIssue] = useState('');
  useLiveRefresh(['workspace'], () => controller.current?.refresh(), { enabled: Boolean(userId) });
  useEffect(() => {
    let active = true,
      busy = false,
      ready = false,
      timer: ReturnType<typeof setTimeout> | undefined;
    let rateLimitTimer: ReturnType<typeof setTimeout> | undefined;
    let revision = 0,
      savedHash = '',
      remote: Workspace | null = null;
    const cache = new Map<string, Promise<unknown>>();
    setIssue('');
    if (!userId) return;
    const valid = () => active && store.getState().auth.user?.id === userId;
    const mark = () => {
      try {
        localStorage.setItem(markerKey, JSON.stringify({ userId, hash: savedHash, revision }));
      } catch {
        /* Warning comes from local persistence. */
      }
    };
    const restore = async () => {
      if (!remote || busy) return;
      busy = true;
      try {
        const restored = (await transform(remote, false, valid, cache)) as Workspace;
        if (!valid()) return;
        revision = restored.revision;
        for (const key of Object.keys(sessionStorage).filter(draftKey))
          sessionStorage.removeItem(key);
        for (const [key, value] of Object.entries(restored.drafts).filter(([key]) => draftKey(key)))
          sessionStorage.setItem(key, JSON.stringify(value));
        store.dispatch(replaceCartItems(restored.cart));
        store.dispatch(replaceFavorites(restored.favorites));
        savedHash = JSON.stringify(localData());
        mark();
        ready = true;
        setIssue('');
        window.dispatchEvent(new Event('dulceflow:drafts-restored'));
      } catch (error) {
        if (valid()) setIssue(getApiErrorMessage(error));
      } finally {
        busy = false;
      }
    };
    const save = async (preserveLocalOnConflict = false) => {
      if (!ready || busy || !valid()) return;
      const snapshot = localData();
      const hash = JSON.stringify(snapshot);
      if (hash === savedHash) return;
      busy = true;
      let succeeded = false;
      try {
        const encoded = await transform(snapshot, true, valid, cache);
        if (!valid()) return;
        const { data } = await api.put('/customer/workspace', { ...(encoded as object), revision });
        if (!valid()) return;
        revision = data.data.revision;
        savedHash = hash;
        mark();
        setIssue('');
        succeeded = true;
      } catch (error) {
        if (!valid()) return;
        if ((error as { response?: { status?: number } }).response?.status === 429) {
          clearTimeout(rateLimitTimer);
          rateLimitTimer = setTimeout(() => void save(), 5000);
          return;
        }
        if ((error as { response?: { status: number } }).response?.status === 409) {
          try {
            const latest = await api.get('/customer/workspace');
            if (valid()) {
              remote = latest.data.data as Workspace;
              if (preserveLocalOnConflict) {
                // Al cerrar un checkout, el carrito vacío es una operación de
                // consumo y debe ganar aunque otro guardado haya cambiado la revisión.
                revision = remote.revision;
                busy = false;
                await save(true);
              } else {
                // The account version always wins when another device changed it.
                ready = false;
                busy = false;
                await restore();
              }
            }
          } catch (recoveryError) {
            if (valid()) setIssue(getApiErrorMessage(recoveryError));
          }
          return;
        }
        setIssue(getApiErrorMessage(error));
      } finally {
        busy = false;
        if (succeeded && valid() && ready && JSON.stringify(localData()) !== savedHash) schedule();
      }
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void save(), 1200);
    };
    const flush = async () => {
      clearTimeout(timer);
      // La carga inicial o un guardado anterior deben terminar antes de enviar
      // el carrito consumido; de lo contrario una versión remota antigua podría
      // restaurar el producto al volver desde Culqi.
      for (let attempt = 0; attempt < 120 && (!ready || busy) && valid(); attempt += 1)
        await new Promise<void>((resolve) => window.setTimeout(resolve, 25));
      if (ready && !busy && valid()) await save(true);
    };
    const refresh = async () => {
      if (!valid() || busy) return;
      try {
        const { data } = await api.get('/customer/workspace');
        if (!valid() || !data.data?.revision) return;
        remote = data.data;
        if (ready && remote!.revision === revision) {
          schedule();
          return;
        }
        const remoteEmpty =
          !remote!.cart.length && !remote!.favorites.length && !Object.keys(remote!.drafts).length;
        if (remoteEmpty && !ready && remote!.revision === 1) {
          revision = 1;
          ready = true;
          savedHash = '';
          setIssue('');
          schedule();
        } else {
          // A saved account workspace is authoritative over stale local data.
          ready = false;
          await restore();
        }
      } catch (error) {
        if (!valid()) return;
        if ((error as { response?: { status?: number } }).response?.status === 429) {
          clearTimeout(rateLimitTimer);
          rateLimitTimer = setTimeout(() => void refresh(), 5000);
          return;
        }
        setIssue(`No se pudo guardar o recuperar tu trabajo en la cuenta. ${getApiErrorMessage(error)}`);
      }
    };
    controller.current = {
      refresh: () => void refresh(),
      retry: () => {
        if (ready) void save();
        else void refresh();
      },
      flush,
    };
    activeWorkspaceFlush = flush;
    const unsubscribe = store.subscribe(schedule);
    const warning = () =>
      setIssue(
        'El navegador no pudo guardar tus cambios. Mantén esta página abierta hasta que se guarden en tu cuenta.',
      );
    window.addEventListener('dulceflow:draft-changed', schedule);
    window.addEventListener('dulceflow:storage-error', warning);
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
      clearTimeout(rateLimitTimer);
      unsubscribe();
      window.removeEventListener('dulceflow:draft-changed', schedule);
      window.removeEventListener('dulceflow:storage-error', warning);
      if (activeWorkspaceFlush === flush) activeWorkspaceFlush = null;
      controller.current = undefined;
    };
  }, [userId]);
  if (!issue) return null;
  return (
    <aside role="status" className="border-b border-amber-200 bg-amber-50 px-4 py-4 text-sm">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
        <p>{issue}</p>
        <Button size="sm" variant="outline" onClick={() => controller.current?.retry()} leftIcon={<RefreshCw className="size-4" />}>
          Reintentar guardado
        </Button>
      </div>
    </aside>
  );
}
