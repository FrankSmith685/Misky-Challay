import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Portal from '@mui/material/Portal';
import Typography from '@mui/material/Typography';
import { divIcon } from 'leaflet';
import {
  Circle,
  CircleMarker,
  MapContainer,
  Marker,
  Polygon,
  ScaleControl,
  TileLayer,
  Tooltip,
  useMap,
  useMapEvents,
  ZoomControl,
} from 'react-leaflet';
import {
  CheckCircle2,
  Crosshair,
  Focus,
  LoaderCircle,
  MapPin,
  Maximize2,
  Minimize2,
  MousePointer2,
  Navigation,
  Sparkles,
} from 'lucide-react';
import { geoApi } from '../services/geo.service';
import type { AddressSuggestion } from '../types';

export interface MapPosition {
  latitude: number;
  longitude: number;
}

interface AddressMapPickerProps {
  value: MapPosition | null;
  onChange: (position: MapPosition) => void;
  cityId?: number | null;
  cityName?: string;
  departmentName?: string;
  provinceName?: string;
  districtId?: number | null;
  districtName?: string;
  ubigeoCode?: string | null;
  addressLine1?: string;
  districtCenter?: MapPosition | null;
  address?: AddressSuggestion | null;
  selectionConfirmed?: boolean;
  requireUbigeo?: boolean;
  /** Permite usar el distrito seleccionado si falla la búsqueda por coordenadas. */
  allowContextFallback?: boolean;
  onAddressResolved?: (address: AddressSuggestion) => void;
  onAddressResolutionFailed?: () => void;
  onResolvingChange?: (isResolving: boolean) => void;
  autoLocate?: boolean;
  coveragePolygon?: Array<{ lat: number; lng: number }> | null;
  fillAvailableSpace?: boolean;
  compactControls?: boolean;
  layout?: 'default' | 'dialog' | 'embedded';
  toolbarContainer?: HTMLElement | null;
  previewPosition?: MapPosition | null;
  visible?: boolean;
}

const LIMA_CENTER: [number, number] = [-12.04527778, -77.03083333];

const TILE_PROVIDERS = [
  {
    name: 'OpenStreetMap',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    subdomains: 'abc',
  },
  {
    name: 'Carto',
    url: 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
    subdomains: 'abcd',
  },
];

const normalizeCoordinate = (value: unknown, min: number, max: number): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= min && numeric <= max ? numeric : null;
};

const normalizePosition = (position: MapPosition | null | undefined): MapPosition | null => {
  const latitude = normalizeCoordinate(position?.latitude, -90, 90);
  const longitude = normalizeCoordinate(position?.longitude, -180, 180);
  return latitude === null || longitude === null ? null : { latitude, longitude };
};

const pinIcon = divIcon({
  className: 'verde-map-pin',
  html: '<span style="display:grid;width:42px;height:42px;place-items:center;border:4px solid white;border-radius:50% 50% 50% 8px;background:linear-gradient(135deg,var(--color-brand-500),var(--color-brand-700));box-shadow:0 12px 30px color-mix(in srgb,var(--color-brand-900) 38%,transparent);transform:rotate(-45deg)"><span style="width:10px;height:10px;border-radius:999px;background:white;box-shadow:0 0 0 4px rgba(255,255,255,.2)"></span></span>',
  iconSize: [42, 42],
  iconAnchor: [21, 40],
});

const MapInteraction = ({
  value,
  onChange,
}: Pick<AddressMapPickerProps, 'value' | 'onChange'>) => {
  const safeValue = useMemo(() => normalizePosition(value), [value]);
  useMapEvents({
    click(event) {
      onChange({ latitude: event.latlng.lat, longitude: event.latlng.lng });
    },
  });

  return safeValue ? (
    <Marker
      position={[safeValue.latitude, safeValue.longitude]}
      icon={pinIcon}
      draggable
      autoPan
      eventHandlers={{
        dragend(event) {
          const position = event.target.getLatLng();
          onChange({ latitude: position.lat, longitude: position.lng });
        },
      }}
    >
      <Tooltip direction="top" offset={[0, -34]} opacity={0.96}>
        Arrástrame hasta la entrada exacta
      </Tooltip>
    </Marker>
  ) : null;
};

const MapViewStatus = ({
  target,
  targetZoom,
  onNeedsRecenter,
}: {
  target: MapPosition | null;
  targetZoom: number;
  onNeedsRecenter: (needsRecenter: boolean) => void;
}) => {
  const map = useMap();

  const update = useCallback(() => {
    if (!target) {
      onNeedsRecenter(false);
      return;
    }
    const center = map.getCenter();
    const distance = map.distance(center, [target.latitude, target.longitude]);
    onNeedsRecenter(distance > 80 || Math.abs(map.getZoom() - targetZoom) >= 1);
  }, [map, onNeedsRecenter, target, targetZoom]);

  useMapEvents({ moveend: update, zoomend: update });
  useEffect(() => {
    update();
  }, [update]);
  return null;
};

const MapViewport = ({
  value,
  contextCenter,
  recenterSignal,
  visible,
}: {
  value: MapPosition | null;
  contextCenter: MapPosition | null;
  recenterSignal: number;
  visible: boolean;
}) => {
  const map = useMap();
  const safeValue = useMemo(() => normalizePosition(value), [value]);
  const safeContextCenter = useMemo(() => normalizePosition(contextCenter), [contextCenter]);

  useEffect(() => {
    if (!visible) return;
    const target = safeValue ?? safeContextCenter;
    if (!target) return;

    let active = true;
    let moved = false;
    let frame = 0;
    const zoom = safeValue ? 17 : 14;
    const moveToTarget = () => {
      if (!active || moved) return;
      map.invalidateSize({ pan: false });
      const size = map.getSize();
      // MUI monta el dialogo durante su transición. En ese instante Leaflet
      // puede medir 0x0 y convertir el centro en NaN al calcular el vuelo.
      if (size.x < 1 || size.y < 1) return;

      try {
        map.flyTo([target.latitude, target.longitude], zoom, { duration: 0.75 });
        moved = true;
      } catch (error) {
        console.warn('No se pudo animar el mapa; usamos un centrado inmediato.', error);
        map.setView([target.latitude, target.longitude], zoom, { animate: false });
        moved = true;
      }
    };

    const container = map.getContainer();
    const observer = new ResizeObserver(moveToTarget);
    observer.observe(container);
    if (container.parentElement) observer.observe(container.parentElement);
    frame = window.requestAnimationFrame(moveToTarget);
    const retryTimers = [180, 420, 900].map((delay) => window.setTimeout(moveToTarget, delay));
    return () => {
      active = false;
      window.cancelAnimationFrame(frame);
      retryTimers.forEach((timer) => window.clearTimeout(timer));
      observer.disconnect();
    };
  }, [map, recenterSignal, safeContextCenter, safeValue, visible]);

  useEffect(() => {
    if (!visible) return;
    const container = map.getContainer();
    const invalidate = () => {
      if (container.clientWidth < 1 || container.clientHeight < 1) return;
      map.invalidateSize({ pan: false });
    };
    const observer = new ResizeObserver(invalidate);
    observer.observe(container);
    if (container.parentElement) observer.observe(container.parentElement);
    const frame = window.requestAnimationFrame(invalidate);
    const retryTimers = [180, 420, 900].map((delay) => window.setTimeout(invalidate, delay));
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
      retryTimers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [map, visible]);

  return null;
};

const samePosition = (a: MapPosition | null, b: MapPosition | null) =>
  Boolean(normalizePosition(a) && normalizePosition(b)
    && Math.abs(normalizePosition(a)!.latitude - normalizePosition(b)!.latitude) < 0.000001
    && Math.abs(normalizePosition(a)!.longitude - normalizePosition(b)!.longitude) < 0.000001);

/**
 * Selector geográfico compartido. Sincroniza distrito → mapa y
 * clic/arrastre → dirección mediante los mismos servicios en todas las vistas.
 */
export const AddressMapPicker = ({
  value,
  onChange,
  cityId,
  cityName,
  departmentName,
  provinceName,
  districtId,
  districtName,
  ubigeoCode,
  addressLine1,
  districtCenter,
  address,
  selectionConfirmed,
  requireUbigeo = true,
  allowContextFallback = true,
  onAddressResolved,
  onAddressResolutionFailed,
  onResolvingChange,
  autoLocate = false,
  coveragePolygon,
  fillAvailableSpace = false,
  compactControls = false,
  layout = 'default',
  toolbarContainer,
  previewPosition,
  visible = true,
}: AddressMapPickerProps) => {
  const dialogLayout = layout === 'dialog';
  const embeddedLayout = layout === 'embedded';
  const [locationError, setLocationError] = useState('');
  const [isLocating, setIsLocating] = useState(false);
  const [isResolving, setIsResolving] = useState(false);
  const [isCenteringDistrict, setIsCenteringDistrict] = useState(false);
  const [resolvedAddress, setResolvedAddress] = useState<AddressSuggestion | null>(null);
  const [contextCenter, setContextCenter] = useState<MapPosition | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const [needsRecenter, setNeedsRecenter] = useState(false);
  const [resolutionNote, setResolutionNote] = useState('');
  const [recenterSignal, setRecenterSignal] = useState(0);
  const [tileProvider, setTileProvider] = useState(0);
  const hasLoadedTile = useRef(false);
  const tileProviderRef = useRef(0);
  const tileErrorProvider = useRef<number | null>(null);
  const resolveRequest = useRef(0);
  const districtRequest = useRef(0);
  const resolvedPosition = useRef<MapPosition | null>(null);
  const expandButton = useRef<HTMLButtonElement>(null);
  const safeValue = useMemo(() => normalizePosition(value), [value]);
  const safeContextCenter = useMemo(() => normalizePosition(contextCenter), [contextCenter]);
  const safePreview = useMemo(() => normalizePosition(previewPosition), [previewPosition]);
  const safeDistrictCenter = useMemo(() => normalizePosition(districtCenter), [districtCenter]);
  const safeCoveragePolygon = useMemo(
    () => coveragePolygon
      ?.map((point) => {
        const lat = normalizeCoordinate(point?.lat, -90, 90);
        const lng = normalizeCoordinate(point?.lng, -180, 180);
        return lat === null || lng === null ? null : { lat, lng };
      })
      .filter((point): point is { lat: number; lng: number } => point !== null),
    [coveragePolygon],
  );
  const activeTileProvider = TILE_PROVIDERS[tileProvider];
  const mapIsOffline = tileProvider >= TILE_PROVIDERS.length;
  const handleNeedsRecenter = useCallback((next: boolean) => setNeedsRecenter(next), []);

  useEffect(() => {
    setNeedsRecenter(false);
  }, [safeValue, visible]);

  const handleTileError = () => {
    const provider = tileProviderRef.current;
    // Una sola tesela fallida puede disparar varios eventos antes del siguiente
    // render. Avanzar una vez por proveedor evita saltar el fallback.
    if (tileErrorProvider.current === provider) return;
    tileErrorProvider.current = provider;
    setTileProvider((current) => (current === provider ? Math.min(current + 1, TILE_PROVIDERS.length) : current));
  };

  useEffect(() => {
    tileProviderRef.current = tileProvider;
    hasLoadedTile.current = false;
    tileErrorProvider.current = null;
    if (mapIsOffline) return undefined;
    const timer = window.setTimeout(() => {
      if (!hasLoadedTile.current) {
        setTileProvider((current) => Math.min(current + 1, TILE_PROVIDERS.length));
      }
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [mapIsOffline, tileProvider]);

  useEffect(() => {
    if (!safeValue) {
      resolveRequest.current += 1;
      setIsResolving(false);
      onResolvingChange?.(false);
      setResolvedAddress(null);
      resolvedPosition.current = null;
      return;
    }
    if (
      address?.latitude != null &&
      address.longitude != null &&
      samePosition(safeValue, {
        latitude: address.latitude,
        longitude: address.longitude,
      })
    ) {
      resolvedPosition.current = safeValue;
      setResolvedAddress(address);
      setLocationError('');
      setResolutionNote('');
      return;
    }
    if (!samePosition(safeValue, resolvedPosition.current)) {
      setResolvedAddress(null);
      setResolutionNote('');
    }
  }, [address, onResolvingChange, safeValue]);

  useEffect(() => {
    if (safeValue) {
      setContextCenter(null);
      setIsCenteringDistrict(false);
      return;
    }
    if (safeDistrictCenter) {
      setContextCenter(safeDistrictCenter);
      setIsCenteringDistrict(false);
      return;
    }
    if (!districtName) {
      setContextCenter(null);
      return;
    }

    const request = ++districtRequest.current;
    setIsCenteringDistrict(true);
    geoApi
      .resolveAddress({
        query: districtName,
        cityId: cityId ?? undefined,
        districtId: districtId ?? undefined,
        department: departmentName,
        province: provinceName,
        district: districtName,
      })
      .then((result) => {
        if (
          request !== districtRequest.current ||
          result?.latitude == null ||
          result.longitude == null
        ) {
          return;
        }
        setContextCenter({
          latitude: result.latitude,
          longitude: result.longitude,
        });
      })
      .catch(() => {
        if (request === districtRequest.current) setContextCenter(null);
      })
      .finally(() => {
        if (request === districtRequest.current) setIsCenteringDistrict(false);
      });
  }, [cityId, departmentName, districtCenter, districtId, districtName, provinceName, safeDistrictCenter, safeValue]);

  useEffect(() => {
    if (!isExpanded) return;
    const closeWithEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setIsExpanded(false);
      expandButton.current?.focus();
    };
    window.addEventListener('keydown', closeWithEscape, true);
    return () => window.removeEventListener('keydown', closeWithEscape, true);
  }, [isExpanded]);

  const selectPosition = async (position: MapPosition) => {
    onChange(position);
    setResolvedAddress(null);
    setResolutionNote('');
    setLocationError('');
    const request = ++resolveRequest.current;
    setIsResolving(true);
    onResolvingChange?.(true);

    const contextAddress = (): AddressSuggestion | null => {
      const contextUbigeoCode = address?.ubigeoCode ?? ubigeoCode ?? null;
      if (!contextUbigeoCode && !districtId && !districtName) return null;
      const line1 = address?.line1 ?? addressLine1?.trim() ?? 'Entrada seleccionada en el mapa';
      return {
        id: `context-pin-${position.latitude.toFixed(6)}-${position.longitude.toFixed(6)}`,
        label: [line1, districtName, provinceName, departmentName]
          .filter(Boolean)
          .join(', '),
        line1,
        district: districtName ?? address?.district ?? null,
        districtId: address?.districtId ?? districtId ?? null,
        ubigeoCode: contextUbigeoCode,
        city: cityName ?? address?.city ?? null,
        province: provinceName ?? address?.province ?? null,
        region: departmentName ?? address?.region ?? null,
        postcode: null,
        latitude: position.latitude,
        longitude: position.longitude,
        source: 'context',
        precision: 'manual',
        hasHouseNumber: address?.hasHouseNumber ?? false,
      };
    };

    const applyContextAddress = (message: string) => {
      if (!allowContextFallback) return false;
      const fallback = contextAddress();
      if (!fallback) return false;
      resolvedPosition.current = position;
      setResolvedAddress(fallback);
      setResolutionNote(message);
      onAddressResolved?.(fallback);
      return true;
    };

    try {
      const result = await geoApi.reverseAddress({
        ...position,
      });
      if (request !== resolveRequest.current) return;
      if (!result || (requireUbigeo && !result.ubigeoCode)) {
        if (applyContextAddress('No pudimos precisar la dirección automáticamente. Verifica que el pin esté dentro de la zona seleccionada.')) return;
        setLocationError(
          result
            ? 'Encontramos la dirección, pero no pudimos confirmar su zona oficial.'
            : 'No encontramos una dirección exacta para ese punto.',
        );
        onAddressResolutionFailed?.();
        return;
      }

      resolvedPosition.current = position;
      setResolvedAddress(result);
      setResolutionNote(
        result.precision === 'approximate'
          ? 'La dirección es aproximada. Arrastra el pin hasta la entrada.'
          : '',
      );
      onAddressResolved?.(result);
    } catch {
      if (request === resolveRequest.current) {
        if (applyContextAddress('El servicio de mapas no respondió. Verifica que el pin esté dentro de la zona seleccionada.')) return;
        setLocationError(
          'No pudimos validar este punto. Selecciona otro punto o vuelve a intentarlo.',
        );
        onAddressResolutionFailed?.();
      }
    } finally {
      if (request === resolveRequest.current) {
        setIsResolving(false);
        onResolvingChange?.(false);
      }
    }
  };

  const locate = () => {
    if (!navigator.geolocation) {
      setLocationError('Tu navegador no permite obtener la ubicación.');
      return;
    }

    setIsLocating(true);
    setLocationError('');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        void selectPosition({
          latitude: coords.latitude,
          longitude: coords.longitude,
        });
        setIsLocating(false);
      },
      () => {
        setLocationError(
          'No pudimos acceder a tu ubicación. Puedes marcarla directamente en el mapa.',
        );
        setIsLocating(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  };

  useEffect(() => {
    if (!autoLocate) return;

    // Ask once on entry when permission is granted or still pending. If it was
    // explicitly denied, keep the neutral Lima fallback without asking again.
    if (!navigator.permissions?.query) {
      locate();
      return;
    }
    let active = true;
    void navigator.permissions
      .query({ name: 'geolocation' })
      .then((permission) => {
        if (active && permission.state !== 'denied') locate();
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
    // Automatic detection intentionally runs once when the picker mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoLocate]);

  const initialPosition = safeValue ?? safePreview ?? safeContextCenter;
  const center: [number, number] = initialPosition
    ? [initialPosition.latitude, initialPosition.longitude]
    : LIMA_CENTER;

  const hasConfirmedPosition = Boolean(safeValue) && selectionConfirmed !== false && !locationError;
  const approximate = resolvedAddress?.precision === 'approximate' || resolvedAddress?.precision === 'near';
  const dialogStatus = isLocating
    ? 'Buscando tu ubicación…'
    : isResolving
      ? 'Identificando dirección…'
      : locationError
        ? safeValue ? 'Revisa la dirección' : 'Ubicación no disponible'
        : hasConfirmedPosition
          ? approximate ? 'Resultado aproximado' : 'Ubicación seleccionada'
          : safeValue
            ? 'Ubicación por confirmar'
            : safePreview ? 'Vista de la dirección' : 'Marca un punto';
  const mapStatus = dialogLayout ? dialogStatus : isResolving
    ? 'Identificando dirección…'
    : safeValue
      ? hasConfirmedPosition
        ? 'Entrada seleccionada'
        : 'Ubicación por confirmar'
      : isCenteringDistrict
        ? `Ubicando ${districtName ?? 'el distrito'}…`
        : safeContextCenter
          ? `Vista de ${districtName}`
          : 'Centro de Lima';

  const showLocationButton = !embeddedLayout || isExpanded;
  const recenterInMap = embeddedLayout && !isExpanded;
  const showRecenterButton = Boolean(safeValue && needsRecenter);
  const recenterButton = showRecenterButton && (
    <Button
      size="small"
      variant="text"
      startIcon={compactControls || recenterInMap ? undefined : <Focus size={15} />}
      aria-label="Centrar pin"
      title="Centrar pin"
      sx={recenterInMap ? {
        position: 'absolute',
        top: { xs: 60, sm: 64 },
        right: { xs: 10, sm: 14 },
        zIndex: 500,
        minWidth: 40,
        minHeight: 40,
        p: 1,
        bgcolor: 'background.paper',
        color: 'primary.dark',
        boxShadow: 'var(--shadow-e2)',
        '&:hover': { bgcolor: 'primary.50' },
      } : compactControls ? { minWidth: dialogLayout ? 44 : 40, width: dialogLayout ? 44 : 40, p: 1 } : undefined}
      onClick={() => {
        setNeedsRecenter(false);
        setRecenterSignal((current) => current + 1);
      }}
    >
      {compactControls || recenterInMap ? <Focus size={16} /> : 'Centrar pin'}
    </Button>
  );

  const locationActions = (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
      {showLocationButton && (
        <Button
          size="small"
          variant="outlined"
          startIcon={isLocating ? <LoaderCircle size={15} className="animate-spin" /> : <Crosshair size={15} />}
          onClick={locate}
          disabled={isLocating || (dialogLayout && isResolving)}
          sx={dialogLayout ? {
            minHeight: { xs: 44, sm: 48 },
            flex: { xs: 1, sm: 'initial' },
            bgcolor: 'background.paper',
          } : undefined}
        >
          {isLocating ? 'Ubicando…' : 'Mi ubicación'}
        </Button>
      )}
      {!recenterInMap && recenterButton}
    </Box>
  );

  return (
    <Box
      sx={
        isExpanded
          ? {
              position: 'fixed',
              inset: 0,
              zIndex: 1500,
              bgcolor: 'background.default',
              p: { xs: 1.5, sm: 3 },
              display: 'flex',
              flexDirection: 'column',
            }
          : fillAvailableSpace
            ? { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }
            : undefined
      }
    >
      {dialogLayout && !isExpanded ? (
        toolbarContainer && <Portal container={toolbarContainer}>{locationActions}</Portal>
      ) : showLocationButton && (
        <Box
          sx={{
            mb: 2,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: fillAvailableSpace || dialogLayout || embeddedLayout ? 'flex-end' : 'space-between',
            gap: 1.5,
          }}
        >
          {!fillAvailableSpace && !dialogLayout && !embeddedLayout && (
            <Box sx={{ minWidth: 0 }}>
              <Typography
                variant="subtitle2"
                sx={{ display: 'flex', alignItems: 'center', gap: 0.75, fontWeight: 850 }}
              >
                <MapPin size={16} /> Entrada exacta
              </Typography>
              <Typography variant="caption" color="text.secondary">
                Haz clic o arrastra el pin hasta la puerta donde recibirás el pedido.
              </Typography>
            </Box>
          )}
          {locationActions}
        </Box>
      )}

      <Box
        role="application"
        aria-label="Mapa interactivo para seleccionar la ubicación exacta"
        sx={{
          height: isExpanded ? '100%' : dialogLayout
            ? { xs: 'clamp(240px, 38dvh, 300px)', sm: 'clamp(260px, 42dvh, 380px)', lg: 'clamp(300px, 43dvh, 440px)' }
            : compactControls ? { xs: 240, sm: 280, lg: 300 } : fillAvailableSpace ? { xs: 280, lg: 320 } : { xs: 300, sm: 360, lg: 390 },
          minHeight: dialogLayout ? 0 : isExpanded ? 320 : compactControls ? { xs: 240, sm: 280, lg: 300 } : fillAvailableSpace ? { xs: 280, lg: 320 } : undefined,
          flex: isExpanded || fillAvailableSpace ? 1 : undefined,
          overflow: 'hidden',
          borderRadius: 'var(--radius-card)',
          border: '1px solid',
          borderColor: safeValue ? 'primary.light' : 'divider',
          bgcolor: 'primary.100',
          position: 'relative',
          isolation: 'isolate',
          boxShadow: safeValue ? 'var(--shadow-e3)' : 'var(--shadow-e2)',
          '& .leaflet-container': {
            height: '100%',
            width: '100%',
            fontFamily: 'inherit',
            backgroundColor: mapIsOffline ? 'transparent' : 'primary.100',
          },
          '& .leaflet-tile-pane': {
            filter: 'saturate(.82) contrast(1.04) brightness(1.02)',
          },
          '& .leaflet-control-zoom a': {
            color: 'primary.dark',
            borderColor: 'divider',
            ...(dialogLayout ? { width: 40, height: 40, lineHeight: '40px' } : {}),
          },
          '& .leaflet-control-attribution': {
            fontSize: 'var(--type-micro)',
            background: 'rgba(255,255,255,.82)',
          },
        }}
      >
        {(!dialogLayout || !mapIsOffline) && <Box
          role={dialogLayout ? 'status' : undefined}
          sx={{
            position: 'absolute',
            left: { xs: 10, sm: 14 },
            top: { xs: 10, sm: 14 },
            zIndex: 500,
            display: 'flex',
            maxWidth: dialogLayout ? 'calc(100% - 76px)' : 'calc(100% - 28px)',
            alignItems: 'center',
            gap: 0.8,
            borderRadius: 'var(--radius-pill)',
            bgcolor: 'rgba(255,255,255,.94)',
            px: 1.4,
            py: 0.85,
            color: dialogLayout && locationError ? 'error.dark' : isResolving || isCenteringDistrict
              ? 'text.secondary'
              : hasConfirmedPosition
                ? 'primary.main'
                : 'text.secondary',
            boxShadow: 'var(--shadow-e3)',
            backdropFilter: 'blur(10px)',
            fontSize: 'var(--type-body-xs)',
            fontWeight: 800,
          }}
        >
          {isResolving || isCenteringDistrict || (dialogLayout && isLocating) ? (
            <LoaderCircle size={14} className="animate-spin" />
          ) : hasConfirmedPosition ? (
            <CheckCircle2 size={14} />
          ) : safeValue ? (
            <MapPin size={14} />
          ) : safePreview || safeContextCenter ? (
            <Navigation size={14} />
          ) : dialogLayout ? (
            <MousePointer2 size={14} />
          ) : (
            <Sparkles size={14} />
          )}
          <span className="truncate">{mapStatus}</span>
        </Box>}

        <Button
          ref={expandButton}
          size="small"
          variant="text"
          startIcon={compactControls ? undefined : isExpanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          aria-label={isExpanded ? 'Cerrar mapa ampliado' : 'Ampliar mapa'}
          title={isExpanded ? 'Cerrar mapa ampliado' : 'Ampliar mapa'}
          aria-expanded={isExpanded}
          onClick={() => setIsExpanded((current) => !current)}
          sx={{
            position: 'absolute',
            top: { xs: 10, sm: 14 },
            right: { xs: 10, sm: 14 },
            zIndex: 500,
            minHeight: dialogLayout ? 44 : compactControls ? 40 : 36,
            minWidth: dialogLayout ? 44 : compactControls ? 40 : undefined,
            width: dialogLayout ? 44 : compactControls ? 40 : undefined,
            px: compactControls ? 1 : 1.25,
            bgcolor: 'rgba(255,255,255,.94)',
            color: 'primary.dark',
            boxShadow: 'var(--shadow-e3)',
            backdropFilter: 'blur(8px)',
            '&:hover': { bgcolor: 'background.paper' },
          }}
        >
          {compactControls ? isExpanded ? <Minimize2 size={16} /> : <Maximize2 size={16} /> : isExpanded ? 'Cerrar' : 'Ampliar'}
        </Button>
        {recenterInMap && recenterButton}

        {!dialogLayout && (!embeddedLayout || isExpanded) && !safeValue && (
          <Box
            className="coverage-map-pin-hint"
            sx={{
              position: 'absolute',
              left: '50%',
              bottom: 16,
              zIndex: 500,
              display: 'flex',
              transform: 'translateX(-50%)',
              alignItems: 'center',
              gap: 0.75,
              whiteSpace: 'nowrap',
              borderRadius: 'var(--radius-pill)',
              bgcolor: 'rgba(0,59,125,.86)',
              color: 'white',
              px: 1.5,
              py: 0.8,
              fontSize: 'var(--type-label)',
              fontWeight: 750,
              backdropFilter: 'blur(8px)',
            }}
          >
            <MousePointer2 size={13} />
            Toca el mapa para colocar el pin
          </Box>
        )}

        <MapContainer
          center={center}
          zoom={safeValue ? 17 : initialPosition ? 14 : 13}
          scrollWheelZoom={false}
          zoomControl={false}
          className="h-full w-full"
          style={{ position: 'absolute', inset: 0, height: '100%', width: '100%' }}
        >
          {!mapIsOffline && activeTileProvider && (
            <TileLayer
              key={activeTileProvider.url}
              attribution={activeTileProvider.attribution}
              url={activeTileProvider.url}
              subdomains={activeTileProvider.subdomains}
              maxZoom={19}
              eventHandlers={{
                tileerror: handleTileError,
                tileload: () => { hasLoadedTile.current = true; },
              }}
            />
          )}
          <ZoomControl position="bottomright" />
          <ScaleControl position="bottomleft" imperial={false} />
          <MapInteraction
            value={safeValue}
            onChange={(position) => void selectPosition(position)}
          />
          <MapViewStatus
            target={safeValue}
            targetZoom={17}
            onNeedsRecenter={handleNeedsRecenter}
          />
          {!safeValue && !safePreview && safeContextCenter && (
            <>
              <Circle
                center={[safeContextCenter.latitude, safeContextCenter.longitude]}
                radius={450}
                pathOptions={{
                  color: 'var(--color-brand-600)',
                  fillColor: 'var(--color-brand-300)',
                  fillOpacity: 0.05,
                  weight: 2,
                  dashArray: '6 7',
                }}
              />
              <CircleMarker
                center={[safeContextCenter.latitude, safeContextCenter.longitude]}
                radius={7}
                pathOptions={{
                  color: '#ffffff',
                  fillColor: 'var(--color-brand-600)',
                  fillOpacity: 1,
                  weight: 4,
                }}
              >
                <Tooltip permanent direction="top" offset={[0, -8]} opacity={0.92}>
                  {districtName}
                </Tooltip>
              </CircleMarker>
            </>
          )}
          {safeCoveragePolygon && safeCoveragePolygon.length >= 3 && (
            <Polygon
              positions={safeCoveragePolygon.map((point) => [point.lat, point.lng])}
              pathOptions={{
                color: 'var(--color-brand-600)',
                fillColor: 'var(--color-brand-300)',
                fillOpacity: 0.14,
                weight: 2,
              }}
            />
          )}
          <MapViewport
            value={safeValue}
            contextCenter={safePreview ?? safeContextCenter}
            recenterSignal={recenterSignal}
            visible={visible}
          />
        </MapContainer>

        {mapIsOffline && (
          <Box
            role="status"
            aria-live="polite"
            sx={{
              position: 'absolute',
              inset: 0,
              zIndex: 450,
              display: 'grid',
              placeItems: 'center',
              pointerEvents: 'none',
              backgroundColor: 'rgba(226,240,249,.74)',
              backgroundImage: 'linear-gradient(rgba(0,91,145,.08) 1px, transparent 1px), linear-gradient(90deg, rgba(0,91,145,.08) 1px, transparent 1px)',
              backgroundSize: '32px 32px',
            }}
          >
            <Box
              sx={{
                maxWidth: 'calc(100% - 36px)',
                borderRadius: 'var(--radius-card)',
                bgcolor: 'rgba(255,255,255,.94)',
                px: 2,
                py: 1.5,
                textAlign: 'center',
                boxShadow: 'var(--shadow-e3)',
              }}
            >
              <MapPin size={20} color="var(--color-brand-700)" />
              <Typography variant="body2" sx={{ mt: 0.5, fontWeight: 850, color: 'text.primary' }}>
                Mapa sin conexión
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {dialogLayout
                  ? 'Puedes buscar la dirección o escribirla en el campo de revisión.'
                  : 'Toca aquí donde está la entrada para colocar el pin.'}
              </Typography>
            </Box>
          </Box>
        )}
      </Box>

      {!dialogLayout && <Box
        sx={{
          mt: 1.5,
          minHeight: 58,
          display: 'flex',
          alignItems: 'flex-start',
          gap: 1.25,
          borderRadius: 'var(--radius-card)',
          border: '1px solid',
          borderColor: locationError
            ? 'error.light'
            : resolvedAddress
              ? 'primary.light'
              : 'divider',
          bgcolor: locationError
            ? 'error.50'
            : resolvedAddress
              ? 'rgba(241,248,255,.72)'
              : 'rgba(250,247,250,.82)',
          px: 1.5,
          py: 1.25,
        }}
      >
        <Box
          sx={{
            mt: 0.15,
            display: 'grid',
            width: 30,
            height: 30,
            flexShrink: 0,
            placeItems: 'center',
            borderRadius: 'var(--radius-card)',
            bgcolor: resolvedAddress ? 'primary.main' : 'background.paper',
            color: resolvedAddress ? 'primary.contrastText' : 'text.secondary',
            boxShadow: 'var(--shadow-e1)',
          }}
        >
          {isResolving ? (
            <LoaderCircle size={14} className="animate-spin" />
          ) : (
            <Navigation size={14} />
          )}
        </Box>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography
            variant="caption"
            color={locationError ? 'error.main' : 'text.primary'}
            sx={{ display: 'block', fontWeight: 800, lineHeight: 1.45 }}
          >
            {locationError ||
              (resolvedAddress
                ? resolvedAddress.line1
                : safeValue
                  ? `${safeValue.latitude.toFixed(6)}, ${safeValue.longitude.toFixed(6)}`
                  : districtName
                    ? `Mapa centrado en ${districtName}`
                    : requireUbigeo
                      ? 'Selecciona una zona para comenzar'
                      : 'Marca un punto en el mapa')}
          </Typography>
          {!locationError && (
            <Box sx={{ mt: 0.65, display: 'flex', flexWrap: 'wrap', gap: 0.6 }}>
              {[
                resolvedAddress?.district ?? districtName,
                resolvedAddress?.province ?? provinceName ?? cityName,
                resolvedAddress?.region ?? departmentName,
              ]
                .filter((item): item is string => Boolean(item))
                .filter((item, index, all) => all.indexOf(item) === index)
                .map((item) => (
                  <Chip
                    key={item}
                    size="small"
                    label={item}
                    variant="outlined"
                    sx={{ height: 21, fontSize: 'var(--type-label-xs)', bgcolor: 'background.paper' }}
                  />
                ))}
            </Box>
          )}
        </Box>
      </Box>}

      {!dialogLayout && resolutionNote && (
        <Typography
          role="status"
          variant="caption"
          sx={{
            mt: 1,
            display: 'block',
            color: 'warning.dark',
            fontWeight: 700,
            lineHeight: 1.5,
          }}
        >
          {resolutionNote}
        </Typography>
      )}
    </Box>
  );
};
