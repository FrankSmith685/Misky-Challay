import { useState, type FormEvent, type ReactNode } from 'react';
import Box from '@mui/material/Box';
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  MapPin,
  Phone,
  Settings2,
  Store,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@components/ui/Button';
import { Input } from '@components/ui/Input';
import { Modal } from '@components/ui/Modal';
import { Select, SelectOption } from '@components/ui/Select';
import { Switch } from '@components/ui/Switch';
import { cn } from '@lib/cn';
import { AddressAutocomplete } from '@features/geo/components/AddressAutocomplete';
import { AddressMapPicker } from '@features/geo/components/AddressMapPicker';
import type { AddressSuggestion } from '@features/geo/types';
import { getApiErrorMessage } from '@services/api/client';
import {
  commercialApi,
  type AdminBranch,
  type Coverage,
} from '../services/commercialAdmin.service';

const provisionalAddress = (value: string) =>
  /^direcci[oó]n exacta pendiente de confirmar$/i.test(value.trim());

const outsideLocationMessage = (address: AddressSuggestion, cityName?: string) => {
  const area = [address.district, address.province ?? address.city]
    .filter(Boolean)
    .filter((entry, index, all) => all.indexOf(entry) === index)
    .join(', ');
  return `La ubicación detectada${area ? ` (${area})` : ''} está fuera de los distritos operativos de ${cityName ?? 'esta ciudad'}. Elige el distrito del local y busca su dirección.`;
};

function EditorSection({
  title,
  description,
  icon: Icon,
  children,
  className,
  aside,
}: {
  title: string;
  description?: string;
  icon: LucideIcon;
  children: ReactNode;
  className?: string;
  aside?: ReactNode;
}) {
  return (
    <section
      className={cn('min-w-0 rounded-card border border-line bg-white p-4 sm:p-5', className)}
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-card bg-brand-50 text-brand-700">
            <Icon className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 pt-0.5">
            <h3 className="text-sm font-extrabold text-ink">{title}</h3>
            {description && (
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">{description}</p>
            )}
          </div>
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function BranchEditor({
  branch,
  districts,
  cityName,
  onClose,
  onSaved,
}: {
  branch: AdminBranch;
  districts: Coverage['districts'];
  cityName?: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const isProvisional = provisionalAddress(branch.addressLine);
  const originalAddress = isProvisional ? '' : branch.addressLine;
  const originalLatitude =
    isProvisional || branch.latitude == null ? null : Number(branch.latitude);
  const originalLongitude =
    isProvisional || branch.longitude == null ? null : Number(branch.longitude);
  const [form, setForm] = useState({
    name: branch.name,
    addressLine: originalAddress,
    phone: branch.phone ?? '',
    prepMinutes: String(branch.prepMinutes),
    districtId: branch.districtId,
    latitude: originalLatitude,
    longitude: originalLongitude,
    acceptsPickup: branch.acceptsPickup,
    acceptsDelivery: branch.acceptsDelivery,
    isActive: branch.isActive,
  });
  const [confirmed, setConfirmed] = useState(
    !isProvisional &&
      branch.latitude != null &&
      branch.longitude != null &&
      branch.districtId != null,
  );
  const [resolved, setResolved] = useState<AddressSuggestion | null>(null);
  const [resolving, setResolving] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const cityDistricts = districts.filter((district) => district.cityId === branch.cityId);
  const district = cityDistricts.find((entry) => entry.id === form.districtId);
  const outsideDistrict = resolved && !district ? resolved : null;
  const locationError = outsideDistrict ? outsideLocationMessage(outsideDistrict, cityName) : '';
  const locationChanged =
    form.addressLine !== originalAddress ||
    form.districtId !== branch.districtId ||
    form.latitude !== originalLatitude ||
    form.longitude !== originalLongitude;
  const isDirty =
    locationChanged ||
    form.name !== branch.name ||
    form.phone !== (branch.phone ?? '') ||
    form.prepMinutes !== String(branch.prepMinutes) ||
    form.isActive !== branch.isActive ||
    form.acceptsPickup !== branch.acceptsPickup ||
    form.acceptsDelivery !== branch.acceptsDelivery;
  const validPrepMinutes =
    Number.isInteger(Number(form.prepMinutes)) &&
    Number(form.prepMinutes) >= 1 &&
    Number(form.prepMinutes) <= 240;
  const pickupReady = form.isActive && form.acceptsPickup && confirmed;

  const applyAddress = (address: AddressSuggestion) => {
    const matched = cityDistricts.find((entry) =>
      address.ubigeoCode
        ? entry.ubigeoCode === address.ubigeoCode
        : entry.id === address.districtId,
    );
    const valid = Boolean(matched && address.latitude != null && address.longitude != null);
    setResolved(address);
    setConfirmed(valid);
    setError(
      !matched
        ? outsideLocationMessage(address, cityName)
        : valid
          ? ''
          : 'Marca la entrada del local en el mapa para confirmar su ubicación.',
    );
    setForm((current) => ({
      ...current,
      addressLine: address.line1,
      districtId: matched?.id ?? null,
      latitude: address.latitude,
      longitude: address.longitude,
    }));
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || resolving || !isDirty) return;
    setSubmitted(true);
    setError('');
    if (locationError) {
      setError(locationError);
      return;
    }
    if (form.name.trim().length < 3) {
      setError('El nombre comercial debe tener al menos 3 caracteres.');
      document.getElementById('branch-commercial-name')?.focus();
      return;
    }
    if (form.acceptsPickup && (!form.addressLine.trim() || provisionalAddress(form.addressLine))) {
      setError('Completa la dirección real del local antes de habilitar el recojo.');
      return;
    }
    if (locationChanged && form.addressLine.trim().length < 5) {
      setError('Completa la dirección del local.');
      return;
    }
    if (
      (locationChanged || form.acceptsPickup) &&
      (!confirmed || !district || form.latitude == null || form.longitude == null)
    ) {
      setError('Elige una dirección de la lista o confirma la entrada del local en el mapa.');
      return;
    }
    const prepMinutes = Number(form.prepMinutes);
    if (!validPrepMinutes) {
      setError('La preparación debe ser un número entero entre 1 y 240 minutos.');
      document.getElementById('branch-preparation-minutes')?.focus();
      return;
    }
    setSaving(true);
    try {
      await commercialApi.updateBranch(branch.id, {
        name: form.name.trim(),
        phone: form.phone.trim() || null,
        prepMinutes,
        acceptsPickup: form.acceptsPickup,
        acceptsDelivery: form.acceptsDelivery,
        isActive: form.isActive,
        ...(locationChanged
          ? {
              addressLine: form.addressLine.trim(),
              districtId: form.districtId,
              latitude: form.latitude,
              longitude: form.longitude,
            }
          : {}),
        expectedVersion: branch.version,
      });
      await onSaved();
    } catch (requestError) {
      setError(getApiErrorMessage(requestError));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen
      title="Editar sucursal"
      description={branch.name}
      icon={Store}
      maxWidth="lg"
      fullScreenAt="md"
      contentLayout="sections"
      density="compact"
      tone="neutral"
      headerAside={
        <div className="hidden items-center gap-2 sm:flex">
          {cityName && (
            <span className="rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink-muted">
              {cityName}
            </span>
          )}
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold',
              form.isActive ? 'bg-brand-100 text-brand-800' : 'bg-surface-muted text-ink-muted',
            )}
          >
            <span
              className={cn(
                'size-1.5 rounded-full',
                form.isActive ? 'bg-brand-600' : 'bg-slate-400',
              )}
            />
            {form.isActive ? 'Activa' : 'Inactiva'}
          </span>
        </div>
      }
      disableBackdropClose
      onClose={() => {
        if (!saving) onClose();
      }}
      actions={
        <div className="w-full space-y-3">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-card border border-red-200 bg-red-50 p-3 text-sm leading-relaxed text-red-800"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <p>{error}</p>
            </div>
          )}
          <div className="flex items-center justify-between gap-4">
            <p
              className="hidden items-center gap-2 text-xs text-ink-muted sm:flex"
              aria-live="polite"
            >
              <span
                className={cn('size-1.5 rounded-full', isDirty ? 'bg-accent-500' : 'bg-slate-300')}
              />
              {saving
                ? 'Guardando cambios…'
                : isDirty
                  ? 'Cambios sin guardar'
                  : 'Sin cambios pendientes'}
            </p>
            <div className="grid w-full grid-cols-[auto_minmax(0,1fr)] gap-3 sm:flex sm:w-auto">
              <Button variant="outline" disabled={saving} onClick={onClose}>
                Cancelar
              </Button>
              <Button
                type="submit"
                form="branch-edit-form"
                isLoading={saving}
                disabled={resolving || !isDirty}
              >
                Guardar sucursal
              </Button>
            </div>
          </div>
        </div>
      }
    >
      <form
        id="branch-edit-form"
        data-ui-field-layout="stacked"
        onSubmit={save}
        noValidate
        className="grid min-w-0 grid-cols-1 items-start gap-4 pt-4 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:grid-rows-[min-content_1fr] lg:gap-5"
      >
        <EditorSection
          title="Datos del local"
          icon={Store}
          className="lg:col-start-1 lg:row-start-1"
        >
          <div className="grid min-w-0 gap-4">
            <Input
              id="branch-commercial-name"
              label="Nombre comercial"
              maxLength={100}
              value={form.name}
              disabled={saving}
              error={
                submitted && form.name.trim().length < 3
                  ? 'Escribe al menos 3 caracteres.'
                  : undefined
              }
              onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
            />
            <div className="grid min-w-0 grid-cols-1 gap-4 min-[360px]:grid-cols-2">
              <Input
                label="Teléfono (opcional)"
                type="tel"
                autoComplete="tel"
                maxLength={30}
                value={form.phone}
                disabled={saving}
                startAdornment={<Phone className="size-4" />}
                onChange={(event) =>
                  setForm((current) => ({ ...current, phone: event.target.value }))
                }
              />
              <Input
                id="branch-preparation-minutes"
                label="Preparación (min)"
                type="number"
                min={1}
                max={240}
                step={1}
                value={form.prepMinutes}
                disabled={saving}
                startAdornment={<Clock3 className="size-4" />}
                error={submitted && !validPrepMinutes ? 'Entre 1 y 240 minutos.' : undefined}
                onChange={(event) =>
                  setForm((current) => ({ ...current, prepMinutes: event.target.value }))
                }
              />
            </div>
          </div>
        </EditorSection>
        <EditorSection
          className="lg:col-start-2 lg:row-start-1 lg:row-span-2"
          title="Dirección y ubicación"
          icon={MapPin}
          aside={
            <span
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-bold',
                outsideDistrict
                  ? 'bg-red-50 text-red-700'
                  : confirmed
                    ? 'bg-brand-50 text-brand-800'
                    : 'bg-surface-muted text-ink-muted',
              )}
            >
              {confirmed ? <CheckCircle2 className="size-3.5" /> : <MapPin className="size-3.5" />}
              {outsideDistrict ? 'Fuera de zona' : confirmed ? 'Confirmada' : 'Por confirmar'}
            </span>
          }
        >
          <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
            <Select
              label="Distrito operativo"
              value={
                outsideDistrict
                  ? 'unsupported'
                  : form.districtId == null
                    ? ''
                    : String(form.districtId)
              }
              disabled={saving || resolving}
              onChange={(event) => {
                setConfirmed(false);
                setResolved(null);
                setError('');
                setForm((current) => ({
                  ...current,
                  districtId: event.target.value ? Number(event.target.value) : null,
                  addressLine: '',
                  latitude: null,
                  longitude: null,
                }));
              }}
            >
              <SelectOption value="" disabled>
                Elige el distrito
              </SelectOption>
              {outsideDistrict && (
                <SelectOption value="unsupported" disabled>
                  {outsideDistrict.district ?? 'Distrito detectado'} · fuera de {cityName ?? 'zona'}
                </SelectOption>
              )}
              {cityDistricts.map((entry) => (
                <SelectOption key={entry.id} value={String(entry.id)}>
                  {entry.name}
                </SelectOption>
              ))}
            </Select>
            <AddressAutocomplete
              size="small"
              label="Dirección del local"
              value={form.addressLine}
              cityId={branch.cityId}
              cityName={cityName}
              districtId={form.districtId}
              districtName={district?.name}
              ubigeoCode={district?.ubigeoCode}
              disabled={saving || resolving}
              onSelect={applyAddress}
              onChange={(addressLine) => {
                setConfirmed(false);
                setResolved(null);
                setError('');
                setForm((current) => ({
                  ...current,
                  addressLine,
                  latitude: null,
                  longitude: null,
                }));
              }}
            />
          </div>
          <p
            role="status"
            className={cn(
              'mt-3 flex items-start gap-2 text-xs leading-relaxed',
              outsideDistrict
                ? 'text-red-700'
                : confirmed
                  ? 'font-semibold text-brand-800'
                  : 'text-ink-muted',
            )}
          >
            {confirmed ? (
              <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
            )}
            {confirmed
              ? 'Ubicación del local confirmada.'
              : outsideDistrict
                ? 'Elige un distrito operativo para corregir la dirección.'
                : resolving
                  ? 'Identificando la dirección…'
                  : 'Busca la dirección real y marca la entrada del local.'}
          </p>
          <div className="mt-4 min-w-0 border-t border-line pt-3">
            <AddressMapPicker
              fillAvailableSpace
              compactControls
              allowContextFallback={false}
              value={
                form.latitude != null && form.longitude != null
                  ? { latitude: form.latitude, longitude: form.longitude }
                  : null
              }
              cityId={branch.cityId}
              cityName={cityName}
              districtId={form.districtId}
              districtName={district?.name}
              address={resolved}
              selectionConfirmed={confirmed}
              onChange={(position) => {
                setConfirmed(false);
                setResolved(null);
                setError('');
                setForm((current) => ({
                  ...current,
                  addressLine: '',
                  districtId: null,
                  ...position,
                }));
              }}
              onAddressResolved={applyAddress}
              onAddressResolutionFailed={() => setConfirmed(false)}
              onResolvingChange={setResolving}
            />
          </div>
          <p className="mt-3 text-xs leading-relaxed text-ink-muted">
            Arrastra el pin hasta la puerta. Usa «Mi ubicación» solo si estás en el local.
          </p>
        </EditorSection>
        <EditorSection
          title="Servicios disponibles"
          icon={Settings2}
          className="lg:col-start-1 lg:row-start-2"
        >
          <Box
            className="grid gap-2.5"
            sx={{
              '& .MuiSwitch-thumb': { bgcolor: 'common.white' },
              '& .MuiSwitch-track': { borderRadius: '999px' },
              '& .MuiSwitch-root': { flexShrink: 0 },
            }}
          >
            <Switch
              label="Sucursal activa"
              description="Disponible para operar."
              checked={form.isActive}
              disabled={saving}
              onChange={(isActive) => setForm((current) => ({ ...current, isActive }))}
            />
            <Switch
              label="Recojo en local"
              description={
                confirmed
                  ? 'El cliente recoge en esta dirección.'
                  : 'Necesita una dirección confirmada.'
              }
              checked={form.acceptsPickup}
              disabled={saving}
              onChange={(acceptsPickup) => setForm((current) => ({ ...current, acceptsPickup }))}
            />
            <Switch
              label="Delivery"
              description="Despacho de pedidos a domicilio."
              checked={form.acceptsDelivery}
              disabled={saving}
              onChange={(acceptsDelivery) =>
                setForm((current) => ({ ...current, acceptsDelivery }))
              }
            />
          </Box>
          {form.acceptsPickup && (
            <div
              className={cn(
                'mt-3 flex items-start gap-2.5 rounded-card p-3 text-xs leading-relaxed',
                pickupReady ? 'bg-brand-50 text-brand-800' : 'bg-accent-50 text-accent-800',
              )}
            >
              {pickupReady ? (
                <Store className="mt-0.5 size-4 shrink-0" />
              ) : (
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
              )}
              <p>
                {pickupReady
                  ? 'El local estará disponible para recojo al guardar.'
                  : !form.isActive
                    ? 'Activa la sucursal para mostrar el recojo.'
                    : 'Confirma la dirección antes de guardar el recojo.'}
              </p>
            </div>
          )}
        </EditorSection>
      </form>
    </Modal>
  );
}
