import { z } from 'zod';
import { isValidDni, isValidRuc } from '@shared/utils/peruDocs';
import { coordinatePairIssue, hasCoordinatePair } from '@shared/utils/coordinates';

const itemSchema = z.object({
  productId: z.coerce.number().int().positive(),
  variantId: z.coerce.number().int().positive(),
  requestedServings: z.coerce.number().int().min(1).max(500).optional(),
  quantity: z.coerce.number().int().min(1).max(20),
  selections: z
    .array(
      z.object({
        optionId: z.coerce.number().int().positive(),
        quantity: z.coerce.number().int().min(1).max(1000).default(1),
      }),
    )
    .max(30)
    .default([]),
  designDetails: z.object({ inscription: z.string().trim().max(150), occasion: z.string().trim().max(100), finish: z.string().trim().max(300) }).optional(),
  specialInstructions: z.string().max(900).optional(),
  referenceDataUrl: z.string().max(300_000).optional(),
  aiProposalDataUrl: z.string().max(300_000).optional(),
  designQuoteId: z.coerce.number().int().positive().optional(),
  themeId: z.coerce.number().int().positive().optional(),
  themeVersion: z.coerce.number().int().positive().optional(),
});

const addressSchema = z.object({
  label: z.string().max(50).optional(),
  line1: z.string().min(5).max(200),
  reference: z.string().trim().max(200).optional(),
  hasHouseNumber: z.boolean().optional(),
  districtId: z.coerce.number().int().positive().optional(),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
}).refine(
  hasCoordinatePair,
  coordinatePairIssue,
);

/**
 * Datos del comprobante (SUNAT). BOLETA no exige nada (se emite al consumidor con lo
 * que ya tenemos). FACTURA exige RUC de 11 digitos y razon social.
 */
const billingSchema = z
  .object({
    documentType: z.enum(['BOLETA', 'FACTURA']).default('BOLETA'),
    docNumber: z.string().trim().max(20).optional(),
    name: z.string().trim().max(200).optional(),
    address: z.string().trim().max(200).optional(),
  })
  .refine((value) => value.documentType !== 'FACTURA' || isValidRuc(value.docNumber ?? ''), {
    message: 'Ingresa un RUC valido',
    path: ['docNumber'],
  })
  .refine((value) => value.documentType !== 'FACTURA' || (value.name ?? '').trim().length >= 3, {
    message: 'La factura necesita la razon social',
    path: ['name'],
  })
  // En boleta el documento es opcional, pero si viene debe ser un DNI valido de 8 digitos.
  .refine(
    (value) => value.documentType !== 'BOLETA' || !value.docNumber || isValidDni(value.docNumber),
    { message: 'El DNI debe tener 8 digitos', path: ['docNumber'] },
  );

const checkoutBody = z
  .object({
    experience: z.object({ packageId: z.number().int().positive(), expectedVersion: z.number().int().positive(), brief: z.string().trim().max(1500) }).optional(),
    items: z.array(itemSchema).min(1, 'El carrito esta vacio').max(30),
    deliveryType: z.enum(['DELIVERY', 'PICKUP']),
    serviceMode: z.enum(['ASAP', 'SCHEDULED']).default('ASAP'),
    address: addressSchema.optional(),
    branchId: z.coerce.number().int().positive().optional(),
    deliverySlotId: z.coerce.number().int().positive().optional(),
    couponCode: z.string().max(40).optional(),
    /** El cliente decide si gasta el saldo de su plan en este pedido. */
    useWallet: z.boolean().optional(),
    /** ONLINE = pasarela; YAPE/PLIN = transferencia directa; CASH = contra entrega. */
    paymentMethod: z.enum(['ONLINE', 'YAPE', 'PLIN', 'CASH'], {
      errorMap: () => ({ message: 'Elige pago en línea, Yape, Plin o contra entrega.' }),
    }).default('ONLINE'),
    mobilePayment: z.object({
      operationCode: z.string().trim().regex(/^[A-Za-z0-9-]{6,24}$/, 'Codigo de operacion invalido'),
      payerPhone: z.string().trim().regex(/^\d{9}$/, 'Ingresa los 9 digitos del celular').optional(),
    }).optional(),
    /** Canal controlado: decide el retorno del proveedor sin aceptar URLs externas. */
    client: z.enum(['WEB', 'MOBILE']).default('WEB'),
    /** Comprobante: boleta (por defecto) o factura con RUC. */
    billing: billingSchema.optional(),
    gift: z.object({ recipientName: z.string().trim().min(2).max(120), recipientPhone: z.string().trim().max(30).optional(), hidePrices: z.boolean().default(true), message: z.string().trim().max(500).optional() }).optional(),
    contactName: z.string().max(120).optional(),
    contactPhone: z.string().max(30).optional(),
    contactEmail: z.string().trim().email('Ingresa un correo electrónico válido').max(255).optional(),
    whatsappOptIn: z.boolean().optional(),
    // Cocina y reparto se guardan juntos con etiquetas; admite ambos campos de 250 caracteres.
    notes: z.string().max(600).optional(),
  })
  .refine((value) => value.deliveryType === 'PICKUP' || value.address !== undefined, {
    message: 'Para delivery necesitas enviar la direccion',
    path: ['address'],
  })
  .refine(
    (value) => value.deliveryType === 'PICKUP' || (value.address?.latitude != null && value.address.longitude != null),
    { message: 'Marca la ubicacion exacta para calcular el delivery', path: ['address', 'latitude'] },
  )
  .refine((value) => value.deliveryType === 'DELIVERY' || value.branchId !== undefined, {
    message: 'Para recojo necesitas elegir el local',
    path: ['branchId'],
  });

export const quoteSchema = z.object({ body: checkoutBody });

export const placeSchema = z.object({
  body: z.intersection(
    checkoutBody,
    z.object({
      priceConfirmation: z.object({
        items: z.array(z.object({
          productId: z.number().int().positive(), variantId: z.number().int().positive(),
          quantity: z.number().int().min(1).max(20),
          unitPrice: z.number().finite().nonnegative(), lineTotal: z.number().finite().nonnegative(),
        })).min(1).max(30),
        subtotal: z.number().finite().nonnegative(), deliveryFee: z.number().finite().nonnegative(),
        discountTotal: z.number().finite().nonnegative(), walletAmount: z.number().finite().nonnegative(),
        grandTotal: z.number().finite().nonnegative(), amountDueNow: z.number().finite().nonnegative(),
        paymentPlan: z.enum(['FULL', 'DEPOSIT_BALANCE']),
      }).optional(),
      /** RN-015: el frontend genera esta clave UNA vez por intento de compra. */
      idempotencyKey: z.string().min(8).max(80),
      termsAccepted: z.literal(true, { errorMap: () => ({ message: 'Acepta los términos y condiciones antes de confirmar el pedido.' }) }),
      termsVersion: z.number().int().positive(),
    }),
  ).refine((value) => !value.experience || value.experience.brief.length >= 10, { message: 'Describe tu idea en al menos 10 caracteres.', path: ['experience', 'brief'] }).refine((value) => value.serviceMode !== 'SCHEDULED' || value.deliverySlotId !== undefined, {
    message: 'Elige una fecha y franja para tu pedido',
    path: ['deliverySlotId'],
  }),
});

export type CheckoutBody = z.infer<typeof checkoutBody>;
