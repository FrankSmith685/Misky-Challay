import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import {
  Bell,
  BellRing,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  ChefHat,
  Clock3,
  CreditCard,
  Gift,
  LockKeyhole,
  PackageCheck,
  RefreshCw,
  SearchCheck,
  Trash2,
  Truck,
} from 'lucide-react';
import toast from '@components/mui/MuiToast';
import { PageHeader } from '@components/common/PageHeader';
import { EmptyState } from '@components/common/EmptyState';
import { Button } from '@components/ui/Button';
import { Skeleton } from '@components/ui/Skeleton';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { announceDataChanged, useLiveRefresh } from '@services/realtime';
import { getApiErrorMessage } from '@services/api/client';
import { formatDate } from '@lib/format';
import { ROUTES } from '@constants/routes';
import { accountApi, type AccountNotification } from '../services/account.service';
import {
  notificationCategory,
  notificationCategoryLabel,
  notificationCategoryTone,
  type NotificationCategory,
} from '../notificationMeta';
import { notificationDestination } from '@lib/notificationDestination';

type NotificationFilter = 'ALL' | 'UNREAD' | NotificationCategory;

const CATEGORY_ORDER: NotificationCategory[] = ['ORDER', 'PRODUCTION', 'DELIVERY', 'PAYMENT', 'PLAN', 'COMPLAINT', 'AVAILABILITY', 'SECURITY', 'OTHER'];
const CATEGORY_ICONS: Record<NotificationCategory, LucideIcon> = {
  ORDER: PackageCheck,
  PRODUCTION: ChefHat,
  DELIVERY: Truck,
  PAYMENT: CreditCard,
  PLAN: Gift,
  COMPLAINT: SearchCheck,
  AVAILABILITY: BellRing,
  SECURITY: LockKeyhole,
  OTHER: Bell,
};

const filterLabel = (filter: NotificationFilter) => {
  if (filter === 'ALL') return 'Todas';
  if (filter === 'UNREAD') return 'No leídas';
  return notificationCategoryLabel[filter];
};

const NotificationsPage = ({ audience = 'CUSTOMER' }: { audience?: 'CUSTOMER' | 'STAFF' }) => {
  const navigate = useNavigate();
  const sequence = useRef(0);
  const readLock = useRef(false);
  const [items, setItems] = useState<AccountNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [readCount, setReadCount] = useState(0);
  const [newestId, setNewestId] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [filter, setFilter] = useState<NotificationFilter>('ALL');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const confirm = useConfirm();

  const load = useCallback(async () => {
    const request = ++sequence.current;
    setRefreshing(true);
    try {
      const result = await accountApi.notificationFeed(audience, page, 30);
      if (request !== sequence.current) return;
      setItems(result.items);
      setUnread(result.unreadCount);
      setReadCount(result.readCount);
      setNewestId(result.newestId);
      setPages(result.totalPages);
      setError(null);
    } catch (cause) {
      if (request === sequence.current) setError(getApiErrorMessage(cause));
    } finally {
      if (request === sequence.current) { setLoading(false); setRefreshing(false); }
    }
  }, [audience, page]);

  useEffect(() => {
    setLoading(true);
    void load();
    return () => { sequence.current++; };
  }, [load]);

  useLiveRefresh(['notifications'], load);

  const visibleItems = useMemo(() => items.filter((item) => {
    if (filter === 'UNREAD') return !item.readAt;
    if (filter === 'ALL') return true;
    return notificationCategory(item) === filter;
  }), [filter, items]);

  const markOneRead = async (id: number) => {
    const item = items.find((entry) => entry.id === id);
    if (!item || readLock.current) return false;
    if (item.readAt) return true;
    readLock.current = true; setReading(true);
    try {
      await accountApi.markNotificationsRead({ ids: [id], audience });
      announceDataChanged(['notifications']);
      await load();
      return true;
    } catch (cause) {
      setError(getApiErrorMessage(cause));
      return false;
    } finally { readLock.current = false; setReading(false); }
  };

  const markAllRead = async () => {
    if (!unread || !newestId || readLock.current) return;
    readLock.current = true; setReading(true);
    try {
      await accountApi.markNotificationsRead({ all: true, throughId: newestId, audience });
      announceDataChanged(['notifications']);
      await load();
    } catch (cause) {
      setError(getApiErrorMessage(cause));
    } finally { readLock.current = false; setReading(false); }
  };

  const clearRead = async () => {
    if (!readCount || clearing || reading) return;
    const answer = await confirm({
      title: '¿Limpiar notificaciones leídas?',
      message: `Se ocultarán ${readCount} ${readCount === 1 ? 'aviso leído' : 'avisos leídos'}. Tus pedidos y pagos seguirán disponibles en su historial.`,
      confirmLabel: 'Limpiar leídas',
      tone: 'danger',
    });
    if (!answer.confirmed) return;

    setClearing(true);
    try {
      const dismissedCount = await accountApi.clearReadNotifications(audience);
      announceDataChanged(['notifications']);
      toast.success(`${dismissedCount} ${dismissedCount === 1 ? 'notificación oculta' : 'notificaciones ocultas'}`);
      if (page === 1) await load();
      else setPage(1);
    } catch (cause) {
      toast.error(getApiErrorMessage(cause));
    } finally {
      setClearing(false);
    }
  };

  const removeNotification = async (item: AccountNotification) => {
    if (deletingId !== null) return;
    const answer = await confirm({
      title: '¿Ocultar esta notificación?',
      message: 'Se ocultará de tu bandeja. El historial del pedido o pago seguirá disponible.',
      confirmLabel: 'Ocultar notificación',
      tone: 'danger',
    });
    if (!answer.confirmed) return;

    setDeletingId(item.id);
    try {
      await accountApi.removeNotification(item.id, audience);
      toast.success('Notificación oculta');
      await load();
    } catch (cause) {
      toast.error(getApiErrorMessage(cause));
    } finally {
      setDeletingId(null);
    }
  };

  const header = (
    <>
      <div className="hidden sm:block">
    <PageHeader
      eyebrow={audience === 'STAFF' ? 'Tu trabajo' : 'Mi cuenta'}
      title="Notificaciones"
      description={audience === 'STAFF' ? 'Avisos de tu trabajo y tus sucursales. El contador indica los que todavía no has leído.' : 'Consulta los avisos de tus pedidos, pagos, planes y cuenta desde un solo lugar.'}
      icon={Bell}
      crumbs={audience === 'STAFF' ? [{ label: 'Panel', to: ROUTES.admin }, { label: 'Notificaciones' }] : [{ label: 'Inicio', to: ROUTES.home }, { label: 'Mi cuenta', to: ROUTES.account }, { label: 'Notificaciones' }]}
      action={unread > 0 ? (
        <Button variant="outline" size="sm" isLoading={reading} disabled={!unread || !newestId || refreshing || reading || Boolean(error)} onClick={() => void markAllRead()} leftIcon={<CheckCheck className="size-4" />}>
          Marcar todo como leído
        </Button>
      ) : readCount > 0 ? (
        <Button variant="outline" size="sm" isLoading={clearing} disabled={refreshing || reading || clearing || Boolean(error)} onClick={() => void clearRead()} leftIcon={<Trash2 className="size-4" />}>
          Limpiar leídas ({readCount})
        </Button>
      ) : undefined}
      className="mb-6"
    />
      </div>
      <div className="mb-5 sm:hidden">
        <p className="text-xs font-semibold text-ink-muted">{audience === 'STAFF' ? 'Tu trabajo' : 'Mi cuenta'}</p>
        <h1 className="mt-1 text-2xl font-black text-ink">Notificaciones</h1>
        <p className="mt-2 text-sm leading-5 text-ink-muted">
          {audience === 'STAFF' ? 'Avisos de tu trabajo y tus sucursales.' : 'Consulta los avisos de tus pedidos, pagos y cuenta.'}
        </p>
        {unread > 0 ? <Button
          variant="outline"
          size="sm"
          className="mt-4 w-full"
          isLoading={reading}
          disabled={!newestId || refreshing || reading || clearing || Boolean(error)}
          onClick={() => void markAllRead()}
          leftIcon={<CheckCheck className="size-4" />}
        >
          Marcar todo como leído
        </Button> : readCount > 0 ? (
          <Button
            variant="outline"
            size="sm"
            className="mt-4 w-full"
            isLoading={clearing}
            disabled={refreshing || reading || clearing || Boolean(error)}
            onClick={() => void clearRead()}
            leftIcon={<Trash2 className="size-4" />}
          >
            Limpiar leídas ({readCount})
          </Button>
        ) : null}
      </div>
    </>
  );

  if (loading) {
    return (
      <div>
        {header}
        <div className="grid gap-4">
          <Skeleton className="h-24 w-full rounded-card" />
          {Array.from({ length: 5 }).map((_, index) => <Skeleton key={index} className="h-24 w-full rounded-card" />)}
        </div>
      </div>
    );
  }

  return (
    <div className="notification-center">
      {header}

      <section className="mb-5 grid gap-3 sm:grid-cols-3" aria-label="Resumen de notificaciones">
        <div className="rounded-card border border-brand-100 bg-brand-50/65 p-4">
          <p className="text-xs font-bold uppercase tracking-[.14em] text-brand-700">Sin leer</p>
          <p className="mt-2 text-2xl font-black text-ink">{unread}</p>
          <p className="mt-1 text-xs text-ink-muted">Avisos sin leer</p>
        </div>
        <div className="rounded-card border border-line bg-white p-4">
          <p className="text-xs font-bold uppercase tracking-[.14em] text-ink-muted">En esta página</p>
          <p className="mt-2 text-2xl font-black text-ink">{visibleItems.length}</p>
          <p className="mt-1 text-xs text-ink-muted">Según el filtro seleccionado</p>
        </div>
        <div className="rounded-card border border-line bg-white p-4">
          <p className="text-xs font-bold uppercase tracking-[.14em] text-ink-muted">Actualización</p>
          <p className="mt-2 flex items-center gap-2 text-sm font-black text-ink"><Clock3 className="size-4 text-brand-700" /> En tiempo real</p>
          <p className="mt-1 text-xs text-ink-muted">Recibimos nuevos avisos automáticamente</p>
        </div>
      </section>

      {error && (
        <div className="mb-5 flex flex-col gap-3 rounded-card border border-tertiary-200 bg-tertiary-50 p-4 text-sm text-tertiary-800 sm:flex-row sm:items-center sm:justify-between" role="alert">
          <span className="flex items-start gap-2"><CircleAlert className="mt-0.5 size-4 shrink-0" />{error}</span>
          <Button size="sm" variant="outline" onClick={() => void load()} leftIcon={<RefreshCw className="size-4" />}>Reintentar</Button>
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-b border-line pb-4" role="tablist" aria-label="Filtrar notificaciones">
        {(['ALL', 'UNREAD', ...CATEGORY_ORDER] as NotificationFilter[]).map((option) => (
          <button
            key={option}
            type="button"
            role="tab"
            aria-selected={filter === option}
            onClick={() => { setFilter(option); setPage(1); }}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-pill border px-3.5 text-xs font-bold transition ${filter === option ? 'border-brand-600 bg-brand-600 text-white' : 'border-line bg-white text-ink-muted hover:border-brand-300 hover:text-brand-700'}`}
          >
            {option === 'UNREAD' && <BellRing className="size-3.5" />}
            {option !== 'ALL' && option !== 'UNREAD' && (() => { const Icon = CATEGORY_ICONS[option]; return <Icon className="size-3.5" />; })()}
            {filterLabel(option)}
          </button>
        ))}
      </div>

      {visibleItems.length === 0 ? (
        <EmptyState
          variant="inset"
          icon={filter === 'UNREAD' ? CheckCheck : Bell}
          title={filter === 'UNREAD' ? 'Todo está al día' : 'Todavía no tienes notificaciones'}
          description={filter === 'UNREAD' ? 'Cuando llegue un aviso nuevo aparecerá aquí.' : audience === 'STAFF' ? 'Aquí aparecerán los avisos de tu trabajo y tus sucursales.' : 'Aquí aparecerán los avisos importantes de tu cuenta.'}
          action={filter !== 'ALL' ? <Button variant="outline" onClick={() => setFilter('ALL')}>Ver todas</Button> : undefined}
        />
      ) : (
        <div className="mt-4 grid gap-3" aria-live="polite">
          {visibleItems.map((item) => {
            const category = notificationCategory(item);
            const Icon = CATEGORY_ICONS[category];
            const destination = notificationDestination(item);
            const content = (
              <>
                <span className={`grid size-10 shrink-0 place-items-center rounded-card ${notificationCategoryTone[category]}`}><Icon className="size-5" aria-hidden="true" /></span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className={`text-label-xs font-black uppercase tracking-[.12em] ${item.readAt ? 'text-ink-muted' : 'text-brand-700'}`}>{notificationCategoryLabel[category]}</span>
                    {!item.readAt && <span className="size-1.5 rounded-full bg-brand-600" aria-label="No leída" />}
                  </span>
                  <strong className={`mt-1 block text-sm leading-5 ${item.readAt ? 'font-semibold text-ink' : 'font-black text-ink'}`}>{item.subject}</strong>
                  {item.body && <span className="mt-1 block text-sm leading-6 text-ink-muted">{item.body}</span>}
                  <span className="mt-2 block text-xs text-ink-muted">{formatDate(item.sentAt ?? item.createdAt)}</span>
                </span>
              </>
            );
            const className = `flex items-start gap-3 rounded-card border p-4 text-left transition sm:p-5 ${item.readAt ? 'border-line bg-white hover:border-brand-200 hover:shadow-e1' : 'border-brand-200 bg-brand-50/45 shadow-e1'}`;
            const card = destination ? (
              <Link to={destination} aria-disabled={reading || deletingId === item.id || undefined} onClick={async (event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                if (await markOneRead(item.id)) navigate(destination);
              }} className={`${className} pr-14`}>{content}</Link>
            ) : (
              <button type="button" disabled={reading || deletingId === item.id} onClick={() => void markOneRead(item.id)} className={`w-full ${className} pr-14`}>{content}</button>
            );
            return (
              <div key={item.id} className="relative">
                {card}
                {item.readAt && <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Eliminar notificación ${item.subject}`}
                  title="Eliminar notificación"
                  disabled={reading || deletingId !== null}
                  onClick={() => void removeNotification(item)}
                  className="absolute right-2 top-2 min-w-0 rounded-full border border-red-100 bg-white text-red-700 hover:text-red-800"
                  sx={{ minWidth: 40, px: 1 }}
                >
                  <Trash2 className="size-4" />
                </Button>}
              </div>
            );
          })}
        </div>
      )}

      {pages > 1 && (
        <div className="mt-5 flex items-center justify-between border-t border-line pt-4">
          <Button variant="outline" size="sm" disabled={page <= 1 || refreshing} onClick={() => setPage((value) => value - 1)} leftIcon={<ChevronLeft className="size-4" />}>Anterior</Button>
          <span className="text-xs font-bold text-ink-muted">Página {page} de {pages}</span>
          <Button variant="outline" size="sm" disabled={page >= pages || refreshing} onClick={() => setPage((value) => value + 1)}>Siguiente <ChevronRight className="size-4" /></Button>
        </div>
      )}

      <div className="mt-6 rounded-card border border-brand-100 bg-brand-50/55 p-4 text-xs leading-5 text-ink-muted">
        Puedes ajustar los canales de correo, WhatsApp y teléfono desde{' '}
        <Link to={ROUTES.accountProfile} className="font-bold text-brand-700 underline underline-offset-2">Mi perfil</Link>.
        Los avisos críticos de seguridad y atención se mantienen activos para proteger tu cuenta.
      </div>
    </div>
  );
};

export default NotificationsPage;
