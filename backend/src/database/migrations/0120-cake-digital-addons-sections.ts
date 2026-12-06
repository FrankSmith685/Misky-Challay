import { QueryTypes, type QueryInterface } from 'sequelize';
import type { MigrationParams } from 'umzug';

type GroupRow = { id: number };
type OptionRow = { id: number; name: string; group_id: number };
type ProductRow = { id: number };
type LinkRow = { id: number; is_active: number };

const PHYSICAL_GROUP = 'misky_catalog_complementos';
const DIGITAL_GROUP = 'misky_catalog_experiencias_digitales';
const INVITATION_GROUP = 'misky_catalog_invitaciones_digitales';

const GROUPS = [
  {
    code: DIGITAL_GROUP,
    name: 'Experiencias digitales',
    description: 'Videos, audios, imágenes y experiencias QR para acompañar tu torta.',
    maxSelection: 4,
    sortOrder: 4,
  },
  {
    code: INVITATION_GROUP,
    name: 'Invitaciones digitales',
    description: 'Invitaciones digitales listas para compartir por WhatsApp o redes sociales.',
    maxSelection: 1,
    sortOrder: 5,
  },
] as const;

const DIGITAL_OPTIONS = [
  {
    names: ['Audio personalizado', 'Experiencia: canción personalizada'],
    name: 'Audio personalizado',
    description: 'Un audio con tu dedicatoria para compartir después de la celebración.',
    price: 35,
    sortOrder: 0,
  },
  {
    names: ['Video personalizado', 'Experiencia: video personalizado'],
    name: 'Video personalizado',
    description: 'Un video corto personalizado con tu mensaje y temática.',
    price: 60,
    sortOrder: 1,
  },
  {
    names: ['Imagen y código QR', 'Imagen y codigo QR'],
    name: 'Imagen y código QR',
    description: 'Una tarjeta con QR para abrir un recuerdo desde el celular.',
    price: 25,
    sortOrder: 2,
  },
  {
    names: ['Experiencia AR / 3D'],
    name: 'Experiencia AR / 3D',
    description: 'Una escena interactiva que puedes descubrir con la cámara del celular.',
    price: 80,
    sortOrder: 3,
  },
] as const;

const INVITATION_OPTIONS = [
  {
    names: ['Invitaciones digitales', 'Invitación digital'],
    name: 'Invitaciones digitales',
    description: 'Invitación digital lista para compartir por WhatsApp o redes sociales.',
    price: 25,
    imageUrl: '/images/pastry/invitaciones-digitales.svg',
    sortOrder: 0,
  },
] as const;

const ensureGroup = async (q: QueryInterface, group: (typeof GROUPS)[number]): Promise<number> => {
  const [existing] = await q.sequelize.query<GroupRow>(
    'SELECT id FROM customization_groups WHERE code = :code LIMIT 1',
    { type: QueryTypes.SELECT, replacements: { code: group.code } },
  );
  if (existing) {
    await q.sequelize.query(
      `UPDATE customization_groups
       SET name = :name, description = :description, selection_type = 'MULTIPLE',
           min_selection = 0, max_selection = :maxSelection, free_quantity = 0,
           sort_order = :sortOrder, is_active = 1, updated_at = NOW()
       WHERE id = :id`,
      { replacements: { ...group, id: existing.id } },
    );
    return Number(existing.id);
  }
  await q.sequelize.query(
    `INSERT INTO customization_groups
      (code, name, description, selection_type, min_selection, max_selection,
       free_quantity, sort_order, is_active, created_at, updated_at)
     VALUES (:code, :name, :description, 'MULTIPLE', 0, :maxSelection,
       0, :sortOrder, 1, NOW(), NOW())`,
    { replacements: group },
  );
  const [created] = await q.sequelize.query<GroupRow>(
    'SELECT id FROM customization_groups WHERE code = :code LIMIT 1',
    { type: QueryTypes.SELECT, replacements: { code: group.code } },
  );
  if (!created) throw new Error(`No se pudo obtener el grupo creado: ${group.code}`);
  return Number(created.id);
};

const findOption = async (q: QueryInterface, groupId: number, names: readonly string[]) => {
  const [option] = await q.sequelize.query<OptionRow>(
    `SELECT id, name, group_id FROM customization_options
     WHERE group_id = :groupId AND name IN (:names)
     ORDER BY id ASC LIMIT 1`,
    { type: QueryTypes.SELECT, replacements: { groupId, names } },
  );
  return option;
};

const ensureOption = async (
  q: QueryInterface,
  targetGroupId: number,
  sourceGroupId: number,
  option: {
    names: readonly string[];
    name: string;
    description: string;
    price: number;
    sortOrder: number;
    imageUrl?: string;
  },
): Promise<void> => {
  const target = await findOption(q, targetGroupId, [option.name]);
  const source = target ? undefined : await findOption(q, sourceGroupId, option.names);
  if (target) {
    // A previous option in the old shared group must not remain selectable.
    await q.sequelize.query(
      `UPDATE customization_options SET status = 'INACTIVE', updated_at = NOW()
       WHERE group_id = :sourceGroupId AND name IN (:names)`,
      { replacements: { sourceGroupId, names: option.names } },
    );
    await q.sequelize.query(
      `UPDATE customization_options
       SET description = :description, image_url = COALESCE(image_url, :imageUrl),
           image_alt = :name, status = 'ACTIVE', sort_order = :sortOrder, updated_at = NOW()
       WHERE id = :id`,
      {
        replacements: {
          id: target.id,
          description: option.description,
          imageUrl: option.imageUrl ?? null,
          name: option.name,
          sortOrder: option.sortOrder,
        },
      },
    );
    return;
  }
  if (source) {
    await q.sequelize.query(
      `UPDATE customization_options
       SET group_id = :targetGroupId, name = :name, description = :description,
           image_url = COALESCE(image_url, :imageUrl), image_alt = :name,
           status = 'ACTIVE', sort_order = :sortOrder, updated_at = NOW()
       WHERE id = :id`,
      {
        replacements: {
          id: source.id,
          targetGroupId,
          name: option.name,
          description: option.description,
          imageUrl: option.imageUrl ?? null,
          sortOrder: option.sortOrder,
        },
      },
    );
    return;
  }
  await q.sequelize.query(
    `INSERT INTO customization_options
      (group_id, name, description, image_url, image_alt, image_position,
       dietary_tags, allergens, spice_level, price_delta, charge_always,
       cake_scale_with_servings, calories, protein, carbs, fat, max_per_item,
       inventory_item_id, consumption_quantity, production_minutes_json, status,
       sort_order, created_at, updated_at, version)
     VALUES (:targetGroupId, :name, :description, :imageUrl, :name, '50% 50%',
       '[]', '[]', 0, :price, 1, 0, 0, 0, 0, 0, 1, NULL, 0, '{}', 'ACTIVE',
       :sortOrder, NOW(), NOW(), 1)`,
    {
      replacements: {
        targetGroupId,
        name: option.name,
        description: option.description,
        imageUrl: option.imageUrl ?? null,
        price: option.price,
        sortOrder: option.sortOrder,
      },
    },
  );
};

const ensureProductLink = async (q: QueryInterface, productId: number, groupId: number): Promise<void> => {
  const [existing] = await q.sequelize.query<LinkRow>(
    `SELECT id, is_active FROM product_customization_groups
     WHERE product_id = :productId AND group_id = :groupId AND variant_id IS NULL
     ORDER BY id ASC LIMIT 1`,
    { type: QueryTypes.SELECT, replacements: { productId, groupId } },
  );
  if (existing) {
    if (!existing.is_active) {
      await q.sequelize.query(
        'UPDATE product_customization_groups SET is_active = 1, updated_at = NOW() WHERE id = :id',
        { replacements: { id: existing.id } },
      );
    }
    return;
  }
  const [sort] = await q.sequelize.query<{ max_sort_order: number | null }>(
    `SELECT MAX(sort_order) AS max_sort_order FROM product_customization_groups
     WHERE product_id = :productId`,
    { type: QueryTypes.SELECT, replacements: { productId } },
  );
  await q.sequelize.query(
    `INSERT INTO product_customization_groups
      (product_id, group_id, variant_id, min_selection_override, max_selection_override,
       free_quantity_override, sort_order, is_active, created_at, updated_at)
     VALUES (:productId, :groupId, NULL, NULL, NULL, NULL, :sortOrder, 1, NOW(), NOW())`,
    {
      replacements: {
        productId,
        groupId,
        sortOrder: Number(sort?.max_sort_order ?? -1) + 1,
      },
    },
  );
};

/** Separa los extras digitales y los publica en todas las tortas activas del catálogo. */
export const up = async ({ context: q }: MigrationParams<QueryInterface>): Promise<void> => {
  const [physical] = await q.sequelize.query<GroupRow>(
    'SELECT id FROM customization_groups WHERE code = :code LIMIT 1',
    { type: QueryTypes.SELECT, replacements: { code: PHYSICAL_GROUP } },
  );
  if (!physical) return;

  const digitalGroupId = await ensureGroup(q, GROUPS[0]);
  const invitationGroupId = await ensureGroup(q, GROUPS[1]);
  const physicalGroupId = Number(physical.id);

  for (const option of DIGITAL_OPTIONS) await ensureOption(q, digitalGroupId, physicalGroupId, option);
  for (const option of INVITATION_OPTIONS) await ensureOption(q, invitationGroupId, physicalGroupId, option);

  await q.sequelize.query(
    `UPDATE customization_groups
     SET name = 'Adicionales', description = 'Complementos físicos para acompañar tu torta.',
         selection_type = 'MULTIPLE', min_selection = 0, max_selection = 6,
         free_quantity = 0, is_active = 1, updated_at = NOW()
     WHERE id = :id`,
    { replacements: { id: physicalGroupId } },
  );

  const products = await q.sequelize.query<ProductRow>(
    `SELECT id FROM products
     WHERE family = 'CAKE' AND status = 'ACTIVE' AND deleted_at IS NULL`,
    { type: QueryTypes.SELECT },
  );
  for (const product of products) {
    for (const groupId of [physicalGroupId, digitalGroupId, invitationGroupId]) {
      await ensureProductLink(q, Number(product.id), groupId);
    }
  }
};

/** Los extras y sus precios se conservan para no alterar pedidos históricos. */
export const down = async (): Promise<void> => undefined;
