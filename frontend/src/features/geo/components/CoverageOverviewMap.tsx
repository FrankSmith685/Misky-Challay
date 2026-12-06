import { useEffect, useMemo } from 'react';
import type { LatLngTuple } from 'leaflet';
import { CircleMarker, MapContainer, Polygon, Popup, TileLayer, useMap } from 'react-leaflet';
// El candado de gestos vive junto al otro mapa del panel para que los dos se
// comporten igual; es el unico consumidor externo de ese archivo.
import { MapGestureLock } from './CoveragePolygonPicker';

interface OverviewZone {
  id: number;
  name: string;
  polygon: Array<{ lat: number; lng: number }> | null;
  isActive: boolean;
}

interface OverviewBranch {
  id: number;
  name: string;
  addressLine: string;
  latitude: number | null;
  longitude: number | null;
  isActive: boolean;
}

const LIMA_CENTER: LatLngTuple = [-12.0464, -77.0428];

const FitCoverage = ({ points }: { points: LatLngTuple[] }) => {
  const map = useMap();
  useEffect(() => {
    if (points.length) map.fitBounds(points, { padding: [24, 24], maxZoom: 14 });
    else map.setView(LIMA_CENTER, 11);
  }, [map, points]);
  return null;
};

export const CoverageOverviewMap = ({ zones, branches }: { zones: OverviewZone[]; branches: OverviewBranch[] }) => {
  const mappedZones = useMemo(() => zones.flatMap((zone) => {
    const points = zone.polygon?.filter(({ lat, lng }) => Number.isFinite(lat) && Number.isFinite(lng));
    return zone.isActive && points && points.length >= 3
      ? [{ ...zone, points: points.map(({ lat, lng }): LatLngTuple => [lat, lng]) }]
      : [];
  }), [zones]);
  const mappedBranches = useMemo(() => branches.flatMap((branch) => (
    branch.isActive && branch.latitude != null && branch.longitude != null
      && Number.isFinite(branch.latitude) && Number.isFinite(branch.longitude)
      ? [{ ...branch, point: [branch.latitude, branch.longitude] as LatLngTuple }]
      : []
  )), [branches]);
  const points = useMemo(() => [
    ...mappedZones.flatMap((zone) => zone.points),
    ...mappedBranches.map((branch) => branch.point),
  ], [mappedZones, mappedBranches]);

  return (
    <div className="min-w-0 overflow-hidden rounded-card border border-line bg-surface shadow-e1">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
        <div>
          <h2 className="text-base font-extrabold text-ink">Mapa operativo</h2>
          <p className="mt-0.5 text-sm text-ink-muted">Zonas delimitadas y sucursales activas con ubicación.</p>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
          <span className="flex items-center gap-1.5"><i aria-hidden="true" className="size-2.5 rounded-sm border border-brand-700 bg-brand-300" /> Zona de entrega</span>
          <span className="flex items-center gap-1.5"><i aria-hidden="true" className="size-2.5 rounded-full bg-brand-700" /> Sucursal</span>
        </div>
      </div>
      {points.length === 0 && <p className="border-b border-line px-5 py-2 text-sm text-ink-muted">Todavía no hay zonas delimitadas ni sucursales activas con ubicación.</p>}
      <div role="region" aria-label="Mapa de zonas y sucursales" className="relative isolate h-[260px] bg-surface-muted sm:h-[clamp(260px,46dvh,480px)]">
        {/* Mapa de consulta: sin rueda atrapada y sin paneo tactil hasta que se pide.
            Es lo primero de la pantalla, asi que arrastrandolo se bloqueaba el scroll
            de toda la pagina de Cobertura. */}
        <MapContainer center={LIMA_CENTER} zoom={11} scrollWheelZoom={false} className="h-full w-full">
          <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />
          <MapGestureLock />
          <FitCoverage points={points} />
          {mappedZones.map((zone) => (
            <Polygon key={zone.id} positions={zone.points} pathOptions={{ color: 'var(--color-brand-600)', fillColor: 'var(--color-brand-300)', fillOpacity: .2, weight: 2 }}><Popup><strong>{zone.name}</strong><br />Zona de entrega activa</Popup></Polygon>
          ))}
          {mappedBranches.map((branch) => (
            <CircleMarker key={branch.id} center={branch.point} radius={9} pathOptions={{ color: '#fff', fillColor: 'var(--color-brand-700)', fillOpacity: 1, weight: 3 }}><Popup><strong>{branch.name}</strong><br />{branch.addressLine}</Popup></CircleMarker>
          ))}
        </MapContainer>
      </div>
    </div>
  );
};
