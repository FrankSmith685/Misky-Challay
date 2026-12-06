import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  ChevronDown,
  FlaskConical,
  History,
  Mail,
  MessageCircle,
  Send,
  Settings2,
  ShieldCheck,
} from 'lucide-react';
import { Badge } from '@components/ui/Badge';
import { Button } from '@components/ui/Button';
import { FormSection } from '@components/ui/FormSection';
import { Input } from '@components/ui/Input';
import { Textarea } from '@components/ui/Textarea';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { ROUTES } from '@constants/routes';
import { getApiErrorMessage } from '@services/api/client';
import { communicationsApi, type MessagingSettings } from '../services/communications.service';
import { CommunicationsSectionHeader } from './CommunicationsSectionHeader';
import './CommunicationsTestFlow.css';

export interface CommunicationTestDraft {
  conversationPhone: string;
  message: string;
  email: string;
  noticePhone: string;
}

interface Props {
  settings: MessagingSettings;
  draft: CommunicationTestDraft;
  onDraftChange: (draft: Partial<CommunicationTestDraft>) => void;
  onOpenConversation: (id: number) => void;
  onOpenHistory: () => void;
  onOpenConfiguration: () => void;
}

type Channel = 'EMAIL' | 'WHATSAPP';
type Action = Channel | 'conversation';
type Feedback = { error: string } | { simulation: boolean; recipient: string };

const scenarios = [
  ['hola', 'Saludo'],
  ['1', 'Consultar pedido'],
  ['2', 'Yape o Plin'],
  ['3', 'Horarios y delivery'],
  ['4', 'Atención humana'],
  ['BAJA', 'Desactivar avisos'],
  ['ALTA', 'Permitir avisos'],
] as const;

const phoneError = (phone: string) => {
  const value = phone.trim();
  const digits = value.replace(/\D/g, '');
  if (!value) return 'Ingresa el celular que usarás para esta prueba.';
  if (digits === '999999999' || digits === '51999999999')
    return 'Usa un celular válido, distinto del número de ejemplo 999999999.';
  if (
    /^[+\d\s()-]+$/.test(value) &&
    (/^9\d{8}$/.test(digits) ||
      /^519\d{8}$/.test(digits) ||
      (value.startsWith('+') && /^[1-9]\d{9,14}$/.test(digits)))
  )
    return '';
  return 'Usa 9 dígitos para Perú o un número internacional con + y código de país.';
};

const emailError = (email: string) =>
  !email.trim()
    ? 'Ingresa el correo que recibirá la prueba.'
    : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
      ? 'Ingresa un correo válido, por ejemplo nombre@empresa.com.'
      : '';

export function CommunicationsTestFlow({
  settings,
  draft,
  onDraftChange,
  onOpenConversation,
  onOpenHistory,
  onOpenConfiguration,
}: Props) {
  const confirm = useConfirm();
  const { conversationPhone, message, email, noticePhone } = draft;
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [pending, setPending] = useState<Action | null>(null);
  const pendingRef = useRef(false);
  const [simulationError, setSimulationError] = useState('');
  const [feedback, setFeedback] = useState<Partial<Record<Channel, Feedback>>>({});
  const { config } = settings;
  const testMode = config.testMode;
  const busy = pending !== null;
  const conversationPhoneError = phoneError(conversationPhone);
  const messageError = !message.trim()
    ? 'Escribe el mensaje que enviaría el cliente.'
    : message.trim().length > 1000
      ? 'El mensaje puede tener hasta 1000 caracteres.'
      : '';
  const conversationBlocked = !testMode
    ? 'La simulación de conversaciones está disponible en modo de prueba. Puedes cambiar el modo desde Configuración.'
    : !config.enabled
      ? 'Las comunicaciones están pausadas. Actívalas desde Configuración para probar la conversación.'
      : '';

  const blockedReason = (channel: Channel) => {
    if (!config.enabled)
      return 'Las comunicaciones están pausadas. Actívalas desde Configuración para probar este aviso.';
    if (channel === 'EMAIL' && settings.emailNotificationsEnabled === false)
      return 'El canal de correo está desactivado. Habilítalo en Datos del negocio → Correo y avisos.';
    if (!testMode && channel === 'EMAIL' && !settings.smtpConfigured)
      return 'Configura el servidor de correo en Datos del negocio → Correo y avisos antes de enviar una prueba real.';
    if (!testMode && channel === 'WHATSAPP' && !settings.connectionReady)
      return 'Completa la conexión con Meta antes de enviar una prueba real de WhatsApp.';
    if (!testMode && channel === 'WHATSAPP' && !config.events.ORDER_CONFIRMED?.template)
      return 'Configura una plantilla aprobada para Pedido confirmado. Esta prueba utiliza esa plantilla.';
    return '';
  };
  const clearFeedback = (channel: Channel) =>
    setFeedback((current) => ({ ...current, [channel]: undefined }));

  const simulate = async (event: FormEvent) => {
    event.preventDefault();
    if (pendingRef.current || conversationBlocked) return;
    setTouched((current) => ({ ...current, conversationPhone: true, message: true }));
    if (conversationPhoneError || messageError) return;
    pendingRef.current = true;
    setPending('conversation');
    setSimulationError('');
    try {
      const result = await communicationsApi.simulate(conversationPhone.trim(), message.trim());
      onOpenConversation(result.conversationId);
    } catch (cause) {
      setSimulationError(getApiErrorMessage(cause));
    } finally {
      pendingRef.current = false;
      setPending(null);
    }
  };

  const testDelivery = async (event: FormEvent, channel: Channel) => {
    event.preventDefault();
    if (pendingRef.current || blockedReason(channel)) return;
    const recipient = (channel === 'EMAIL' ? email : noticePhone).trim();
    setTouched((current) => ({ ...current, [channel]: true }));
    if (channel === 'EMAIL' ? emailError(recipient) : phoneError(recipient)) return;
    pendingRef.current = true;
    setPending(channel);
    try {
      if (!testMode) {
        const answer = await confirm({
          title: 'Enviar prueba real',
          message: `Se enviará ${channel === 'EMAIL' ? 'un correo' : 'un mensaje de WhatsApp'} de prueba a ${recipient}. El resultado quedará en el historial de envíos.`,
          confirmLabel: 'Enviar prueba real',
        });
        if (!answer.confirmed) return;
      }
      clearFeedback(channel);
      const result = await communicationsApi.test(channel, recipient);
      setFeedback((current) => ({
        ...current,
        [channel]: { simulation: result.simulation, recipient },
      }));
    } catch (cause) {
      setFeedback((current) => ({ ...current, [channel]: { error: getApiErrorMessage(cause) } }));
    } finally {
      pendingRef.current = false;
      setPending(null);
    }
  };

  return (
    <section className="communications-test-flow" data-ui-field-layout="stacked" aria-label="Centro de pruebas de comunicaciones">
      <CommunicationsSectionHeader
        title="Centro de pruebas"
        icon={FlaskConical}
        description="Comprueba la atención del bot y los avisos de cada canal."
        action={(
          <Badge variant={testMode ? 'brand' : 'warning'}>
            {testMode ? 'Sin envíos reales' : 'Envíos reales con confirmación'}
          </Badge>
        )}
      />

      <div className="flow-layout">
        <FormSection
          className="flow-conversation-card"
          title="Simular una conversación"
          description="Actúa como un cliente y comprueba cómo responde el bot."
          icon={Bot}
          density="compact"
        >
          <div className="flow-conversation-note">
            <ShieldCheck size={19} aria-hidden="true" />
            <p>
              La conversación se marca como prueba. El celular no recibirá mensajes de WhatsApp.
            </p>
          </div>
          <form
            aria-label="Simular una conversación"
            onSubmit={(event) => void simulate(event)}
            noValidate
          >
            <div className="flow-field">
              <Input
                id="flow-conversation-phone"
                label="Celular de prueba"
                type="tel"
                inputMode="tel"
                autoComplete="off"
                placeholder="Ej. 987 654 321"
                maxLength={30}
                value={conversationPhone}
                disabled={busy}
                error={touched.conversationPhone ? conversationPhoneError || undefined : undefined}
                hint="Perú: 9 dígitos. Para otro país, incluye + y el código."
                onBlur={() => setTouched((current) => ({ ...current, conversationPhone: true }))}
                onChange={(event) => {
                  onDraftChange({ conversationPhone: event.target.value });
                  setSimulationError('');
                }}
              />
            </div>
            <fieldset className="flow-scenarios" disabled={busy}>
              <legend>¿Qué quieres probar?</legend>
              <p>Elige una opción para preparar el mensaje. Puedes editarlo antes de simular.</p>
              <div>
                {scenarios.map(([text, label]) => (
                  <button
                    key={text}
                    type="button"
                    aria-pressed={message === text}
                    onClick={() => {
                      onDraftChange({ message: text });
                      setSimulationError('');
                    }}
                  >
                    <span>{text}</span>
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="flow-field">
              <Textarea
                id="flow-message"
                label="Mensaje simulado del cliente"
                rows={4}
                maxRows={8}
                maxLength={1000}
                value={message}
                disabled={busy}
                error={touched.message ? messageError || undefined : undefined}
                hint="La respuesta se abrirá en Conversaciones."
                onBlur={() => setTouched((current) => ({ ...current, message: true }))}
                onChange={(event) => {
                  onDraftChange({ message: event.target.value });
                  setSimulationError('');
                }}
              />
              <span className="flow-message-meta">{message.length}/1000</span>
            </div>
            {!config.botEnabled && testMode && (
              <p className="flow-notice">
                <AlertCircle size={17} aria-hidden="true" />
                El bot está desactivado. Podrás revisar el mensaje y probar la atención humana.
              </p>
            )}
            {conversationBlocked && (
              <div className="flow-blocked">
                <AlertCircle size={18} aria-hidden="true" />
                <p>{conversationBlocked}</p>
                <button type="button" onClick={onOpenConfiguration}>
                  Revisar configuración
                </button>
              </div>
            )}
            {simulationError && (
              <p className="flow-request-error" role="alert">
                <AlertCircle size={18} aria-hidden="true" />
                {simulationError}
              </p>
            )}
            <Button
              type="submit"
              leftIcon={<MessageCircle size={17} />}
              isLoading={pending === 'conversation'}
              disabled={
                busy || Boolean(conversationBlocked) || !conversationPhone.trim() || !message.trim()
              }
            >
              Simular mensaje
            </Button>
          </form>
          <div className="flow-conversation-footer">
            <MessageCircle size={18} aria-hidden="true" />
            <p>
              Continúa en la bandeja para tomar la conversación, responder como una persona o
              devolverla al bot.
            </p>
          </div>
        </FormSection>

        <FormSection
          className="flow-notices-card"
          title="Probar un aviso"
          description={testMode
            ? 'Simula un aviso y consulta el historial.'
            : 'Verifica el destinatario antes de enviar y consulta el historial.'}
          icon={Send}
          density="compact"
        >
          {(['EMAIL', 'WHATSAPP'] as const).map((channel) => {
            const isEmail = channel === 'EMAIL';
            const Icon = isEmail ? Mail : MessageCircle;
            const value = isEmail ? email : noticePhone;
            const fieldError = isEmail ? emailError(email) : phoneError(noticePhone);
            const blocked = blockedReason(channel);
            const result = feedback[channel];
            const fieldId = `flow-recipient-${channel.toLowerCase()}`;
            return (
              <form
                key={channel}
                aria-label={isEmail ? 'Probar correo electrónico' : 'Probar aviso de WhatsApp'}
                className="flow-channel"
                onSubmit={(event) => void testDelivery(event, channel)}
                noValidate
              >
                <div className="flow-channel-heading">
                  <h4>
                    <Icon size={19} aria-hidden="true" />
                    {isEmail ? 'Correo electrónico' : 'WhatsApp'}
                  </h4>
                  <Badge variant={blocked || !testMode ? 'warning' : 'brand'}>
                    {blocked ? 'Revisar configuración' : testMode ? 'Simulación' : 'Envío real'}
                  </Badge>
                </div>
                <div className="flow-field">
                  <Input
                    id={fieldId}
                    label={isEmail ? 'Correo de prueba' : 'Celular para aviso de prueba'}
                    type={isEmail ? 'email' : 'tel'}
                    inputMode={isEmail ? 'email' : 'tel'}
                    autoComplete="off"
                    maxLength={isEmail ? 160 : 30}
                    disabled={busy}
                    value={value}
                    placeholder={isEmail ? 'nombre@empresa.com' : 'Ej. 987 654 321'}
                    error={touched[channel] ? fieldError || undefined : undefined}
                    hint={isEmail
                      ? 'Usa un correo al que tengas acceso para comprobar la recepción.'
                      : 'Perú: 9 dígitos. Para una prueba real, usa un destinatario distinto del número emisor.'}
                    onBlur={() => setTouched((current) => ({ ...current, [channel]: true }))}
                    onChange={(event) => {
                      onDraftChange(
                        isEmail
                          ? { email: event.target.value }
                          : { noticePhone: event.target.value },
                      );
                      clearFeedback(channel);
                    }}
                  />
                </div>
                {!isEmail && !testMode && config.events.ORDER_CONFIRMED?.template && (
                  <p className="flow-template">
                    Plantilla de esta prueba:{' '}
                    <strong>{config.events.ORDER_CONFIRMED.template}</strong>
                  </p>
                )}
                {blocked && (
                  <div className="flow-blocked">
                    <AlertCircle size={18} aria-hidden="true" />
                    <p>{blocked}</p>
                    {isEmail && config.enabled ? (
                      <Link to={`${ROUTES.adminBusiness}?tab=communication`}>
                        Configurar correo
                      </Link>
                    ) : (
                      <button type="button" onClick={onOpenConfiguration}>
                        Revisar configuración
                      </button>
                    )}
                  </div>
                )}
                <Button
                  type="submit"
                  variant="outline"
                  leftIcon={testMode ? <FlaskConical size={17} /> : <Send size={17} />}
                  isLoading={pending === channel}
                  disabled={busy || Boolean(blocked) || !value.trim()}
                >
                  {isEmail
                    ? testMode
                      ? 'Simular correo'
                      : 'Enviar correo real de prueba'
                    : testMode
                      ? 'Simular aviso de WhatsApp'
                      : 'Enviar WhatsApp real de prueba'}
                </Button>
                {result &&
                  ('error' in result ? (
                    <div className="flow-feedback is-error" role="alert">
                      <AlertCircle size={19} aria-hidden="true" />
                      <div>
                        <strong>No se pudo registrar la prueba</strong>
                        <p>{result.error}</p>
                        <p>Revisa los datos y vuelve a intentarlo.</p>
                      </div>
                    </div>
                  ) : (
                    <div className="flow-feedback" data-queued={!result.simulation} role="status">
                      <CheckCircle2 size={19} aria-hidden="true" />
                      <div>
                        <strong>
                          {result.simulation
                            ? 'Simulación registrada'
                            : 'Prueba en cola para envío real'}
                        </strong>
                        <p>{result.recipient}</p>
                        <p>
                          {result.simulation
                            ? 'No se enviaron mensajes reales.'
                            : 'La entrega todavía no está confirmada. Consulta su estado en el historial.'}
                        </p>
                        <button type="button" onClick={onOpenHistory}>
                          <History size={15} aria-hidden="true" />
                          Ver en el historial
                        </button>
                      </div>
                    </div>
                  ))}
              </form>
            );
          })}
          <details className="flow-help">
            <summary>
              ¿Qué se envía en esta prueba?
              <ChevronDown size={16} aria-hidden="true" />
            </summary>
            <p>
              El correo contiene un aviso de prueba de Misky Challay. WhatsApp utiliza la plantilla
              de Pedido confirmado cuando el envío es real. Estas pruebas no crean pedidos ni
              confirman pagos.
            </p>
          </details>
        </FormSection>
      </div>
      <div className="flow-bottom-links">
        <p>Revisa los resultados o ajusta tus canales antes de continuar.</p>
        <Button variant="ghost" size="sm" leftIcon={<History size={16} />} onClick={onOpenHistory}>
          Historial de envíos
        </Button>
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<Settings2 size={16} />}
          onClick={onOpenConfiguration}
        >
          Configuración
        </Button>
      </div>
    </section>
  );
}
