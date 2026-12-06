import {
  AlertCircle,
  CheckCheck,
  ChevronDown,
  CircleHelp,
  Clock3,
  FlaskConical,
  History,
  Inbox,
  LoaderCircle,
  Mail,
  MessageCircle,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { Button } from '@components/ui/Button';
import { Badge, type BadgeVariant } from '@components/ui/Badge';
import { Input } from '@components/ui/Input';
import { ListToolbarSelect } from '@components/ui/ListToolbar';
import { Select } from '@components/ui/Select';
import { StatusBadge } from '@components/ui/StatusBadge';
import { formatRelative } from '@lib/format';
import {
  DELIVERY_LABELS,
  EVENT_LABELS,
  type Delivery,
  type DeliveryPage,
} from '../services/communications.service';
import { CommunicationsSectionHeader } from './CommunicationsSectionHeader';
import './CommunicationsHistory.css';

export interface DeliveryHistoryFilters {
  channel: string;
  state: string;
  event: string;
  period: 'all' | '7' | '30' | 'custom';
  from: string;
  to: string;
}

interface Props {
  deliveries: DeliveryPage | null;
  loading: boolean;
  loadError: string;
  filters: DeliveryHistoryFilters;
  onFiltersChange: (filters: Partial<DeliveryHistoryFilters>) => void;
  onClearFilters: () => void;
  datesError: string;
  today: string;
  page: number;
  onPageChange: (page: number) => void;
  canRetry: boolean;
  busy: boolean;
  onRetry: (delivery: Delivery) => void;
  lastUpdatedAt: string | null;
}

const stateMeta: Record<string, { tone: BadgeVariant; description: string }> = {
  QUEUED: { tone: 'neutral', description: 'Pendiente de procesamiento.' },
  PROCESSING: { tone: 'brand', description: 'Se está procesando el aviso.' },
  ACCEPTED: { tone: 'brand', description: 'Entrega pendiente de confirmar.' },
  DELIVERED: { tone: 'success', description: 'La entrega fue confirmada.' },
  READ: { tone: 'success', description: 'El mensaje fue leído.' },
  FAILED: {
    tone: 'danger',
    description: 'Revisa la causa antes de reintentar.',
  },
  BLOCKED: {
    tone: 'warning',
    description: 'Revisa la configuración del canal.',
  },
  UNKNOWN: {
    tone: 'warning',
    description: 'Comprueba el envío anterior antes de reintentar.',
  },
  SIMULATED: {
    tone: 'neutral',
    description: 'El aviso se registró como prueba.',
  },
  SKIPPED: { tone: 'neutral', description: 'No se realizó el envío.' },
};
const deliveryStatuses = Object.fromEntries(Object.entries(stateMeta).map(([state, { tone }]) => [
  state, { label: DELIVERY_LABELS[state] ?? state, variant: tone },
]));

const dateFormatter = new Intl.DateTimeFormat('es-PE', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'America/Lima',
});
const timeFormatter = new Intl.DateTimeFormat('es-PE', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Lima',
});
const periodLabels: Record<string, string> = {
  all: 'Todo el historial',
  '7': 'Últimos 7 días',
  '30': 'Últimos 30 días',
  custom: 'Personalizado',
};
const recipientLabel = (delivery: Delivery) => {
  const digits = delivery.recipient.replace(/\D/g, '');
  return delivery.channel === 'WHATSAPP' && /^519\d{8}$/.test(digits)
    ? `+51 ${digits.slice(2, 5)} ${digits.slice(5, 8)} ${digits.slice(8)}`
    : delivery.recipient;
};

export function CommunicationsHistory({
  deliveries,
  loading,
  loadError,
  filters,
  onFiltersChange,
  onClearFilters,
  datesError,
  today,
  page,
  onPageChange,
  canRetry,
  busy,
  onRetry,
  lastUpdatedAt,
}: Props) {
  const hasFilters = Boolean(
    filters.channel || filters.state || filters.event || filters.period !== 'all',
  );
  const summary = deliveries?.summary;
  const states = summary?.states ?? {};
  const count = (keys: string[]) =>
    summary && !datesError
      ? keys.reduce((total, key) => total + (states[key] ?? 0), 0).toLocaleString('es-PE')
      : '—';
  const total = deliveries?.total ?? 0;
  const pageSize = deliveries?.pageSize || 30;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const chips = [
    ...(filters.channel
      ? [
          {
            key: 'channel' as const,
            label: filters.channel === 'EMAIL' ? 'Correo electrónico' : 'WhatsApp',
            reset: '',
          },
        ]
      : []),
    ...(filters.state
      ? [
          {
            key: 'state' as const,
            label: DELIVERY_LABELS[filters.state] ?? filters.state,
            reset: '',
          },
        ]
      : []),
    ...(filters.event
      ? [{ key: 'event' as const, label: EVENT_LABELS[filters.event] ?? filters.event, reset: '' }]
      : []),
  ];

  return (
    <section className="communications-history" aria-label="Historial de envíos">
      <CommunicationsSectionHeader
        title="Historial de envíos"
        icon={History}
        description="Resultados de los avisos de correo y WhatsApp."
        action={(
          <Badge role="status" variant="neutral">
            {loading ? (
              <>
                <RefreshCw size={14} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                Actualizando resultados…
              </>
            ) : lastUpdatedAt ? (
              `Actualizado ${formatRelative(lastUpdatedAt)}`
            ) : (
              'Esperando resultados'
            )}
          </Badge>
        )}
      />

      <div className="history-summary" role="group" aria-label="Resumen del historial">
        {(
          [
            [
              'Avisos registrados',
              deliveries && !datesError ? total.toLocaleString('es-PE') : '—',
              'Coinciden con los filtros',
              History,
              'brand',
            ],
            [
              'Entregados o leídos',
              count(['DELIVERED', 'READ']),
              'Confirmados por el proveedor',
              CheckCheck,
              'success',
            ],
            [
              'Requieren atención',
              count(['FAILED', 'BLOCKED', 'UNKNOWN']),
              'Fallos, bloqueos o por comprobar',
              AlertCircle,
              'warning',
            ],
            [
              'Simulaciones',
              count(['SIMULATED']),
              'Sin envío real al cliente',
              FlaskConical,
              'neutral',
            ],
          ] as const
        ).map(([label, value, description, Icon, tone]) => (
          <div className="history-metric" data-tone={tone} key={label}>
            <div>
              <span>{label}</span>
              <Icon size={18} aria-hidden="true" />
            </div>
            <strong>{value}</strong>
            <p>{description}</p>
          </div>
        ))}
      </div>

      <div className="history-content">
        <div className="history-filter-panel" data-ui-field-layout="stacked">
          <CommunicationsSectionHeader
            headingLevel={3}
            title="Filtrar historial"
            icon={SlidersHorizontal}
            className="border-0 p-0"
            action={hasFilters && (
              <Button type="button" size="sm" variant="ghost" leftIcon={<RotateCcw size={14} />} onClick={onClearFilters}>
                Limpiar filtros
              </Button>
            )}
          />
          <div className="history-filters">
            {(
              [
                [
                  'Canal',
                  'Filtrar por canal',
                  'channel',
                  [
                    ['', 'Todos los canales'],
                    ['EMAIL', 'Correo electrónico'],
                    ['WHATSAPP', 'WhatsApp'],
                  ],
                ],
                [
                  'Estado',
                  'Filtrar por estado',
                  'state',
                  [
                    ['', 'Todos los estados'],
                    ...Object.entries(DELIVERY_LABELS).filter(([key]) => key !== 'RECEIVED'),
                  ],
                ],
                [
                  'Tipo de aviso',
                  'Filtrar por tipo de aviso',
                  'event',
                  [['', 'Todos los avisos'], ...Object.entries(EVENT_LABELS)],
                ],
                [
                  'Periodo',
                  'Filtrar historial por periodo',
                  'period',
                  ['all', '7', '30', 'custom'].map((value) => [value, periodLabels[value]]),
                ],
              ] as const
            ).map(([label, ariaLabel, key, options]) => key === 'event' ? (
              <ListToolbarSelect
                key={key}
                label={label}
                ariaLabel={ariaLabel}
                wrapValue
                className="[&_[data-ui-selected-option]]:min-h-[46px] [&_[data-ui-selected-option]]:text-[16px]"
                value={filters[key]}
                options={options.map(([value, label]) => ({ value, label }))}
                onChange={(value) => onFiltersChange({ [key]: value })}
              />
            ) : (
              <Select
                key={key}
                label={label}
                value={filters[key]}
                slotProps={{ select: { native: true, inputProps: { 'aria-label': ariaLabel } } }}
                onChange={(event) => onFiltersChange({ [key]: event.target.value })}
              >
                {options.map(([value, text]) => (
                  <option value={value} key={value}>
                    {text}
                  </option>
                ))}
              </Select>
            ))}
          </div>
          {filters.period === 'custom' && (
            <div className="history-date-range">
              <Input
                label="Desde"
                aria-label="Desde historial"
                type="date"
                value={filters.from}
                max={filters.to || today}
                aria-invalid={Boolean(datesError)}
                aria-describedby={datesError ? 'history-dates-error' : undefined}
                onChange={(event) => onFiltersChange({ from: event.target.value })}
              />
              <Input
                label="Hasta"
                aria-label="Hasta historial"
                type="date"
                value={filters.to}
                min={filters.from}
                max={today}
                aria-invalid={Boolean(datesError)}
                aria-describedby={datesError ? 'history-dates-error' : undefined}
                onChange={(event) => onFiltersChange({ to: event.target.value })}
              />
              <p>Incluye los avisos registrados durante ambas fechas.</p>
            </div>
          )}
          {datesError && (
            <p id="history-dates-error" role="alert" className="history-dates-error">
              <AlertCircle size={16} aria-hidden="true" />
              {datesError}
            </p>
          )}
          {hasFilters && (
            <div className="history-active-filters" aria-label="Filtros activos">
              {chips.map(({ key, label, reset }) => (
                <button
                  type="button"
                  key={key}
                  aria-label={`Quitar filtro de ${key === 'channel' ? 'canal' : key === 'state' ? 'estado' : 'tipo de aviso'}`}
                  onClick={() => onFiltersChange({ [key]: reset })}
                >
                  {label}
                  <X size={13} aria-hidden="true" />
                </button>
              ))}
              {filters.period !== 'all' && (
                <button
                  type="button"
                  aria-label="Quitar filtro de periodo"
                  onClick={() => onFiltersChange({ period: 'all' })}
                >
                  {filters.period === 'custom'
                    ? `${filters.from || 'Desde'} — ${filters.to || 'Hasta'}`
                    : periodLabels[filters.period]}
                  <X size={13} aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </div>

        <div className="history-results" aria-busy={loading}>
          <CommunicationsSectionHeader
            headingLevel={3}
            title="Registro de avisos"
            icon={Inbox}
            className="border-0 px-4 pb-2 pt-4 sm:px-6"
            action={(
              <Badge variant="neutral">
                {datesError
                  ? 'Revisa el periodo seleccionado'
                  : deliveries
                    ? `${total.toLocaleString('es-PE')} ${total === 1 ? 'aviso' : 'avisos'}`
                    : 'Cargando historial'}
              </Badge>
            )}
          />
          <details className="history-state-help">
            <summary>
              <CircleHelp size={16} aria-hidden="true" /> Cómo interpretar los estados
              <ChevronDown size={14} aria-hidden="true" />
            </summary>
            <p>
              «Aceptado» significa que el proveedor recibió la solicitud. La entrega o lectura de
              WhatsApp se confirma cuando Meta lo comunica. Para correo, comprueba también el buzón
              del destinatario. Los avisos simulados se registran sin contactar al cliente.
            </p>
          </details>

          {datesError ? (
            <div className="history-empty">
              <Clock3 size={32} aria-hidden="true" />
              <h3>Selecciona un periodo válido</h3>
              <p>Ajusta las fechas para consultar los avisos de ese intervalo.</p>
            </div>
          ) : !deliveries ? (
            <div className="history-empty" role="status">
              {loading ? (
                <>
                  <LoaderCircle
                    size={28}
                    className="animate-spin motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                  <p>Cargando historial de envíos…</p>
                </>
              ) : (
                <>
                  <Inbox size={32} aria-hidden="true" />
                  <h3>Historial no disponible</h3>
                  <p>
                    {loadError
                      ? 'Usa Reintentar para volver a cargar los avisos.'
                      : 'Actualiza la vista para consultar los avisos.'}
                  </p>
                </>
              )}
            </div>
          ) : deliveries.items.length === 0 ? (
            <div className="history-empty">
              <Inbox size={36} aria-hidden="true" />
              <h3>
                {hasFilters
                  ? 'No encontramos avisos con estos filtros'
                  : 'Todavía no hay envíos registrados'}
              </h3>
              <p>
                {hasFilters
                  ? 'Prueba con otro canal, estado o periodo.'
                  : 'Aquí podrás revisar el resultado de los avisos de correo y WhatsApp.'}
              </p>
              {hasFilters && (
                <Button variant="outline" size="sm" onClick={onClearFilters}>
                  Ver todo el historial
                </Button>
              )}
            </div>
          ) : (
            <div className={`history-list ${canRetry ? 'can-retry' : ''}`}>
              <div className="history-columns" aria-hidden="true">
                <span>Aviso y destinatario</span>
                <span>Resultado</span>
                <span>Fecha y hora</span>
                {canRetry && <span>Acciones</span>}
              </div>
              {deliveries.items.map((delivery) => {
                const simulated = delivery.simulation || delivery.state === 'SIMULATED';
                const meta = stateMeta[delivery.state] ?? {
                  tone: 'neutral',
                  description: 'Consulta el resultado de este aviso.',
                };
                const ChannelIcon = delivery.channel === 'EMAIL' ? Mail : MessageCircle;
                const date = new Date(delivery.createdAt);
                const validDate = !Number.isNaN(date.getTime());
                return (
                  <article
                    key={delivery.id}
                    className="history-delivery"
                    aria-label={delivery.subject}
                  >
                    <div className="history-delivery-main">
                      <span className="history-channel-icon" aria-hidden="true">
                        <ChannelIcon size={20} />
                      </span>
                      <div>
                        <span className="history-channel-name">
                          {delivery.channel === 'EMAIL' ? 'Correo electrónico' : 'WhatsApp'}
                        </span>
                        <h3>{delivery.subject}</h3>
                        <p className="history-recipient">{recipientLabel(delivery)}</p>
                        <span className="history-event">
                          {EVENT_LABELS[delivery.event] ?? delivery.event}
                        </span>
                        {delivery.orderNumber && (
                          <a
                            className="history-order-link"
                            href={`/admin/pedidos?pedido=${encodeURIComponent(delivery.orderNumber)}`}
                          >
                            Pedido {delivery.orderNumber}
                          </a>
                        )}
                      </div>
                    </div>
                    <div className="history-delivery-result">
                      <StatusBadge status={delivery.state} map={deliveryStatuses} />
                      <p>{meta.description}</p>
                      {simulated && delivery.state !== 'SIMULATED' && (
                        <span className="history-simulation-note">
                          <FlaskConical size={13} aria-hidden="true" /> Sin envío real
                        </span>
                      )}
                    </div>
                    <div className="history-delivery-date">
                      <time dateTime={validDate ? delivery.createdAt : undefined}>
                        {validDate ? (
                          <>
                            {dateFormatter.format(date)}
                            <span>{timeFormatter.format(date)}</span>
                          </>
                        ) : (
                          'Fecha no disponible'
                        )}
                      </time>
                      <span>
                        {delivery.attempts} {delivery.attempts === 1 ? 'intento' : 'intentos'}
                      </span>
                    </div>
                    {canRetry && (
                      <div className="history-delivery-actions">
                        {['FAILED', 'BLOCKED', 'UNKNOWN'].includes(delivery.state) && (
                          <Button
                            size="sm"
                            variant="outline"
                            leftIcon={<RefreshCw size={15} />}
                            isLoading={busy}
                            disabled={loading}
                            onClick={() => onRetry(delivery)}
                          >
                            Reintentar
                          </Button>
                        )}
                      </div>
                    )}
                    {delivery.error && (
                      <details className="history-delivery-error" data-tone={meta.tone}>
                        <summary>
                          <AlertCircle size={15} aria-hidden="true" /> Ver detalle del resultado
                          <ChevronDown size={14} aria-hidden="true" />
                        </summary>
                        <p>{delivery.error}</p>
                      </details>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
        {deliveries && !datesError && (
          <nav className="history-pagination" aria-label="Paginación del historial">
            <p>
              {total > 0 ? (
                <>
                  Mostrando {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} de{' '}
                  {total.toLocaleString('es-PE')} avisos
                </>
              ) : (
                '0 avisos registrados'
              )}
            </p>
            <div>
              <Button
                size="sm"
                variant="outline"
                disabled={loading || page <= 1}
                onClick={() => onPageChange(page - 1)}
              >
                Anterior
              </Button>
              <span>
                Página {page} de {pages}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={loading || page >= pages}
                onClick={() => onPageChange(page + 1)}
              >
                Siguiente
              </Button>
            </div>
          </nav>
        )}
      </div>
    </section>
  );
}
