import { QueryTypes, type QueryInterface } from 'sequelize';
import type { MigrationParams } from 'umzug';

type ProductRow = { id: number };
type GroupRow = { id: number };
type LinkRow = { id: number; is_active: number; sort_order: number };
type OptionRow = { id: number };

/**
 * Opciones comerciales para los extras de experiencia que acompañan una torta.
 *
 * Son opciones del catálogo (no una experiencia publicada por sí mismas): el
 * equipo puede editar precio, descripción, imagen, disponibilidad y stock desde
 * Superadmin después de aplicar esta migración.
 */
const EXPERIENCE_ADDONS = [
  {
    name: 'Experiencia: canción personalizada',
    description: 'Una canción y dedicatoria personalizadas para compartir con tu pedido.',
    price: 35,
  },
  {
    name: 'Experiencia: video personalizado',
    description: 'Un video corto personalizado con tu mensaje y temática.',
    price: 60,
  },
  {
    name: 'Invitación digital',
    description: 'Invitación digital lista para compartir por WhatsApp o redes sociales.',
    price: 25,
  },
] as const;

const GROUP_CODE = 'misky_catalog_complementos';

/** Agrega los extras una sola vez y conserva las ediciones del administrador. */
export const up = async ({ context: q }: MigrationParams<QueryInterface>): Promise<void> => {
  const [existingGroup] = await q.sequelize.query<GroupRow>(
    'SELECT id FROM customization_groups WHERE code = :code LIMIT 1',
    { type: QueryTypes.SELECT, replacements: { code: GROUP_CODE } },
  );

  let groupId: number;
  if (existingGroup) {
    groupId = Number(existingGroup.id);
  } else {
    const [insertId] = await q.sequelize.query(
      `INSERT INTO customization_groups
        (code, name, description, selection_type, min_selection, max_selection, free_quantity, sort_order, is_active, created_at, updated_at)
       VALUES (:code, 'Adicionales',
        'Complementos y experiencias para acompañar tu torta.',
        'MULTIPLE', 0, 12, 0, 3, 1, NOW(), NOW())`,
      { type: QueryTypes.INSERT, replacements: { code: GROUP_CODE } },
    );
    groupId = Number(insertId);
    if (!Number.isSafeInteger(groupId) || groupId <= 0) {
      throw new Error(`No se pudo obtener el id del grupo de adicionales creado: ${String(insertId)}`);
    }
  }

  // Vincula el grupo al producto público cuando ya existe. Si una instalación
  // todavía no creó la torta, el grupo queda listo para que el seeder o Superadmin
  // lo vincule después.
  const [product] = await q.sequelize.query<ProductRow>(
    `SELECT id FROM products
     WHERE slug = 'torta-a-tu-gusto' AND type = 'CUSTOMIZABLE' AND deleted_at IS NULL
     LIMIT 1`,
    { type: QueryTypes.SELECT },
  );
  if (product) {
    const [link] = await q.sequelize.query<LinkRow>(
      `SELECT id, is_active, sort_order
       FROM product_customization_groups
       WHERE product_id = :productId AND group_id = :groupId AND variant_id IS NULL
       ORDER BY id ASC LIMIT 1`,
      { type: QueryTypes.SELECT, replacements: { productId: product.id, groupId } },
    );
    if (link) {
      if (!link.is_active) {
        await q.sequelize.query(
          'UPDATE product_customization_groups SET is_active = 1, updated_at = NOW() WHERE id = :id',
          { replacements: { id: link.id } },
        );
      }
    } else {
      const [sortRow] = await q.sequelize.query<{ max_sort_order: number | null }>(
        `SELECT MAX(sort_order) AS max_sort_order
         FROM product_customization_groups WHERE product_id = :productId`,
        { type: QueryTypes.SELECT, replacements: { productId: product.id } },
      );
      await q.sequelize.query(
        `INSERT INTO product_customization_groups
          (product_id, group_id, variant_id, min_selection_override, max_selection_override,
           free_quantity_override, sort_order, is_active, created_at, updated_at)
         VALUES (:productId, :groupId, NULL, NULL, NULL, NULL, :sortOrder, 1, NOW(), NOW())`,
        {
          replacements: {
            productId: product.id,
            groupId,
            sortOrder: Number(sortRow?.max_sort_order ?? 0) + 1,
          },
        },
      );
    }
  }

  const [sortRow] = await q.sequelize.query<{ max_sort_order: number | null }>(
    'SELECT MAX(sort_order) AS max_sort_order FROM customization_options WHERE group_id = :groupId',
    { type: QueryTypes.SELECT, replacements: { groupId } },
  );
  let nextSortOrder = Number(sortRow?.max_sort_order ?? -1) + 1;

  for (const addon of EXPERIENCE_ADDONS) {
    const [existingOption] = await q.sequelize.query<OptionRow>(
      `SELECT id FROM customization_options
       WHERE group_id = :groupId AND name = :name LIMIT 1`,
      { type: QueryTypes.SELECT, replacements: { groupId, name: addon.name } },
    );
    if (existingOption) continue;

    await q.sequelize.query(
      `INSERT INTO customization_options
        (group_id, name, description, image_url, image_alt, image_position, dietary_tags, allergens,
         spice_level, price_delta, charge_always, cake_scale_with_servings, calories, protein, carbs,
         fat, max_per_item, inventory_item_id, consumption_quantity, production_minutes_json, status,
         sort_order, created_at, updated_at, version)
       VALUES (:groupId, :name, :description, NULL, :imageAlt, '50% 50%', '[]', '[]',
         0, :price, 1, 0, 0, 0, 0, 0, 12, NULL, 0, '{}', 'ACTIVE',
         :sortOrder, NOW(), NOW(), 1)`,
      {
        replacements: {
          groupId,
          name: addon.name,
          description: addon.description,
          imageAlt: addon.name,
          price: addon.price,
          sortOrder: nextSortOrder,
        },
      },
    );
    nextSortOrder += 1;
  }
};

/** La migración conserva opciones y pedidos históricos si se revierte el código. */
export const down = async (): Promise<void> => undefined;
