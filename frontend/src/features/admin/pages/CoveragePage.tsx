import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  Calculator,
  CalendarClock,
  CircleDollarSign,
  Download,
  History,
  MapPin,
  Moon,
  MoreHorizontal,
  Navigation,
  Pencil,
  Plus,
  Save,
  Search,
  Store,
} from 'lucide-react';
import toast from '@components/mui/MuiToast';
import { Card } from '@components/ui/Card';
import { Alert } from '@components/ui/Alert';
import { Accordion } from '@components/ui/Accordion';
import { Checkbox } from '@components/ui/Checkbox';
import { Dropdown } from '@components/ui/Dropdown';
import { ResponsiveSectionNav } from '@components/ui/ResponsiveSectionNav';
import { Badge } from '@components/ui/Badge';
import { Button } from '@components/ui/Button';
import { Input } from '@components/ui/Input';
import { Select, SelectOption } from '@components/ui/Select';
import { Modal } from '@components/ui/Modal';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { FormGrid, FormSection } from '@components/ui/FormSection';
import { EmptyState } from '@components/common/EmptyState';
import { ModuleLoader } from '@components/common/PageLoader';
import { AdminPageHeader } from '@features/admin/components/AdminPageHeader';
import { BranchEditor } from '@features/admin/components/BranchEditor';
import { LoadError } from '@components/common/LoadError';
import { getApiErrorMessage } from '@services/api/client';
import { formatCurrency, formatDate } from '@lib/format';
import { cn } from '@lib/cn';
import { usePermissions } from '@hooks/usePermissions';
import { PERM } from '@constants/permissions';
import { StatusBadge, activeStateMap } from '@components/ui/StatusBadge';
import { AddressAutocomplete } from '@features/geo/components/AddressAutocomplete';
import { AddressMapPicker } from '@features/geo/components/AddressMapPicker';
import {
  PeruLocationSelector,
  type PeruLocationSelection,
  type PeruLocationValue,
} from '@features/geo/components/PeruLocationSelector';
import {
  CoveragePolygonPicker,
  type PolygonPoint,
} from '@features/geo/components/CoveragePolygonPicker';
import { CoverageOverviewMap } from '@features/geo/components/CoverageOverviewMap';
import type { AddressSuggestion } from '@features/geo/types';
import {
  commercialApi,
  type AdminBranch,
  type AdminSchedule,
  type AdminZone,
  type Coverage,
} from '../services/commercialAdmin.service';
import { adminApi } from '../services/admin.service';
import type { AuditLogRow } from '../types';
import {
  crossesMidnight,
  isAllDaySchedule,
  isEmptySchedule,
  mergeCoverage,
  pointInPolygon,
  polygonsOverlap,
  sameEdits,
  scheduleEdits,
} from '../utils/coveragePage';

const WEEKDAYS = ['Domingo', 'Lunes', 'Martes', 'Miercoles', 'Jueves', 'Viernes', 'Sabado'];
const EMPTY_ZONE: {
  name: string;
  deliveryFee: string;
  cakeDeliveryFee: string;
  extraCoverageKm: string;
  extraFeePerKm: string;
  minimumOrder: string;
  estimatedMinutes: string;
  polygon: PolygonPoint[];
} = { name: '', deliveryFee: '6.90', cakeDeliveryFee: '0', extraCoverageKm: '0', extraFeePerKm: '0', minimumOrder: '0', estimatedMinutes: '35', polygon: [] };
const EMPTY_BRANCH: {
  name: string;
  addressLine: string;
  phone: string;
  prepMinutes: string;
  districtId: number | '';
  zoneId: number | '';
  zonePriority: string;
  latitude: number | null;
  longitude: number | null;
} = {
  name: '',
  addressLine: '',
  phone: '',
  prepMinutes: '20',
  districtId: '',
  zoneId: '',
  zonePriority: '1',
  latitude: null,
  longitude: null,
};
const LIMA_DEFAULT_LOCATION: PeruLocationValue = {
  departmentCode: '15',
  provinceCode: '1501',
  districtCode: '150101',
};
const EMPTY_GEOGRAPHY: PeruLocationSelection = { department: null, province: null, district: null };
const ZONE_DRAFT_KEY = 'verde-bowl:admin:coverage-zone-draft:v1';
const SERVER_ZONE_DRAFT_KEY = 'coverage-zone-new';
const NO_ZONE = 'none';

const localDateTime = (date: Date) =>
  new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

const COVERAGE_GROUPS = [
  { label: 'Operación territorial', items: [
    { value: 'branches', label: 'Sucursales', icon: Store },
    { value: 'zones', label: 'Zonas de entrega', icon: MapPin },
    { value: 'districts', label: 'Distritos', icon: Navigation },
  ] },
  { label: 'Consulta', items: [
    { value: 'summary', label: 'Resumen y mapa', icon: BarChart3 },
    { value: 'simulator', label: 'Simulador de tarifa', icon: Calculator },
  ] },
] as const;
const COVERAGE_SECTIONS = COVERAGE_GROUPS.flatMap(({ items }) => items.map(({ value }) => value));
const DEFAULT_SECTION = 'branches';
const BRANCH_STATUS = activeStateMap('Activa', 'Inactiva');
const ZONE_STATUS = {
  ACTIVE: { label: 'Activa', variant: 'success' },
  PAUSED: { label: 'Pausada', variant: 'warning' },
  SCHEDULED: { label: 'Programada', variant: 'brand' },
  ARCHIVED: { label: 'Archivada', variant: 'neutral' },
} as const;

/**
 * Cobertura: sucursales, horarios, zonas y distritos.
 *
 * Lo que se toca aqui cambia lo que el cliente ve al validar su direccion:
 * el costo del delivery, el pedido minimo y si su distrito tiene cobertura.
 */
const AdminCoveragePage = () => {
  const confirm = useConfirm();
  const { can } = usePermissions();
  const canWrite = can(PERM.GEO_WRITE);
  const [searchParams, setSearchParams] = useSearchParams();
  const section = COVERAGE_SECTIONS.find((value) => value === searchParams.get('tab')) ?? DEFAULT_SECTION;
  const changeSection = (value: string) => {
    if (value === section) return;
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (value === DEFAULT_SECTION) next.delete('tab');
      else next.set('tab', value);
      return next;
    }, { preventScrollReset: true });
  };

  const [data, setData] = useState<Coverage | null>(null);
  const activeZones = useMemo(() => data?.zones.filter((zone) => zone.status === 'ACTIVE') ?? [], [data?.zones]);
  const serverData = useRef<Coverage | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [setup, setSetup] = useState<'zone' | 'branch' | null>(null);
  const [editingZone, setEditingZone] = useState<AdminZone | null>(null);
  const editingZoneId = editingZone?.id ?? null;
  const [editingBranch, setEditingBranch] = useState<AdminBranch | null>(null);
  const [zoneForm, setZoneForm] = useState(EMPTY_ZONE);
  const [branchForm, setBranchForm] = useState(EMPTY_BRANCH);
  const [branchLocation, setBranchLocation] = useState<PeruLocationValue>(LIMA_DEFAULT_LOCATION);
  const [branchGeography, setBranchGeography] = useState<PeruLocationSelection>(EMPTY_GEOGRAPHY);
  const [resolvedBranchAddress, setResolvedBranchAddress] = useState<AddressSuggestion | null>(
    null,
  );
  const [isResolvingBranchPin, setIsResolvingBranchPin] = useState(false);
  const [history, setHistory] = useState<AuditLogRow[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [publishAt, setPublishAt] = useState('');
  const [districtQuery, setDistrictQuery] = useState('');
  const [districtCity, setDistrictCity] = useState('all');
  const [districtStatus, setDistrictStatus] = useState('all');
  const [quoteForm, setQuoteForm] = useState({ zoneId: '', subtotal: '50', containsCake: false, extraDeliveryFee: '0', deliveryType: 'DELIVERY' as 'DELIVERY' | 'PICKUP' | 'DINE_IN' });
  const [quotePreview, setQuotePreview] = useState<Awaited<ReturnType<typeof commercialApi.previewCoverageQuote>> | null>(null);
  const [exceptionForms, setExceptionForms] = useState<Record<number, { date: string; opensAt: string; closesAt: string; isClosed: boolean; allDay: boolean }>>({});

  const branchOperationalDistrict = data?.districts.find(
    (district) => district.ubigeoCode === branchLocation.districtCode,
  );
  const branchCity = data?.cities.find((city) => city.id === branchOperationalDistrict?.cityId);
  const branchZones =
    data?.zones.filter(
      (zone) => branchOperationalDistrict && zone.cityId === branchOperationalDistrict.cityId,
    ) ?? [];
  const selectedBranchDepartment =
    branchGeography.department?.code === branchLocation.departmentCode
      ? branchGeography.department.name
      : undefined;
  const selectedBranchProvince =
    branchGeography.province?.code === branchLocation.provinceCode
      ? branchGeography.province.name
      : undefined;
  const selectedBranchDistrict =
    branchGeography.district?.code === branchLocation.districtCode
      ? branchGeography.district.name
      : undefined;
  const isBranchAddressSynchronized = Boolean(
    resolvedBranchAddress?.ubigeoCode &&
    resolvedBranchAddress.ubigeoCode === branchLocation.districtCode &&
    resolvedBranchAddress.latitude != null &&
    resolvedBranchAddress.longitude != null &&
    branchForm.latitude != null &&
    branchForm.longitude != null &&
    Math.abs(resolvedBranchAddress.latitude - branchForm.latitude) < 0.000001 &&
    Math.abs(resolvedBranchAddress.longitude - branchForm.longitude) < 0.000001,
  );
  const activeBranchDepartment = isBranchAddressSynchronized
    ? (resolvedBranchAddress?.region ?? selectedBranchDepartment)
    : selectedBranchDepartment;
  const activeBranchProvince = isBranchAddressSynchronized
    ? (resolvedBranchAddress?.province ?? selectedBranchProvince)
    : selectedBranchProvince;
  const activeBranchDistrict = isBranchAddressSynchronized
    ? (resolvedBranchAddress?.district ?? selectedBranchDistrict)
    : selectedBranchDistrict;

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const fresh = await commercialApi.coverage();
      const previous = serverData.current;
      setData((current) => mergeCoverage(fresh, current, previous));
      serverData.current = fresh;
      adminApi
        .auditLogs('coverage_zones')
        .then(setHistory)
        .catch(() => setHistory([]));
    } catch (error) {
      setLoadError(getApiErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (setup !== 'zone' || editingZoneId !== null) return;
    const timer = window.setTimeout(
      () => localStorage.setItem(ZONE_DRAFT_KEY, JSON.stringify(zoneForm)),
      300,
    );
    return () => window.clearTimeout(timer);
  }, [zoneForm, setup, editingZoneId]);

  const openZoneCreate = async () => {
    if (busy !== null) return;
    setBusy('zone-draft-load');
    setPublishAt('');
    try {
      const serverDraft = await commercialApi.getDraft<typeof EMPTY_ZONE>(SERVER_ZONE_DRAFT_KEY);
      if (serverDraft) {
        setZoneForm({ ...EMPTY_ZONE, ...serverDraft.payload });
        setPublishAt(
          serverDraft.publishAt ? localDateTime(new Date(serverDraft.publishAt)) : '',
        );
        toast.success('Recuperamos el borrador compartido');
      } else {
        const draft = JSON.parse(localStorage.getItem(ZONE_DRAFT_KEY) ?? 'null') as
          typeof EMPTY_ZONE | null;
        setZoneForm({ ...EMPTY_ZONE, ...draft });
      }
    } catch {
      try {
        setZoneForm({ ...EMPTY_ZONE, ...JSON.parse(localStorage.getItem(ZONE_DRAFT_KEY) ?? 'null') });
      } catch {
        setZoneForm(EMPTY_ZONE);
      }
    } finally {
      setBusy(null);
    }
    setEditingZone(null);
    setSetup('zone');
  };

  const openBranchCreate = () => {
    setBranchForm(EMPTY_BRANCH);
    setBranchLocation(LIMA_DEFAULT_LOCATION);
    setBranchGeography(EMPTY_GEOGRAPHY);
    setResolvedBranchAddress(null);
    setIsResolvingBranchPin(false);
    setSetup('branch');
  };

  /**
   * La zona elegida solo vale si es de la MISMA ciudad que el distrito operativo:
   * al mover el pin a otra ciudad hay que soltarla, porque de ella salen el costo
   * de delivery y el pedido minimo que vera el cliente.
   */
  const zoneForDistrict = (zoneId: number | '', districtId: number | ''): number | '' => {
    if (zoneId === '' || districtId === '') return '';
    const district = data?.districts.find((entry) => entry.id === districtId);
    const zone = data?.zones.find((entry) => entry.id === zoneId);
    return district && zone && zone.cityId === district.cityId ? zoneId : '';
  };

  const selectBranchLocation = (next: PeruLocationValue) => {
    setBranchLocation(next);
    setResolvedBranchAddress(null);
    setBranchForm((form) => {
      const districtId =
        data?.districts.find((district) => district.ubigeoCode === next.districtCode)?.id ?? '';
      return {
        ...form,
        addressLine: '',
        districtId,
        zoneId: zoneForDistrict(form.zoneId, districtId),
        latitude: null,
        longitude: null,
      };
    });
  };

  const applyResolvedBranchAddress = (address: AddressSuggestion) => {
    const resolvedUbigeo =
      address.ubigeoCode ??
      data?.districts.find((district) => district.id === address.districtId)?.ubigeoCode ??
      null;
    const district = resolvedUbigeo
      ? data?.districts.find((entry) => entry.ubigeoCode === resolvedUbigeo)
      : undefined;
    const synchronizedAddress =
      resolvedUbigeo === address.ubigeoCode ? address : { ...address, ubigeoCode: resolvedUbigeo };

    if (resolvedUbigeo) {
      setBranchLocation({
        departmentCode: resolvedUbigeo.slice(0, 2),
        provinceCode: resolvedUbigeo.slice(0, 4),
        districtCode: resolvedUbigeo,
      });
    } else {
      setBranchLocation((current) => ({ ...current, districtCode: '' }));
    }
    setResolvedBranchAddress(synchronizedAddress);
    setBranchForm((form) => ({
      ...form,
      addressLine: address.line1,
      districtId: district?.id ?? '',
      zoneId: zoneForDistrict(form.zoneId, district?.id ?? ''),
      latitude: address.latitude,
      longitude: address.longitude,
    }));
  };

  const saveZoneDraft = async () => {
    if (busy !== null) return;
    setBusy('draft');
    try {
      const cityId = data?.cities[0]?.id;
      if (!cityId) throw new Error('Primero debe existir una ciudad');
      await commercialApi.saveDraft(
        SERVER_ZONE_DRAFT_KEY,
        'coverage-zone',
        {
          operation: 'CREATE',
          zoneId: null,
          ...zoneForm,
          cityId,
          deliveryFee: Number(zoneForm.deliveryFee),
          cakeDeliveryFee: Number(zoneForm.cakeDeliveryFee),
          extraCoverageKm: Number(zoneForm.extraCoverageKm),
          extraFeePerKm: Number(zoneForm.extraFeePerKm),
          minimumOrder: Number(zoneForm.minimumOrder),
          estimatedMinutes: Number(zoneForm.estimatedMinutes),
          priority: (data?.zones.length ?? 0) + 1,
          effectiveFrom: null,
        },
      );
      toast.success('Borrador guardado en el servidor');
      await load();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const openZoneEdit = (zone: Coverage['zones'][number]) => {
    setZoneForm({
      name: zone.name,
      deliveryFee: String(zone.deliveryFee),
      cakeDeliveryFee: String(zone.cakeDeliveryFee),
      extraCoverageKm: String(zone.extraCoverageKm),
      extraFeePerKm: String(zone.extraFeePerKm),
      minimumOrder: String(zone.minimumOrder),
      estimatedMinutes: String(zone.estimatedMinutes),
      polygon: zone.polygon ?? [],
    });
    setPublishAt('');
    setSetup(null);
    setEditingZone(zone);
  };

  const run = async (key: string, action: () => Promise<void>, message: string) => {
    setBusy(key);
    try {
      await action();
      toast.success(message);
      await load();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const createSetup = async () => {
    if (busy !== null) return;
    const cityId = editingZone?.cityId ?? data?.cities[0]?.id;
    if (!cityId) return toast.error('Primero debe existir una ciudad');

    setBusy('setup');
    try {
      if (setup === 'zone' || editingZoneId !== null) {
        if (zoneForm.name.trim().length < 3) throw new Error('Escribe el nombre de la zona');
        if (zoneForm.polygon.length > 0 && zoneForm.polygon.length < 3) {
          throw new Error('Completa el polígono con al menos tres puntos o limpia el mapa');
        }
        if (publishAt) {
          const date = new Date(publishAt);
          if (!Number.isFinite(date.getTime()) || date.getTime() <= Date.now()) {
            throw new Error('Elige una fecha de publicación futura');
          }
          await commercialApi.saveDraft(
            editingZoneId === null ? SERVER_ZONE_DRAFT_KEY : `coverage-zone-${editingZoneId}`,
            'coverage-zone',
            {
              operation: editingZoneId === null ? 'CREATE' : 'UPDATE',
              zoneId: editingZoneId,
              expectedVersion: editingZone?.version,
              cityId,
              name: zoneForm.name.trim(),
              deliveryFee: Number(zoneForm.deliveryFee),
              cakeDeliveryFee: Number(zoneForm.cakeDeliveryFee),
              extraCoverageKm: Number(zoneForm.extraCoverageKm),
              extraFeePerKm: Number(zoneForm.extraFeePerKm),
              minimumOrder: Number(zoneForm.minimumOrder),
              estimatedMinutes: Number(zoneForm.estimatedMinutes),
              priority: editingZone?.priority ?? (data?.zones.length ?? 0) + 1,
              polygon: zoneForm.polygon.length >= 3 ? zoneForm.polygon : undefined,
              effectiveFrom: date.toISOString(),
            },
            date.toISOString(),
          );
          setSetup(null);
          setEditingZone(null);
          setPublishAt('');
          toast.success('Publicación programada');
          await load();
          return;
        }
        if (editingZoneId !== null) {
          await commercialApi.updateZone(editingZoneId, {
            name: zoneForm.name.trim(),
            deliveryFee: Number(zoneForm.deliveryFee),
            cakeDeliveryFee: Number(zoneForm.cakeDeliveryFee),
            extraCoverageKm: Number(zoneForm.extraCoverageKm),
            extraFeePerKm: Number(zoneForm.extraFeePerKm),
            minimumOrder: Number(zoneForm.minimumOrder),
            estimatedMinutes: Number(zoneForm.estimatedMinutes),
            polygon: zoneForm.polygon.length >= 3 ? zoneForm.polygon : null,
            expectedVersion: editingZone?.version,
          });
        } else {
          await commercialApi.createZone({
            cityId,
            name: zoneForm.name.trim(),
            deliveryFee: Number(zoneForm.deliveryFee),
            cakeDeliveryFee: Number(zoneForm.cakeDeliveryFee),
            extraCoverageKm: Number(zoneForm.extraCoverageKm),
            extraFeePerKm: Number(zoneForm.extraFeePerKm),
            minimumOrder: Number(zoneForm.minimumOrder),
            estimatedMinutes: Number(zoneForm.estimatedMinutes),
            priority: (data?.zones.length ?? 0) + 1,
            polygon: zoneForm.polygon.length >= 3 ? zoneForm.polygon : undefined,
          });
        }
        setZoneForm(EMPTY_ZONE);
        if (editingZoneId === null) {
          localStorage.removeItem(ZONE_DRAFT_KEY);
          await commercialApi.deleteDraft(SERVER_ZONE_DRAFT_KEY).catch(() => undefined);
        }
        setPublishAt('');
        toast.success(
          editingZoneId !== null
            ? 'Zona actualizada y publicada'
            : 'Zona creada. Ahora abre los distritos que atenderá.',
        );
      }

      if (setup === 'branch') {
        if (branchForm.name.trim().length < 3 || branchForm.addressLine.trim().length < 5) {
          throw new Error('Completa el nombre y direccion de la cocina');
        }
        if (!branchOperationalDistrict) {
          throw new Error('El punto detectado no corresponde a un distrito operativo configurado.');
        }
        if (!isBranchAddressSynchronized || isResolvingBranchPin) {
          throw new Error('Confirma la dirección y su UBIGEO moviendo el pin en el mapa.');
        }
        /* Antes esto era `data.zones[0]`: la cocina se pegaba a la primera zona de
         * la lista, que podia ser de otra ciudad. De ella salen la tarifa y el
         * pedido minimo, asi que se elige a mano o no se crea. */
        if (branchForm.zoneId === '') {
          throw new Error('Elige la zona de entrega que atenderá esta cocina');
        }
        const branch = await commercialApi.createBranch({
          cityId: branchOperationalDistrict.cityId,
          name: branchForm.name.trim(),
          addressLine: branchForm.addressLine.trim(),
          districtId: branchOperationalDistrict.id,
          latitude: branchForm.latitude,
          longitude: branchForm.longitude,
          phone: branchForm.phone.trim() || undefined,
          prepMinutes: Number(branchForm.prepMinutes),
          acceptsPickup: true,
          acceptsDelivery: true,
        });
        await commercialApi.assignZoneToBranch(
          branchForm.zoneId,
          branch.id,
          Math.max(1, Number(branchForm.zonePriority) || 1),
        );
        setBranchForm(EMPTY_BRANCH);
        toast.success('Cocina creada con horario inicial de 10:00 a 22:00');
      }

      setSetup(null);
      setEditingZone(null);
      await load();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  if (isLoading) return <ModuleLoader />;

  if (!data) {
    return (
      <div>
        <AdminPageHeader
          eyebrow="Operación territorial"
          title="Zonas y sucursales"
          icon={MapPin}
        />
        <LoadError
          title="No pudimos cargar la cobertura"
          message={loadError ?? 'No recibimos la configuración territorial.'}
          onRetry={() => void load()}
        />
      </div>
    );
  }

  const activeZoneIds = new Set(activeZones.map((zone) => zone.id));
  const sortedBranches = [...data.branches].sort((first, second) => Number(second.isActive) - Number(first.isActive));
  const activeBranchCount = data.branches.filter((branch) => branch.isActive).length;
  const overlapWarnings = activeZones.flatMap((zone, index) =>
    activeZones
      .slice(index + 1)
      .flatMap((other) =>
        zone.cityId === other.cityId &&
        zone.polygon &&
        other.polygon &&
        polygonsOverlap(zone.polygon, other.polygon)
          ? [`${zone.name} se superpone con ${other.name}`]
          : [],
      ),
  );
  const branchWarnings = activeZones.flatMap((zone) =>
    zone.branchIds.flatMap((branchId) => {
      const branch = data.branches.find((entry) => entry.id === branchId);
      if (!zone.polygon || !branch || branch.latitude == null || branch.longitude == null)
        return [];
      return pointInPolygon({ lat: branch.latitude, lng: branch.longitude }, zone.polygon)
        ? []
        : [`${branch.name} está fuera del polígono de ${zone.name}`];
    }),
  );

  const coverageWarnings = [...new Set([
    ...overlapWarnings,
    ...branchWarnings,
    ...data.branches.flatMap((branch) => branch.health.issues.map((issue) => `${branch.name} · ${issue}`)),
  ])];
  const hasDistrictCoverage = (district: Coverage['districts'][number]) =>
    district.isActive && district.coverageZoneId !== null && activeZoneIds.has(district.coverageZoneId);
  const normalizedDistrictQuery = districtQuery.trim().toLocaleLowerCase('es');
  const districtResults = section === 'districts' ? data.districts.filter((district) =>
    (districtCity === 'all' || String(district.cityId) === districtCity) &&
    (districtStatus === 'all' || hasDistrictCoverage(district) === (districtStatus === 'covered')) &&
    (!normalizedDistrictQuery ||
      district.name.toLocaleLowerCase('es').includes(normalizedDistrictQuery) ||
      district.ubigeoCode?.includes(normalizedDistrictQuery)),
  ) : [];

  const patchSchedule = (
    branchId: number,
    scheduleId: number,
    patch: { opensAt?: string; closesAt?: string; isClosed?: boolean },
  ) => {
    setData((current) =>
      current
        ? {
            ...current,
            branches: current.branches.map((branch) =>
              branch.id === branchId
                ? {
                    ...branch,
                    schedules: branch.schedules.map((schedule) =>
                      schedule.id === scheduleId ? { ...schedule, ...patch } : schedule,
                    ),
                  }
                : branch,
            ),
          }
        : current,
    );
  };

  const scheduleIsDirty = (branchId: number, schedule: AdminSchedule): boolean => {
    const server = serverData.current?.branches
      .find((entry) => entry.id === branchId)
      ?.schedules.find((entry) => entry.id === schedule.id);
    return server ? !sameEdits(scheduleEdits(schedule), scheduleEdits(server)) : false;
  };

  const branchIsDirty = (branch: AdminBranch): boolean => {
    const server = serverData.current?.branches.find((entry) => entry.id === branch.id);
    return server ? server.prepMinutes !== branch.prepMinutes : false;
  };

  /**
   * Apagar una zona no es un interruptor cualquiera: se lleva por delante la
   * cobertura de todos los distritos colgados de ella, que es exactamente lo que
   * el cliente ve al validar su direccion.
   */
  const toggleZone = async (zone: AdminZone) => {
    if (zone.isActive) {
      const districts = data.districts.filter((entry) => entry.coverageZoneId === zone.id).length;
      const { confirmed } = await confirm({
        title: `Apagar ${zone.name}`,
        message:
          districts > 0
            ? `${districts} distrito${districts === 1 ? '' : 's'} dejará${districts === 1 ? '' : 'n'} de tener cobertura: a esos clientes les diremos que todavía no llegamos. Los pedidos ya hechos conservan lo que se les cobró.`
            : 'La zona dejará de usarse para calcular cobertura. Los pedidos ya hechos conservan lo que se les cobró.',
        confirmLabel: 'Apagar zona',
        tone: 'danger',
      });
      if (!confirmed) return;
    }

    await run(
      `zone-toggle-${zone.id}`,
      () => commercialApi.updateZone(zone.id, { isActive: !zone.isActive, expectedVersion: zone.version }),
      zone.isActive ? 'Zona apagada' : 'Zona activada',
    );
  };

  const archiveZone = async (zone: AdminZone) => {
    const { confirmed } = await confirm({
      title: `Archivar ${zone.name}`,
      message: 'La zona dejará de aparecer como operativa, conservará su historial y no podrá volver a activarse.',
      confirmLabel: 'Archivar zona',
      tone: 'danger',
    });
    if (!confirmed) return;
    await run(
      `zone-archive-${zone.id}`,
      () => commercialApi.archiveZone(zone.id, zone.version),
      'Zona archivada',
    );
  };

  /** Abrir o cerrar un distrito decide si el cliente tiene cobertura y a que precio. */
  const changeDistrictZone = async (
    district: Coverage['districts'][number],
    nextZoneId: string,
  ) => {
    const zoneId = nextZoneId === NO_ZONE ? null : Number(nextZoneId);
    if (zoneId === district.coverageZoneId) return;

    if (zoneId === null) {
      const { confirmed } = await confirm({
        title: `Cerrar ${district.name}`,
        message:
          'Los clientes de ese distrito dejarán de poder pedir: al validar su dirección les diremos que todavía no llegamos. Los pedidos ya hechos no se tocan.',
        confirmLabel: 'Cerrar distrito',
        tone: 'danger',
      });
      if (!confirmed) return;
    }

    await run(
      `district-${district.id}`,
      () => commercialApi.setDistrictZone(district.id, zoneId),
      zoneId === null ? 'Distrito cerrado' : 'Distrito actualizado',
    );
  };

  /**
   * Un horario con apertura y cierre iguales deja la cocina cerrada 24 h y el
   * servidor respondia 200 con "Horario guardado". El cruce de medianoche SI es
   * valido y el evaluador lo entiende, pero hay que decirlo antes de publicar.
   */
  const saveSchedule = (branchId: number, schedule: AdminSchedule) => {
    if (isEmptySchedule(schedule)) {
      toast.error('La apertura y el cierre no pueden ser la misma hora: la cocina quedaría cerrada todo el día');
      return;
    }

    void run(
      `sch-${schedule.id}`,
      () =>
        commercialApi.setSchedule(branchId, {
          weekday: schedule.weekday ?? 0,
          opensAt: schedule.opensAt,
          closesAt: schedule.closesAt,
          isClosed: schedule.isClosed,
        }),
      'Horario guardado',
    );
  };

  const patchQuote = (patch: Partial<typeof quoteForm>) => {
    setQuoteForm((current) => ({ ...current, ...patch }));
    setQuotePreview(null);
  };

  const runCoverageQuote = async () => {
    if (busy !== null || !quoteForm.zoneId) return;
    setBusy('coverage-quote');
    setQuotePreview(null);
    try {
      setQuotePreview(await commercialApi.previewCoverageQuote({
        zoneId: Number(quoteForm.zoneId),
        subtotal: Number(quoteForm.subtotal),
        containsCake: quoteForm.containsCake,
        extraDeliveryFee: Number(quoteForm.extraDeliveryFee),
        deliveryType: quoteForm.deliveryType,
      }));
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const saveException = (branchId: number) => {
    const form = exceptionForms[branchId] ?? { date: '', opensAt: '10:00', closesAt: '22:00', isClosed: false, allDay: false };
    if (!form.date) {
      toast.error('Elige la fecha de la excepcion');
      return;
    }
    void run(
      `exception-${branchId}`,
      async () => {
        await commercialApi.setScheduleException(branchId, {
          exceptionDate: form.date,
          opensAt: form.allDay && !form.isClosed ? '00:00' : form.opensAt,
          closesAt: form.allDay && !form.isClosed ? '23:59' : form.closesAt,
          isClosed: form.isClosed,
        });
        setExceptionForms((current) => ({
          ...current,
          [branchId]: { date: '', opensAt: '10:00', closesAt: '22:00', isClosed: false, allDay: false },
        }));
      },
      'Excepcion guardada',
    );
  };

  const exportCoverage = () => {
    const quote = (value: unknown) => `"${String(value ?? '').replaceAll('"', '""')}"`;
    const districtRows = data.districts.map((district) => {
      const city = data.cities.find((entry) => entry.id === district.cityId);
      const zone = data.zones.find((entry) => entry.id === district.coverageZoneId);
      const branches = zone?.branchIds.map((id) => data.branches.find((branch) => branch.id === id)?.name).filter(Boolean).join(' | ') ?? '';
      return [city?.name, district.name, district.ubigeoCode, zone?.name ?? 'Sin cobertura', zone?.deliveryFee ?? '', zone?.minimumOrder ?? '', zone?.estimatedMinutes ?? '', branches];
    });
    const csv = [['Ciudad', 'Distrito', 'UBIGEO', 'Zona', 'Delivery', 'Mínimo', 'ETA (min)', 'Sucursales'], ...districtRows]
      .map((row) => row.map(quote).join(','))
      .join('\n');
    const anchor = document.createElement('a');
    anchor.href = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
    anchor.download = `cobertura-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(anchor.href);
  };

  const coverageOptions = (
    <Dropdown
      align="right"
      className="[&>button]:min-h-[44px] [&>button]:min-w-[44px] [&>button]:gap-1.5 [&>button]:px-2.5"
      trigger={<><MoreHorizontal aria-hidden="true" className="size-4" /><span className="sr-only sm:not-sr-only">Más opciones</span></>}
      items={[
        { label: 'Historial', icon: History, onClick: () => setHistoryOpen(true) },
        { label: 'Exportar matriz', icon: Download, onClick: exportCoverage },
      ]}
    />
  );
  const createBranchButton = canWrite && (
    <Button size="sm" leftIcon={<Plus aria-hidden="true" className="size-4" />} disabled={busy !== null} onClick={openBranchCreate} sx={{ minHeight: 44 }}>
      Nueva cocina
    </Button>
  );

  return (
    <div data-ui-field-layout="stacked" className="grid min-w-0 gap-4">
      <AdminPageHeader
        className="mb-0"
        eyebrow="Operación territorial"
        title="Zonas y sucursales"
        icon={MapPin}
      />

      <ResponsiveSectionNav
        variant="sidebar"
        label="Sección de cobertura"
        navigationLabel="Secciones de cobertura"
        groups={COVERAGE_GROUPS}
        value={section}
        onChange={changeSection}
      >
        <div className="@container grid min-w-0 gap-4">
          {loadError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-red-200 bg-red-50/60 px-4 py-3 text-sm text-red-800"
            >
              <span className="min-w-0 wrap-anywhere">No pudimos actualizar la cobertura: {loadError}</span>
              <Button size="sm" variant="outline" onClick={() => void load()}>
                Reintentar
              </Button>
            </div>
          )}

          {section !== 'branches' && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {canWrite && (section === 'summary' || section === 'zones') && (
                <Button size="sm" leftIcon={<Plus aria-hidden="true" className="size-4" />} disabled={busy !== null} isLoading={busy === 'zone-draft-load'} onClick={() => void openZoneCreate()} sx={{ minHeight: 44 }}>
                  Nueva zona
                </Button>
              )}
              {section === 'summary' && createBranchButton}
              {coverageOptions}
            </div>
          )}

          {section === 'summary' && (
            <section className="grid min-w-0 gap-4" aria-label="Resumen operativo">
              <Card shadow="e1" className="order-1 p-0 [@media(min-height:701px)]:@min-[760px]:order-none">
                <dl className="grid grid-cols-2 gap-x-3 gap-y-4 px-4 py-3 @min-[560px]:grid-cols-3 @min-[1000px]:grid-cols-6">
                  {[
                    { label: 'Zonas activas', value: data.stats.activeZones },
                    { label: 'Sucursales activas', value: data.stats.activeBranches },
                    { label: 'Distritos cubiertos', value: data.stats.coveredDistricts },
                    { label: 'Distritos sin cobertura', value: data.stats.uncoveredDistricts },
                    { label: 'Conflictos de mapa', value: data.stats.overlappingZones, attention: true },
                    { label: 'Sucursales con alertas', value: data.stats.branchesWithAttention, attention: true },
                  ].map(({ label, value, attention }) => (
                    <div key={label} className="min-w-0">
                      <dt className="text-xs leading-5 text-ink-muted">{label}</dt>
                      <dd className={cn('text-xl font-bold tabular-nums', attention && value > 0 ? 'text-amber-800' : 'text-ink')}>{value}</dd>
                    </div>
                  ))}
                </dl>
              </Card>
              <div className={cn('grid min-w-0 items-start gap-4', coverageWarnings.length > 0 && '@min-[1050px]:grid-cols-[minmax(0,1fr)_17rem]')}>
                <CoverageOverviewMap zones={activeZones} branches={data.branches} />
                {coverageWarnings.length > 0 && (
                  <Alert variant="warning" title="Revisa la cobertura">
                    <ul className="list-disc space-y-1 pl-4">
                      {coverageWarnings.map((warning) => <li key={warning}>{warning}</li>)}
                    </ul>
                  </Alert>
                )}
              </div>
            </section>
          )}

          {section === 'zones' && (
            <FormSection
              title="Zonas de entrega"
              headingLevel={2}
              icon={MapPin}
              description="Las tarifas publicadas se aplican a los pedidos nuevos."
              density="compact"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-ink-muted">{data.zones.length === 1 ? '1 zona registrada' : `${data.zones.length} zonas registradas`}</p>
                <Button variant="outline" leftIcon={<Calculator className="size-4" />} onClick={() => changeSection('simulator')}>
                  Simular tarifa
                </Button>
              </div>
              {data.drafts.length > 0 && (
                <Alert variant="warning" title="Publicaciones pendientes" className="mb-4">
                  <ul className="grid gap-2">
                    {data.drafts.map((draft) => (
                      <li key={draft.id}>
                        <strong>{String(draft.payload.name || 'Zona sin nombre')}</strong>
                        <span className="ml-2 text-sm">
                          {draft.status === 'SCHEDULED' && draft.publishAt ? `Programada para ${formatDate(draft.publishAt)}` : 'Borrador sin publicar'}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Alert>
              )}
              {data.zones.length === 0 ? (
                <p className="rounded-card border border-dashed border-line p-4 text-sm text-ink-muted">Todavía no hay zonas de entrega.</p>
              ) : (
                <ul className="divide-y divide-line rounded-card border border-line">
                  {data.zones.map((zone) => (
                    <li key={zone.id} className="grid min-w-0 gap-3 p-3 @min-[820px]:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_auto] @min-[820px]:items-center sm:p-4">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="break-words font-semibold text-ink">{zone.name}</h3>
                          <StatusBadge status={zone.status} map={ZONE_STATUS} />
                          {zone.hasOverlap && <Badge variant="danger">Mapa en conflicto</Badge>}
                        </div>
                        <p className="mt-1 text-xs text-ink-muted">
                          {zone.districtCount === 1 ? '1 distrito' : `${zone.districtCount} distritos`} · {zone.hasPolygon ? 'Con polígono' : 'Solo por distrito'} · Prioridad {zone.priority}
                        </p>
                      </div>
                      <dl className="grid min-w-0 grid-cols-3 gap-2 text-sm">
                        <div><dt className="text-xs text-ink-muted">Delivery</dt><dd className="font-semibold">{formatCurrency(zone.deliveryFee)}</dd></div>
                        <div><dt className="text-xs text-ink-muted">Mínimo</dt><dd className="font-semibold">{zone.minimumOrder > 0 ? formatCurrency(zone.minimumOrder) : 'Sin mínimo'}</dd></div>
                        <div><dt className="text-xs text-ink-muted">Tiempo</dt><dd className="font-semibold">{zone.estimatedMinutes} min</dd></div>
                      </dl>
                      <div className="flex flex-wrap items-center gap-2">
                        {canWrite && !zone.archivedAt && zone.status !== 'ARCHIVED' && (
                          <>
                            <Button
                              variant="outline"
                              leftIcon={<Pencil className="size-4" />}
                              aria-label={`Editar zona ${zone.name}`}
                              disabled={busy !== null}
                              onClick={() => openZoneEdit(zone)}
                            >
                              Editar
                            </Button>
                            <Dropdown
                              align="right"
                              disabled={busy !== null}
                              trigger={<>Acciones<span className="sr-only"> de {zone.name}</span></>}
                              items={[
                                { label: zone.isActive ? 'Pausar zona' : 'Activar zona', onClick: () => void toggleZone(zone) },
                                { label: 'Archivar zona', danger: true, onClick: () => void archiveZone(zone) },
                              ]}
                            />
                          </>
                        )}
                      </div>
                      <details className="min-w-0 text-xs text-ink-muted @min-[820px]:col-span-full">
                        <summary className="cursor-pointer py-1">Detalles de {zone.name}</summary>
                        <p className="mt-1">Recargo por torta {formatCurrency(zone.cakeDeliveryFee)} · {zone.last30DaysOrders} pedidos y {formatCurrency(zone.last30DaysDeliveryRevenue)} en delivery en los últimos 30 días.</p>
                        <p className="mt-1">Fuera de zona {zone.extraFeePerKm > 0 ? `${formatCurrency(zone.extraFeePerKm)}/km · ${zone.extraCoverageKm > 0 ? `${zone.extraCoverageKm} km` : 'Sin límite'}` : 'Desactivada'}</p>
                      </details>
                    </li>
                  ))}
                </ul>
              )}
            </FormSection>
          )}

          {section === 'districts' && (
            <div className="grid min-w-0 gap-3">
              <FormSection title="Distritos" headingLevel={2} description="La zona asignada determina la tarifa y el pedido mínimo del distrito." icon={Navigation} density="compact">
                <FormGrid maxColumns={3} minColumnWidth={180}>
                  <Input
                    label="Buscar distrito"
                    type="search"
                    startAdornment={<Search className="size-4" aria-hidden="true" />}
                    value={districtQuery}
                    onChange={(event) => setDistrictQuery(event.target.value)}
                    placeholder="Nombre o ubigeo"
                  />
                  <Select label="Ciudad" value={districtCity} onChange={(event) => setDistrictCity(event.target.value)}>
                    <SelectOption value="all">Todas las ciudades</SelectOption>
                    {data.cities.map((city) => <SelectOption key={city.id} value={String(city.id)}>{city.name}</SelectOption>)}
                  </Select>
                  <Select label="Estado de cobertura" value={districtStatus} onChange={(event) => setDistrictStatus(event.target.value)}>
                    <SelectOption value="all">Todos los estados</SelectOption>
                    <SelectOption value="covered">Con cobertura</SelectOption>
                    <SelectOption value="uncovered">Sin cobertura</SelectOption>
                  </Select>
                </FormGrid>
                <p role="status" className="mt-3 text-sm text-ink-muted">
                  {districtResults.length === 1 ? '1 distrito encontrado' : `${districtResults.length} distritos encontrados`}
                </p>
              </FormSection>
              {districtResults.length === 0 && (
                <Card className="border-dashed text-center text-sm text-ink-muted">No encontramos distritos con esos filtros.</Card>
              )}
              {data.cities.map((city) => {
                const cityDistricts = districtResults.filter((district) => district.cityId === city.id);
                if (cityDistricts.length === 0) return null;
                const cityZones = activeZones.filter((zone) => zone.cityId === city.id);
                return (
                  <Card key={city.id} className="min-w-0">
                    <h3 className="font-semibold text-ink">{city.name}</h3>
                    {cityZones.length === 0 && <p className="mt-1 text-sm text-ink-muted">Crea una zona de entrega para asignar cobertura en esta ciudad.</p>}
                    <ul className="mt-2 divide-y divide-line">
                      {cityDistricts.map((district) => {
                        const zone = data.zones.find((entry) => entry.id === district.coverageZoneId);
                        return (
                          <li key={district.id} className="grid min-w-0 items-center gap-2 py-3 @min-[550px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] @min-[550px]:gap-6">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-medium text-ink">{district.name}</span>
                                <Badge variant={hasDistrictCoverage(district) ? 'success' : 'neutral'}>
                                  {hasDistrictCoverage(district) ? 'Con cobertura' : 'Sin cobertura'}
                                </Badge>
                              </div>
                              {district.ubigeoCode && <p className="mt-1 text-xs text-ink-muted">Ubigeo {district.ubigeoCode}</p>}
                            </div>
                            {canWrite && (cityZones.length > 0 || zone) ? (
                              <Select
                                id={`district-zone-${district.id}`}
                                label="Zona de entrega"
                                slotProps={{ select: { SelectDisplayProps: {
                                  'aria-labelledby': undefined,
                                  'aria-label': `Zona de entrega de ${district.name}`,
                                } } }}
                                value={district.coverageZoneId === null ? NO_ZONE : String(district.coverageZoneId)}
                                disabled={busy !== null}
                                onChange={(event) => void changeDistrictZone(district, event.target.value)}
                              >
                                <SelectOption value={NO_ZONE}>Sin cobertura</SelectOption>
                                {cityZones.map((entry) => (
                                  <SelectOption key={entry.id} value={String(entry.id)}>
                                    {entry.name} · {formatCurrency(entry.deliveryFee)} · {entry.minimumOrder > 0 ? `mín. ${formatCurrency(entry.minimumOrder)}` : 'Sin mínimo'}
                                  </SelectOption>
                                ))}
                                {zone && !cityZones.some((entry) => entry.id === zone.id) && (
                                  <SelectOption value={String(zone.id)} disabled>{zone.name} ({zone.cityId !== city.id ? 'otra ciudad' : ZONE_STATUS[zone.status].label.toLocaleLowerCase('es')})</SelectOption>
                                )}
                              </Select>
                            ) : <p className="text-sm text-ink-muted">{zone?.name ?? 'Sin zona asignada'}</p>}
                          </li>
                        );
                      })}
                    </ul>
                  </Card>
                );
              })}
            </div>
          )}

          {section === 'branches' && (
            <FormSection title="Sucursales" icon={Store} density="compact" headingLevel={2} className="min-w-0 p-3.5 [&>[data-ui-form-section-header]]:mb-3">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <Badge variant={activeBranchCount ? 'brand' : 'neutral'}>
                  {activeBranchCount} {activeBranchCount === 1 ? 'activa' : 'activas'}
                </Badge>
                <div className="flex flex-wrap items-center gap-2">
                  {createBranchButton}
                  {coverageOptions}
                </div>
              </div>

              {sortedBranches.length === 0 && (
                <EmptyState variant="inset" icon={Store} title="Todavía no hay sucursales registradas" />
              )}
              <div role="list" aria-label="Listado de sucursales" className="grid min-w-0 gap-3">
                {sortedBranches.map((branch) => (
                  <Card key={branch.id} role="listitem" shadow="none" className={cn('min-w-0 p-3 @min-[600px]:p-4', branch.isActive && 'border-brand-200')}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="min-w-0 text-sm font-extrabold wrap-anywhere text-ink sm:text-base">{branch.name}</h3>
                      <StatusBadge status={String(branch.isActive)} map={BRANCH_STATUS} />
                    </div>
                    <p className="mt-0.5 text-xs wrap-anywhere text-ink-muted">{branch.addressLine}</p>

                    <p className="mt-2 rounded-field bg-brand-50/60 px-2.5 py-2 text-xs text-ink">
                      Preparación ~{branch.prepMinutes} min ·{' '}
                      {branch.acceptsPickup ? 'acepta recojo' : 'sin recojo'} ·{' '}
                      {branch.acceptsDelivery ? 'acepta delivery' : 'sin delivery'}
                    </p>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                        <span className="text-ink-muted">Franjas próximas: {branch.slotSummary.upcoming} · Disponibles: {branch.slotSummary.available}</span>
                        {branch.health.status === 'ATTENTION' && <Badge variant="warning">Revisar configuración</Badge>}
                      </div>
                      {canWrite && (
                        <Button size="sm" variant="ghost" leftIcon={<Pencil aria-hidden="true" className="size-4" />} disabled={busy !== null} onClick={() => setEditingBranch(branch)} sx={{ minHeight: 44 }}>
                          Editar sucursal
                        </Button>
                      )}
                    </div>
                    {branch.health.issues.length > 0 && <p className="mt-1 text-xs font-semibold wrap-anywhere text-amber-800">{branch.health.issues.join(' · ')}</p>}

                    <Accordion className="mt-2" startExpanded={false} items={[{
                      value: 'schedule',
                      title: 'Horarios, excepciones y cupos',
                      content: <div className="min-w-0">
                        <p className="py-2 text-xs leading-relaxed text-ink-muted">
                          El horario define cuándo acepta pedidos la sucursal. La opción «Todo el día» sincroniza las franjas futuras y muestra una sola opción de 24 horas, sujeta a cupo.
                        </p>
                        {canWrite && (
                          <Button
                            size="sm"
                            variant="outline"
                            leftIcon={<CalendarClock className="size-4" />}
                            isLoading={busy === `slots-${branch.id}`}
                            disabled={busy !== null}
                            onClick={() =>
                              void run(
                                `slots-${branch.id}`,
                                async () => {
                                  const result = await commercialApi.generateSlots({
                                    branchId: branch.id,
                                    days: 7,
                                    capacity: 20,
                                    cutoffHours: 2,
                                    windows: [
                                      { startHour: 12, endHour: 14 },
                                      { startHour: 19, endHour: 21 },
                                    ],
                                  });
                                  toast.success(`${result.created} franjas nuevas`);
                                },
                                'Franjas generadas',
                              )
                            }
                          >
                            Generar franjas (7 días)
                          </Button>
                        )}
                        <div className="mt-3 grid gap-1.5">
                          {branch.schedules.map((schedule) => {
                            const overnight = crossesMidnight(schedule);
                            const empty = isEmptySchedule(schedule);
                            const allDay = isAllDaySchedule(schedule);
                            const dirty = scheduleIsDirty(branch.id, schedule);
                            const isException = Boolean(schedule.exceptionDate);

                            return (
                            <div
                              key={schedule.id}
                              className="grid min-w-0 items-start gap-2 rounded-card border border-line p-3 text-sm @min-[880px]:grid-cols-[7rem_minmax(0,1fr)_auto] @min-[880px]:gap-4"
                            >
                              <span className="font-semibold text-ink">
                                {schedule.exceptionDate ? `Excepción ${schedule.exceptionDate}` : WEEKDAYS[schedule.weekday ?? 0]}
                              </span>

                              <div className="grid min-w-0 grid-cols-2 gap-3">
                                <Input
                                  type="time"
                                  label="Apertura"
                                  aria-label={`Apertura · ${schedule.exceptionDate ?? WEEKDAYS[schedule.weekday ?? 0]}`}
                                  value={schedule.opensAt}
                                  disabled={!canWrite || schedule.isClosed || isException || allDay}
                                  onChange={(event) => patchSchedule(branch.id, schedule.id, { opensAt: event.target.value })}
                                />
                                <Input
                                  type="time"
                                  label="Cierre"
                                  aria-label={`Cierre · ${schedule.exceptionDate ?? WEEKDAYS[schedule.weekday ?? 0]}`}
                                  value={schedule.closesAt}
                                  disabled={!canWrite || schedule.isClosed || isException || allDay}
                                  error={empty ? 'Elige una hora diferente.' : undefined}
                                  onChange={(event) => patchSchedule(branch.id, schedule.id, { closesAt: event.target.value })}
                                />
                              </div>
                              <div className="flex flex-wrap items-center gap-x-3">
                                <Checkbox label="Cerrado" checked={schedule.isClosed} disabled={!canWrite || isException} onChange={(event) => patchSchedule(branch.id, schedule.id, { isClosed: event.target.checked })} />
                                <Checkbox
                                  label="Todo el día"
                                  checked={allDay}
                                  disabled={!canWrite || isException || schedule.isClosed}
                                  onChange={(event) => patchSchedule(branch.id, schedule.id, event.target.checked
                                    ? { opensAt: '00:00', closesAt: '23:59' }
                                    : { opensAt: '10:00', closesAt: '22:00' })}
                                />
                              </div>
                              {allDay && !schedule.isClosed && (
                                <Badge variant="success">00:00–23:59</Badge>
                              )}

                              {/* Un cierre menor que la apertura NO es un error: el evaluador
                                  lo entiende como cruce de medianoche. Pero hay que decirlo,
                                  porque "10:00 a 02:00" tecleado por error deja abierta la
                                  cocina 16 horas de mas. Iguales, en cambio, es franja vacia. */}
                              {overnight && (
                                <span className="flex items-center gap-1 text-xs font-semibold text-brand-700 @min-[880px]:col-span-full">
                                  <Moon className="size-3.5" /> cierra a las {schedule.closesAt} del día siguiente
                                </span>
                              )}

                              {canWrite && (
                                <span className="flex flex-wrap items-center justify-end gap-2 @min-[880px]:col-span-full">
                                  {dirty && <Badge variant="warning">Sin guardar</Badge>}
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    disabled={!dirty || empty || isException || busy !== null}
                                    isLoading={busy === `sch-${schedule.id}`}
                                    onClick={() => saveSchedule(branch.id, schedule)}
                                  >
                                    Guardar
                                  </Button>
                                </span>
                              )}
                            </div>
                            );
                          })}
                        </div>

                        {canWrite && (() => {
                          const exception = exceptionForms[branch.id] ?? { date: '', opensAt: '10:00', closesAt: '22:00', isClosed: false, allDay: false };
                          const patchException = (patch: Partial<typeof exception>) => setExceptionForms((current) => ({ ...current, [branch.id]: { ...exception, ...patch } }));
                          return (
                            <div className="mt-4 rounded-xl border border-dashed border-line bg-surface-muted/40 p-4">
                              <h4 className="font-semibold text-ink">Feriado o cierre especial</h4>
                              <p className="mt-1 text-sm text-ink-muted">Define una fecha con horario diferente al habitual.</p>
                              {exception.allDay && !exception.isClosed && (
                                <p className="mt-3 rounded-field border border-green-200 bg-green-50 px-3 py-2 text-xs font-semibold leading-5 text-green-900">
                                  La sucursal quedará abierta todo el día. Al guardar se generan franjas de 24 horas para que el checkout muestre “Todo el día”.
                                </p>
                              )}
                              <div className="mt-3 grid min-w-0 items-end gap-3 @min-[620px]:grid-cols-3">
                                <Input label="Fecha" type="date" value={exception.date} hint={!exception.date ? 'Elige una fecha para guardar el horario especial.' : undefined} onChange={(event) => patchException({ date: event.target.value })} />
                                <Input label="Apertura" type="time" value={exception.opensAt} disabled={exception.isClosed || exception.allDay} onChange={(event) => patchException({ opensAt: event.target.value })} />
                                <Input label="Cierre" type="time" value={exception.closesAt} disabled={exception.isClosed || exception.allDay} onChange={(event) => patchException({ closesAt: event.target.value })} />
                              </div>
                              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                                <Checkbox
                                  label="Todo el día"
                                  checked={exception.allDay}
                                  disabled={exception.isClosed}
                                  onChange={(event) => patchException(event.target.checked
                                    ? { allDay: true, opensAt: '00:00', closesAt: '23:59' }
                                    : { allDay: false, opensAt: '10:00', closesAt: '22:00' })}
                                />
                                <Checkbox label="Cerrado" checked={exception.isClosed} onChange={(event) => patchException({ isClosed: event.target.checked })} />
                                <Button className="sm:ml-auto" variant="outline" isLoading={busy === `exception-${branch.id}`} disabled={busy !== null || !exception.date} onClick={() => saveException(branch.id)}>Guardar excepción</Button>
                              </div>
                            </div>
                          );
                        })()}

                        {canWrite && (
                        <div className="mt-3 flex flex-wrap items-end gap-2 sm:flex-nowrap">
                          <Input
                            label="Minutos de preparación"
                            type="number"
                            min="1"
                            value={branch.prepMinutes}
                            onChange={(e) =>
                              setData((current) =>
                                current
                                  ? {
                                      ...current,
                                      branches: current.branches.map((entry) =>
                                        entry.id === branch.id
                                          ? { ...entry, prepMinutes: Number(e.target.value) }
                                          : entry,
                                      ),
                                    }
                                  : current,
                              )
                            }
                          />
                          <Button
                            size="sm"
                            disabled={!branchIsDirty(branch) || busy !== null}
                            isLoading={busy === `branch-${branch.id}`}
                            onClick={() =>
                              void run(
                                `branch-${branch.id}`,
                                () =>
                                  commercialApi.updateBranch(branch.id, { prepMinutes: branch.prepMinutes, expectedVersion: branch.version }),
                                'Sucursal actualizada',
                              )
                            }
                          >
                            {branchIsDirty(branch) ? 'Guardar' : 'Guardado'}
                          </Button>
                        </div>
                        )}
                      </div>,
                    }]} />
                  </Card>
                ))}
              </div>
            </FormSection>
          )}

          {section === 'simulator' && (
            <FormSection
              title="Simulador de tarifa"
              headingLevel={2}
              icon={Calculator}
              description="Comprueba el importe que verá el cliente con una zona publicada."
              density="compact"
            >
              <form onSubmit={(event) => { event.preventDefault(); void runCoverageQuote(); }} className="grid gap-4">
                <FormGrid maxColumns={2}>
                  <Select label="Zona" required disabled={busy === 'coverage-quote'} value={quoteForm.zoneId} onChange={(event) => patchQuote({ zoneId: event.target.value })}>
                    <SelectOption value="">Elige una zona</SelectOption>
                    {activeZones.map((zone) => (
                      <SelectOption key={zone.id} value={String(zone.id)}>{zone.name}</SelectOption>
                    ))}
                  </Select>
                  <Select label="Servicio" value={quoteForm.deliveryType} disabled={busy === 'coverage-quote'} onChange={(event) => patchQuote({ deliveryType: event.target.value as typeof quoteForm.deliveryType })}>
                    <SelectOption value="DELIVERY">Delivery</SelectOption>
                    <SelectOption value="PICKUP">Recojo</SelectOption>
                    <SelectOption value="DINE_IN">Consumo local</SelectOption>
                  </Select>
                  <Input label="Subtotal (S/)" type="number" min="0" step="0.01" required disabled={busy === 'coverage-quote'} value={quoteForm.subtotal} onChange={(event) => patchQuote({ subtotal: event.target.value })} />
                  <Input label="Recargo adicional (S/)" type="number" min="0" step="0.01" disabled={busy === 'coverage-quote'} value={quoteForm.extraDeliveryFee} onChange={(event) => patchQuote({ extraDeliveryFee: event.target.value })} />
                </FormGrid>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <Checkbox label="Contiene torta" checked={quoteForm.containsCake} disabled={busy === 'coverage-quote'} onChange={(event) => patchQuote({ containsCake: event.target.checked })} />
                  <Button type="submit" size="lg" isLoading={busy === 'coverage-quote'} disabled={busy !== null || !quoteForm.zoneId}>Calcular tarifa</Button>
                </div>
              </form>
              {quotePreview && (
                <div className="mt-4 grid gap-3 rounded-card border border-brand-200 bg-brand-50/40 p-4" role="status">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold text-ink">Total estimado</h3>
                    <strong className="text-xl tabular-nums text-brand-800">{formatCurrency(quotePreview.total)}</strong>
                  </div>
                  <dl className="grid grid-cols-2 gap-3 text-sm @min-[640px]:grid-cols-4">
                    <div><dt className="text-xs text-ink-muted">Delivery</dt><dd className="font-semibold">{formatCurrency(quotePreview.deliveryFee)}</dd></div>
                    <div><dt className="text-xs text-ink-muted">IGV incluido</dt><dd className="font-semibold">{formatCurrency(quotePreview.taxTotal)}</dd></div>
                    <div><dt className="text-xs text-ink-muted">Tiempo estimado</dt><dd className="font-semibold">{quotePreview.estimatedMinutes} min</dd></div>
                    <div><dt className="text-xs text-ink-muted">Pedido mínimo</dt><dd className="font-semibold">{quotePreview.minimumOrder > 0 ? formatCurrency(quotePreview.minimumOrder) : 'Sin mínimo'}</dd></div>
                  </dl>
                  <p className={cn('text-sm font-medium', quotePreview.meetsMinimum ? 'text-brand-800' : 'text-red-800')}>
                    {quotePreview.meetsMinimum ? 'El pedido cumple el mínimo.' : 'El pedido queda por debajo del mínimo.'}
                  </p>
                </div>
              )}
            </FormSection>
          )}
        </div>
      </ResponsiveSectionNav>

      <Modal
        isOpen={setup === 'zone' || editingZoneId !== null}
        onClose={() => {
          if (busy === null) {
            setSetup(null);
            setEditingZone(null);
          }
        }}
        title={editingZoneId !== null ? 'Editar zona de entrega' : 'Nueva zona de entrega'}
        description="Define sus reglas comerciales y dibuja el límite exacto antes de publicarlo."
        eyebrow="Configuración territorial"
        icon={MapPin}
        maxWidth="xl"
        disableBackdropClose
        density="compact"
        tone="neutral"
        contentLayout="sections"
        fullScreenAt="md"
        actions={
          <div className="flex w-full flex-wrap justify-end gap-2">
            <Button
              variant="outline"
              disabled={busy !== null}
              onClick={() => {
                setSetup(null);
                setEditingZone(null);
              }}
            >
              Cancelar
            </Button>
            {editingZoneId === null && !publishAt && (
              <Button
                variant="outline"
                leftIcon={<Save className="size-4" />}
                isLoading={busy === 'draft'}
                disabled={busy !== null}
                onClick={() => void saveZoneDraft()}
              >
                Guardar borrador
              </Button>
            )}
            <Button type="submit" form="coverage-zone-form" disabled={busy !== null} isLoading={busy === 'setup'}>
              {publishAt ? 'Programar publicación' : editingZoneId !== null ? 'Publicar cambios' : 'Publicar zona de entrega'}
            </Button>
          </div>
        }
      >
        <form id="coverage-zone-form" data-ui-field-layout="stacked" className="@container min-w-0" onSubmit={(event) => { event.preventDefault(); void createSetup(); }}>
          <div className="grid min-w-0 items-start gap-4 @min-[820px]:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
            <div className="grid min-w-0 gap-4">
              <FormSection
                density="compact"
                title="Datos de la zona"
                description="Usa un nombre reconocible para operaciones y soporte."
                icon={Navigation}
              >
                <Input
                  label="Nombre"
                  required
                  minLength={3}
                  maxLength={80}
                  placeholder="Lima Norte"
                  value={zoneForm.name}
                  onChange={(event) =>
                    setZoneForm((form) => ({ ...form, name: event.target.value }))
                  }
                />
                {setup === 'zone' && (
                  <p className="mt-2 flex items-center gap-1.5 text-label text-ink-muted">
                    <Save className="size-3.5" /> El borrador se guarda automáticamente en este
                    dispositivo.
                  </p>
                )}
              </FormSection>
              <FormSection
                density="compact"
                title="Tarifa y tiempo de entrega"
                description="Estos valores se mostrarán al cliente antes de pagar."
                icon={CircleDollarSign}
              >
                <FormGrid maxColumns={2} minColumnWidth={195}>
                  <Input
                    label="Costo de delivery"
                    required
                    type="number"
                    min="0"
                    step="0.01"
                    value={zoneForm.deliveryFee}
                    onChange={(event) =>
                      setZoneForm((form) => ({ ...form, deliveryFee: event.target.value }))
                    }
                  />
                  <Input
                    label="Recargo por torta"
                    type="number"
                    min="0"
                    step="0.01"
                    value={zoneForm.cakeDeliveryFee}
                    onChange={(event) =>
                      setZoneForm((form) => ({ ...form, cakeDeliveryFee: event.target.value }))
                    }
                    hint="Se suma una sola vez cuando el pedido contiene tortas."
                  />
                  <Input label="Límite fuera del mapa (km)" type="number" min="0" max="50" step="0.1" value={zoneForm.extraCoverageKm} onChange={(event) => setZoneForm((form) => ({ ...form, extraCoverageKm: event.target.value }))} hint="Distancia en línea recta desde el borde. 0 permite cotizar sin límite si hay tarifa." />
                  <Input label="Recargo por km fuera del mapa" type="number" min="0" step="0.01" value={zoneForm.extraFeePerKm} onChange={(event) => setZoneForm((form) => ({ ...form, extraFeePerKm: event.target.value }))} hint="Se suma al costo base de delivery." />
                  <Input
                    label="Mínimo opcional (S/)"
                    type="number"
                    min="0"
                    step="0.01"
                    hint="0 = sin mínimo. Un monto mayor exige ese subtotal de productos solo en delivery."
                    value={zoneForm.minimumOrder}
                    onChange={(event) =>
                      setZoneForm((form) => ({ ...form, minimumOrder: event.target.value }))
                    }
                  />
                  <Input
                    required
                    label="Tiempo estimado de reparto (min)"
                    type="number"
                    min="5"
                    max="240"
                    value={zoneForm.estimatedMinutes}
                    onChange={(event) =>
                      setZoneForm((form) => ({ ...form, estimatedMinutes: event.target.value }))
                    }
                  />
                </FormGrid>
                {(
                  <div className="mt-4 rounded-2xl border border-brand-100 bg-brand-50/60 p-3">
                    <Input
                      label="Publicar automáticamente (opcional)"
                      type="datetime-local"
                      value={publishAt}
                      min={localDateTime(new Date())}
                      onChange={(event) => setPublishAt(event.target.value)}
                      hint="Si eliges una fecha, podrás programar la publicación desde el pie del formulario."
                    />
                  </div>
                )}
              </FormSection>
            </div>
            <FormSection
              density="compact"
              title="Dibuja la cobertura"
              description="El polígono permite validar la ubicación exacta, además del distrito."
              icon={MapPin}
              tone="brand"
            >
              <CoveragePolygonPicker
                value={zoneForm.polygon}
                onChange={(polygon) => setZoneForm((form) => ({ ...form, polygon }))}
              />
            </FormSection>
          </div>
        </form>
      </Modal>

      {canWrite && editingBranch && <BranchEditor
        key={`${editingBranch.id}:${editingBranch.version}`}
        branch={editingBranch}
        districts={data.districts}
        cityName={data.cities.find(city => city.id === editingBranch.cityId)?.name}
        onClose={() => { setEditingBranch(null); void load(); }}
        onSaved={async () => {
          await load();
          setEditingBranch(null);
          toast.success('Sucursal actualizada');
        }}
      />}

      <Modal
        isOpen={setup === 'branch'}
        onClose={() => { if (busy === null) setSetup(null); }}
        title="Nueva cocina o sucursal"
        description="Registra la dirección operativa, confirma el punto y configura sus datos básicos."
        eyebrow="Punto de operación"
        icon={Store}
        maxWidth="lg"
        disableBackdropClose
        density="compact"
        tone="neutral"
        contentLayout="sections"
        fullScreenAt="md"
        actions={
          <div className="flex w-full flex-wrap justify-end gap-2">
            <Button variant="outline" disabled={busy !== null} onClick={() => setSetup(null)}>
              Cancelar
            </Button>
            <Button
              disabled={
                busy !== null || !isBranchAddressSynchronized
                || !branchOperationalDistrict
                || isResolvingBranchPin
                || branchForm.zoneId === ''
              }
              isLoading={busy === 'setup'}
              onClick={createSetup}
            >
              Crear cocina
            </Button>
          </div>
        }
      >
        <div data-ui-field-layout="stacked" className="@container min-w-0">
          <div className="grid min-w-0 items-start gap-4 @min-[820px]:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
            <div className="grid gap-4">
              <FormSection
                density="compact"
                title="Datos de la cocina"
                description="Información visible para clientes, personal y repartidores."
                icon={Store}
              >
                <div className="grid gap-4">
                  <Input
                    label="Nombre comercial"
                    placeholder="Misky Challay San Isidro"
                    value={branchForm.name}
                    onChange={(event) =>
                      setBranchForm((form) => ({ ...form, name: event.target.value }))
                    }
                  />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input
                      label="Teléfono (opcional)"
                      value={branchForm.phone}
                      onChange={(event) =>
                        setBranchForm((form) => ({ ...form, phone: event.target.value }))
                      }
                    />
                    <Input
                      label="Preparación promedio"
                      type="number"
                      min="1"
                      value={branchForm.prepMinutes}
                      onChange={(event) =>
                        setBranchForm((form) => ({ ...form, prepMinutes: event.target.value }))
                      }
                    />
                  </div>
                </div>
              </FormSection>
              <FormSection
                title="Dirección operativa"
                description="Elige una zona para buscar; el pin confirmará el UBIGEO definitivo de la cocina."
                icon={Navigation}
              >
                <div className="grid gap-4">
                  <PeruLocationSelector
                    value={branchLocation}
                    onChange={selectBranchLocation}
                    onSelectionChange={setBranchGeography}
                    disabled={isResolvingBranchPin}
                  />
                  <p className="flex items-start gap-2 rounded-card bg-surface-muted px-3 py-2.5 text-xs leading-5 text-ink-muted">
                    <MapPin className="mt-0.5 size-3.5 shrink-0 text-brand-700" />
                    La selección administrativa es el contexto de búsqueda. Si mueves el pin, el
                    departamento, provincia y distrito se actualizarán con la ubicación detectada.
                  </p>
                  <AddressAutocomplete
                    value={branchForm.addressLine}
                    onChange={(addressLine) => {
                      setResolvedBranchAddress(null);
                      setBranchForm((form) => ({
                        ...form,
                        addressLine,
                        latitude: null,
                        longitude: null,
                      }));
                    }}
                    onSelect={applyResolvedBranchAddress}
                    cityId={branchOperationalDistrict?.cityId ?? null}
                    cityName={branchCity?.name ?? activeBranchProvince}
                    districtId={branchOperationalDistrict?.id}
                    districtName={activeBranchDistrict}
                    departmentName={activeBranchDepartment}
                    provinceName={activeBranchProvince}
                    ubigeoCode={branchLocation.districtCode}
                    disabled={isResolvingBranchPin}
                  />

                  {/* Zona OBLIGATORIA y filtrada por la ciudad del distrito operativo:
                      de ella salen el costo de delivery y el pedido minimo de esta
                      cocina. Antes se asignaba `zones[0]` en silencio. */}
                  <Select
                    id="branch-zone"
                    label="Zona de entrega que atenderá"
                    value={branchForm.zoneId === '' ? '' : String(branchForm.zoneId)}
                    disabled={!branchOperationalDistrict || isResolvingBranchPin}
                    onChange={(event) =>
                      setBranchForm((form) => ({
                        ...form,
                        zoneId: event.target.value ? Number(event.target.value) : '',
                      }))
                    }
                    hint={
                      !branchOperationalDistrict
                        ? 'Confirma primero el distrito operativo en el mapa.'
                        : branchZones.length === 0
                          ? `No hay zonas de entrega en ${branchCity?.name ?? 'esta ciudad'}: crea una antes de la cocina.`
                          : 'Define el costo de delivery y el pedido mínimo de esta cocina.'
                    }
                  >
                    <SelectOption value="" disabled>
                      Elige la zona
                    </SelectOption>
                    {branchZones.map((zone) => (
                      <SelectOption key={zone.id} value={String(zone.id)}>
                        {zone.name} · {formatCurrency(zone.deliveryFee)} ·{' '}
                        {zone.minimumOrder > 0 ? `mín. ${formatCurrency(zone.minimumOrder)}` : 'Sin mínimo'}
                      </SelectOption>
                    ))}
                  </Select>
                  <Input
                    label="Prioridad de esta cocina en la zona"
                    type="number"
                    min="1"
                    step="1"
                    value={branchForm.zonePriority}
                    onChange={(event) =>
                      setBranchForm((form) => ({ ...form, zonePriority: event.target.value }))
                    }
                    hint="1 es la preferida; la ruta, el horario y la saturación también influyen."
                  />
                </div>
              </FormSection>
            </div>
            <FormSection
              density="compact"
              title="Ubicación exacta"
              description="Confirma la entrada principal de la cocina."
              icon={MapPin}
              tone="brand"
              className="h-fit"
            >
              <AddressMapPicker
                compactControls
                allowContextFallback={false}
                value={
                  branchForm.latitude != null && branchForm.longitude != null
                    ? { latitude: branchForm.latitude, longitude: branchForm.longitude }
                    : null
                }
                cityId={branchOperationalDistrict?.cityId ?? null}
                cityName={branchCity?.name ?? activeBranchProvince}
                departmentName={activeBranchDepartment}
                provinceName={activeBranchProvince}
                districtId={branchOperationalDistrict?.id}
                districtName={activeBranchDistrict}
                districtCenter={
                  !isBranchAddressSynchronized &&
                  branchGeography.district?.code === branchLocation.districtCode
                    ? {
                        latitude: branchGeography.district.latitude,
                        longitude: branchGeography.district.longitude,
                      }
                    : null
                }
                address={resolvedBranchAddress}
                onChange={({ latitude, longitude }) => {
                  setResolvedBranchAddress(null);
                  setBranchForm((form) => ({ ...form, latitude, longitude }));
                }}
                onAddressResolved={applyResolvedBranchAddress}
                onAddressResolutionFailed={() => {
                  setBranchForm((form) => ({
                    ...form,
                    latitude: resolvedBranchAddress?.latitude ?? null,
                    longitude: resolvedBranchAddress?.longitude ?? null,
                  }));
                }}
                onResolvingChange={setIsResolvingBranchPin}
              />
              {isBranchAddressSynchronized && branchOperationalDistrict && (
                <p
                  role="status"
                  className="mt-3 flex items-center gap-2 rounded-card border border-brand-200 bg-white px-3 py-2.5 text-xs font-bold text-brand-800"
                >
                  <MapPin className="size-4" /> UBIGEO {branchLocation.districtCode} confirmado
                </p>
              )}
              {isBranchAddressSynchronized && !branchOperationalDistrict && (
                <p
                  role="alert"
                  className="mt-3 flex items-start gap-2 rounded-card border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs font-bold text-amber-800"
                >
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" /> UBIGEO{' '}
                  {branchLocation.districtCode} detectado: el punto está fuera de los distritos
                  operativos configurados.
                </p>
              )}
            </FormSection>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={historyOpen}
        onClose={() => setHistoryOpen(false)}
        title="Historial de cobertura"
        description="Cada publicación conserva los valores anteriores y permite restaurarlos."
        eyebrow="Versiones y auditoría"
        icon={History}
        maxWidth="lg"
      >
        <div className="grid gap-3">
          {history.length ? (
            history.map((entry) => {
              const before = entry.beforeJson ?? {};
              const zoneId = Number(entry.entityId);
              const canRestore =
                canWrite && Number.isFinite(zoneId) && Object.keys(before).length > 0;
              return (
                <article key={entry.id} className="rounded-2xl border border-line p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-bold text-ink">{entry.action.replaceAll('.', ' ')}</p>
                      <p className="text-xs text-ink-muted">{formatDate(entry.createdAt)}</p>
                    </div>
                    {canRestore && (
                      <Button
                        size="sm"
                        variant="outline"
                        isLoading={busy === `restore-${entry.id}`}
                        disabled={busy !== null}
                        onClick={() =>
                          void run(
                            `restore-${entry.id}`,
                            async () => {
                              await commercialApi.updateZone(zoneId, {
                                ...(typeof before.name === 'string' ? { name: before.name } : {}),
                                ...(typeof before.deliveryFee === 'number'
                                  ? { deliveryFee: before.deliveryFee }
                                  : {}),
                                ...(typeof before.cakeDeliveryFee === 'number'
                                  ? { cakeDeliveryFee: before.cakeDeliveryFee }
                                  : {}),
                                ...(typeof before.extraCoverageKm === 'number' ? { extraCoverageKm: before.extraCoverageKm } : {}),
                                ...(typeof before.extraFeePerKm === 'number' ? { extraFeePerKm: before.extraFeePerKm } : {}),
                                ...(typeof before.minimumOrder === 'number'
                                  ? { minimumOrder: before.minimumOrder }
                                  : {}),
                                ...(typeof before.estimatedMinutes === 'number'
                                  ? { estimatedMinutes: before.estimatedMinutes }
                                  : {}),
                                ...(typeof before.priority === 'number'
                                  ? { priority: before.priority }
                                  : {}),
                                ...(typeof before.isActive === 'boolean'
                                  ? { isActive: before.isActive }
                                  : {}),
                                ...(Array.isArray(before.polygon)
                                  ? { polygon: before.polygon as PolygonPoint[] }
                                  : {}),
                              });
                            },
                            'Versión anterior restaurada',
                          )
                        }
                      >
                        Restaurar versión
                      </Button>
                    )}
                  </div>
                  <pre className="mt-3 max-h-40 overflow-auto rounded-xl bg-surface-muted p-3 text-label text-ink-muted">
                    {JSON.stringify({ antes: entry.beforeJson, después: entry.afterJson }, null, 2)}
                  </pre>
                </article>
              );
            })
          ) : (
            <p className="rounded-xl border border-dashed border-line p-8 text-center text-sm text-ink-muted">
              Aún no hay publicaciones registradas.
            </p>
          )}
        </div>
      </Modal>
    </div>
  );
};

export default AdminCoveragePage;
