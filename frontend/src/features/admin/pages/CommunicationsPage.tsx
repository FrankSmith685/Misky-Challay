import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { useSearchParams } from 'react-router-dom';
import { MessageCircle, FlaskConical, Mail, PauseCircle, Radio, History, Settings2 } from 'lucide-react';
import { CommunicationsConfiguration } from '../components/CommunicationsConfiguration';
import { CommunicationsInbox } from '../components/CommunicationsInbox';
import { CommunicationsHistory } from '../components/CommunicationsHistory';
import { CommunicationsTestFlow, type CommunicationTestDraft } from '../components/CommunicationsTestFlow';
import { AdminPageHeader } from '@features/admin/components/AdminPageHeader';
import { AdminHeaderRefreshButton } from '@features/admin/components/AdminHeaderControls';
import { Alert } from '@components/ui/Alert';
import { Badge } from '@components/ui/Badge';
import { Button } from '@components/ui/Button';
import { ResponsiveSectionNav } from '@components/ui/ResponsiveSectionNav';
import { useConfirm } from '@components/ui/ConfirmDialog';
import toast from '@components/mui/MuiToast';
import { getApiErrorMessage } from '@services/api/client';
import { usePermissions } from '@/hooks/usePermissions';
import { useAppSelector } from '@app/hooks';
import { PERM } from '@constants/permissions';
import {
  subscribeCommunications,
  communicationsApi,
  type Conversation,
  type ConversationDetail,
  type DeliveryPage,
  type MessagingSettings,
  type Paged,
} from '../services/communications.service';

type CommunicationPeriod = 'all' | '7' | '30' | 'custom';
const settingsRetryDelays = [2000, 4000, 8000, 10000, 10000, 10000];
const conversationSections = {
  label: 'Bandeja',
  items: [
    { value: 'inbox', label: 'Conversaciones', icon: MessageCircle },
    { value: 'history', label: 'Historial de envíos', icon: History },
  ],
};
const adminSections = {
  label: 'Administración',
  items: [
    { value: 'tests', label: 'Probar el flujo', icon: FlaskConical },
    { value: 'settings', label: 'Configuración', icon: Settings2 },
  ],
};
const limaToday = (): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const shiftDate = (iso: string, days: number): string => {
  const date = new Date(`${iso}T12:00:00-05:00`);
  date.setDate(date.getDate() + days);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
};

export default function CommunicationsPage() {
  const { can, canAny, isSuperAdmin } = usePermissions();
  const actorId = useAppSelector((state) => state.auth.user?.id);
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();
  const groups = isSuperAdmin ? [conversationSections, adminSections] : [conversationSections];
  const requestedTab = params.get('tab');
  const tab = groups.flatMap(({ items }) => items).find(({ value }) => value === requestedTab)?.value ?? 'inbox';
  const selectedId = Number(params.get('conversation')) || null;
  const [settings, setSettings] = useState<MessagingSettings | null>(null);
  const [conversations, setConversations] = useState<Paged<Conversation> | null>(null);
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [deliveries, setDeliveries] = useState<DeliveryPage | null>(null);
  const [search, setSearch] = useState('');
  const [conversationPage, setConversationPage] = useState(1);
  const [conversationMode, setConversationMode] = useState('');
  const [unreadFilter, setUnreadFilter] = useState('');
  const [assignmentFilter, setAssignmentFilter] = useState('all');
  const [testFilter, setTestFilter] = useState('');
  const [page, setPage] = useState(1);
  const [state, setState] = useState('');
  const [channel, setChannel] = useState('');
  const [deliveryEvent, setDeliveryEvent] = useState('');
  const [historyPeriod, setHistoryPeriod] = useState<CommunicationPeriod>('all');
  const today = limaToday();
  const [historyFrom, setHistoryFrom] = useState(() => shiftDate(today, -29));
  const [historyTo, setHistoryTo] = useState(today);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [error, setError] = useState('');
  const [settingsError, setSettingsError] = useState('');
  const [settingsRetrying, setSettingsRetrying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const [reply, setReply] = useState('');
  const replyKey = useRef(crypto.randomUUID());
  const logRef = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const [testDraft, setTestDraft] = useState<CommunicationTestDraft>({ conversationPhone: '', message: 'hola', email: '', noticePhone: '' });
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const canReply = can(PERM.COMMUNICATION_REPLY);
  const canRead = canAny(PERM.COMMUNICATION_READ, PERM.COMMUNICATION_REPLY);
  const historyRange = useMemo(() => {
    if (historyPeriod === '7') return { from: shiftDate(today, -6), to: today };
    if (historyPeriod === '30') return { from: shiftDate(today, -29), to: today };
    if (historyPeriod === 'custom') return { from: historyFrom, to: historyTo };
    return { from: undefined, to: undefined };
  }, [historyFrom, historyPeriod, historyTo, today]);
  const historyDatesError = historyPeriod !== 'custom' ? ''
    : !historyFrom || !historyTo ? 'Completa la fecha de inicio y la fecha de fin.'
    : historyFrom > historyTo ? 'La fecha de inicio debe ser anterior o igual a la fecha de fin.'
    : historyTo > today ? 'La fecha de fin no puede ser posterior a hoy.' : '';
  const refresh = () => setVersion((value) => value + 1);
  useEffect(() => {
    if (!isSuperAdmin) return;
    let active = true;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let retryAttempt = 0;
    const controller = new AbortController();
    const load = async () => {
      try {
        const value = await communicationsApi.settings(controller.signal);
        if (!active) return;
        setSettings(value);
        setSettingsError('');
        setSettingsRetrying(false);
      } catch (cause) {
        if (!active) return;
        const transient = isAxiosError(cause) && (
          [502, 503, 504].includes(cause.response?.status ?? 0)
          || (!cause.response && ['ERR_NETWORK', 'ECONNABORTED', 'ETIMEDOUT'].includes(cause.code ?? ''))
        );
        if (transient && retryAttempt < settingsRetryDelays.length) {
          setSettingsError('Estamos reconectando con el servidor. Reintentaremos automáticamente.');
          setSettingsRetrying(true);
          retryTimer = setTimeout(() => void load(), settingsRetryDelays[retryAttempt++]);
          return;
        }
        setSettingsRetrying(false);
        setSettingsError(transient
          ? 'El servidor sigue sin estar disponible. Comprueba que el backend esté en ejecución y vuelve a intentar.'
          : getApiErrorMessage(cause));
      }
    };
    void load();
    return () => {
      active = false;
      controller.abort();
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [isSuperAdmin, actorId, version]);
  useEffect(() => {
    if (!canRead || !['inbox', 'history'].includes(tab)) return;
    if (tab === 'history' && historyDatesError) {
      setHistoryLoading(false);
      return;
    }
    if (tab === 'history') setHistoryLoading(true);
    let active = true;
    const load = async () => {
      if (tab === 'history') setHistoryLoading(true);
      try {
        if (tab === 'inbox') {
          const [list, conversation] = await Promise.all([
            communicationsApi.conversations(search, conversationPage, {
              mode: conversationMode || undefined,
              unread: unreadFilter || undefined,
              assigned: assignmentFilter,
              isTest: testFilter || undefined,
            }),
            selectedId ? communicationsApi.conversation(selectedId) : null,
          ]);
          if (active) {
            setConversations(list);
            setLastUpdatedAt(new Date().toISOString());
            setDetail((current) => {
              if (!conversation || current?.conversation.id !== conversation.conversation.id)
                return conversation;
              const earliest = conversation.messages[0]?.id ?? Infinity;
              const older = current.messages.filter((message) => message.id < earliest);
              return older.length
                ? {
                    ...conversation,
                    messages: [...older, ...conversation.messages],
                    hasMore: current.hasMore,
                  }
                : conversation;
            });
          }
        } else {
          const list = await communicationsApi.deliveries(page, state, channel, deliveryEvent, historyRange.from, historyRange.to);
          if (active) { setDeliveries(list); setLastUpdatedAt(new Date().toISOString()); }
        }
        if (active) setError('');
      } catch (cause) {
        if (active) setError(getApiErrorMessage(cause));
      } finally {
        if (active && tab === 'history') setHistoryLoading(false);
      }
    };
    const start = window.setTimeout(() => void load(), 200);
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 10000);
    return () => {
      active = false;
      clearTimeout(start);
      clearInterval(poll);
    };
  }, [
    tab,
    search,
    selectedId,
    conversationPage,
    conversationMode,
    unreadFilter,
    assignmentFilter,
    testFilter,
    page,
    state,
    channel,
    deliveryEvent,
    historyRange.from,
    historyRange.to,
    historyDatesError,
    version,
    canRead,
  ]);
  useEffect(() => {
    if (!canRead || !['inbox', 'history'].includes(tab)) return;
    let debounce: ReturnType<typeof setTimeout>;
    const stop = subscribeCommunications(() => {
      clearTimeout(debounce);
      debounce = setTimeout(() => setVersion((value) => value + 1), 300);
    });
    return () => {
      stop();
      clearTimeout(debounce);
    };
  }, [canRead, tab]);
  useEffect(() => {
    setReply('');
    replyKey.current = crypto.randomUUID();
    setDetail(null);
    followLatest.current = true;
  }, [selectedId]);
  useEffect(() => {
    if (followLatest.current && logRef.current)
      logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [detail?.messages.length]);
  const run = useCallback(async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
      setVersion((value) => value + 1);
    } catch (cause) {
      toast.error(getApiErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }, []);
  const select = (id: number | null) =>
    setParams(id ? { tab: 'inbox', conversation: String(id) } : { tab: 'inbox' });
  const visibleError = tab === 'inbox' || tab === 'history' ? error : settingsError;
  const reconnecting = (tab === 'settings' || tab === 'tests') && settingsRetrying;
  return (
    <div className={`communications-page grid min-w-0 gap-3 sm:gap-4 ${tab === 'inbox' && selectedId ? 'is-chat-open' : ''}`} data-ui-field-layout="stacked">
      <AdminPageHeader
        className="mb-0"
        title="Comunicaciones"
        eyebrow="Atención y avisos"
        icon={MessageCircle}
        action={<AdminHeaderRefreshButton onClick={refresh} />}
        toolbar={settings && tab !== 'settings' && (
          <div role="status" aria-label="Estado de comunicaciones" className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span className="inline-flex min-w-0 items-center gap-1.5 text-brand-800">
              {!settings.config.enabled ? <PauseCircle className="size-4" aria-hidden="true" /> : settings.config.testMode ? <FlaskConical className="size-4" aria-hidden="true" /> : <Radio className="size-4" aria-hidden="true" />}
              <Badge variant={!settings.config.enabled ? 'neutral' : settings.config.testMode ? 'brand' : 'success'}>
                {!settings.config.enabled
                  ? 'Envíos pausados'
                  : settings.config.testMode
                    ? 'Modo de prueba: sin envíos reales'
                    : 'Modo real'}
              </Badge>
            </span>
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <MessageCircle className="size-3.5 shrink-0 text-brand-700" aria-hidden="true" />
                WhatsApp {settings.connectionReady && settings.webhookReady ? 'conectado' : 'pendiente'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Mail className="size-3.5 shrink-0 text-brand-700" aria-hidden="true" />
                Correo {settings.smtpConfigured ? 'configurado' : 'pendiente'}
              </span>
            </div>
          </div>
        )}
      />
      <ResponsiveSectionNav
        variant="sidebar"
        label="Secciones de comunicaciones"
        navigationLabel="Menú de comunicaciones"
        value={tab}
        groups={groups}
        onChange={(value) => setParams({ tab: value })}
      >
        <div className="communications-content grid min-w-0 gap-3 sm:gap-4">
          {settings && tab !== 'settings' && !settings.config.testMode && settings.whatsappUpdatesEnabled !== false && !settings.readyToSend && (
            <Alert variant="warning" title="WhatsApp no está listo para envíos reales.">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <p className="min-w-0 text-sm">Revisa la conexión con Meta, el webhook y las plantillas.</p>
                <Button size="sm" variant="outline" onClick={() => setParams({ tab: 'settings' })}>Revisar configuración</Button>
              </div>
            </Alert>
          )}
          {visibleError && (
            <Alert variant={reconnecting ? 'info' : 'danger'}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0">{visibleError}</span>
                <Button variant="ghost" size="sm" onClick={refresh}>
                  Reintentar
                </Button>
              </div>
            </Alert>
          )}
          {tab === 'inbox' && (
            <CommunicationsInbox
              conversations={conversations}
              detail={detail}
              selectedId={selectedId}
              filters={{ search, mode: conversationMode, unread: unreadFilter, assignment: assignmentFilter, isTest: testFilter }}
              onFiltersChange={(filters) => {
                if (filters.search !== undefined) setSearch(filters.search);
                if (filters.mode !== undefined) setConversationMode(filters.mode);
                if (filters.unread !== undefined) setUnreadFilter(filters.unread);
                if (filters.assignment !== undefined) setAssignmentFilter(filters.assignment);
                if (filters.isTest !== undefined) setTestFilter(filters.isTest);
                setConversationPage(1);
              }}
              page={conversationPage}
              onPageChange={setConversationPage}
              onSelect={select}
              onModeChange={(id, mode) => void run(() => communicationsApi.mode(id, mode))}
              onLoadEarlier={() => void run(async () => {
                if (!detail) return;
                followLatest.current = false;
                const previous = await communicationsApi.conversation(detail.conversation.id, detail.messages[0]?.id);
                setDetail({ ...previous, messages: [...previous.messages, ...detail.messages] });
              })}
              onSend={() => void run(async () => {
                if (!detail) return;
                await communicationsApi.reply(detail.conversation.id, reply, replyKey.current);
                setReply('');
                replyKey.current = crypto.randomUUID();
                toast.success('Respuesta en cola');
              })}
              actorId={actorId}
              isSuperAdmin={isSuperAdmin}
              canReply={canReply}
              testMode={settings?.config.testMode ?? false}
              busy={busy}
              reply={reply}
              onReplyChange={(value) => { setReply(value); replyKey.current = crypto.randomUUID(); }}
              logRef={logRef}
              onFollowLatestChange={(follow) => { followLatest.current = follow; }}
              lastUpdatedAt={lastUpdatedAt}
              onOpenTests={() => setParams({ tab: 'tests' })}
            />
          )}
          {tab === 'history' && (
            <CommunicationsHistory
              deliveries={deliveries}
              loading={historyLoading || (!deliveries && !error && !historyDatesError)}
              loadError={error}
              filters={{ channel, state, event: deliveryEvent, period: historyPeriod, from: historyFrom, to: historyTo }}
              onFiltersChange={(filters) => {
                if (filters.channel !== undefined) setChannel(filters.channel);
                if (filters.state !== undefined) setState(filters.state);
                if (filters.event !== undefined) setDeliveryEvent(filters.event);
                if (filters.period !== undefined) setHistoryPeriod(filters.period);
                if (filters.from !== undefined) setHistoryFrom(filters.from);
                if (filters.to !== undefined) setHistoryTo(filters.to);
                setPage(1);
              }}
              onClearFilters={() => {
                setChannel('');
                setState('');
                setDeliveryEvent('');
                setHistoryPeriod('all');
                setHistoryFrom(shiftDate(today, -29));
                setHistoryTo(today);
                setPage(1);
              }}
              datesError={historyDatesError}
              today={today}
              page={page}
              onPageChange={setPage}
              canRetry={canReply}
              busy={busy}
              onRetry={(delivery) => void run(async () => {
                const answer = await confirm({
                  title: 'Reintentar aviso',
                  message: delivery.state === 'UNKNOWN'
                    ? 'El proveedor pudo recibir el mensaje anterior. Comprueba primero su historial para evitar un duplicado. ¿Ya lo revisaste y deseas reintentar?'
                    : 'Corrige la configuración o la causa del error antes de reintentar.',
                  confirmLabel: delivery.state === 'UNKNOWN' ? 'Ya revisé, reintentar' : 'Reintentar aviso',
                });
                if (answer.confirmed) await communicationsApi.retry(delivery.id, delivery.state === 'UNKNOWN');
              })}
              lastUpdatedAt={lastUpdatedAt}
            />
          )}
          {tab === 'tests' && isSuperAdmin && settings && (
            <CommunicationsTestFlow
              settings={settings}
              draft={testDraft}
              onDraftChange={(draft) => setTestDraft((current) => ({ ...current, ...draft }))}
              onOpenConversation={select}
              onOpenHistory={() => setParams({ tab: 'history' })}
              onOpenConfiguration={() => setParams({ tab: 'settings' })}
            />
          )}
          {tab === 'settings' && isSuperAdmin && settings && (
            <CommunicationsConfiguration key={actorId} settings={settings} saved={setSettings} />
          )}
          {['settings', 'tests'].includes(tab) && isSuperAdmin && !settings && !settingsError && (
            <p className="p-4 text-sm text-ink-muted">Cargando configuración…</p>
          )}
        </div>
      </ResponsiveSectionNav>
    </div>
  );
}
