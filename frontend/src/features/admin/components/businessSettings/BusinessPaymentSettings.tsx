import { useState } from 'react';
import { QrCode, RefreshCw, ShieldCheck } from 'lucide-react';
import { Alert } from '@components/ui/Alert';
import { Button } from '@components/ui/Button';
import { FormGrid, FormSection } from '@components/ui/FormSection';
import { Input } from '@components/ui/Input';
import { StatusBadge, type StatusMap } from '@components/ui/StatusBadge';
import { Switch } from '@components/ui/Switch';
import { Textarea } from '@components/ui/Textarea';
import { isDemoDirectQr } from '@features/checkout/directPayments';
import { formatDate } from '@lib/format';
import { getApiErrorMessage } from '@services/api/client';
import { refreshBusinessInfo } from '@services/businessInfo';
import type { useBusinessPayments } from '../../hooks/useBusinessSettingsEditors';
import {
  settingsAdminApi,
  type LocalPaymentCheck,
  type LocalPaymentSettings,
} from '../../services/settingsAdmin.service';
import { focusInvalidSetting } from '../../utils/settingsFields';
import { MediaPicker } from '../MediaPicker';
import { SettingsEditorForm } from './SettingsEditorForm';
import { settingsBlocks } from './businessSettingsBlocks';

const PROVIDERS = [
  { key: 'yape', label: 'Yape' },
  { key: 'plin', label: 'Plin' },
] as const;
const ACCOUNT_STATES: StatusMap = {
  ready: { label: 'Cuenta completa', variant: 'success' },
  pending: { label: 'Datos incompletos', variant: 'warning' },
  disabled: { label: 'Desactivada', variant: 'neutral' },
};
type PaymentErrors = Partial<Record<keyof LocalPaymentSettings, string>>;

function isQrUrl(value: string) {
  if (/^\/(?:images\/payments\/|api\/v1\/media\/files\/)[a-zA-Z0-9_./-]+$/.test(value)) return true;
  if (!/^https?:\/\//i.test(value)) return false;
  try {
    return Boolean(new URL(value).hostname);
  } catch {
    return false;
  }
}

function validatePayments(form: LocalPaymentSettings): PaymentErrors {
  const errors: PaymentErrors = {};
  const paymentMinutes = form.paymentWindowMinutes ?? 15;
  const reviewMinutes = form.reviewAlertMinutes ?? 10;
  if (!Number.isInteger(paymentMinutes) || paymentMinutes < 5 || paymentMinutes > 120)
    errors.paymentWindowMinutes = 'Ingresa entre 5 y 120 minutos.';
  if (!Number.isInteger(reviewMinutes) || reviewMinutes < 1 || reviewMinutes > 120)
    errors.reviewAlertMinutes = 'Ingresa entre 1 y 120 minutos.';
  if (form.instructions.trim().length < 10)
    errors.instructions = 'Escribe una indicación de al menos 10 caracteres.';
  for (const { key } of PROVIDERS) {
    const phone = form[`${key}Phone`].trim();
    const qr = form[`${key}QrImageUrl`].trim();
    if (form[`${key}Enabled`]) {
      if (!/^\+?\d[\d\s-]{7,18}$/.test(phone) || phone.replace(/\D/g, '').length < 9)
        errors[`${key}Phone`] = 'Ingresa un teléfono válido con al menos 9 dígitos.';
      if (form[`${key}Recipient`].trim().length < 3)
        errors[`${key}Recipient`] = 'Ingresa el nombre del titular.';
    }
    if (qr && !isQrUrl(qr))
      errors[`${key}QrImageUrl`] =
        'Ingresa una URL HTTP o HTTPS, o una ruta de imagen de la tienda.';
  }
  return errors;
}

export function BusinessPaymentSettings({
  editor,
}: {
  editor: ReturnType<typeof useBusinessPayments>;
}) {
  const [errors, setErrors] = useState<PaymentErrors>({});
  const [check, setCheck] = useState<LocalPaymentCheck | null>(null);
  const [checkError, setCheckError] = useState('');
  const [checking, setChecking] = useState(false);
  const { data, form, change } = editor;
  if (!data || !form) return null;

  const changeField = <K extends keyof LocalPaymentSettings>(
    key: K,
    value: LocalPaymentSettings[K],
  ) => {
    change({ [key]: value });
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const save = async () => {
    const nextErrors = validatePayments(form);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return focusInvalidSetting();
    if (await editor.save()) {
      setCheck(null);
      setCheckError('');
      void refreshBusinessInfo();
    }
  };
  const checkAccounts = async () => {
    setChecking(true);
    setCheckError('');
    try {
      setCheck(await settingsAdminApi.checkLocalPayments());
    } catch (cause) {
      setCheck(null);
      setCheckError(getApiErrorMessage(cause));
    } finally {
      setChecking(false);
    }
  };

  return (
    <SettingsEditorForm
      {...editor}
      state={data}
      busy={editor.saving || checking}
      onSave={() => void save()}
      onDiscard={() => {
        editor.discard();
        setErrors({});
      }}
    >
      <div
        id={settingsBlocks.payments.accounts.id}
        role="group"
        aria-label={settingsBlocks.payments.accounts.title}
        tabIndex={-1}
        className="flex flex-wrap items-center justify-between gap-3"
      >
        <p className="min-w-0 flex-1 basis-52 text-sm leading-6 text-ink-muted">
          Los clientes ven los datos de la cuenta tras crear el pedido. Caja verifica cada
          transferencia.
        </p>
        <Button
          type="button"
          variant="outline"
          className="w-full sm:w-auto"
          sx={{ whiteSpace: 'normal' }}
          leftIcon={<RefreshCw className="size-4" />}
          isLoading={checking}
          onClick={() => void checkAccounts()}
        >
          Comprobar cuentas publicadas
        </Button>
      </div>
      {checkError && (
        <Alert variant="danger" title="No pudimos comprobar las cuentas">
          {checkError}
        </Alert>
      )}
      {check && (
        <p role="status" className="text-sm font-medium text-ink-muted">
          Cuentas publicadas comprobadas el {formatDate(check.checkedAt)}.
        </p>
      )}
      <FormGrid maxColumns={2} minColumnWidth={330}>
        {PROVIDERS.map(({ key, label }) => {
          const phone = `${key}Phone` as const;
          const recipient = `${key}Recipient` as const;
          const qr = `${key}QrImageUrl` as const;
          const enabled = `${key}Enabled` as const;
          const result = check?.providers.find((entry) => entry.provider === key);
          const previewUrl = form[qr].trim();
          const changeEnabled = (next: boolean) => {
            change({ [enabled]: next });
            setErrors((current) => ({ ...current, [phone]: undefined, [recipient]: undefined }));
          };
          return (
            <FormSection
              density="compact"
              key={key}
              icon={QrCode}
              title={label}
              description="Cuenta que se muestra al elegir este método de pago."
            >
              <div className="grid min-w-0 gap-4">
                {result && (
                  <div
                    className="flex flex-wrap items-center gap-2 text-xs text-ink-muted"
                    aria-label={`Comprobación de ${label}`}
                  >
                    <StatusBadge
                      status={!result.enabled ? 'disabled' : result.valid ? 'ready' : 'pending'}
                      map={ACCOUNT_STATES}
                    />
                    <span>{result.qrConfigured ? 'QR registrado' : 'Sin QR registrado'}</span>
                  </div>
                )}
                <Switch
                  label={`Aceptar ${label} en pedidos`}
                  checked={form[enabled]}
                  onChange={changeEnabled}
                />
                <Input
                  label="Teléfono asociado"
                  type="tel"
                  maxLength={30}
                  value={form[phone]}
                  error={errors[phone]}
                  onChange={(event) => changeField(phone, event.target.value)}
                />
                <Input
                  label="Titular visible"
                  maxLength={120}
                  value={form[recipient]}
                  error={errors[recipient]}
                  onChange={(event) => changeField(recipient, event.target.value)}
                />
                <MediaPicker
                  mode="original-file"
                  category="payment-qr"
                  label={`QR de ${label} (opcional)`}
                  altText={`QR de ${label}`}
                  value={previewUrl}
                  error={errors[qr]}
                  disabled={editor.saving || checking}
                  hint={
                    isDemoDirectQr(previewUrl)
                      ? 'QR de demostración. El cliente puede transferir al número publicado.'
                      : previewUrl
                        ? 'Se aplica al guardar los cambios.'
                        : `Usa el QR que descargaste de ${label}.`
                  }
                  onChange={({ url }) => changeField(qr, url)}
                />
              </div>
            </FormSection>
          );
        })}
      </FormGrid>
      <FormSection
        density="compact"
        {...settingsBlocks.payments.instructions}
        tabIndex={-1}
        icon={ShieldCheck}
        description="El cliente verá estas indicaciones junto al importe y al campo del código de operación."
      >
        <Textarea
          label="Instrucciones para el cliente"
          value={form.instructions}
          maxLength={500}
          rows={3}
          error={errors.instructions}
          onChange={(event) => changeField('instructions', event.target.value)}
        />
        <FormGrid maxColumns={2} minColumnWidth={280} className="mt-4">
          <Input
            label="Plazo para pagar (minutos)"
            type="number"
            min={5}
            max={120}
            value={form.paymentWindowMinutes || ''}
            error={errors.paymentWindowMinutes}
            onChange={(event) => changeField('paymentWindowMinutes', Number(event.target.value))}
          />
          <Input
            label="Aviso a Caja tras (minutos)"
            type="number"
            min={1}
            max={120}
            value={form.reviewAlertMinutes || ''}
            error={errors.reviewAlertMinutes}
            onChange={(event) => changeField('reviewAlertMinutes', Number(event.target.value))}
          />
        </FormGrid>
        <p className="mt-3 text-xs leading-5 text-ink-muted">
          El aviso destaca revisiones demoradas. Los reportes en revisión o pendientes de corrección
          mantienen su reserva.
        </p>
      </FormSection>
    </SettingsEditorForm>
  );
}
