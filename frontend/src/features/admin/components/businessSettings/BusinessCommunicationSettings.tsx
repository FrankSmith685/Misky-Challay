import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, KeyRound, Mail, Send } from 'lucide-react';
import { Alert } from '@components/ui/Alert';
import { Badge } from '@components/ui/Badge';
import { Button } from '@components/ui/Button';
import { FormGrid, FormSection } from '@components/ui/FormSection';
import { Input } from '@components/ui/Input';
import { Switch } from '@components/ui/Switch';
import { Textarea } from '@components/ui/Textarea';
import { ROUTES } from '@constants/routes';
import { getApiErrorMessage } from '@services/api/client';
import type { useBusinessCommunication } from '../../hooks/useBusinessSettingsEditors';
import {
  settingsAdminApi,
  type CommunicationSettingsInput,
} from '../../services/settingsAdmin.service';
import { focusInvalidSetting, isSettingsEmail } from '../../utils/settingsFields';
import { SettingsEditorForm } from './SettingsEditorForm';
import { settingsBlocks } from './businessSettingsBlocks';

const NOTIFICATION_OPTIONS = [
  {
    key: 'emailNotificationsEnabled',
    label: 'Correos informativos',
    description: 'Novedades de pedidos, planes y accesos.',
  },
  {
    key: 'inAppNotificationsEnabled',
    label: 'Avisos dentro de la web',
    description: 'Novedades en la campana de la cuenta del cliente.',
  },
  {
    key: 'orderUpdatesEnabled',
    label: 'Cambios de pedidos',
    description: 'Confirmación, preparación, reparto y entrega.',
  },
  {
    key: 'whatsappUpdatesEnabled',
    label: 'Avisos por WhatsApp',
    description: 'Requiere consentimiento del cliente y conexión con Meta.',
  },
  {
    key: 'planUpdatesEnabled',
    label: 'Activación de planes',
    description: 'Confirma saldo, bonos y fechas de vigencia.',
  },
  {
    key: 'staffAccessEnabled',
    label: 'Acceso de personal',
    description: 'Entrega las credenciales temporales de nuevos usuarios internos.',
  },
  {
    key: 'availabilityAlertsEnabled',
    label: 'Platos nuevamente disponibles',
    description: 'Envía un aviso por producto y local a quien lo haya solicitado.',
  },
] as const;

type CommunicationErrors = Partial<Record<keyof CommunicationSettingsInput, string>>;

function validateCommunication(
  form: CommunicationSettingsInput,
  requireSmtp: boolean,
): CommunicationErrors {
  const errors: CommunicationErrors = {};
  if (requireSmtp && !form.smtpHost.trim()) errors.smtpHost = 'Ingresa el servidor SMTP.';
  if (!Number.isInteger(form.smtpPort) || form.smtpPort < 1 || form.smtpPort > 65535)
    errors.smtpPort = 'Usa un puerto entero entre 1 y 65535.';
  if (!isSettingsEmail(form.fromEmail)) errors.fromEmail = 'Ingresa un correo válido.';
  if (form.fromName.trim().length < 2) errors.fromName = 'Ingresa el nombre del remitente.';
  if (form.replyToEmail.trim() && !isSettingsEmail(form.replyToEmail))
    errors.replyToEmail = 'Ingresa un correo válido.';
  if (form.availabilityEmailSubject.trim().length < 3)
    errors.availabilityEmailSubject = 'Escribe un asunto de al menos 3 caracteres.';
  if (form.availabilityEmailBody.trim().length < 10)
    errors.availabilityEmailBody = 'Escribe un mensaje de al menos 10 caracteres.';
  return errors;
}

export function BusinessCommunicationSettings({
  editor,
  businessEmail,
}: {
  editor: ReturnType<typeof useBusinessCommunication>;
  businessEmail?: string;
}) {
  const [errors, setErrors] = useState<CommunicationErrors>({});
  const [recipientDraft, setRecipientDraft] = useState<string>();
  const [recipientError, setRecipientError] = useState('');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const { data, form, change } = editor;
  if (!data || !form) return null;

  const published = data.communication;
  const recipient = recipientDraft ?? (businessEmail || published.fromEmail);
  const smtpAvailable = Boolean(form.smtpHost.trim());
  const requireSmtp = published.deliveryMode === 'unavailable';
  const busy = editor.saving || testing;
  const testLabel = smtpAvailable ? 'Enviar correo real de prueba' : 'Generar prueba en consola';

  const changeField = <K extends keyof CommunicationSettingsInput>(
    key: K,
    value: CommunicationSettingsInput[K],
  ) => {
    change({ [key]: value });
    setErrors((current) => ({ ...current, [key]: undefined }));
    setTestResult(null);
  };
  const save = async () => {
    const nextErrors = validateCommunication(form, requireSmtp);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      focusInvalidSetting();
      return false;
    }
    return editor.save();
  };
  const testEmail = async () => {
    if (busy) return;
    if (!isSettingsEmail(recipient) || recipient.trim().length > 160) {
      setRecipientError('Ingresa un destinatario válido.');
      return focusInvalidSetting();
    }
    setTesting(true);
    setTestResult(null);
    let savedBeforeTest = false;
    try {
      if (editor.dirty) {
        if (!(await save())) return;
        savedBeforeTest = true;
      }
      const result = await settingsAdminApi.sendTestEmail(recipient.trim());
      setTestResult({
        ok: true,
        message:
          result.provider === 'console'
            ? 'La prueba quedó registrada en la consola del servidor.'
            : `Correo de prueba enviado a ${recipient.trim()}.`,
      });
    } catch (cause) {
      setTestResult({
        ok: false,
        message: `${savedBeforeTest ? 'Los cambios se guardaron. ' : ''}${getApiErrorMessage(cause)}`,
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <SettingsEditorForm
      {...editor}
      state={data}
      busy={busy}
      onSave={() => void save()}
      onDiscard={() => {
        editor.discard();
        setErrors({});
        setTestResult(null);
      }}
    >
      <Alert
        variant={published.deliveryMode === 'smtp' ? 'success' : 'warning'}
        title={
          published.deliveryMode === 'smtp'
            ? 'SMTP activo'
            : published.deliveryMode === 'console'
              ? 'Correo en modo de desarrollo'
              : 'Envío de correo no disponible'
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {published.deliveryMode === 'smtp'
              ? `Remitente publicado: ${published.fromName} <${published.fromEmail}>.`
              : 'Configura SMTP para enviar correos reales.'}
          </span>
          <a
            href={`#${settingsBlocks.communication.smtp.id}`}
            className="inline-flex min-h-11 items-center font-bold underline underline-offset-2"
          >
            Ir al servidor SMTP
          </a>
        </div>
      </Alert>

      <FormSection
        density="compact"
        {...settingsBlocks.communication.events}
        tabIndex={-1}
        icon={Bell}
        description="Elige los avisos informativos que genera la plataforma."
      >
        <Badge
          className="mb-3"
          variant={published.inAppNotificationsEnabled ? 'success' : 'neutral'}
        >
          {published.inAppNotificationsEnabled ? 'Avisos web activos' : 'Avisos web desactivados'}
        </Badge>
        <FormGrid maxColumns={2} minColumnWidth={280}>
          {NOTIFICATION_OPTIONS.map(({ key, label, description }) => (
            <Switch
              key={key}
              label={label}
              description={description}
              checked={form[key]}
              onChange={(value) => changeField(key, value)}
            />
          ))}
        </FormGrid>
        <p className="mt-4 text-xs leading-5 text-ink-muted">
          Los correos de recuperación de contraseña y las constancias de reclamos permanecen
          activos.
        </p>
        <Button
          variant="outline"
          component={Link}
          to={`${ROUTES.adminCommunications}?tab=settings`}
          className="mt-3 w-full sm:w-auto"
          sx={{ whiteSpace: 'normal' }}
        >
          Configurar WhatsApp y plantillas
        </Button>
      </FormSection>

      <FormSection
        density="compact"
        {...settingsBlocks.communication.availability}
        tabIndex={-1}
        icon={Bell}
        description="Se envía cuando un producto agotado vuelve a estar disponible en el local elegido."
      >
        <div className="grid gap-4">
          <Input
            label="Asunto del correo"
            maxLength={200}
            value={form.availabilityEmailSubject}
            error={errors.availabilityEmailSubject}
            hint="Variables disponibles: {{product}} y {{branch}}"
            onChange={(event) => changeField('availabilityEmailSubject', event.target.value)}
          />
          <Textarea
            label="Mensaje"
            rows={4}
            maxLength={2000}
            value={form.availabilityEmailBody}
            error={errors.availabilityEmailBody}
            hint="Se agregará un botón para abrir el producto."
            onChange={(event) => changeField('availabilityEmailBody', event.target.value)}
          />
        </div>
      </FormSection>

      <FormSection
        density="compact"
        {...settingsBlocks.communication.smtp}
        tabIndex={-1}
        icon={KeyRound}
        description="Conecta el proveedor que usas para enviar correos del negocio."
      >
        <FormGrid maxColumns={2} minColumnWidth={280}>
          <Input
            label="Servidor SMTP"
            maxLength={180}
            placeholder="smtp.proveedor.com"
            value={form.smtpHost}
            error={errors.smtpHost}
            onChange={(event) => changeField('smtpHost', event.target.value)}
          />
          <Input
            label="Puerto"
            type="number"
            min={1}
            max={65535}
            value={form.smtpPort || ''}
            error={errors.smtpPort}
            onChange={(event) => changeField('smtpPort', Number(event.target.value))}
          />
          <Input
            label="Usuario SMTP"
            maxLength={180}
            autoComplete="off"
            value={form.smtpUser}
            onChange={(event) => changeField('smtpUser', event.target.value)}
          />
          <Input
            label="Contraseña SMTP"
            type="password"
            maxLength={500}
            autoComplete="new-password"
            disabled={form.clearSmtpPassword}
            value={form.smtpPassword ?? ''}
            hint={
              published.smtpPasswordConfigured
                ? 'Déjala vacía para conservar la credencial guardada.'
                : 'Se cifra al guardar.'
            }
            onChange={(event) => changeField('smtpPassword', event.target.value)}
          />
        </FormGrid>
        <div className="mt-4 grid gap-3">
          <Switch
            checked={form.smtpSecure}
            label="Conexión segura SSL/TLS"
            description="Habitualmente activa en el puerto 465. STARTTLS suele usar el 587."
            onChange={(value) => changeField('smtpSecure', value)}
          />
          {published.smtpPasswordConfigured && (
            <Button
              type="button"
              className="justify-self-start"
              variant="ghost"
              sx={{ whiteSpace: 'normal' }}
              onClick={() => changeField('clearSmtpPassword', !form.clearSmtpPassword)}
            >
              {form.clearSmtpPassword ? 'Conservar credencial' : 'Quitar credencial guardada'}
            </Button>
          )}
          {form.clearSmtpPassword && (
            <Alert variant="warning">La credencial se quitará al guardar.</Alert>
          )}
        </div>
      </FormSection>

      <FormSection
        density="compact"
        {...settingsBlocks.communication.sender}
        tabIndex={-1}
        icon={Mail}
        description="Identidad que verá el destinatario en su bandeja de entrada."
      >
        <FormGrid maxColumns={2} minColumnWidth={280}>
          <Input
            label="Nombre del remitente"
            maxLength={100}
            value={form.fromName}
            error={errors.fromName}
            onChange={(event) => changeField('fromName', event.target.value)}
          />
          <Input
            label="Correo del remitente"
            type="email"
            maxLength={160}
            value={form.fromEmail}
            error={errors.fromEmail}
            onChange={(event) => changeField('fromEmail', event.target.value)}
          />
          <Input
            label="Responder a (opcional)"
            type="email"
            maxLength={160}
            value={form.replyToEmail}
            error={errors.replyToEmail}
            onChange={(event) => changeField('replyToEmail', event.target.value)}
          />
        </FormGrid>
      </FormSection>

      <FormSection
        density="compact"
        {...settingsBlocks.communication.test}
        tabIndex={-1}
        icon={Send}
        description={
          requireSmtp && !smtpAvailable
            ? 'Completa el servidor SMTP para realizar la prueba.'
            : smtpAvailable
              ? 'La prueba envía un correo real a este destinatario.'
              : 'La prueba se registra en la consola del servidor.'
        }
      >
        <div className="grid min-w-0 gap-3">
          <Input
            id="business-test-recipient"
            label="Enviar prueba a"
            type="email"
            maxLength={160}
            value={recipient}
            error={recipientError}
            onChange={(event) => {
              setRecipientDraft(event.target.value);
              setRecipientError('');
              setTestResult(null);
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              if (smtpAvailable || !requireSmtp) void testEmail();
            }}
          />
          <Button
            type="button"
            className="w-full sm:w-auto sm:justify-self-start"
            sx={{ whiteSpace: 'normal' }}
            variant="outline"
            leftIcon={<Send className="size-4" />}
            isLoading={testing}
            disabled={editor.saving || (requireSmtp && !smtpAvailable)}
            onClick={() => void testEmail()}
          >
            {editor.dirty ? `Guardar y ${testLabel.toLowerCase()}` : testLabel}
          </Button>
          {testResult && (
            <Alert
              variant={testResult.ok ? 'success' : 'danger'}
              className="[overflow-wrap:anywhere]"
            >
              {testResult.message}
            </Alert>
          )}
        </div>
      </FormSection>
    </SettingsEditorForm>
  );
}
