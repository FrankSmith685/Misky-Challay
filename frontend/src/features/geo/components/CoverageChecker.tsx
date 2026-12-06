import { useEffect, useId, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Map,
  MapPin,
  Navigation,
  Search,
  Store,
} from 'lucide-react';
import axios from 'axios';
import useMediaQuery from '@mui/material/useMediaQuery';
import toast from '@components/mui/MuiToast';
import { Button } from '@components/ui/Button';
import { FormSection } from '@components/ui/FormSection';
import { Input } from '@components/ui/Input';
import { useAppSelector } from '@app/hooks';
import { useAppState, type SelectedAddress } from '@context/AppStateContext';
import { getApiErrorMessage } from '@services/api/client';
import { trackUxEvent } from '@services/analytics';
import { accountApi } from '@features/account/services/account.service';
import { geoApi } from '../services/geo.service';
import { DELIVERY_REFERENCE_MAX_LENGTH } from '../utils/deliveryAddress';
import type { Address, AddressSuggestion, CoverageResult, District } from '../types';
import { AddressAutocomplete } from './AddressAutocomplete';
import { AddressMapPicker, type MapPosition } from './AddressMapPicker';
import { CoverageProgress } from './CoverageProgress';
import { CoverageResultCard } from './CoverageResultCard';
import './coverage-checker.css';
import {
  PeruLocationSelector,
  type PeruLocationSelection,
  type PeruLocationValue,
} from './PeruLocationSelector';

interface CoverageCheckerProps {
  /** Se llama cuando el cliente confirma una dirección con cobertura. */
  onConfirmed?: () => void;
  /** Acción posterior para llevar al cliente al siguiente paso de compra. */
  onContinue?: () => void;
  /** Solicita la ubicación al abrirse desde el CTA de checkout. */
  autoLocateOnOpen?: boolean;
}

type MobileCoverageStep = 1 | 2 | 3;

/**
 * Verificador guiado de cobertura. El backend sigue siendo la fuente de verdad;
 * este componente organiza la captura, representa el resultado y guarda el
 * contexto de compra confirmado.
 */
export const CoverageChecker = ({ onConfirmed, onContinue, autoLocateOnOpen = false }: CoverageCheckerProps) => {
  const {
    cityId,
    deliveryType,
    pickupBranch,
    setCity,
    setDeliveryType,
    selectDelivery,
    selectPickup,
  } = useAppState();
  const isAuthenticated = useAppSelector((state) => state.auth.isAuthenticated);
  const isMobileViewport = useMediaQuery('(max-width: 767px)', { noSsr: true });

  const [operationalDistricts, setOperationalDistricts] = useState<District[]>([]);
  const [location, setLocation] = useState<PeruLocationValue>({
    departmentCode: '15',
    provinceCode: '1501',
    districtCode: '150101',
  });
  const [geography, setGeography] = useState<PeruLocationSelection>({
    department: null,
    province: null,
    district: null,
  });
  const [line1, setLine1] = useState('');
  const [houseNumber, setHouseNumber] = useState('');
  const [unit, setUnit] = useState('');
  const [reference, setReference] = useState('');
  const [position, setPosition] = useState<MapPosition | null>(null);
  const [resolvedLocation, setResolvedLocation] = useState<AddressSuggestion | null>(null);
  const [result, setResult] = useState<CoverageResult | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isResolvingPin, setIsResolvingPin] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [locationError, setLocationError] = useState('');
  const [locationActionError, setLocationActionError] = useState('');
  const [checkError, setCheckError] = useState('');
  const [mobileStep, setMobileStep] = useState<MobileCoverageStep>(1);
  const [showZoneFields, setShowZoneFields] = useState(false);
  const zoneFieldsId = useId();

  const formRef = useRef<HTMLDivElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  const isAddressSynchronized = Boolean(
    resolvedLocation?.ubigeoCode &&
      resolvedLocation.ubigeoCode === location.districtCode &&
      resolvedLocation.latitude != null &&
      resolvedLocation.longitude != null &&
      position &&
      Math.abs(resolvedLocation.latitude - position.latitude) < 0.000001 &&
      Math.abs(resolvedLocation.longitude - position.longitude) < 0.000001,
  );
  const hasGeocodedHouseNumber = resolvedLocation?.hasHouseNumber === true;
  const enteredHouseNumber = houseNumber.trim();
  const houseNumberIsValid = !enteredHouseNumber || /^\d{1,6}[a-zA-Z]?(?:[-/]\d{1,6}[a-zA-Z]?)?$/.test(enteredHouseNumber);
  const deliveryReference = [unit.trim() ? `Departamento/piso: ${unit.trim()}` : '', reference.trim()].filter(Boolean).join(' · ');
  const referenceIsValid = deliveryReference.length <= DELIVERY_REFERENCE_MAX_LENGTH;
  const deliveryLine1 = [line1.trim(), !hasGeocodedHouseNumber && houseNumberIsValid ? enteredHouseNumber : '']
    .filter(Boolean)
    .join(' ');
  const progressSteps = [
    { label: 'Zona', ready: location.districtCode !== '' },
    { label: 'Dirección', ready: line1.trim().length >= 5 && houseNumberIsValid && referenceIsValid },
    { label: 'Punto exacto', ready: isAddressSynchronized },
  ];
  const isReady = progressSteps.every((step) => step.ready) && !isResolvingPin;
  const mobileStepReady = mobileStep === 1
    ? Boolean(location.districtCode)
    : mobileStep === 2
      ? line1.trim().length >= 5 && houseNumberIsValid && referenceIsValid
      : isReady;

  const operationalDistrict = operationalDistricts.find(
    (item) => item.ubigeoCode === location.districtCode,
  );
  const selectedDepartmentName = geography.department?.code === location.departmentCode
    ? geography.department.name
    : undefined;
  const selectedProvinceName = geography.province?.code === location.provinceCode
    ? geography.province.name
    : undefined;
  const selectedDistrictName = geography.district?.code === location.districtCode
    ? geography.district.name
    : undefined;
  const activeDepartmentName = isAddressSynchronized
    ? resolvedLocation?.region ?? undefined
    : selectedDepartmentName;
  const activeProvinceName = isAddressSynchronized
    ? resolvedLocation?.province ?? undefined
    : selectedProvinceName;
  const activeDistrictName = isAddressSynchronized
    ? resolvedLocation?.district ?? undefined
    : selectedDistrictName;
  const addressLabel = [deliveryLine1, activeDistrictName, activeProvinceName]
    .filter(Boolean)
    .join(', ');
  const zoneSummary = activeDistrictName && activeProvinceName && activeDepartmentName
    ? [...new Set([activeDistrictName, activeProvinceName, activeDepartmentName])].join(' · ')
    : location.departmentCode === '15' && location.provinceCode === '1501' && location.districtCode === '150101'
      ? 'Lima'
      : 'Selecciona tu zona';

  const nextRequirement = (() => {
    if (!location.districtCode) return 'Selecciona departamento, provincia y distrito de entrega.';
    if (line1.trim().length < 5) return 'Ahora escribe y selecciona la dirección.';
    if (!houseNumberIsValid) return 'Escribe un número de puerta válido, por ejemplo 123 o 123A.';
    if (!referenceIsValid) return 'El departamento/piso y la referencia juntos admiten hasta 200 caracteres.';
    if (!position) return 'Toca el mapa para marcar la entrada exacta.';
    if (isResolvingPin) return 'Estamos sincronizando la dirección con el pin.';
    if (!isAddressSynchronized) return 'Ajusta el pin para confirmar la zona administrativa correcta.';
    return 'Todo listo para comprobar si llegamos a tu dirección.';
  })();

  const resetAddressFields = () => {
    setLine1('');
    setHouseNumber('');
    setUnit('');
    setReference('');
    setPosition(null);
    setResolvedLocation(null);
    setResult(null);
    setCheckError('');
  };

  const selectLocation = (next: PeruLocationValue) => {
    setLocation(next);
    resetAddressFields();
    setMobileStep(1);
    setShowZoneFields(true);
  };

  const applyResolvedAddress = (address: AddressSuggestion) => {
    const resolvedUbigeo = address.ubigeoCode ?? operationalDistricts.find(
      (district) => district.id === address.districtId,
    )?.ubigeoCode ?? null;
    const synchronizedAddress = resolvedUbigeo === address.ubigeoCode
      ? address
      : { ...address, ubigeoCode: resolvedUbigeo };

    setLine1(address.line1);
    if (address.hasHouseNumber) setHouseNumber('');
    if (resolvedUbigeo) {
      setLocation({
        departmentCode: resolvedUbigeo.slice(0, 2),
        provinceCode: resolvedUbigeo.slice(0, 4),
        districtCode: resolvedUbigeo,
      });
    } else {
      // A new pin without a verified UBIGEO must not inherit the old district.
      setLocation((current) => ({ ...current, districtCode: '' }));
    }
    setResolvedLocation(synchronizedAddress);
    setResult(null);
    setCheckError('');
    if (address.latitude != null && address.longitude != null) {
      setPosition({
        latitude: address.latitude,
        longitude: address.longitude,
      });
    }
  };

  const requestCurrentLocation = () => {
    if (!navigator.geolocation) {
      setLocationActionError('Tu navegador no permite obtener la ubicación. Puedes continuar escribiendo la dirección o marcarla en el mapa.');
      return;
    }

    setIsLocating(true);
    setLocationActionError('');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        void geoApi.reverseAddress({ latitude: coords.latitude, longitude: coords.longitude })
          .then((resolved) => {
            if (!resolved || !resolved.ubigeoCode) {
              setLocationActionError('No pudimos identificar tu zona desde las coordenadas. Elige la zona manualmente para continuar.');
              setPosition({ latitude: coords.latitude, longitude: coords.longitude });
              setMobileStep(1);
              return;
            }
            applyResolvedAddress(resolved);
            setShowZoneFields(false);
            setMobileStep(3);
          })
          .catch(() => {
            setLocationActionError('No pudimos convertir tu ubicación en una dirección. Puedes continuar con la búsqueda manual.');
          })
          .finally(() => setIsLocating(false));
      },
      () => {
        setLocationActionError('No pudimos acceder a tu ubicación. Puedes continuar con la búsqueda manual o marcar el punto en el mapa.');
        setIsLocating(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  };

  useEffect(() => {
    if (!autoLocateOnOpen) return;
    requestCurrentLocation();
    // La solicitud solo se dispara al abrir el modal desde el CTA explícito.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoLocateOnOpen]);

  useEffect(() => {
    setLocationError('');
    geoApi
      .getCities()
      .then(async (cities) => {
        const districtGroups = await Promise.all(
          cities.map((city) => geoApi.getDistricts(city.id)),
        );
        setOperationalDistricts(districtGroups.flat());
      })
      .catch((error) => {
        const message = getApiErrorMessage(error);
        setLocationError(message);
        toast.error(message);
      })
    // El catálogo geográfico nacional funciona aunque no exista una sede en la zona.
  }, []);

  useEffect(() => {
    if (deliveryType === 'PICKUP') return;
    const nextCityId = operationalDistrict?.cityId ?? null;
    if (cityId !== nextCityId) setCity(nextCityId);
  }, [cityId, deliveryType, operationalDistrict, setCity]);

  const handleCheck = async () => {
    if (!isReady || !position) {
      toast.error(nextRequirement);
      return;
    }

    setMobileStep(3);
    setIsChecking(true);
    setCheckError('');
    try {
      const coverage = await geoApi.checkCoverage({
        cityId: operationalDistrict?.cityId,
        districtId: operationalDistrict?.id,
        latitude: position.latitude,
        longitude: position.longitude,
      });
      setResult(coverage);
      void trackUxEvent(coverage.covered ? 'COVERAGE_SUCCESS' : 'COVERAGE_FAIL', {
        districtId: operationalDistrict?.id ?? null,
        ubigeoCode: location.districtCode,
        reason: coverage.reason?.slice(0, 120) ?? null,
      });
      window.setTimeout(
        () => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
        80,
      );
    } catch (error) {
      const message = getApiErrorMessage(error);
      void trackUxEvent('COVERAGE_ERROR', { message: message.slice(0, 120) });
      setCheckError(
        axios.isAxiosError(error) && (error.response?.status ?? 0) >= 500
          ? 'No pudimos consultar la cobertura. Los datos siguen en este formulario; vuelve a intentarlo más tarde.'
          : message,
      );
    } finally {
      setIsChecking(false);
    }
  };

  const advanceMobileStep = () => {
    if (mobileStep === 1) {
      if (!location.districtCode) {
        toast.error('Selecciona departamento, provincia y distrito para continuar.');
        return;
      }
      setMobileStep(2);
      setShowZoneFields(false);
      return;
    }

    if (mobileStep === 2) {
      if (line1.trim().length < 5) {
        toast.error('Escribe y selecciona tu dirección para continuar.');
        return;
      }
      if (!houseNumberIsValid || !referenceIsValid) {
        toast.error(nextRequirement);
        return;
      }
      setMobileStep(3);
      return;
    }

    void handleCheck();
  };

  /**
   * La direccion confirmada aqui entra en la libreta del cliente identificado.
   * Sin esto solo existia en el localStorage de este navegador: al entrar desde
   * otro equipo no habia nada que recuperar.
   *
   * Se reutiliza la fila existente si ya guardo este mismo punto (~11 m), para no
   * llenarle la libreta de copias cada vez que reconfirma la misma entrada.
   */
  const persistToAddressBook = async (selected: SelectedAddress): Promise<Address | null> => {
    try {
      const existing = await accountApi.listAddresses();
      const duplicate = existing.find(
        (saved) =>
          saved.line1.trim().toLowerCase() === selected.line1.trim().toLowerCase() &&
          (saved.reference ?? '').trim().toLowerCase() === (selected.reference ?? '').trim().toLowerCase() &&
          saved.latitude != null &&
          saved.longitude != null &&
          selected.latitude != null &&
          selected.longitude != null &&
          Math.abs(Number(saved.latitude) - selected.latitude) < 0.0001 &&
          Math.abs(Number(saved.longitude) - selected.longitude) < 0.0001,
      );
      if (duplicate) return duplicate;

      return await accountApi.createAddress({
        label: selected.label.slice(0, 50),
        line1: selected.line1,
        reference: selected.reference,
        districtId: selected.districtId ?? null,
        ubigeoCode: location.districtCode || null,
        departmentName: activeDepartmentName ?? null,
        provinceName: activeProvinceName ?? null,
        districtName: activeDistrictName ?? null,
        latitude: selected.latitude ?? null,
        longitude: selected.longitude ?? null,
        // La primera direccion se vuelve la principal: es la que se propondra
        // cuando entre desde un navegador sin contexto guardado.
        isDefault: existing.length === 0,
      });
    } catch {
      // Guardar en la libreta es una comodidad, no puede impedirle pedir.
      return null;
    }
  };

  const handleConfirm = async () => {
    if (!isReady || !result?.covered || !result.branch || isConfirming) return;

    const selected: SelectedAddress = {
      label: activeDistrictName ?? 'Mi dirección',
      line1: deliveryLine1 || (activeDistrictName ?? ''),
      districtId: operationalDistrict?.id,
      latitude: position?.latitude,
      longitude: position?.longitude,
      hasHouseNumber: hasGeocodedHouseNumber || Boolean(enteredHouseNumber),
      reference: deliveryReference || undefined,
    };

    setIsConfirming(true);
    const saved = isAuthenticated ? await persistToAddressBook(selected) : null;
    setIsConfirming(false);

    selectDelivery({ ...selected, id: saved?.id }, result.branch.id);
    toast.success(isAuthenticated ? `Te atiende ${result.branch.name}` : `Dirección lista. Te atiende ${result.branch.name}`);
    onConfirmed?.();
    onContinue?.();
  };

  const handlePickup = () => {
    if (!result?.nearestPickup) return;

    selectPickup({
      id: result.nearestPickup.id,
      name: result.nearestPickup.name,
      addressLine: result.nearestPickup.addressLine,
      distanceKm: result.nearestPickup.distanceKm,
    });
    toast.success(`Recojo seleccionado en ${result.nearestPickup.name}`);
    onConfirmed?.();
    onContinue?.();
  };

  const handleEdit = () => {
    setResult(null);
    setMobileStep(3);
    window.setTimeout(
      () => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
      40,
    );
  };

  if (deliveryType === 'PICKUP' && pickupBranch) {
    return (
      <section
        role="status"
        aria-live="polite"
        className="grid gap-4 rounded-card border border-brand-200 bg-gradient-to-br from-brand-50 to-white p-5 shadow-e2 sm:p-6"
      >
        <div className="flex items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-card bg-brand-700 text-white">
            <Store className="size-5" />
          </span>
          <div>
            <p className="text-label font-extrabold uppercase tracking-[.14em] text-brand-700">
              Recojo confirmado
            </p>
            <h3 className="mt-1 text-lg font-black text-ink">{pickupBranch.name}</h3>
            <p className="mt-1 flex items-start gap-1.5 text-sm text-ink-muted">
              <MapPin className="mt-0.5 size-4 shrink-0" />
              {pickupBranch.addressLine}
            </p>
            {pickupBranch.distanceKm != null && (
              <p className="mt-1 text-xs font-semibold text-brand-800">
                A {pickupBranch.distanceKm} km del punto que consultaste
              </p>
            )}
          </div>
        </div>

        <div data-testid="pickup-no-address-notice" className="rounded-card border border-brand-100 bg-white px-4 py-3">
          <p className="flex items-center gap-2 text-sm font-bold text-brand-900">
            <CheckCircle2 className="size-4" /> No necesitas elegir una dirección de entrega.
          </p>
          <p className="mt-1 text-xs leading-5 text-ink-muted">
            Tu pedido quedará asociado directamente a este local para recogerlo en el taller.
          </p>
        </div>

        <Button className="w-fit" variant="outline" onClick={() => setDeliveryType('DELIVERY')}>
          Cambiar local o usar delivery
        </Button>
      </section>
    );
  }

  return (
    <div
      ref={formRef}
      className="coverage-checker grid min-w-0 grid-cols-1 gap-4 sm:gap-5"
      data-mobile-step={mobileStep}
      data-zone-expanded={showZoneFields || isAddressSynchronized ? 'true' : 'false'}
    >
      <div>
        <div className="flex flex-col gap-2.5 md:flex-row md:flex-wrap md:items-center md:justify-between md:gap-4">
          <CoverageProgress
            steps={progressSteps}
            activeStep={mobileStep}
            onStepClick={(step) => {
              setMobileStep(step as MobileCoverageStep);
              if (step === 1) setShowZoneFields(false);
            }}
          />
          <Button
            type="button"
            variant="outline"
            className="w-full md:w-auto"
            leftIcon={<Navigation className="size-4" aria-hidden="true" />}
            isLoading={isLocating}
            onClick={requestCurrentLocation}
          >
            Usar mi ubicación actual
          </Button>
        </div>
        {locationActionError && (
          <p role="alert" className="mt-2 text-xs leading-5 text-amber-900">{locationActionError}</p>
        )}
      </div>

      {locationError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-card border border-red-200 bg-red-50 p-4 text-xs leading-5 text-red-800"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>
            <strong className="block">No pudimos cargar las ubicaciones</strong>
            {locationError}
          </span>
        </div>
      )}

      <div className="grid min-w-0 grid-cols-1 items-start gap-4 lg:grid-cols-2 lg:gap-5">
        <div className="coverage-checker__address-fields grid min-w-0 grid-cols-1 content-start gap-4 lg:gap-5">
          <div data-mobile-step-panel="1">
          <FormSection
            title={isAddressSynchronized ? 'Ubicación confirmada' : 'Elige tu zona'}
            description={
              isAddressSynchronized
                ? 'Distrito identificado en el mapa.'
                : 'Selecciona el distrito donde recibirás tu pedido.'
            }
            icon={Navigation}
          >
            {!isAddressSynchronized && (
              <div className="coverage-zone-summary">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">{zoneSummary}</p>
                </div>
                <button
                  type="button"
                  className="coverage-zone-summary__edit"
                  aria-expanded={showZoneFields}
                  aria-controls={zoneFieldsId}
                  onClick={() => setShowZoneFields((expanded) => !expanded)}
                >
                  {showZoneFields ? 'Ocultar' : 'Cambiar zona'}
                </button>
              </div>
            )}
            <div id={zoneFieldsId} className="coverage-zone-fields">
            {isResolvingPin ? (
              <div
                role="status"
                className="flex items-center gap-3 rounded-card border border-brand-100 bg-brand-50/70 p-4 text-sm text-brand-900"
              >
                <span className="size-3 animate-pulse rounded-full bg-brand-600" />
                <div>
                  <p className="font-extrabold">Identificando la zona del pin…</p>
                  <p className="mt-0.5 text-xs text-brand-800">
                    Estamos verificando distrito, provincia y departamento.
                  </p>
                </div>
              </div>
            ) : isAddressSynchronized ? (
              <div className="rounded-card border border-brand-200 bg-brand-50/55 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-3">
                  <p className="flex items-center gap-2 text-xs font-extrabold text-brand-900">
                    <CheckCircle2 className="size-4" /> Zona obtenida desde las coordenadas
                  </p>
                  <span className="rounded-pill bg-white px-2.5 py-1 text-label-xs font-extrabold tracking-wide text-brand-800 ring-1 ring-brand-100">
                    UBIGEO {location.districtCode}
                  </span>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-3">
                  {[
                    ['Departamento', activeDepartmentName ?? '—'],
                    ['Provincia', activeProvinceName ?? '—'],
                    ['Distrito', activeDistrictName ?? '—'],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-card bg-white px-3 py-2.5 ring-1 ring-brand-100">
                      <p className="text-label-xs font-extrabold uppercase tracking-[.12em] text-ink-muted">
                        {label}
                      </p>
                      <p className="mt-0.5 truncate text-sm font-extrabold text-ink">{value}</p>
                    </div>
                  ))}
                </div>
                <div className="pt-3">
                  <Button size="sm" variant="ghost" onClick={resetAddressFields}>
                    Cambiar zona o dirección
                  </Button>
                </div>
              </div>
            ) : (
              <PeruLocationSelector
                value={location}
                onChange={selectLocation}
                onSelectionChange={setGeography}
              />
            )}
            </div>
          </FormSection>

          </div>
          <div data-mobile-step-panel="2">
          <FormSection
            title="Busca tu dirección"
            description="Selecciona una sugerencia o escribe tu dirección."
            icon={Search}
          >
            <AddressAutocomplete
              value={line1}
              onChange={(value) => {
                setLine1(value);
                setHouseNumber('');
                setPosition(null);
                setResolvedLocation(null);
                setResult(null);
                setCheckError('');
              }}
              onSelect={applyResolvedAddress}
              size="small"
              cityId={cityId}
              cityName={activeProvinceName}
              districtId={operationalDistrict?.id}
              districtName={activeDistrictName}
              departmentName={activeDepartmentName}
              provinceName={activeProvinceName}
              ubigeoCode={location.districtCode}
              disabled={isResolvingPin}
            />

            {!hasGeocodedHouseNumber && (
              <Input
                className="mt-3 sm:mt-5"
                label="Número de puerta (si tiene)"
                placeholder="Ej. 123 o 123A"
                value={houseNumber}
                onChange={(event) => setHouseNumber(event.target.value)}
                error={!houseNumberIsValid ? 'Escribe solo el número de puerta, por ejemplo 123 o 123A.' : undefined}
                inputMode="text"
                maxLength={15}
              />
            )}

            <div className="mt-3 grid gap-3 sm:mt-5 sm:gap-4 sm:grid-cols-2">
              <Input
                label="Dpto. / interior / piso"
                placeholder="Ej. 502, interior B"
                value={unit}
                onChange={(event) => setUnit(event.target.value)}
                autoComplete="address-line2"
                maxLength={60}
              />
              <Input
                label="Referencia para el repartidor (opcional)"
                placeholder="Puerta verde, frente al parque…"
                value={reference}
                onChange={(event) => setReference(event.target.value)}
                maxLength={DELIVERY_REFERENCE_MAX_LENGTH}
                error={!referenceIsValid ? 'El departamento/piso y la referencia juntos admiten hasta 200 caracteres.' : undefined}
              />
            </div>

          </FormSection>
          </div>
        </div>

        <div className="min-w-0" data-mobile-step-panel="3">
          <FormSection
            title="Confirma el punto exacto"
            description="Mueve el pin hasta la puerta o entrada por donde recibirás el pedido."
            icon={MapPin}
          >
            <p className="coverage-map-mobile-instruction">
              {position ? 'Arrastra el pin si necesitas ajustar la entrada.' : 'Toca el mapa para marcar la entrada.'}
            </p>
            {(!isMobileViewport || mobileStep === 3) && (
              <AddressMapPicker
              layout="embedded"
              compactControls={isMobileViewport}
              value={position}
              cityId={cityId}
              cityName={activeProvinceName}
              departmentName={activeDepartmentName}
              provinceName={activeProvinceName}
              districtId={operationalDistrict?.id}
              districtName={activeDistrictName}
              ubigeoCode={location.districtCode}
              addressLine1={line1}
              districtCenter={
                !isAddressSynchronized && geography.district?.code === location.districtCode
                  ? {
                      latitude: geography.district.latitude,
                      longitude: geography.district.longitude,
                    }
                  : null
              }
              onChange={(next) => {
                setPosition(next);
                setResult(null);
                setCheckError('');
              }}
              address={resolvedLocation}
              onAddressResolved={(address) => {
                applyResolvedAddress(address);
              }}
              onAddressResolutionFailed={() => {
                setPosition(
                  resolvedLocation?.latitude != null && resolvedLocation.longitude != null
                    ? {
                        latitude: resolvedLocation.latitude,
                        longitude: resolvedLocation.longitude,
                      }
                    : null,
                );
                setResult(null);
              }}
              onResolvingChange={setIsResolvingPin}
              visible
              coveragePolygon={result?.zone?.polygon}
              />
            )}
          </FormSection>
        </div>
      </div>

      {result && isReady ? (
        <div ref={resultRef}>
          <CoverageResultCard
            result={result}
            addressLabel={addressLabel}
            isConfirming={isConfirming}
            isAuthenticated={isAuthenticated}
            onConfirm={() => void handleConfirm()}
            onPickup={handlePickup}
            onEdit={handleEdit}
            onContinue={onContinue}
          />
        </div>
      ) : (
        <div className="coverage-checker__desktop-action grid gap-4 rounded-card border border-line bg-white p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-5">
          <div className="flex items-start gap-3 px-1 py-1">
            <span
              className={`grid size-9 shrink-0 place-items-center rounded-card ${
                checkError ? 'bg-red-50 text-red-700' : isReady ? 'bg-brand-50 text-brand-700' : 'bg-neutral-100 text-ink-muted'
              }`}
            >
              {checkError ? <AlertTriangle className="size-4" /> : isReady ? <CheckCircle2 className="size-4" /> : <Map className="size-4" />}
            </span>
            <div>
              <p className="text-xs font-extrabold text-ink">
                {checkError ? 'No pudimos comprobar la cobertura' : isReady ? 'Dirección lista para comprobar' : 'Completa tu ubicación'}
              </p>
              <p className={`mt-0.5 text-xs leading-5 ${checkError ? 'text-red-700' : 'text-ink-muted'}`} role={checkError ? 'alert' : undefined}>
                {checkError || nextRequirement}
              </p>
            </div>
          </div>
          <Button
            className="w-full sm:w-auto sm:min-w-56"
            size="lg"
            disabled={!isReady || isChecking}
            isLoading={isChecking}
            leftIcon={<MapPin className="size-4" />}
            onClick={() => void handleCheck()}
          >
            {checkError ? 'Reintentar comprobación' : 'Comprobar zona de entrega'}
          </Button>
        </div>
      )}

      {!result && (
        <div className="coverage-checker__mobile-action" role="region" aria-label="Continuar configuración">
          {mobileStep === 3 && (checkError || (position && !isReady)) && (
            <p role={checkError ? 'alert' : 'status'} className={`text-xs leading-5 ${checkError ? 'text-red-700' : 'text-ink-muted'}`}>
              {checkError || nextRequirement}
            </p>
          )}
          <Button
            size="lg"
            className="w-full"
            disabled={!mobileStepReady || (mobileStep === 3 && isChecking)}
            isLoading={mobileStep === 3 && isChecking}
            onClick={advanceMobileStep}
          >
            {mobileStep === 1
              ? 'Continuar a dirección'
              : mobileStep === 2
                ? 'Continuar al mapa'
                : checkError
                  ? 'Reintentar comprobación'
                  : isResolvingPin
                    ? 'Validando ubicación…'
                    : isReady
                      ? 'Comprobar zona de entrega'
                      : 'Selecciona la entrada'}
          </Button>
        </div>
      )}
    </div>
  );
};
