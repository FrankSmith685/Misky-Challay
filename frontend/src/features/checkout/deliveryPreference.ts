import type { AppState } from '@context/AppStateContext';
import type { CheckoutItemInput } from './types';

export interface DeliveryPreference {
  slotId: number;
  startsAt: string;
  endsAt: string;
  branchId: number;
  destinationKey: string;
  quantity: number;
  selectionKey: string;
}

export const deliverySelectionKey = (item: CheckoutItemInput) => JSON.stringify([
  item.productId, item.variantId, item.quantity, item.requestedServings, item.designQuoteId, item.themeId, item.themeVersion,
  [...item.selections].sort((a, b) => a.optionId - b.optionId).map(option => [option.optionId, option.quantity]),
]);

/** Una fecha consultada pertenece a un destino; sigue siendo una preferencia, no una reserva. */
export const deliveryDestinationKey = ({ branchId, deliveryType, address }: Pick<AppState, 'branchId' | 'deliveryType' | 'address'>) =>
  JSON.stringify([branchId, deliveryType, ...(deliveryType === 'DELIVERY'
    ? [address?.line1, address?.districtId, address?.latitude, address?.longitude] : [])]);

export const hasDeliveryDestination = ({ branchId, deliveryType, address, pickupBranch }: Pick<AppState, 'branchId' | 'deliveryType' | 'address' | 'pickupBranch'>) =>
  Boolean(branchId && (deliveryType === 'PICKUP' ? pickupBranch?.id === branchId : address?.line1));

export const deliverySlotLabel = (slot: Pick<DeliveryPreference, 'startsAt' | 'endsAt'>) => {
  if (![slot.startsAt, slot.endsAt].every(value => Number.isFinite(new Date(value).getTime()))) return 'Fecha por consultar';
  const date = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', day: 'numeric', month: 'long', year: 'numeric' });
  const time = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', hour: 'numeric', minute: '2-digit' });
  if (new Date(slot.endsAt).getTime() - new Date(slot.startsAt).getTime() >= 23 * 60 * 60 * 1000) {
    return `${date.format(new Date(slot.startsAt))}, todo el día`;
  }
  return `${date.format(new Date(slot.startsAt))}, ${time.format(new Date(slot.startsAt))} a ${time.format(new Date(slot.endsAt))}`;
};
