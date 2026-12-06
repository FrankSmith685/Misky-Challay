import { ROUTES } from '@constants/routes';

export const PRODUCT_FAMILIES = {
  CAKE: 'Tortas', DESSERT: 'Postres', NOUGAT: 'Turrones', BITES: 'Bocaditos',
} as const;
export type ProductFamily = keyof typeof PRODUCT_FAMILIES;
export type PreparationMode = 'MADE_TO_ORDER' | 'READY_STOCK';
export const PREPARATION_MODES = { MADE_TO_ORDER: 'Por encargo', READY_STOCK: 'Producto preparado' } as const;
export const PRESENTATION_UNITS = { porciones: 'Porciones', unidades: 'Unidades', g: 'Gramos', kg: 'Kilogramos', ml: 'Mililitros', cajas: 'Cajas' } as const;

interface PurchaseFlow { family?: ProductFamily; cakeSaleMode?: string; catalogOptionsManaged?: boolean }

/** Elegir opciones de una ficha no convierte el producto en el configurador de tortas. */
export const usesCatalogProductPage = (product: PurchaseFlow) => product.cakeSaleMode !== 'ADVANCED'
  && Boolean(product.family && product.family !== 'CAKE');

export const isCakeConfigurator = (product: PurchaseFlow) => (product.family ?? 'CAKE') === 'CAKE'
  && (product.cakeSaleMode === 'ADVANCED' || product.cakeSaleMode === 'SEMI_CUSTOM' && !product.catalogOptionsManaged);

export const productHref = (product: PurchaseFlow & { slug: string }) => product.cakeSaleMode === 'ADVANCED'
  ? `${ROUTES.cake(product.slug)}?canal=empresas`
  : usesCatalogProductPage(product) ? ROUTES.product(product.slug) : ROUTES.cake(product.slug);

export const preparationLabel = (product: { preparationMode?: PreparationMode; minLeadHours?: number }) => product.preparationMode === 'READY_STOCK'
  ? 'Entrega lo antes posible · según existencias'
  : product.minLeadHours ? `Pide con ${product.minLeadHours} h de anticipación` : 'Por encargo · consulta las fechas disponibles';
