import { QueryTypes, type QueryInterface } from 'sequelize';
import type { MigrationParams } from 'umzug';

type GroupRow = { id: number };
type ProductRow = { id: number };
type OptionRow = { id: number; name: string; image_url: string | null; status: string };

const GROUP_CODE = 'misky_catalog_complementos';

const DEFAULT_ADDONS = [
  {
    name: 'Cupcakes con la misma temática',
    legacyNames: ['Cupcakes'],
    description: 'Cupcakes con la misma temática.',
    imageUrl: '/images/pastry/cupcakes.svg',
    price: 36,
  },
  {
    name: 'Galletas personalizadas',
    legacyNames: ['Galletas decoradas'],
    description: 'Galletas personalizadas.',
    imageUrl: '/images/pastry/galletas-decoradas.svg',
    price: 30,
  },
  {
    name: 'Cake pops',
    legacyNames: ['Paletitas de torta'],
    description: 'Cake pops.',
    imageUrl: '/images/pastry/cake-pops.svg',
    price: 30,
  },
  {
    name: 'Mini tortas',
    legacyNames: ['Mini alfajores'],
    description: 'Mini tortas.',
    imageUrl: '/images/pastry/mini-tortas.svg',
    price: 32,
  },
  {
    name: 'Topper',
    legacyNames: [],
    description: 'Topper personalizado para tu torta.',
    imageUrl: '/images/pastry/topper.svg',
    price: 20,
  },
  {
    name: 'Invitaciones digitales',
    legacyNames: ['Invitación digital'],
    description: 'Invitaciones digitales listas para compartir.',
    imageUrl: '/images/pastry/invitaciones-digitales.svg',
    price: 25,
  },
] as const;

const legacyDefaultImages: Record<string, string> = {
  'Mini alfajores': '/images/pastry/mini-alfajores.png',
  'Invitación digital': '',
};

/** Deja Adicionales con el catálogo inicial acordado y conserva el historial. */
export const up = async ({ context: q }: MigrationParams<QueryInterface>): Promise<void> => {
  const [group] = await q.sequelize.query<GroupRow>(
    'SELECT id FROM customization_groups WHERE code = :code LIMIT 1',
    { type: QueryTypes.SELECT, replacements: { code: GROUP_CODE } },
  );
  if (!group) return;

  const groupId = Number(group.id);
  const options = await q.sequelize.query<OptionRow>(
    `SELECT id, name, image_url, status
     FROM customization_options WHERE group_id = :groupId ORDER BY sort_order, id`,
    { type: QueryTypes.SELECT, replacements: { groupId } },
  );
  const byName = new Map(options.map((option) => [option.name, option]));
  const targetIds: number[] = [];

  for (const [sortOrder, addon] of DEFAULT_ADDONS.entries()) {
    let option = byName.get(addon.name);
    if (!option) {
      const legacyName = addon.legacyNames.find((name) => byName.has(name));
      if (legacyName) option = byName.get(legacyName);
    }

    if (option) {
      const legacyImage = legacyDefaultImages[option.name];
      const replaceImage = !option.image_url || Boolean(legacyImage && option.image_url === legacyImage);
      await q.sequelize.query(
        `UPDATE customization_options
         SET name = :name,
             description = :description,
             image_url = ${replaceImage ? ':imageUrl' : 'image_url'},
             image_alt = :imageAlt,
             status = 'ACTIVE',
             sort_order = :sortOrder,
             updated_at = NOW()
         WHERE id = :id`,
        {
          replacements: {
            id: option.id,
            name: addon.name,
            description: addon.description,
            imageUrl: addon.imageUrl,
            imageAlt: addon.name,
            sortOrder,
          },
        },
      );
      targetIds.push(option.id);
      byName.set(addon.name, { ...option, name: addon.name, image_url: replaceImage ? addon.imageUrl : option.image_url, status: 'ACTIVE' });
      continue;
    }

    const [insertId] = await q.sequelize.query(
      `INSERT INTO customization_options
        (group_id, name, description, image_url, image_alt, image_position, dietary_tags, allergens,
         spice_level, price_delta, charge_always, cake_scale_with_servings, calories, protein, carbs,
         fat, max_per_item, inventory_item_id, consumption_quantity, production_minutes_json, status,
         sort_order, created_at, updated_at, version)
       VALUES (:groupId, :name, :description, :imageUrl, :imageAlt, '50% 50%', '[]', '[]',
         0, :price, 1, 0, 0, 0, 0, 0, 12, NULL, 0, '{}', 'ACTIVE',
         :sortOrder, NOW(), NOW(), 1)`,
      {
        type: QueryTypes.INSERT,
        replacements: {
          groupId,
          name: addon.name,
          description: addon.description,
          imageUrl: addon.imageUrl,
          imageAlt: addon.name,
          price: addon.price,
          sortOrder,
        },
      },
    );
    const insertedId = Number(insertId);
    if (!Number.isSafeInteger(insertedId) || insertedId <= 0) {
      throw new Error(`No se pudo obtener el id de la opcion adicional creada: ${String(insertId)}`);
    }
    targetIds.push(insertedId);
  }

  if (targetIds.length) {
    await q.sequelize.query(
      `UPDATE customization_options
       SET status = 'INACTIVE', updated_at = NOW()
       WHERE group_id = :groupId AND id NOT IN (:targetIds)`,
      { replacements: { groupId, targetIds } },
    );
  }

  await q.sequelize.query(
    `UPDATE customization_groups
     SET name = 'Adicionales',
         description = 'Elige los adicionales para acompañar tu torta.',
         selection_type = 'MULTIPLE', min_selection = 0, max_selection = 6,
         free_quantity = 0, is_active = 1, updated_at = NOW()
     WHERE id = :groupId`,
    { replacements: { groupId } },
  );

  const [product] = await q.sequelize.query<ProductRow>(
    `SELECT p.id FROM products p
     WHERE p.slug = 'torta-a-tu-gusto' AND p.deleted_at IS NULL LIMIT 1`,
    { type: QueryTypes.SELECT },
  );
  if (product) {
    await q.sequelize.query(
      `UPDATE product_customization_groups
       SET min_selection_override = NULL, max_selection_override = NULL,
           free_quantity_override = NULL, updated_at = NOW()
       WHERE product_id = :productId AND group_id = :groupId AND variant_id IS NULL`,
      { replacements: { productId: product.id, groupId } },
    );
  }
};

/** Se conservan las opciones inactivas para no alterar pedidos históricos. */
export const down = async (): Promise<void> => undefined;
