import { Fragment, useEffect, useRef, useState, type RefObject } from 'react';
import {
  ArrowLeft,
  Bot,
  Check,
  CheckCheck,
  ChevronDown,
  FlaskConical,
  Inbox,
  LoaderCircle,
  LockKeyhole,
  MessageCircle,
  Search,
  Send,
  SlidersHorizontal,
  UserRound,
  UserRoundCheck,
  X,
} from 'lucide-react';
import { Button } from '@components/ui/Button';
import { Badge } from '@components/ui/Badge';
import { FilterPills } from '@components/ui/FilterPills';
import { Input } from '@components/ui/Input';
import { Select } from '@components/ui/Select';
import { Textarea } from '@components/ui/Textarea';
import { formatDate, formatRelative } from '@lib/format';
import { ORDER_STATUS } from '@features/orders/components/OrderStatusBadge';
import {
  DELIVERY_LABELS,
  type Conversation,
  type ConversationDetail,
  type Paged,
} from '../services/communications.service';
import { CommunicationsSectionHeader } from './CommunicationsSectionHeader';
import './CommunicationsInbox.css';

interface InboxFilters {
  search: string;
  mode: string;
  unread: string;
  assignment: string;
  isTest: string;
}

interface Props {
  conversations: Paged<Conversation> | null;
  detail: ConversationDetail | null;
  selectedId: number | null;
  filters: InboxFilters;
  onFiltersChange: (filters: Partial<InboxFilters>) => void;
  page: number;
  onPageChange: (page: number) => void;
  onSelect: (id: number | null) => void;
  onModeChange: (id: number, mode: 'BOT' | 'HUMAN') => void;
  onLoadEarlier: () => void;
  onSend: () => void;
  actorId?: number;
  isSuperAdmin: boolean;
  canReply: boolean;
  testMode: boolean;
  busy: boolean;
  reply: string;
  onReplyChange: (value: string) => void;
  logRef: RefObject<HTMLDivElement>;
  onFollowLatestChange: (follow: boolean) => void;
  lastUpdatedAt: string | null;
  onOpenTests: () => void;
}

const initials = (name: string | null) =>
  name
    ?.trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase() || null;

const phoneLabel = (phone: string) => {
  const digits = phone.replace(/\D/g, '');
  return /^519\d{8}$/.test(digits)
    ? `+51 ${digits.slice(2, 5)} ${digits.slice(5, 8)} ${digits.slice(8)}`
    : `+${digits || phone}`;
};

const dayFormatter = new Intl.DateTimeFormat('es-PE', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'America/Lima',
});
const timeFormatter = new Intl.DateTimeFormat('es-PE', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Lima',
});
const messageDay = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Fecha no disponible' : dayFormatter.format(date);
};

export function CommunicationsInbox({
  conversations,
  detail: receivedDetail,
  selectedId,
  filters,
  onFiltersChange,
  page,
  onPageChange,
  onSelect,
  onModeChange,
  onLoadEarlier,
  onSend,
  actorId,
  isSuperAdmin,
  canReply,
  testMode,
  busy,
  reply,
  onReplyChange,
  logRef,
  onFollowLatestChange,
  lastUpdatedAt,
  onOpenTests,
}: Props) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const previousSelection = useRef<number | null>(null);
  const detail = receivedDetail?.conversation.id === selectedId ? receivedDetail : null;
  const conversation = detail?.conversation;
  const assignedElsewhere = Boolean(
    conversation?.assignedTo && conversation.assignedTo !== actorId && !isSuperAdmin,
  );
  const inboundTime = conversation?.lastInboundAt ? Date.parse(conversation.lastInboundAt) : NaN;
  const elapsed = Date.now() - inboundTime;
  const windowOpen = Number.isFinite(elapsed) && elapsed >= 0 && elapsed < 24 * 3600000;
  const replyBlocked =
    !conversation ||
    assignedElsewhere ||
    Boolean(conversation.optedOutAt) ||
    !windowOpen ||
    conversation.mode !== 'HUMAN';
  const replyHint = !conversation
    ? ''
    : conversation.optedOutAt
      ? 'El cliente desactivó los mensajes. Debe escribir ALTA para permitirlos de nuevo.'
      : assignedElsewhere
        ? 'Esta conversación está asignada a otra persona del equipo.'
        : !windowOpen
          ? 'Espera un nuevo mensaje del cliente: la ventana de atención de 24 horas está cerrada.'
          : conversation.mode === 'BOT'
            ? 'Toma la conversación para pausar el bot y responder personalmente.'
            : conversation.isTest || testMode
              ? 'Tu respuesta se simulará. No llegará a ningún celular.'
              : 'Estás atendiendo esta conversación. El bot permanece pausado.';
  const activeFilterCount = [
    filters.mode,
    filters.unread,
    filters.isTest,
    filters.assignment === 'all' ? '' : filters.assignment,
  ].filter(Boolean).length;
  const hasFilters = Boolean(activeFilterCount || filters.search);
  const pageSize = conversations?.pageSize || 30;
  const customer = detail?.customer ?? conversation?.customer;
  const order = detail?.orders?.[0] ?? conversation?.orders?.[0];
  const takingConversation = conversation?.mode === 'BOT' || !conversation?.assignedTo;
  const takeFromNotice = Boolean(canReply && conversation?.mode === 'BOT' && windowOpen && !conversation.optedOutAt && !assignedElsewhere);
  const modeAction = canReply && conversation && (
    <Button
      size="sm"
      variant={takingConversation ? 'primary' : 'outline'}
      leftIcon={takingConversation ? <UserRoundCheck size={16} /> : <Bot size={16} />}
      isLoading={busy}
      disabled={assignedElsewhere}
      onClick={() => onModeChange(conversation.id, takingConversation ? 'HUMAN' : 'BOT')}
    >
      {takingConversation ? 'Tomar conversación' : 'Devolver al bot'}
    </Button>
  );

  useEffect(() => {
    if (selectedId === previousSelection.current) return;
    previousSelection.current = selectedId;
    panelRef.current?.scrollIntoView({ behavior: 'instant', block: 'start' });
    panelRef.current?.focus({ preventScroll: true });
  }, [selectedId]);

  useEffect(() => {
    const panel = panelRef.current;
    const viewport = window.visualViewport;
    if (!panel || !viewport || !selectedId) return;

    const fit = () => panel.style.setProperty('--communications-viewport-height', `${viewport.height}px`);
    fit();
    viewport.addEventListener('resize', fit);
    return () => {
      viewport.removeEventListener('resize', fit);
      panel.style.removeProperty('--communications-viewport-height');
    };
  }, [selectedId]);

  return (
    <div ref={panelRef} tabIndex={-1} className={`communications-inbox focus:outline-none ${selectedId ? 'has-selection' : ''}`} data-ui-field-layout="stacked">
      {!selectedId && <section aria-label="Conversaciones de WhatsApp" className="inbox-sidebar">
        <div className="inbox-sidebar-header">
          <CommunicationsSectionHeader
            title="Bandeja de entrada"
            icon={MessageCircle}
            className="border-0 p-0"
            action={conversations && (
              <Badge variant="neutral" aria-label={`${conversations.total} conversaciones`} className="tabular-nums">
                {conversations.total}
              </Badge>
            )}
          />
          <Input
            aria-label="Buscar conversación"
            placeholder="Buscar por nombre o teléfono"
            type="search"
            startAdornment={<Search size={18} aria-hidden="true" />}
            value={filters.search}
            onChange={(event) => onFiltersChange({ search: event.target.value })}
          />
          <div className="inbox-filter-toolbar">
            <FilterPills
              ariaLabel="Lectura de conversaciones"
              options={[{ value: '', label: 'Todas' }, { value: 'true', label: 'No leídas' }]}
              value={filters.unread}
              onChange={(unread) => onFiltersChange({ unread })}
              wrap
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              leftIcon={<SlidersHorizontal size={16} aria-hidden="true" />}
              sx={{ minHeight: 44, px: 1, '&[aria-expanded="true"]': { bgcolor: 'var(--color-brand-50)' } }}
              aria-expanded={filtersOpen}
              aria-controls="inbox-advanced-filters"
              onClick={() => setFiltersOpen(!filtersOpen)}
            >
              Filtros
              {activeFilterCount > 0 && <Badge className="ml-1" variant="brand">{activeFilterCount}</Badge>}
            </Button>
          </div>
          <div id="inbox-advanced-filters" hidden={!filtersOpen} className="inbox-advanced-filters">
            {(
              [
                [
                  'Modo de atención',
                  'Filtrar conversaciones por modo',
                  'mode',
                  [
                    ['', 'Todos los modos'],
                    ['HUMAN', 'Atención humana'],
                    ['BOT', 'Bot activo'],
                  ],
                ],
                [
                  'Lectura',
                  'Filtrar conversaciones por lectura',
                  'unread',
                  [
                    ['', 'Todas'],
                    ['true', 'No leídas'],
                    ['false', 'Leídas'],
                  ],
                ],
                [
                  'Asignación',
                  'Filtrar conversaciones por asignación',
                  'assignment',
                  [
                    ['all', 'Cualquiera'],
                    ['mine', 'Asignadas a mí'],
                    ['unassigned', 'Sin asignar'],
                  ],
                ],
                [
                  'Tipo de conversación',
                  'Filtrar conversaciones reales o de prueba',
                  'isTest',
                  [
                    ['', 'Reales y pruebas'],
                    ['false', 'Reales'],
                    ['true', 'Pruebas'],
                  ],
                ],
              ] as const
            ).map(([label, ariaLabel, key, options]) => (
              <Select
                key={key}
                label={label}
                value={filters[key]}
                slotProps={{ select: { native: true, inputProps: { 'aria-label': ariaLabel } } }}
                onChange={(event) => onFiltersChange({ [key]: event.target.value })}
              >
                {options.map(([value, text]) => (
                  <option key={value} value={value}>
                    {text}
                  </option>
                ))}
              </Select>
            ))}
          </div>
          {hasFilters && (
            <button
              type="button"
              className="inbox-clear-filters"
              onClick={() =>
                onFiltersChange({ search: '', mode: '', unread: '', assignment: 'all', isTest: '' })
              }
            >
              <X size={14} aria-hidden="true" /> Limpiar filtros
            </button>
          )}
        </div>
        <div className="inbox-conversation-list">
          {!conversations && (
            <div className="inbox-empty">
              <LoaderCircle
                className="animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
              <p>Cargando conversaciones…</p>
            </div>
          )}
          {conversations?.items.map((item) => (
            <button
              key={item.id}
              type="button"
              className="inbox-conversation"
              onClick={() => onSelect(item.id)}
            >
              <span className="inbox-avatar" aria-hidden="true">
                {initials(item.name) || <UserRound size={19} />}
              </span>
              <span className="inbox-conversation-content">
                <span className="inbox-conversation-title">
                  <strong>{item.name || phoneLabel(item.phone)}</strong>
                  {item.unread > 0 && (
                    <span
                      className="inbox-unread"
                      aria-label={`${item.unread} ${item.unread === 1 ? 'mensaje sin leer' : 'mensajes sin leer'}`}
                    >
                      {item.unread}
                    </span>
                  )}
                </span>
                <span className="inbox-preview">{item.lastMessage || 'Sin mensajes todavía'}</span>
                <span className="inbox-conversation-meta">
                  <span>
                    {item.mode === 'BOT' ? (
                      <Bot size={13} aria-hidden="true" />
                    ) : (
                      <UserRoundCheck size={13} aria-hidden="true" />
                    )}
                    {item.mode === 'BOT' ? 'Bot' : 'Atención humana'}
                    {item.isTest && ' · Prueba'}
                  </span>
                  {item.lastInboundAt && <span>{formatRelative(item.lastInboundAt)}</span>}
                </span>
                {item.orders?.[0] && (
                  <span className="inbox-order-ref">Pedido {item.orders[0].orderNumber}</span>
                )}
              </span>
            </button>
          ))}
          {conversations?.items.length === 0 && (
            <div className="inbox-empty">
              <Inbox size={30} aria-hidden="true" />
              <h3>{hasFilters ? 'Sin coincidencias' : 'Tu bandeja está vacía'}</h3>
              <p>
                {hasFilters
                  ? 'Prueba con otro nombre o ajusta los filtros.'
                  : 'Aquí aparecerán los mensajes de tus clientes.'}
              </p>
              {!hasFilters && isSuperAdmin && (
                <Button variant="outline" size="sm" onClick={onOpenTests}>
                  Probar el flujo
                </Button>
              )}
            </div>
          )}
        </div>
        <footer className="inbox-sidebar-footer">
          {conversations && conversations.total > pageSize ? (
            <>
              <Button
                size="sm"
                variant="ghost"
                disabled={page <= 1}
                onClick={() => onPageChange(page - 1)}
              >
                Anterior
              </Button>
              <span>
                Página {page} de {Math.ceil(conversations.total / pageSize)}
              </span>
              <Button
                size="sm"
                variant="ghost"
                disabled={page * pageSize >= conversations.total}
                onClick={() => onPageChange(page + 1)}
              >
                Siguiente
              </Button>
            </>
          ) : (
            <span>
              {lastUpdatedAt
                ? `Actualizado ${formatRelative(lastUpdatedAt)}`
                : 'Bandeja de WhatsApp'}
            </span>
          )}
        </footer>
      </section>}

      {selectedId && <section aria-label="Detalle de conversación" className="inbox-chat">
            <header className="inbox-chat-header">
              <Button
                className="inbox-back"
                variant="outline"
                size="sm"
                leftIcon={<ArrowLeft aria-hidden="true" size={16} />}
                disabled={busy}
                sx={{ minHeight: 44 }}
                onClick={() => onSelect(null)}
              >
                Volver a conversaciones
              </Button>
              {detail && <>
              <div className="inbox-chat-heading">
                <span className="inbox-avatar inbox-avatar-lg" aria-hidden="true">
                  {initials(detail.conversation.name) || <UserRound size={22} />}
                </span>
                <div className="inbox-chat-identity">
                  <h2>{detail.conversation.name || phoneLabel(detail.conversation.phone)}</h2>
                  <span>{phoneLabel(detail.conversation.phone)}</span>
                </div>
                {!takeFromNotice && modeAction}
              </div>
              <div className="inbox-chat-tags">
                <span className="inbox-tag">
                  {detail.conversation.mode === 'BOT' ? (
                    <Bot size={14} aria-hidden="true" />
                  ) : (
                    <UserRoundCheck size={14} aria-hidden="true" />
                  )}
                  {detail.conversation.mode === 'BOT'
                    ? 'Bot activo'
                    : detail.conversation.assignedTo === actorId
                      ? 'Asignada a ti · Bot pausado'
                      : 'Atención humana · Bot pausado'}
                </span>
                {(detail.conversation.isTest || testMode) && (
                  <span className="inbox-tag inbox-tag-test">
                    <FlaskConical size={14} aria-hidden="true" /> Prueba sin envío real
                  </span>
                )}
                {!canReply && (
                  <span className="inbox-tag">
                    <LockKeyhole size={14} aria-hidden="true" /> Solo lectura
                  </span>
                )}
              </div>
              </>}
            </header>
        {!detail ? (
          <div className="inbox-chat-empty" role="status">
            <MessageCircle size={24} aria-hidden="true" />
            <h2>Cargando conversación…</h2>
          </div>
        ) : (
          <>
            {(customer || order) && (
              <details className="inbox-customer-context">
                <summary>
                  <span>
                    <UserRound size={15} aria-hidden="true" />
                    {customer?.name || 'Cliente y pedido'}
                    {order && (
                      <span className="inbox-context-order">Pedido {order.orderNumber}</span>
                    )}
                  </span>
                  <ChevronDown size={16} aria-hidden="true" />
                </summary>
                <div>
                  {customer && (
                    <p>
                      <strong>Cliente</strong>
                      <span>{customer.name}</span>
                      {customer.email && <span>{customer.email}</span>}
                    </p>
                  )}
                  {order && (
                    <p>
                      <strong>Último pedido</strong>
                      <span>
                        {ORDER_STATUS[order.status]?.label ?? order.status} ·{' '}
                        {order.branchName ?? 'Sucursal'}
                      </span>
                      <a href={`/admin/pedidos?pedido=${encodeURIComponent(order.orderNumber)}`}>
                        Abrir pedido {order.orderNumber}
                      </a>
                    </p>
                  )}
                </div>
              </details>
            )}
            <div
              ref={logRef}
              role="log"
              aria-label="Mensajes de WhatsApp"
              aria-relevant="additions text"
              className="inbox-messages"
              onScroll={(event) => {
                const log = event.currentTarget;
                onFollowLatestChange(log.scrollHeight - log.clientHeight - log.scrollTop < 80);
              }}
            >
              {detail.hasMore && (
                <Button
                  className="inbox-load-earlier"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={onLoadEarlier}
                >
                  Cargar mensajes anteriores
                </Button>
              )}
              {detail.messages.length === 0 && (
                <p className="inbox-no-messages">Esta conversación todavía no tiene mensajes.</p>
              )}
              {detail.messages.map((message, index) => {
                const day = messageDay(message.createdAt);
                const outgoing = message.direction === 'OUT';
                const sender = outgoing ? (message.actorId ? 'Equipo' : 'Bot') : 'Cliente';
                const invalidTime = Number.isNaN(Date.parse(message.createdAt));
                const StateIcon = ['READ', 'DELIVERED'].includes(message.state)
                  ? CheckCheck
                  : message.state === 'ACCEPTED'
                    ? Check
                    : null;
                return (
                  <Fragment key={message.id}>
                    {(index === 0 || messageDay(detail.messages[index - 1].createdAt) !== day) && (
                      <div className="inbox-date-separator">
                        <span>{day}</span>
                      </div>
                    )}
                    <article
                      className={`inbox-message ${outgoing ? 'is-outgoing' : 'is-incoming'}`}
                    >
                      <span className="inbox-message-sender">{sender}</span>
                      <p>{message.body}</p>
                      <footer>
                        <time
                          dateTime={invalidTime ? undefined : message.createdAt}
                          title={invalidTime ? undefined : formatDate(message.createdAt)}
                        >
                          {invalidTime ? '—' : timeFormatter.format(new Date(message.createdAt))}
                        </time>
                        <span>
                          {StateIcon && <StateIcon size={14} aria-hidden="true" />}
                          {DELIVERY_LABELS[message.state] ?? message.state}
                        </span>
                      </footer>
                    </article>
                  </Fragment>
                );
              })}
            </div>
            {canReply && !replyBlocked ? (
              <form
                aria-label="Responder conversación"
                className="inbox-composer"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!busy && reply.trim()) onSend();
                }}
              >
                <div
                  className="inbox-reply-hint"
                  id="inbox-reply-hint"
                  role="status"
                >
                  <MessageCircle size={15} aria-hidden="true" />
                  <span>{replyHint}</span>
                </div>
                <Textarea
                  id="inbox-reply"
                  label="Respuesta al cliente"
                  rows={1}
                  maxRows={3}
                  density="compact"
                  placeholder="Escribe tu respuesta…"
                  aria-describedby="inbox-reply-hint inbox-reply-count"
                  value={reply}
                  onChange={(event) => onReplyChange(event.target.value)}
                  maxLength={4000}
                  disabled={busy}
                />
                <div className="inbox-composer-actions">
                  <span id="inbox-reply-count">
                    {reply.length.toLocaleString('es-PE')} / 4.000 caracteres
                  </span>
                  <Button
                    type="submit"
                    leftIcon={<Send size={16} />}
                    isLoading={busy}
                    disabled={!reply.trim()}
                  >
                    Enviar respuesta
                  </Button>
                </div>
              </form>
            ) : (
              <div className="inbox-readonly">
                <p className="inbox-reply-hint" role="status">
                  <LockKeyhole size={15} aria-hidden="true" />
                  {canReply ? replyHint : 'Tienes acceso de lectura a esta conversación.'}
                </p>
                {takeFromNotice && modeAction}
              </div>
            )}
          </>
        )}
      </section>}
    </div>
  );
}
