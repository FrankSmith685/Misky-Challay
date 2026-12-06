import type { Product } from './types';

export const productAvailabilityLabel = (product: Pick<Product, 'isAvailable' | 'preparationMode'>, hasDestination: boolean) => {
  if (!hasDestination) return 'Elige dónde recibir tu pedido';
  if (!product.isAvailable) return 'Temporalmente no disponible';
  return product.preparationMode === 'READY_STOCK'
    ? 'Disponible en la sucursal · según existencias'
    : 'Por encargo · disponibilidad según fecha';
};
