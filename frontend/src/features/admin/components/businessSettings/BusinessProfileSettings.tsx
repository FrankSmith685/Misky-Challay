import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileCheck2, Mail, Share2, SlidersHorizontal } from 'lucide-react';
import { Alert } from '@components/ui/Alert';
import { Button } from '@components/ui/Button';
import { FormGrid, FormSection } from '@components/ui/FormSection';
import { Input } from '@components/ui/Input';
import { Select, SelectOption } from '@components/ui/Select';
import { Switch } from '@components/ui/Switch';
import { ROUTES } from '@constants/routes';
import { isValidRuc } from '@lib/peruDocs';
import {
  refreshBusinessInfo,
  type BusinessInfo,
  type BusinessSocialLink,
  type SocialPlatform,
} from '@services/businessInfo';
import {
  BUSINESS_SOCIAL_OPTIONS,
  type useBusinessProfile,
} from '../../hooks/useBusinessSettingsEditors';
import { focusInvalidSetting, isSettingsEmail } from '../../utils/settingsFields';
import { SettingsEditorForm } from './SettingsEditorForm';
import { LegalAddressField } from './LegalAddressField';
import { settingsBlocks } from './businessSettingsBlocks';

const TIME_ZONES = [
  ['America/Lima', 'Perú'],
  ['America/Bogota', 'Colombia'],
  ['America/Santiago', 'Chile'],
  ['America/Mexico_City', 'México'],
  ['America/New_York', 'Este de EE. UU.'],
  ['UTC', 'UTC'],
] as const;

type ProfileErrors = Partial<Record<keyof BusinessInfo | SocialPlatform, string>>;

function isSocialUrl(value: string) {
  if (!/^https?:\/\/\S+$/i.test(value)) return false;
  try {
    return Boolean(new URL(value).hostname);
  } catch {
    return false;
  }
}

function validateBusiness(business: BusinessInfo): ProfileErrors {
  const errors: ProfileErrors = {};
  if (business.legalName.trim().length < 3) errors.legalName = 'Ingresa la razón social completa.';
  if (business.commercialName.trim().length < 2)
    errors.commercialName = 'Ingresa el nombre comercial.';
  if (business.ruc.trim() && !isValidRuc(business.ruc))
    errors.ruc = 'Ingresa un RUC peruano válido.';
  if (business.address.trim().length < 8) errors.address = 'Ingresa el domicilio legal completo.';
  if (business.phone.trim().length < 6) errors.phone = 'Ingresa un teléfono válido.';
  if (!isSettingsEmail(business.email)) errors.email = 'Ingresa un correo válido.';
  if (!isSettingsEmail(business.supportEmail)) errors.supportEmail = 'Ingresa un correo válido.';
  if (
    !Number.isInteger(business.complaintResponseDays) ||
    business.complaintResponseDays < 1 ||
    business.complaintResponseDays > 15
  ) {
    errors.complaintResponseDays = 'Ingresa un número entero entre 1 y 15.';
  }
  if (!business.timeZone.trim()) errors.timeZone = 'Selecciona una zona horaria.';
  if (business.currency !== 'PEN') errors.currency = 'La operación admite PEN.';
  if (!(business.taxRate >= 0 && business.taxRate <= 1))
    errors.taxRate = 'Usa un porcentaje entre 0% y 100%.';
  if (!(business.platformCommissionRate >= 0 && business.platformCommissionRate <= 1))
    errors.platformCommissionRate = 'Usa un porcentaje entre 0% y 100%.';
  for (const link of business.socialLinks) {
    if (link.enabled && !isSocialUrl(link.url.trim()))
      errors[link.platform] = 'Ingresa una URL pública válida que empiece por https:// o http://.';
  }
  return errors;
}

export function BusinessProfileSettings({
  editor,
}: {
  editor: ReturnType<typeof useBusinessProfile>;
}) {
  const [errors, setErrors] = useState<ProfileErrors>({});
  const { form, data, change } = editor;
  useEffect(() => {
    setErrors({});
  }, [data?.version]);
  if (!form || !data) return null;

  const changeField = <K extends keyof BusinessInfo>(key: K, value: BusinessInfo[K]) => {
    change({ [key]: value });
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const changeSocialLink = (platform: SocialPlatform, patch: Partial<BusinessSocialLink>) => {
    change((current) => ({
      socialLinks: current.socialLinks.map((link) =>
        link.platform === platform ? { ...link, ...patch } : link,
      ),
    }));
    setErrors((current) => ({ ...current, [platform]: undefined }));
  };
  const save = async () => {
    const nextErrors = validateBusiness(form);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return focusInvalidSetting();
    if (await editor.save()) void refreshBusinessInfo();
  };

  return (
    <SettingsEditorForm
      {...editor}
      state={data}
      onSave={() => void save()}
      onDiscard={() => {
        editor.discard();
        setErrors({});
      }}
    >
      {!data.isConfigured && (
        <Alert variant="warning" title="Completa la configuración inicial">
          Revisa los datos de respaldo antes de publicarlos.
        </Alert>
      )}
      <FormSection
        density="compact"
        {...settingsBlocks.business.provider}
        tabIndex={-1}
        icon={FileCheck2}
        description="Se publica en el pie de página, los documentos legales y el Libro de Reclamaciones."
      >
        <FormGrid maxColumns={2} minColumnWidth={280}>
          <Input
            label="Razón social"
            maxLength={180}
            value={form.legalName}
            error={errors.legalName}
            onChange={(event) => changeField('legalName', event.target.value)}
          />
          <Input
            label="Nombre comercial"
            maxLength={100}
            value={form.commercialName}
            error={errors.commercialName}
            onChange={(event) => changeField('commercialName', event.target.value)}
          />
          <Input
            label="RUC (opcional)"
            inputMode="numeric"
            maxLength={11}
            value={form.ruc}
            error={errors.ruc}
            onChange={(event) =>
              changeField('ruc', event.target.value.replace(/\D/g, '').slice(0, 11))
            }
          />
          <LegalAddressField
            value={form.address}
            error={errors.address}
            onChange={(address) => changeField('address', address)}
          />
        </FormGrid>
      </FormSection>

      <FormSection
        density="compact"
        {...settingsBlocks.business.contact}
        tabIndex={-1}
        icon={Mail}
        description="Teléfono y correos publicados para atención, privacidad y reclamos."
      >
        <FormGrid maxColumns={2} minColumnWidth={280}>
          <Input
            label="Teléfono"
            type="tel"
            maxLength={30}
            value={form.phone}
            error={errors.phone}
            hint="Se usa en la tienda cuando falta el WhatsApp de atención."
            onChange={(event) => changeField('phone', event.target.value)}
          />
          <Input
            label="Correo general"
            type="email"
            maxLength={160}
            value={form.email}
            error={errors.email}
            onChange={(event) => changeField('email', event.target.value)}
          />
          <Input
            label="Correo de soporte"
            type="email"
            maxLength={160}
            value={form.supportEmail}
            error={errors.supportEmail}
            onChange={(event) => changeField('supportEmail', event.target.value)}
          />
          <Input
            label="Plazo de reclamos"
            hint="Días hábiles para responder."
            type="number"
            min={1}
            max={15}
            value={form.complaintResponseDays || ''}
            error={errors.complaintResponseDays}
            onChange={(event) => changeField('complaintResponseDays', Number(event.target.value))}
          />
        </FormGrid>
        <Link
          className="mt-3 inline-flex min-h-8 items-center text-sm font-bold text-brand-700 underline underline-offset-4"
          to={`${ROUTES.adminCommunications}?tab=settings#communications-channels`}
        >
          Editar WhatsApp de atención
        </Link>
      </FormSection>

      <FormSection
        density="compact"
        {...settingsBlocks.business.social}
        tabIndex={-1}
        icon={Share2}
        description="Edita los enlaces y activa los perfiles que quieras mostrar en el pie de página. Pulsa Guardar cambios para publicar."
      >
        <FormGrid maxColumns={2} minColumnWidth={280}>
          {BUSINESS_SOCIAL_OPTIONS.map(({ platform, label, placeholder }, index) => {
            const link = form.socialLinks[index]!;
            return (
              <div
                key={platform}
                className="grid min-w-0 gap-3 rounded-card border border-line bg-surface-muted p-3"
              >
                <Switch
                  checked={link.enabled}
                  onChange={(enabled) => changeSocialLink(platform, { enabled })}
                  label={label}
                />
                <Input
                  label={`URL de ${label}`}
                  type="url"
                  maxLength={500}
                  value={link.url}
                  placeholder={placeholder}
                  error={errors[platform]}
                  onChange={(event) => changeSocialLink(platform, { url: event.target.value })}
                />
              </div>
            );
          })}
        </FormGrid>
      </FormSection>

      <FormSection
        density="compact"
        {...settingsBlocks.business.operation}
        tabIndex={-1}
        icon={SlidersHorizontal}
        description="Los nuevos pedidos conservan los valores vigentes al momento de su creación."
      >
        <FormGrid maxColumns={2} minColumnWidth={280}>
          <Select
            label="Zona horaria"
            value={form.timeZone}
            error={errors.timeZone}
            onChange={(event) => changeField('timeZone', event.target.value)}
          >
            {form.timeZone && !TIME_ZONES.some(([zone]) => zone === form.timeZone) && (
              <SelectOption value={form.timeZone}>{form.timeZone}</SelectOption>
            )}
            {TIME_ZONES.map(([zone, label]) => (
              <SelectOption key={zone} value={zone}>
                {label === zone ? label : `${label} · ${zone}`}
              </SelectOption>
            ))}
          </Select>
          <Input
            label="Moneda operativa"
            value={form.currency === 'PEN' ? 'PEN · Sol peruano' : form.currency}
            disabled
            error={errors.currency}
          />
          <Input
            label="IGV incluido (%)"
            type="number"
            min={0}
            max={100}
            step={0.01}
            value={Number((form.taxRate * 100).toFixed(2))}
            error={errors.taxRate}
            onChange={(event) => changeField('taxRate', Number(event.target.value) / 100)}
          />
          <Input
            label="Comisión de plataforma (%)"
            type="number"
            min={0}
            max={100}
            step={0.01}
            value={Number((form.platformCommissionRate * 100).toFixed(2))}
            error={errors.platformCommissionRate}
            hint="Se aplica a nuevos cobros."
            onChange={(event) =>
              changeField('platformCommissionRate', Number(event.target.value) / 100)
            }
          />
        </FormGrid>
        <Button
          className="mt-4 w-full sm:w-auto"
          variant="outline"
          component={Link}
          to={ROUTES.adminCoverage}
          sx={{ whiteSpace: 'normal' }}
        >
          Gestionar horarios por sucursal
        </Button>
      </FormSection>
    </SettingsEditorForm>
  );
}
