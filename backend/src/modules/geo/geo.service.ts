import { Op } from 'sequelize';
import {
  Branch,
  BranchSchedule,
  City,
  CoverageZone,
  District,
  DeliverySlot,
  Order,
  ZoneBranch,
} from '@database/models';
import type { GeoPoint } from '@database/models/coverageZone.model';
import { ApiError } from '@shared/errors/ApiError';
import { carTransport } from '@modules/delivery/carTransport.service';
import { addDaysToIsoDate, defaultTimeZone, zonedParts } from '@shared/utils/datetime';
import { routingService } from './routing.service';
import { coverageExtensionFor } from './coverageExtension';
import {
  selectBestBranch,
  shortlistBranches,
  type BranchRouteEstimate,
  type BranchSelectionCandidate,
} from './branchSelection';

export interface CoverageQuery {
  cityId?: number;
  districtId?: number;
  latitude?: number;
  longitude?: number;
}

export interface CoverageResult {
  covered: boolean;
  reason?: string;
  zone?: {
    id: number;
    name: string;
    deliveryFee: number;
    minimumOrder: number;
    estimatedMinutes: number;
    polygon: GeoPoint[] | null;
  };
  branch?: {
    id: number;
    name: string;
    addressLine: string;
    prepMinutes: number;
    isOpenNow: boolean;
  };
  etaMinutes?: number;
  demandLevel?: 'LOW' | 'MEDIUM' | 'HIGH';
  etaSource?: 'LIVE_ROUTE' | 'ESTIMATE';
  routeDistanceKm?: number;
  extraDistanceKm?: number;
  extraDeliveryFee?: number;
  nearestPickup?: {
    id: number;
    name: string;
    addressLine: string;
    distanceKm: number;
    isOpenNow: boolean;
  };
}

/**
 * Punto dentro de poligono (algoritmo ray casting).
 * Suficiente para zonas urbanas simples; si la geo crece se migra a indices
 * espaciales (MySQL ST_Contains o PostGIS) sin cambiar esta interfaz.
 */
const isPointInPolygon = (point: GeoPoint, polygon: GeoPoint[]): boolean => {
  let inside = false;

  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];

    const intersects =
      a.lat > point.lat !== b.lat > point.lat &&
      point.lng < ((b.lng - a.lng) * (point.lat - a.lat)) / (b.lat - a.lat) + a.lng;

    if (intersects) inside = !inside;
  }

  return inside;
};

const toMinutes = (value: string): number => {
  const [hours, mins] = value.split(':').map(Number);
  return hours * 60 + mins;
};

const ruleFor = (
  schedules: BranchSchedule[],
  isoDate: string,
  weekday: number,
): BranchSchedule | null =>
  schedules.find((schedule) => schedule.exceptionDate === isoDate)
  ?? schedules.find(
    (schedule) => schedule.exceptionDate === null && schedule.weekday === weekday,
  )
  ?? null;

const isAllDaySchedule = (schedule: Pick<BranchSchedule, 'opensAt' | 'closesAt' | 'isClosed'> | null | undefined) =>
  Boolean(schedule && !schedule.isClosed && schedule.opensAt === '00:00' && schedule.closesAt === '23:59');

/** Evalua el tramo del mismo dia; los horarios nocturnos terminan al dia siguiente. */
const coversMinute = (rule: BranchSchedule, minutes: number): boolean => {
  const opens = toMinutes(rule.opensAt);
  const closes = toMinutes(rule.closesAt);

  // El panel representa "Todo el día" como 00:00–23:59. Incluimos también
  // el último minuto para que la sucursal no aparezca cerrada a las 23:59.
  if (opens === 0 && closes === 23 * 60 + 59) return minutes >= 0 && minutes <= closes;

  if (closes > opens) return minutes >= opens && minutes < closes;
  if (closes < opens) return minutes >= opens;
  return false;
};

/**
 * RN-003: la sucursal debe estar abierta en la fecha/hora solicitada.
 * Fecha, dia de la semana y hora se leen del mismo instante y en la zona horaria de
 * la operacion; ver `@shared/utils/datetime` para el porque.
 */
const isBranchOpenAt = (
  schedules: BranchSchedule[],
  when: Date,
  timeZone: string = defaultTimeZone(),
): boolean => {
  const { isoDate, weekday, minutes } = zonedParts(when, timeZone);

  const today = ruleFor(schedules, isoDate, weekday);
  if (today && !today.isClosed && coversMinute(today, minutes)) return true;

  // En la madrugada puede seguir vigente el turno nocturno del dia anterior.
  const yesterday = ruleFor(schedules, addDaysToIsoDate(isoDate, -1), (weekday + 6) % 7);
  if (!yesterday || yesterday.isClosed) return false;

  const opens = toMinutes(yesterday.opensAt);
  const closes = toMinutes(yesterday.closesAt);
  return closes < opens && minutes < closes;
};

const distanceKm = (latitude: number, longitude: number, branch: Branch) => {
  const branchLatitude = Number(branch.latitude);
  const branchLongitude = Number(branch.longitude);
  const radians = (value: number) => value * Math.PI / 180;
  const dLat = radians(branchLatitude - latitude);
  const dLng = radians(branchLongitude - longitude);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(radians(latitude)) * Math.cos(radians(branchLatitude)) * Math.sin(dLng / 2) ** 2;
  return Math.round(6371 * 2 * Math.asin(Math.sqrt(a)) * 10) / 10;
};

const findNearestPickup = async (query: CoverageQuery, when: Date) => {
  if (query.latitude === undefined || query.longitude === undefined) return undefined;
  const branches = await Branch.findAll({
    where: { isActive: true, acceptsPickup: true, ...(query.cityId ? { cityId: query.cityId } : {}) },
    include: [{ model: BranchSchedule, as: 'schedules' }],
  });
  const located = branches
    .filter((branch) => branch.latitude != null && branch.longitude != null)
    .map((branch) => ({ branch, distanceKm: distanceKm(query.latitude!, query.longitude!, branch) }))
    .sort((a, b) => a.distanceKm - b.distanceKm)[0];
  if (!located || located.distanceKm > 50) return undefined;
  const schedules = (located.branch.get('schedules') as BranchSchedule[] | undefined) ?? [];
  return {
    id: located.branch.id,
    name: located.branch.name,
    addressLine: located.branch.addressLine,
    distanceKm: located.distanceKm,
    isOpenNow: isBranchOpenAt(schedules, when),
  };
};

export const geoService = {
  async listCities() {
    return City.findAll({ where: { isActive: true }, order: [['name', 'ASC']] });
  },

  async listDistricts(cityId: number) {
    return District.findAll({
      where: { cityId, isActive: true },
      attributes: ['id', 'cityId', 'name', 'slug', 'ubigeoCode', 'coverageZoneId'],
      order: [['name', 'ASC']],
    });
  },

  async listBranches(cityId?: number) {
    return Branch.findAll({
      where: { isActive: true, ...(cityId ? { cityId } : {}) },
      include: [{ model: BranchSchedule, as: 'schedules' }],
      order: [['name', 'ASC']],
    });
  },

  /**
   * RN-001 / RN-002: resuelve zona -> sucursal elegible para una direccion.
   * Acepta coordenadas (poligono) o distrito (util cuando aun no hay geocodificacion).
   */
  async checkCoverage(query: CoverageQuery, when = new Date()): Promise<CoverageResult> {
    let zone: CoverageZone | null = null;
    let extraDistanceKm = 0;
    let extraDeliveryFee = 0;
    let point: GeoPoint | null = null;
    let coordinateZones: CoverageZone[] = [];

    if (query.latitude !== undefined && query.longitude !== undefined) {
      const zones = await CoverageZone.findAll({
        // El pin puede estar fuera de la ciudad administrativa de la tienda.
        // Se necesita comparar con todas las zonas para calcular el recargo.
        where: {
          isActive: true,
          archivedAt: null,
          [Op.or]: [{ effectiveFrom: null }, { effectiveFrom: { [Op.lte]: new Date() } }],
        },
        order: [['priority', 'ASC']],
      });
      coordinateZones = zones;
      const coordinatePoint: GeoPoint = { lat: query.latitude, lng: query.longitude };
      point = coordinatePoint;
      zone =
        zones.find((candidate) => {
          const polygon = candidate.polygon;
          return Array.isArray(polygon) && polygon.length >= 3 && isPointInPolygon(coordinatePoint, polygon);
        }) ?? null;
    }

    if (!zone && query.districtId) {
      const district = await District.findByPk(query.districtId);
      if (district?.coverageZoneId) {
        const districtZone = await CoverageZone.findOne({
          where: {
            id: district.coverageZoneId,
            isActive: true,
            archivedAt: null,
            [Op.or]: [{ effectiveFrom: null }, { effectiveFrom: { [Op.lte]: new Date() } }],
          },
        });
        const districtHasExactPolygon = Array.isArray(districtZone?.polygon) && districtZone.polygon.length >= 3;
        // Las coordenadas exactas prevalecen sobre la cobertura general del distrito.
        if (!(query.latitude !== undefined && query.longitude !== undefined && districtHasExactPolygon)) {
          zone = districtZone;
        }
      }
    }

    if (!zone && point) {
      const extended = coverageExtensionFor(point, coordinateZones);
      if (extended) { zone = extended.zone; extraDistanceKm = extended.distanceKm; extraDeliveryFee = extended.fee; }
    }

    if (!zone) {
      return {
        covered: false,
        reason: query.latitude !== undefined
          ? 'Este punto está fuera del área exacta de entrega'
          : 'Todavía no llegamos a esta dirección',
        nearestPickup: await findNearestPickup(query, when),
      };
    }

    const zoneInfo = {
      id: zone.id,
      name: zone.name,
      deliveryFee: Number(zone.deliveryFee),
      minimumOrder: Number(zone.minimumOrder),
      estimatedMinutes: zone.estimatedMinutes,
      polygon: zone.polygon,
    };

    const branches = await Branch.findAll({
      where: { isActive: true, acceptsDelivery: true },
      include: [
        {
          model: CoverageZone,
          as: 'zones',
          where: { id: zone.id },
          through: { attributes: ['priority', 'isActive'], where: { isActive: true } },
        },
        { model: BranchSchedule, as: 'schedules' },
      ],
    });

    const candidateRows = await Promise.all(branches.map(async (candidate) => {
      const schedules = (candidate.get('schedules') as BranchSchedule[] | undefined) ?? [];
      const open = isBranchOpenAt(schedules, when);
      const activeOrders = await Order.count({
        where: { branchId: candidate.id, status: { [Op.in]: ['PENDING_PAYMENT', 'CONFIRMED', 'PREPARING'] } },
      });
      const linkedZone = ((candidate.get('zones') as CoverageZone[] | undefined) ?? [])[0];
      const link = linkedZone?.get('ZoneBranch') as ZoneBranch | undefined;
      const selection: BranchSelectionCandidate = {
        id: candidate.id,
        isOpen: open,
        prepMinutes: candidate.prepMinutes,
        activeOrders,
        priority: Math.max(1, Number(link?.priority ?? 1)),
        distanceKm: query.latitude !== undefined
          && query.longitude !== undefined
          && candidate.latitude != null
          && candidate.longitude != null
          ? distanceKm(query.latitude, query.longitude, candidate)
          : null,
      };
      return { branch: candidate, schedules, selection };
    }));

    const shortlist = shortlistBranches(candidateRows.map((row) => row.selection), 2);
    const shortlistedRows = shortlist
      .map((candidate) => candidateRows.find((row) => row.selection.id === candidate.id))
      .filter((row): row is (typeof candidateRows)[number] => Boolean(row));
    const routeEntries = await Promise.all(shortlistedRows.map(async (row) => {
      const liveRoute = query.latitude !== undefined
        && query.longitude !== undefined
        && row.branch.latitude != null
        && row.branch.longitude != null
        ? await routingService.route(
          { latitude: Number(row.branch.latitude), longitude: Number(row.branch.longitude) },
          { latitude: query.latitude, longitude: query.longitude },
        )
        : null;
      return [row.branch.id, liveRoute] as const;
    }));
    const routes = new Map<number, BranchRouteEstimate | null>(routeEntries);
    const selectedCandidate = selectBestBranch(shortlist, routes, zone.estimatedMinutes);
    const selected = candidateRows.find((row) => row.selection.id === selectedCandidate?.id);
    const branch = selected?.branch;
    if (!branch) {
      return {
        covered: false,
        reason: 'La zona existe pero no tiene una cocina asignada',
        zone: zoneInfo,
      };
    }

    const schedules = selected.schedules;
    const demandDelay = Math.min(25, selected.selection.activeOrders * 2);
    const liveRoute = routes.get(branch.id) ?? null;

    return {
      covered: true,
      zone: zoneInfo,
      branch: {
        id: branch.id,
        name: branch.name,
        addressLine: branch.addressLine,
        prepMinutes: branch.prepMinutes,
        isOpenNow: isBranchOpenAt(schedules, when),
      },
      etaMinutes: branch.prepMinutes + (liveRoute?.minutes ?? zone.estimatedMinutes) + demandDelay,
      demandLevel: selected.selection.activeOrders >= 8 ? 'HIGH' : selected.selection.activeOrders >= 4 ? 'MEDIUM' : 'LOW',
      etaSource: liveRoute ? 'LIVE_ROUTE' : 'ESTIMATE',
      routeDistanceKm: liveRoute?.distanceKm,
      extraDistanceKm: extraDistanceKm || undefined,
      extraDeliveryFee: extraDeliveryFee || undefined,
    };
  },

  /** Franjas con cupo disponible de una sucursal (RN-004). */
  async listSlots(branchId: number, from = new Date(), days = 7, vehicleType?: 'CAR') {
    const until = new Date(from.getTime() + days * 24 * 60 * 60 * 1000);

    const slots = await DeliverySlot.findAll({
      where: {
        branchId,
        isActive: true,
        startsAt: { [Op.between]: [from, until] },
        orderCutoffAt: { [Op.gt]: new Date() },
      },
      order: [['startsAt', 'ASC']],
    });

    const branch = await geoService.getBranchOrFail(branchId);
    const timeZone = branch.city?.timezone ?? defaultTimeZone();
    const schedules = (branch.get('schedules') as BranchSchedule[] | undefined) ?? [];
    if (vehicleType === 'CAR' && !await carTransport.hasFleet(branchId)) return [];
    const availableSlots = await Promise.all(slots.filter((slot) => {
      if (!geoService.slotWithinSchedule(branch, slot)) return false;
      const { isoDate, weekday } = zonedParts(slot.startsAt, timeZone);
      const schedule = ruleFor(schedules, isoDate, weekday);
      // Cuando el administrador marca un día como 24/7, no mostramos las
      // ventanas antiguas (12–14, 19–21). La única franja válida es la del
      // día completo, creada por generateSlots.
      if (isAllDaySchedule(schedule)) {
        return slot.endsAt.getTime() - slot.startsAt.getTime() >= 23 * 60 * 60 * 1000;
      }
      return true;
    }).map(async (slot) => ({ slot, available: vehicleType === 'CAR'
      ? Math.min(slot.availableCount, Math.max(0, Number(slot.carCapacity) - await carTransport.booked(slot.id))) : slot.availableCount })));
    return availableSlots
      .filter((entry) => entry.available > 0)
      .map(({ slot, available }) => ({
        id: slot.id, startsAt: slot.startsAt, endsAt: slot.endsAt, available, orderCutoffAt: slot.orderCutoffAt,
      }));
  },

  /** Consulta de franjas para formularios que deben explicar por qué están vacías. */
  async listSlotsWithMeta(branchId: number, from = new Date(), days = 7, vehicleType?: 'CAR') {
    if (vehicleType === 'CAR' && !await carTransport.hasFleet(branchId)) {
      return {
        slots: [],
        reason: {
          code: 'NO_CAR_FLEET' as const,
          message: 'Este taller todavía no tiene transporte en auto configurado. Puedes elegir recojo en taller.',
        },
      };
    }
    const slots = await geoService.listSlots(branchId, from, days, vehicleType);
    return {
      slots,
      reason: slots.length ? undefined : {
        code: 'NO_SLOTS' as const,
        message: 'No encontramos horarios con cupo para estas fechas. Prueba otra fecha o ubicación.',
      },
    };
  },

  slotWithinSchedule(branch: Branch, slot: Pick<DeliverySlot, 'startsAt' | 'endsAt'>) {
    if (slot.endsAt <= slot.startsAt) return false;
    for (let time = slot.startsAt.getTime(); time < slot.endsAt.getTime(); time += 60000) {
      if (!geoService.isBranchOpenNow(branch, new Date(time))) return false;
    }
    return geoService.isBranchOpenNow(branch, new Date(slot.endsAt.getTime() - 1));
  },

  async getBranchOrFail(branchId: number) {
    const branch = await Branch.findOne({
      where: { id: branchId, isActive: true },
      include: [
        { model: BranchSchedule, as: 'schedules' },
        { model: City, as: 'city', attributes: ['timezone'] },
      ],
    });
    if (!branch) throw ApiError.notFound('Sucursal no encontrada');
    return branch;
  },

  isBranchOpenNow(branch: Branch, when = new Date()) {
    const schedules = (branch.get('schedules') as BranchSchedule[] | undefined) ?? [];
    return isBranchOpenAt(schedules, when);
  },
};

export type GeoService = typeof geoService;
