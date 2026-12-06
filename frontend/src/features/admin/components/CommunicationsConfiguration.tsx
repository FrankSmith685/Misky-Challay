import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Bot,
  Check,
  ChevronDown,
  Clock3,
  Copy,
  Eye,
  EyeOff,
  FlaskConical,
  KeyRound,
  LockKeyhole,
  Mail,
  BellRing,
  MessageCircle,
  Radio,
  Search,
  X,
  Save,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Webhook,
  type LucideIcon,
} from 'lucide-react';
import { Alert, type AlertVariant } from '@components/ui/Alert';
import { Badge, type BadgeVariant } from '@components/ui/Badge';
import { Button } from '@components/ui/Button';
import { Checkbox } from '@components/ui/Checkbox';
import { FormGrid, FormSection } from '@components/ui/FormSection';
import { FormSaveBar } from '@components/ui/FormSaveBar';
import { Input } from '@components/ui/Input';
import { Select } from '@components/ui/Select';
import { Switch } from '@components/ui/Switch';
import { Tabs } from '@components/ui/Tabs';
import { Textarea } from '@components/ui/Textarea';
import { useConfirm } from '@components/ui/ConfirmDialog';
import toast from '@components/mui/MuiToast';
import { ROUTES } from '@constants/routes';
import { api, getApiErrorMessage } from '@services/api/client';
import { refreshBusinessInfo } from '@services/businessInfo';
import {
  communicationsApi,
  EVENT_LABELS,
  ORDER_TEMPLATE_SUGGESTIONS,
  type MessagingConfig,
  type MessagingSettings,
} from '../services/communications.service';
import './CommunicationsConfiguration.css';
import { CommunicationsTemplates } from './CommunicationsTemplates';
import { CommunicationsDefaultTemplates } from './CommunicationsDefaultTemplates';
import { CommunicationsSectionHeader } from './CommunicationsSectionHeader';

const emptySecrets = () => ({
  accessToken: '',
  appSecret: '',
  clearAccessToken: false,
  clearAppSecret: false,
  rotateVerifyToken: false,
});

/**
 * Keeps the support contact in the nine-digit format expected by the API while
 * accepting pasted values such as "+51 973 546 079".
 */
const normalizeSupportPhone = (value: string) => {
  const digits = value.replace(/\D/g, '');
  const localDigits = digits.length > 9 && digits.startsWith('51') && digits[2] === '9'
    ? digits.slice(2)
    : digits;
  return localDigits.slice(0, 9);
};

const channelSettingsUrl = `${ROUTES.adminBusiness}?tab=communication`;
const weekDays = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const configurationSections = [
  {
    id: 'connection',
    label: 'Conexión con Meta',
    description: 'Número y credenciales',
    icon: KeyRound,
  },
  {
    id: 'channels',
    label: 'Envíos y atención',
    description: 'Modo de envío y contacto',
    icon: Settings2,
  },
  { id: 'reminders', label: 'Recordatorios', description: 'Seguimiento de pagos', icon: BellRing },
  { id: 'bot', label: 'Bot y horarios', description: 'Respuestas y disponibilidad', icon: Bot },
  {
    id: 'events',
    label: 'Avisos por evento',
    description: 'Canales, mensajes y plantillas',
    icon: SlidersHorizontal,
  },
];

function ConfigurationNavigation() {
  const [active, setActive] = useState('connection');
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      let current = 'connection';
      for (const section of configurationSections) {
        const element = document.getElementById(`communications-${section.id}`);
        if (element && element.getBoundingClientRect().top <= window.innerHeight * 0.35)
          current = section.id;
      }
      setActive(current);
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      window.cancelAnimationFrame(frame);
    };
  }, []);
  return (
    <nav aria-label="Ir a una sección de configuración" className="communications-section-nav rounded-card border border-line bg-surface p-2.5 shadow-e1">
      <p className="configuration-nav-label">En esta configuración</p>
      <div className="configuration-mobile-navigation">
        <Select
          label="Ir a un bloque"
          value={active}
          slotProps={{ select: { native: true } }}
          onChange={(event) => {
            setActive(event.target.value);
            window.location.hash = `communications-${event.target.value}`;
          }}
        >
          {configurationSections.map(({ id, label }) => (
            <option value={id} key={id}>
              {label}
            </option>
          ))}
        </Select>
      </div>
      <div>
        {configurationSections.map(({ id, label, description, icon: Icon }) => (
          <a
            key={id}
            href={`#communications-${id}`}
            className="communications-section-link"
            aria-label={label}
            aria-current={active === id ? 'location' : undefined}
            onClick={() => setActive(id)}
          >
            <Icon size={19} aria-hidden="true" />
            <span>
              <strong>{label}</strong>
              <small>{description}</small>
            </span>
          </a>
        ))}
      </div>
    </nav>
  );
}

function ChannelCard({
  icon: Icon,
  title,
  status,
  tone,
  action,
  children,
}: {
  icon: LucideIcon;
  title: string;
  status: string;
  tone: BadgeVariant;
  action: { label: string; href: string };
  children: ReactNode;
}) {
  return (
    <article className="configuration-channel-card" aria-label={title}>
      <div className="configuration-channel-heading">
        <span className="configuration-channel-icon">
          <Icon size={21} aria-hidden="true" />
        </span>
        <div>
          <h3>{title}</h3>
          <Badge variant={tone}>{status}</Badge>
        </div>
      </div>
      <p>{children}</p>
      {action.href.startsWith('#') ? (
        <a href={action.href}>{action.label}</a>
      ) : (
        <Link to={action.href}>{action.label}</Link>
      )}
    </article>
  );
}

function CopyField({
  label,
  value,
  secret = false,
}: {
  label: string;
  value: string;
  secret?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="min-w-0">
      <p className="mb-2 text-xs font-semibold text-ink">{label}</p>
      <div className="flex min-w-0 items-start gap-1 rounded-field border border-line bg-white p-2">
        <code className="min-w-0 flex-1 break-all px-1 py-2 text-xs leading-5 text-ink-muted">
          {value
            ? secret && !visible
              ? '••••••••••••••••••••••••'
              : value
            : 'Se generará al guardar'}
        </code>
        {secret && value && (
          <Button
            variant="ghost"
            size="sm"
            sx={{ minWidth: 40, px: 1 }}
            aria-label={`${visible ? 'Ocultar' : 'Mostrar'} ${label.toLowerCase()}`}
            aria-pressed={visible}
            onClick={() => setVisible(!visible)}
          >
            {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          sx={{ minWidth: 40, px: 1 }}
          aria-label={`Copiar ${label.toLowerCase()}`}
          disabled={!value}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              toast.success(`${label} copiado`);
            } catch {
              toast.error('No se pudo copiar. Selecciona el texto y cópialo manualmente.');
            }
          }}
        >
          <Copy className="size-4" />
        </Button>
      </div>
    </div>
  );
}

function CredentialField({
  label,
  configured,
  removed,
  value,
  hint,
  maxLength,
  onChange,
}: {
  label: string;
  configured: boolean;
  removed: boolean;
  value: string;
  hint: string;
  maxLength: number;
  onChange: (value: string) => void;
}) {
  const [editing, setEditing] = useState(!configured);
  const [visible, setVisible] = useState(false);
  return (
    <div className="configuration-credential min-w-0 rounded-card border border-line bg-white p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-bold text-ink">
          <LockKeyhole className="size-4 shrink-0 text-brand-700" aria-hidden="true" />
          {label}
        </p>
        <Badge
          variant={
            removed ? 'danger' : value.trim() ? 'warning' : configured ? 'success' : 'neutral'
          }
        >
          {removed
            ? 'Se eliminará al guardar'
            : value.trim()
              ? 'Por guardar'
              : configured
                ? 'Guardado'
                : 'Sin configurar'}
        </Badge>
      </div>
      {removed ? (
        <p className="text-sm leading-relaxed text-ink-muted">
          Desmarca la opción de eliminar para conservar esta credencial.
        </p>
      ) : editing ? (
        <div className="grid gap-2">
          <Input
            label={label}
            shrinkLabel
            type={visible ? 'text' : 'password'}
            autoComplete="new-password"
            value={value}
            maxLength={maxLength}
            placeholder={
              configured ? 'Pega la nueva credencial' : 'Pega la credencial de esta aplicación'
            }
            hint={
              configured
                ? 'Solo se reemplaza al guardar un nuevo valor. Vacío conserva la credencial actual.'
                : hint
            }
            onChange={(event) => onChange(event.target.value)}
            endAdornment={
              <Button
                type="button"
                variant="ghost"
                size="sm"
                sx={{ minWidth: 36, px: 0.5 }}
                aria-label={`${visible ? 'Ocultar' : 'Mostrar'} ${label.toLowerCase()}`}
                aria-pressed={visible}
                onClick={() => setVisible(!visible)}
              >
                {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </Button>
            }
          />
          {configured && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="justify-self-start"
              aria-label={`Cancelar reemplazo de ${label.toLowerCase()}`}
              onClick={() => {
                onChange('');
                setEditing(false);
                setVisible(false);
              }}
            >
              Cancelar reemplazo
            </Button>
          )}
        </div>
      ) : (
        <div className="grid gap-3">
          <p className="text-sm leading-relaxed text-ink-muted">
            Credencial guardada en el servidor. {hint}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="justify-self-start"
            aria-label={`Reemplazar ${label.toLowerCase()}`}
            onClick={() => setEditing(true)}
          >
            Reemplazar credencial
          </Button>
        </div>
      )}
    </div>
  );
}

function EventRules({
  config,
  change,
  canManage,
  onAccount,
}: {
  config: MessagingConfig;
  change: (events: MessagingConfig['events']) => void;
  canManage: boolean;
  onAccount: (id: string) => void;
}) {
  const events = config.events;
  const [templateEvent, setTemplateEvent] = useState<string | null>(null);
  const [group, setGroup] = useState('all');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<string[]>([]);
  const entries = Object.entries(EVENT_LABELS);
  const groups = [
    { value: 'all', label: `Todos (${entries.length})` },
    { value: 'PAYMENT_', label: 'Pagos' },
    { value: 'ORDER_', label: 'Pedidos' },
    { value: 'DESIGN_', label: 'Diseños' },
    { value: 'EXPERIENCE_', label: 'Experiencias QR' },
    { value: 'OTHER', label: 'Atención y pruebas' },
  ];
  const normalize = (value: string) =>
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  const filtered = entries.filter(
    ([key, label]) =>
      (group === 'all' ||
        (group === 'OTHER' ? ['CONVERSATION', 'TEST'].includes(key) : key.startsWith(group))) &&
      normalize(label).includes(normalize(search.trim())),
  );
  return (
    <div className="configuration-event-rules grid min-w-0 gap-4">
      <div className="configuration-event-search">
        <Input
          label="Buscar aviso por nombre"
          shrinkLabel
          type="search"
          value={search}
          placeholder="Ej. pedido, pago, entrega"
          onChange={(event) => setSearch(event.target.value)}
          startAdornment={<Search size={18} aria-hidden="true" />}
          endAdornment={
            search ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                sx={{ minWidth: 36, px: 0.5 }}
                aria-label="Limpiar búsqueda de avisos"
                onClick={() => setSearch('')}
              >
                <X size={17} />
              </Button>
            ) : undefined
          }
        />
        <p role="status">
          {filtered.length} {filtered.length === 1 ? 'aviso' : 'avisos'}
          {group !== 'all' || search.trim() ? ` de ${entries.length}` : ' disponibles'}
        </p>
      </div>
      <div className="configuration-event-groups">
        <Tabs items={groups} value={group} onChange={setGroup} />
      </div>
      <div className="configuration-event-columns hidden grid-cols-[minmax(0,1fr)_220px_minmax(220px,1fr)] gap-4 px-4 text-xs font-semibold text-ink-muted xl:grid">
        <span>Momento del aviso</span>
        <span>Canales</span>
        <span>Plantilla de WhatsApp</span>
      </div>
      <div className="configuration-event-list divide-y divide-line overflow-hidden rounded-card border border-line">
        {filtered.map(([key, label]) => {
          const rule = events[key] ?? {
            email: true,
            whatsapp: true,
            template: '',
            emailText: '',
          };
          const changeRule = (patch: Partial<typeof rule>) =>
            change({ ...events, [key]: { ...rule, ...patch } });
          return (
            <div key={key} className="configuration-event min-w-0 bg-white p-4">
              <div className="configuration-event-fields grid min-w-0 items-center gap-x-4 gap-y-3 xl:grid-cols-[minmax(0,1fr)_220px_minmax(220px,1fr)]">
                <div>
                  <p className="text-sm font-bold text-ink">{label}</p>
                  {rule.whatsapp && !rule.template.trim() && (
                    <span className="configuration-template-pending">
                      Sin plantilla de WhatsApp
                    </span>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    sx={{
                      minHeight: 32,
                      px: 0,
                      fontSize: 'var(--type-body-xs)',
                      color: 'primary.main',
                    }}
                    leftIcon={<Mail className="size-3.5" />}
                    aria-label={`Personalizar correo: ${label}`}
                    aria-expanded={expanded.includes(key)}
                    aria-controls={`email-${key}`}
                    onClick={() =>
                      setExpanded((current) =>
                        current.includes(key)
                          ? current.filter((value) => value !== key)
                          : [...current, key],
                      )
                    }
                  >
                    {rule.emailText ? 'Editar correo' : 'Personalizar correo'}
                    <ChevronDown
                      className={`ml-1 size-3.5 transition-transform ${expanded.includes(key) ? 'rotate-180' : ''}`}
                      aria-hidden="true"
                    />
                  </Button>
                </div>
                <div className="configuration-event-channels flex flex-wrap items-center gap-x-3">
                  <Checkbox
                    label="Correo"
                    aria-label={`Correo: ${label}`}
                    checked={rule.email}
                    onChange={(event) => changeRule({ email: event.target.checked })}
                  />
                  <Checkbox
                    label="WhatsApp"
                    aria-label={`WhatsApp: ${label}`}
                    checked={rule.whatsapp}
                    onChange={(event) => changeRule({ whatsapp: event.target.checked })}
                  />
                </div>
                <div className="grid min-w-0 gap-2">
                  <Input
                    label={`Plantilla: ${label}`}
                    value={rule.template}
                    placeholder="nombre_aprobado_en_meta"
                    maxLength={60}
                    onChange={(event) => changeRule({ template: event.target.value })}
                  />
                  {!['CONVERSATION', 'TEST'].includes(key) && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="justify-self-start"
                      aria-label={`Gestionar plantilla: ${label}`}
                      onClick={() => setTemplateEvent(key)}
                    >
                      Elegir o crear plantilla
                    </Button>
                  )}
                </div>
              </div>
              {expanded.includes(key) && (
                <div
                  id={`email-${key}`}
                  className="configuration-email-editor mt-3 grid gap-2 rounded-field bg-surface-muted p-3 text-xs text-ink-muted"
                >
                  <Textarea
                    label={`Texto de correo: ${label}`}
                    rows={3}
                    value={rule.emailText ?? ''}
                    placeholder="Vacío: usar el mensaje del sistema"
                    onChange={(event) => changeRule({ emailText: event.target.value })}
                    maxLength={2000}
                  />
                  <p className="leading-relaxed">
                    Variables: {'{{mensaje}}'} y {'{{enlace}}'}. Para pagos también puedes usar{' '}
                    {'{{pedido}}'}, {'{{importe}}'}, {'{{etapa}}'} y {'{{motivo}}'}.
                  </p>
                  {ORDER_TEMPLATE_SUGGESTIONS[key] && (
                    <div className="mt-2 border-t border-line pt-3">
                      <p className="font-semibold text-ink">Mensaje sugerido para WhatsApp</p>
                      <p className="mt-2 whitespace-pre-wrap leading-6">
                        {ORDER_TEMPLATE_SUGGESTIONS[key]}
                      </p>
                      <p className="mt-2 leading-5">
                        Usa este texto al configurar la plantilla en Meta y coloca arriba su nombre
                        aprobado. Las variables son el número del pedido y el enlace al detalle. El
                        agradecimiento corresponde al evento Entregado.
                      </p>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          void navigator.clipboard
                            .writeText(ORDER_TEMPLATE_SUGGESTIONS[key])
                            .then(() => toast.success('Texto copiado'))
                            .catch(() => toast.error('No se pudo copiar el texto'));
                        }}
                      >
                        Copiar texto para WhatsApp
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {filtered.length === 0 && (
          <div className="configuration-events-empty">
            <Search size={30} aria-hidden="true" />
            <h4>No encontramos avisos con estos filtros</h4>
            <p>Prueba otro nombre o revisa todos los grupos.</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setSearch('');
                setGroup('all');
              }}
            >
              Ver todos los avisos
            </Button>
          </div>
        )}
      </div>
      {templateEvent && (
        <CommunicationsTemplates
          config={config}
          eventKey={templateEvent}
          label={EVENT_LABELS[templateEvent]}
          canManage={canManage}
          onAccount={onAccount}
          onClose={() => setTemplateEvent(null)}
          onChoose={(template) => {
            const rule = events[templateEvent] ?? { email: true, whatsapp: true, template: '', emailText: '' };
            change({ ...events, [templateEvent]: { ...rule, template } });
            toast.success('Plantilla seleccionada. Guarda comunicaciones para aplicar el cambio.');
          }}
        />
      )}
    </div>
  );
}

export function CommunicationsConfiguration({
  settings,
  saved,
}: {
  settings: MessagingSettings;
  saved: (value: MessagingSettings) => void;
}) {
  const [config, setConfig] = useState(settings.config);
  const [baseline, setBaseline] = useState(settings.config);
  const [secrets, setSecrets] = useState(emptySecrets);
  const [credentialVersion, setCredentialVersion] = useState(0);
  const connectionRevision = useRef(0);
  const [saving, setSaving] = useState(false);
  const [hasSaved, setHasSaved] = useState(false);
  const [checking, setChecking] = useState(false);
  const [connectionResult, setConnectionResult] = useState<{
    tone: AlertVariant;
    text: string;
    detail?: string;
  } | null>(null);
  const confirm = useConfirm();
  const dirty =
    JSON.stringify(config) !== JSON.stringify(baseline) || Object.values(secrets).some(Boolean);
  const connectionChanged =
    ['supportPhone', 'phoneNumberId', 'graphVersion'].some(
      (key) => config[key as keyof MessagingConfig] !== baseline[key as keyof MessagingConfig],
    ) || Boolean(secrets.accessToken.trim() || secrets.clearAccessToken);
  const missingConnection = [
    !/^\d+$/.test(config.phoneNumberId.trim()) && 'un identificador de Meta numérico',
    !/^v\d+\.\d+$/.test(config.graphVersion.trim()) &&
      'una versión Graph válida (por ejemplo, v27.0)',
    (secrets.clearAccessToken || !(secrets.accessToken.trim() || settings.accessTokenConfigured)) &&
      'un access token',
  ].filter(Boolean);
  const canVerify = missingConnection.length === 0;
  const invalidateConnection = () => {
    connectionRevision.current += 1;
    setConnectionResult(null);
  };
  const emailReady = Boolean(settings.smtpConfigured && settings.emailNotificationsEnabled);
  const templateChecks = settings.config.templateChecks;
  const pendingTemplates = settings.missingWhatsappTemplates.filter((event) => {
    const checked = templateChecks?.templates[event];
    return templateChecks?.businessAccountId === settings.config.businessAccountId &&
      templateChecks?.language === settings.config.language &&
      checked?.name === settings.config.events[event]?.template && checked?.status === 'PENDING';
  }).length;
  const otherMissingTemplates = settings.missingWhatsappTemplates.length - pendingTemplates;
  const pendingTemplateMessage = `${pendingTemplates} ${pendingTemplates === 1 ? 'plantilla de WhatsApp sigue' : 'plantillas de WhatsApp siguen'} en revisión en Meta.`;
  const activationProblems = [
    !settings.connectionReady && 'Completa y verifica la conexión con Meta.',
    !settings.webhookReady && 'Completa los datos del webhook.',
    !settings.templatesReady && pendingTemplates > 0 && pendingTemplateMessage,
    !settings.templatesReady && (otherMissingTemplates > 0 || pendingTemplates === 0) &&
      'Revisa las plantillas que faltan o requieren corrección en Avisos por evento.',
  ].filter((problem): problem is string => Boolean(problem));
  const activationBlocked = config.enabled && settings.config.testMode &&
    settings.whatsappUpdatesEnabled !== false && !settings.readyToSend;
  const whatsappReady = Boolean(
    settings.connectionReady &&
    settings.webhookReady &&
    settings.templatesReady &&
    settings.whatsappUpdatesEnabled,
  );
  const whatsappStatus = !settings.connectionReady
    ? 'Falta conexión'
    : !settings.webhookReady
      ? 'Falta webhook'
      : !settings.templatesReady
        ? pendingTemplates > 0 && otherMissingTemplates === 0
          ? 'Plantillas en revisión'
          : 'Faltan plantillas'
        : !settings.whatsappUpdatesEnabled
          ? 'Canal desactivado'
          : 'Configurado';
  const whatsappDescription = !settings.connectionReady
    ? 'Completa los datos y comprueba el número que enviará los mensajes.'
    : !settings.webhookReady
      ? 'La conexión está configurada. Completa el webhook para recibir mensajes y actualizaciones.'
      : !settings.templatesReady
        ? pendingTemplates > 0
          ? `${pendingTemplateMessage} Actualiza su aprobación en Avisos por evento.`
          : 'La conexión está configurada. Completa las plantillas de los avisos habilitados.'
        : !settings.whatsappUpdatesEnabled
          ? 'La conexión está configurada. Habilita los avisos de WhatsApp en Datos del negocio.'
          : 'Meta, webhook y plantillas configurados. Comprueba el canal en Probar el flujo.';
  const modeLabel = !settings.config.enabled
    ? 'Envíos pausados'
    : settings.config.testMode
      ? 'Modo de prueba'
      : 'Envíos reales';
  const change = <K extends keyof MessagingConfig>(key: K, value: MessagingConfig[K]) => {
    setConfig((current) => ({ ...current, [key]: value }));
    if (['supportPhone', 'phoneNumberId', 'graphVersion'].includes(key)) invalidateConnection();
  };
  const webhookUrl = new URL(
    `${String(api.defaults.baseURL ?? '/api/v1').replace(/\/$/, '')}/communications/webhook`,
    window.location.origin,
  ).toString();
  const save = async () => {
    if (!dirty || saving) return;
    if (!config.testMode && activationBlocked) {
      toast.error(
        activationProblems.join(' ') || 'Actualiza el estado de WhatsApp antes de activar envíos reales.',
      );
      return;
    }
    if (settings.config.testMode && !config.testMode && config.enabled) {
      const result = await confirm({
        title: 'Activar envíos reales',
        message:
          'Los nuevos avisos se enviarán a clientes con los canales habilitados. Los avisos creados como simulación seguirán siendo pruebas. Comprueba SMTP, la conexión de Meta y las plantillas antes de activar.',
        confirmLabel: 'Activar envíos reales',
      });
      if (!result.confirmed) return;
    }
    setSaving(true);
    try {
      const result = await communicationsApi.save(config, secrets);
      saved({ ...settings, ...result });
      setConfig(result.config);
      setBaseline(result.config);
      setSecrets(emptySecrets());
      setCredentialVersion((value) => value + 1);
      setHasSaved(true);
      toast.success('Configuración de comunicaciones guardada.');
      void refreshBusinessInfo().catch(() => undefined);
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };
  const verifyConnection = async () => {
    if (!canVerify || checking) return;
    const revision = connectionRevision.current;
    setChecking(true);
    setConnectionResult(null);
    try {
      const result = await communicationsApi.checkConnection({
        phoneNumberId: config.phoneNumberId.trim(),
        graphVersion: config.graphVersion.trim(),
        supportPhone: /^9\d{8}$/.test(config.supportPhone.trim()) ? config.supportPhone.trim() : '',
        ...(secrets.accessToken.trim() ? { accessToken: secrets.accessToken.trim() } : {}),
      });
      if (revision !== connectionRevision.current) return;
      setConnectionResult({
        tone: 'success',
        text: `Conexión verificada. Número emisor: ${result.displayPhone}${result.verifiedName ? ` · ${result.verifiedName}` : ''}`,
        detail:
          result.matchesSupportPhone === null
            ? 'El WhatsApp de atención está pendiente. Puedes agregar el contacto de tu negocio sin cambiar esta conexión.'
            : result.matchesSupportPhone === false
              ? 'El WhatsApp de atención es el contacto público de tu negocio y puede ser distinto de este número emisor.'
              : undefined,
      });
    } catch (error) {
      if (revision === connectionRevision.current)
        setConnectionResult({ tone: 'danger', text: getApiErrorMessage(error) });
    } finally {
      setChecking(false);
    }
  };
  return (
    <form
      aria-label="Configuración de comunicaciones"
      className="communications-configuration min-w-0"
      data-ui-field-layout="stacked"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <fieldset disabled={saving} className="grid min-w-0 gap-4">
        <legend className="sr-only">Preferencias de comunicaciones</legend>
        <CommunicationsSectionHeader title="Centro de configuración" icon={Settings2} />
        <div className="configuration-layout">
          <ConfigurationNavigation />
          <div className="configuration-sections">
            <div className="configuration-channel-summary" aria-label="Estado guardado de los canales">
              <ChannelCard
                icon={settings.config.testMode ? FlaskConical : Radio}
                title="Estado de los envíos"
                status={modeLabel}
                tone={
                  !settings.config.enabled ? 'neutral' : settings.config.testMode ? 'brand' : 'success'
                }
                action={{ label: 'Revisar modo de envío', href: '#communications-channels' }}
              >
                {!settings.config.enabled
                  ? 'Las comunicaciones están desactivadas.'
                  : settings.config.testMode
                    ? 'Los avisos simulados no llegan al cliente.'
                    : 'Se procesan avisos reales en los canales habilitados.'}
              </ChannelCard>
              <ChannelCard
                icon={Mail}
                title="Correo electrónico"
                tone={emailReady ? 'success' : 'warning'}
                action={{ label: 'Configurar correo', href: channelSettingsUrl }}
                status={
                  !settings.smtpConfigured
                    ? 'Falta SMTP'
                    : settings.emailNotificationsEnabled
                      ? 'Configurado'
                      : 'Canal desactivado'
                }
              >
                {emailReady
                  ? 'SMTP y avisos habilitados.'
                  : !settings.smtpConfigured
                    ? 'Faltan el remitente o el servidor SMTP.'
                    : 'Habilita el canal en Correo y avisos.'}
              </ChannelCard>
              <ChannelCard
                icon={MessageCircle}
                title="WhatsApp"
                tone={whatsappReady ? 'success' : 'warning'}
                status={whatsappStatus}
                action={{
                  label:
                    !settings.connectionReady || !settings.webhookReady
                      ? 'Revisar conexión'
                      : !settings.templatesReady
                        ? 'Completar plantillas'
                        : !settings.whatsappUpdatesEnabled
                          ? 'Habilitar canal'
                          : 'Revisar conexión',
                  href:
                    !settings.connectionReady || !settings.webhookReady
                      ? '#communications-connection'
                      : !settings.templatesReady
                        ? '#communications-events'
                        : !settings.whatsappUpdatesEnabled
                          ? channelSettingsUrl
                          : '#communications-connection',
                }}
              >
                {whatsappDescription}
              </ChannelCard>
            </div>
            {!settings.config.testMode &&
              settings.whatsappUpdatesEnabled !== false &&
              !settings.readyToSend && (
                <Alert variant="warning">
                  Los envíos reales están activos, pero WhatsApp todavía no está listo. Revisa la
                  conexión, el webhook y las plantillas antes de mantener este canal habilitado.
                  {settings.missingWhatsappTemplates.length > 0 &&
                    ` Faltan: ${settings.missingWhatsappTemplates.join(', ')}.`}
                </Alert>
              )}
            <FormSection
              density="compact"
              id="communications-connection"
              title="Conexión de WhatsApp con Meta"
              icon={KeyRound}
              description="Conecta la aplicación de Meta que administra tu número de WhatsApp Business."
            >
              <div className="grid min-w-0 gap-5">
                <div className="configuration-connection-guide">
                  <div>
                    <KeyRound size={18} aria-hidden="true" />
                    <span>Completa los datos de Meta</span>
                  </div>
                  <div>
                    <ShieldCheck size={18} aria-hidden="true" />
                    <span>Verifica el número emisor</span>
                  </div>
                  <div>
                    <Save size={18} aria-hidden="true" />
                    <span>Guarda los cambios</span>
                  </div>
                  <p>
                    Las credenciales guardadas se conservan. Reemplázalas solo cuando lo necesites.
                  </p>
                </div>
                <FormGrid maxColumns={3} minColumnWidth={205}>
                  <Input
                    label="Identificador del número en Meta"
                    shrinkLabel
                    value={config.phoneNumberId}
                    inputMode="numeric"
                    maxLength={60}
                    onChange={(event) => change('phoneNumberId', event.target.value)}
                    error={
                      config.phoneNumberId && !/^\d+$/.test(config.phoneNumberId.trim())
                        ? 'Usa solo dígitos del Phone Number ID.'
                        : undefined
                    }
                    hint="Phone Number ID de WhatsApp Manager. Es distinto del celular y del identificador de la aplicación."
                  />
                  <Input
                    label="Versión Graph de tu aplicación"
                    shrinkLabel
                    placeholder="Ej.: v27.0"
                    value={config.graphVersion}
                    onChange={(event) => change('graphVersion', event.target.value)}
                    error={
                      config.graphVersion && !/^v\d+\.\d+$/.test(config.graphVersion.trim())
                        ? 'Usa el formato v27.0 con la versión de tu aplicación.'
                        : undefined
                    }
                    hint="Usa la versión de tu aplicación en Meta."
                  />
                  <Input
                    label="Idioma de las plantillas"
                    shrinkLabel
                    value={config.language}
                    onChange={(event) => change('language', event.target.value)}
                    hint="Debe coincidir con la plantilla, por ejemplo: es."
                  />
                </FormGrid>
                <div className="configuration-credentials-grid">
                  <CredentialField
                    key={`token-${credentialVersion}`}
                    label="Access token de Meta"
                    configured={settings.accessTokenConfigured}
                    removed={secrets.clearAccessToken}
                    value={secrets.accessToken}
                    maxLength={4000}
                    hint="Autoriza las consultas y el envío de mensajes desde tu número."
                    onChange={(accessToken) => {
                      setSecrets((value) => ({ ...value, accessToken, clearAccessToken: false }));
                      invalidateConnection();
                    }}
                  />
                  <CredentialField
                    key={`secret-${credentialVersion}`}
                    label="App secret de Meta"
                    configured={settings.appSecretConfigured}
                    removed={secrets.clearAppSecret}
                    value={secrets.appSecret}
                    maxLength={500}
                    hint="Valida la firma de los mensajes entrantes. No se necesita para esta comprobación del número."
                    onChange={(appSecret) => {
                      setSecrets((value) => ({ ...value, appSecret, clearAppSecret: false }));
                    }}
                  />
                </div>
                {(settings.accessTokenConfigured || settings.appSecretConfigured) && (
                  <details className="configuration-credential-management group rounded-field border border-line px-3 text-xs text-ink-muted">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-semibold [&::-webkit-details-marker]:hidden">
                      Administrar credenciales guardadas
                      <ChevronDown className="size-4 transition-transform group-open:rotate-180" />
                    </summary>
                    <div className="flex flex-wrap gap-x-5 border-t border-line py-2">
                      {settings.accessTokenConfigured && (
                        <Checkbox
                          label="Eliminar access token"
                          checked={secrets.clearAccessToken}
                          onChange={(event) => {
                            setSecrets((current) => ({
                              ...current,
                              clearAccessToken: event.target.checked,
                              accessToken: '',
                            }));
                            invalidateConnection();
                          }}
                        />
                      )}
                      {settings.appSecretConfigured && (
                        <Checkbox
                          label="Eliminar app secret"
                          checked={secrets.clearAppSecret}
                          onChange={(event) => {
                            setSecrets((current) => ({
                              ...current,
                              clearAppSecret: event.target.checked,
                              appSecret: '',
                            }));
                          }}
                        />
                      )}
                    </div>
                  </details>
                )}
                <div className="configuration-verify grid gap-4 rounded-card border border-line bg-surface-muted p-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
                  <div className="min-w-0 text-sm leading-relaxed text-ink-muted">
                    <p className="font-bold text-ink">Comprueba tu conexión</p>
                    <p className="mt-1" id="meta-verification-help">
                      {!canVerify
                        ? `Para verificar, completa: ${missingConnection.join(', ')}.`
                        : connectionChanged
                          ? 'Verificaremos los datos que acabas de escribir. Puedes hacerlo antes de guardar.'
                          : 'Usaremos tu access token guardado, aunque su contenido no aparezca en pantalla.'}
                    </p>
                    <p className="mt-1 text-xs">
                      Esta comprobación no guarda cambios ni envía mensajes.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    leftIcon={<ShieldCheck className="size-4" />}
                    isLoading={checking}
                    disabled={!canVerify || checking}
                    aria-describedby="meta-verification-help"
                    onClick={() => void verifyConnection()}
                  >
                    Verificar conexión con Meta
                  </Button>
                </div>
                {connectionResult && (
                  <Alert variant={connectionResult.tone}>
                    <p>{connectionResult.text}</p>
                    {connectionResult.detail && (
                      <p className="mt-1 text-sm">{connectionResult.detail}</p>
                    )}
                  </Alert>
                )}
                <details className="configuration-webhook group min-w-0 rounded-field border border-line bg-surface-muted">
                  <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 p-3.5 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
                    <Webhook className="size-4 shrink-0 text-brand-700" />
                    Datos para el webhook
                    <ChevronDown className="ml-auto size-4 shrink-0 transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="grid min-w-0 gap-4 border-t border-line p-4">
                    <p className="text-xs leading-relaxed text-ink-muted">
                      Configura en Meta la suscripción a «messages». Usa una URL HTTPS pública que
                      llegue al backend; la dirección local solo sirve para pruebas del sistema.
                    </p>
                    {/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(webhookUrl) && (
                      <Alert variant="info">
                        Estás en tu PC. En Meta utiliza la URL HTTPS pública del túnel que apunta a
                        este backend, con la ruta /api/v1/communications/webhook.
                      </Alert>
                    )}
                    <CopyField label="URL del webhook" value={webhookUrl} />
                    <CopyField label="Token de verificación" value={settings.verifyToken} secret />
                    <Checkbox
                      label="Generar otro token de verificación al guardar"
                      checked={secrets.rotateVerifyToken}
                      onChange={(event) =>
                        setSecrets((current) => ({
                          ...current,
                          rotateVerifyToken: event.target.checked,
                        }))
                      }
                    />
                    {secrets.rotateVerifyToken && (
                      <p className="text-xs text-amber-800">
                        Después de guardar, actualiza también el token de verificación en Meta.
                      </p>
                    )}
                  </div>
                </details>
              </div>
            </FormSection>

            <FormSection
              density="compact"
              id="communications-channels"
              title="Envíos y atención"
              icon={Settings2}
              description="Define si el sistema envía avisos reales o solo registra pruebas."
            >
              <div className="grid items-start gap-3 lg:grid-cols-2">
                <Switch
                  label="Activar comunicaciones"
                  description="Habilita el servicio de avisos y atención."
                  checked={config.enabled}
                  onChange={(value) => change('enabled', value)}
                />
                <Switch
                  label="Modo de prueba (sin envíos reales)"
                  description="Simula los avisos de correo y WhatsApp sin contactar al cliente."
                  checked={config.testMode}
                  onChange={(value) => change('testMode', value)}
                />
              </div>
              {activationBlocked && (
                <div className="mt-4" role="region" aria-label="Requisitos para envíos reales">
                  <Alert
                    variant={pendingTemplates > 0 && activationProblems.length === 1 ? 'info' : 'warning'}
                    title="Pendiente para activar envíos reales"
                  >
                    {activationProblems.length === 1 ? (
                      <p className="text-sm">{activationProblems[0]}</p>
                    ) : (
                      <ul className="list-disc space-y-1 pl-5 text-sm">
                        {activationProblems.map((problem) => <li key={problem}>{problem}</li>)}
                      </ul>
                    )}
                    {pendingTemplates > 0 && (
                      <p className="mt-2 text-sm">
                        Espera la aprobación de Meta y pulsa «Actualizar aprobación y conexiones» en Avisos por evento.
                      </p>
                    )}
                    <p className="mt-2 text-xs">El modo de prueba sigue activo en la configuración guardada.</p>
                    {!settings.templatesReady && (
                      <a
                        href="#communications-events"
                        onClick={() => change('testMode', true)}
                        className="mt-2 inline-flex min-h-10 items-center text-sm font-semibold text-brand-700 underline underline-offset-4"
                      >
                        {config.testMode ? 'Ver estado de las plantillas' : 'Mantener modo de prueba y ver plantillas'}
                      </a>
                    )}
                  </Alert>
                </div>
              )}
              <div className="mt-4 grid items-start gap-4 border-t border-line pt-5 lg:grid-cols-2">
                <Input
                  label="WhatsApp de atención"
                  shrinkLabel
                  value={config.supportPhone}
                  placeholder="Ingresa el celular de tu negocio"
                  onChange={(event) => change('supportPhone', normalizeSupportPhone(event.target.value))}
                  maxLength={15}
                  type="tel"
                  inputMode="tel"
                  error={
                    config.supportPhone && !/^9\d{8}$/.test(config.supportPhone)
                      ? 'Ingresa 9 dígitos, comenzando por 9.'
                      : undefined
                  }
                  startAdornment={<span className="text-sm text-ink-muted">+51</span>}
                  hint="Opcional. Se muestra en el encabezado y el pie de la tienda. Escribe los nueve dígitos sin +51 ni espacios."
                />
                <div className="min-w-0 rounded-field bg-surface-muted p-3.5">
                  <p className="text-sm font-semibold text-ink">
                    Remitente y permisos de cada canal
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                    El servidor SMTP y los interruptores generales de correo y WhatsApp se gestionan
                    en Datos del negocio.
                  </p>
                  <Link
                    className="mt-2 inline-flex min-h-8 items-center gap-1 text-xs font-bold text-brand-700 underline underline-offset-4"
                    to={channelSettingsUrl}
                  >
                    Configurar correo y habilitar avisos por canal
                  </Link>
                </div>
              </div>
            </FormSection>

            <FormSection
              density="compact"
              id="communications-reminders"
              title="Recordatorios y seguimiento de pagos"
              icon={BellRing}
              description="Ayuda al cliente a retomar un pedido registrado cuyo pago todavía no se completó."
            >
              <div className="grid items-start gap-4 lg:grid-cols-2">
                <Switch
                  label="Recordar pagos pendientes"
                  checked={config.paymentReminders.enabled}
                  description="Como máximo un recordatorio por pedido, mediante los canales elegidos abajo."
                  onChange={(enabled) =>
                    change('paymentReminders', { ...config.paymentReminders, enabled })
                  }
                />
                <Input
                  label="Espera antes del recordatorio (minutos)"
                  type="number"
                  min={1}
                  max={60}
                  step={1}
                  required
                  value={config.paymentReminders.delayMinutes}
                  onChange={(event) =>
                    change('paymentReminders', {
                      ...config.paymentReminders,
                      delayMinutes: Number(event.target.value),
                    })
                  }
                  hint="De 1 a 60 minutos desde que se crea el pedido. La revisión automática se ejecuta cada minuto."
                />
              </div>
              <div className="mt-4 grid gap-3 rounded-field bg-surface-muted p-4 text-xs leading-relaxed text-ink-muted">
                <p>
                  <strong className="text-ink">Solo pedidos nuevos:</strong> se consideran los
                  pedidos creados después de activar y guardar esta opción. La espera no amplía su
                  plazo de pago.
                </p>
                <p>
                  <strong className="text-ink">Se comprueba antes de enviar:</strong> si el pago
                  está confirmado, procesándose, reportado en Yape/Plin o el pedido ya venció, se
                  omite el recordatorio.
                </p>
                <p>
                  <strong className="text-ink">Canales y mensajes:</strong> configura «Recordatorio
                  de pago pendiente», «Intento de pago no completado» y «Plazo de pago vencido» en
                  Avisos por evento. Puedes revisar los resultados en Historial de envíos.
                </p>
              </div>
            </FormSection>

            <FormSection
              density="compact"
              id="communications-bot"
              title="Respuestas del bot y horarios"
              icon={Bot}
              description="Personaliza la atención automática. El bot orienta al cliente; los pagos se verifican en caja."
            >
              <Switch
                label="Bot de opciones"
                checked={config.botEnabled}
                description="Responde con opciones de pedidos, pagos, delivery, productos destacados y atención humana."
                onChange={(value) => change('botEnabled', value)}
              />
              <FormGrid maxColumns={2} minColumnWidth={260} className="mt-5">
                <Textarea
                  label="Saludo del bot"
                  rows={3}
                  value={config.welcome}
                  maxLength={1000}
                  onChange={(event) => change('welcome', event.target.value)}
                />
                <Textarea
                  label="Información de delivery"
                  rows={3}
                  value={config.deliveryInfo}
                  maxLength={1000}
                  onChange={(event) => change('deliveryInfo', event.target.value)}
                />
                <Textarea
                  label="Respuesta al solicitar una persona"
                  rows={3}
                  value={config.humanReply}
                  maxLength={1000}
                  onChange={(event) => change('humanReply', event.target.value)}
                />
                <Textarea
                  label="Respuesta fuera de horario"
                  rows={3}
                  value={config.closedReply}
                  maxLength={1000}
                  onChange={(event) => change('closedReply', event.target.value)}
                />
              </FormGrid>
              <div className="configuration-schedule mt-5 grid gap-5 border-t border-line pt-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
                <div>
                  <p className="mb-3 flex items-center gap-2 text-xs font-bold text-ink">
                    <Clock3 className="size-4 text-brand-700" />
                    Horario de atención · Perú
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <Input
                      label="Apertura (Perú)"
                      type="time"
                      value={config.openingTime}
                      onChange={(event) => change('openingTime', event.target.value)}
                    />
                    <Input
                      label="Cierre (Perú)"
                      type="time"
                      value={config.closingTime}
                      onChange={(event) => change('closingTime', event.target.value)}
                    />
                  </div>
                </div>
                <fieldset className="min-w-0">
                  <legend className="mb-3 text-xs font-bold text-ink">Días de atención</legend>
                  <div className="configuration-weekdays flex flex-wrap gap-2">
                    {weekDays.map((day, index) => (
                      <label
                        key={day}
                        className={`flex min-h-11 cursor-pointer items-center gap-1.5 rounded-field border px-3 text-xs font-semibold transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand-600 ${config.workingDays.includes(index) ? 'border-brand-300 bg-brand-50 text-brand-800' : 'border-line bg-white text-ink-muted'}`}
                      >
                        <input
                          type="checkbox"
                          className="sr-only"
                          checked={config.workingDays.includes(index)}
                          onChange={(event) =>
                            change(
                              'workingDays',
                              event.target.checked
                                ? [...config.workingDays, index].sort((a, b) => a - b)
                                : config.workingDays.filter((value) => value !== index),
                            )
                          }
                        />
                        {config.workingDays.includes(index) && (
                          <Check className="size-3.5" aria-hidden="true" />
                        )}
                        {day}
                      </label>
                    ))}
                  </div>
                </fieldset>
              </div>
            </FormSection>

            <FormSection
              density="compact"
              id="communications-events"
              title="Avisos por evento"
              icon={SlidersHorizontal}
              description="Elige qué avisos recibe el cliente y por qué canal. Los permisos generales de cada canal también deben estar activos."
            >
              <CommunicationsDefaultTemplates settings={settings}
                disabledReason={dirty ? 'Guarda o descarta los cambios del formulario antes de preparar las plantillas.' : ''}
                onSaved={(result) => {
                  saved({ ...settings, ...result });
                  setConfig(result.config); setBaseline(result.config); setHasSaved(true);
                }} />
              <div className="mb-4 flex items-start gap-2 rounded-field bg-surface-muted p-3 text-xs leading-relaxed text-ink-muted">
                <MessageCircle className="mt-0.5 size-4 shrink-0 text-brand-700" />
                <p>
                  Elige una plantilla aprobada o crea una desde aquí. Usamos dos variables: número
                  de pedido o solicitud y enlace al detalle. Meta revisa las plantillas nuevas.
                  El cliente debe aceptar recibir estos avisos.
                </p>
              </div>
              <EventRules
                config={config}
                change={(events) => change('events', events)}
                canManage={settings.connectionReady && !connectionChanged && config.language === baseline.language}
                onAccount={(id) => change('businessAccountId', id)}
              />
            </FormSection>
          </div>
        </div>
        <FormSaveBar
          dirty={dirty}
          saving={saving}
          saveLabel="Guardar comunicaciones"
          savedLabel={hasSaved ? 'Configuración actualizada.' : undefined}
          onDiscard={() => {
            setConfig(baseline);
            setSecrets(emptySecrets());
            setCredentialVersion((value) => value + 1);
            invalidateConnection();
          }}
        />
      </fieldset>
    </form>
  );
}
