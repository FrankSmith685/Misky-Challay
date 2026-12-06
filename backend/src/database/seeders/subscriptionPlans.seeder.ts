import { Op } from 'sequelize';
import { logger } from '@config/logger';
import { Branch, Product, ProductVariant, SubscriptionPlan } from '../models';

/** Cajas iniciales. La ficha en Superadmin es la fuente de verdad tras crearlas. */
const STARTER_PLANS = [
  {
    code: 'CAJA_DULCE', name: 'Caja Dulce',
    description: 'Bocaditos y una porción de pastelería para disfrutar un detalle dulce cada mes.',
    monthlyPrice: 39, leadDays: 2, maxActiveSubscribers: 30, maxDailyPickups: 6,
    skus: ['MC-CATALOG-CAJA-DE-BOCADITOS-S-25', 'MC-CATALOG-FATIA-DE-VAINILLA-CON-PUDIN'],
  },
  {
    code: 'CAJA_COMPARTIR', name: 'Caja Compartir',
    description: 'Bocaditos, turrón y una porción especial para compartir en buena compañía.',
    monthlyPrice: 72, leadDays: 2, maxActiveSubscribers: 25, maxDailyPickups: 5,
    skus: ['MC-CATALOG-CAJA-DE-BOCADITOS-S-30', 'MC-CATALOG-TURRON-TRADICIONAL', 'MC-CATALOG-FATIA-DE-TIRAMISU'],
  },
  {
    code: 'CAJA_CELEBRACION', name: 'Caja Celebración',
    description: 'Un keke, turrón premium y una porción especial para celebrar cada mes.',
    monthlyPrice: 129, leadDays: 3, maxActiveSubscribers: 20, maxDailyPickups: 4,
    skus: ['MC-CATALOG-KEKE-DE-NARANJA-GLASEADA', 'MC-CATALOG-TURRON-PREMIUM', 'MC-CATALOG-FATIA-RED-VELVET-CON-QUESO-CREMA'],
  },
] as const;

export const seedSubscriptionPlans = async (): Promise<void> => {
  const branch = await Branch.findOne({ where: { slug: 'dulceflow-miraflores', isActive: true, acceptsPickup: true } });
  if (!branch) {
    logger.warn('Cajas mensuales: falta la sucursal de recojo Miraflores; créala desde el panel');
    return;
  }

  const missingPlans = [];
  for (const definition of STARTER_PLANS) {
    // Nunca sobreescribir un plan que un administrador editó o desactivó.
    if (await SubscriptionPlan.findOne({ where: { code: definition.code } })) continue;
    const variants = await ProductVariant.findAll({
      where: { sku: { [Op.in]: [...definition.skus] }, isActive: true },
      include: [{ model: Product, as: 'product', where: { status: 'ACTIVE', type: 'FIXED', family: { [Op.ne]: 'CAKE' } } }],
    });
    if (variants.length !== definition.skus.length) {
      missingPlans.push(definition.code);
      continue;
    }
    const retail = variants.reduce((sum, variant) => sum + Number(variant.basePrice), 0);
    if (retail <= definition.monthlyPrice) {
      logger.warn(`Caja ${definition.code}: revisa el precio mensual frente al catálogo antes de publicarla`);
      missingPlans.push(definition.code);
      continue;
    }
    await SubscriptionPlan.findOrCreate({
      where: { code: definition.code },
      defaults: {
        code: definition.code, name: definition.name, description: definition.description,
        monthlyPrice: definition.monthlyPrice,
        itemsJson: definition.skus.map((sku) => ({ variantId: variants.find((variant) => variant.sku === sku)!.id, quantity: 1 })),
        branchIdsJson: [branch.id], leadDays: definition.leadDays,
        maxActiveSubscribers: definition.maxActiveSubscribers, maxDailyPickups: definition.maxDailyPickups,
        isActive: true, sortOrder: STARTER_PLANS.indexOf(definition) + 1,
      },
    });
  }
  if (missingPlans.length) logger.warn(`Cajas mensuales omitidas por catálogo incompleto: ${missingPlans.join(', ')}`);
  logger.success('Cajas mensuales iniciales revisadas');
};
