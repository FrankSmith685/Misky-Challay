import { QueryTypes, type QueryInterface } from 'sequelize';
import type { MigrationParams } from 'umzug';

type GroupRow = { id: number };
type ProductRow = { id: number };
type CountRow = { count: number };
type LinkRow = { id: number; is_active: number };

const PHYSICAL_GROUP = 'misky_catalog_complementos';
const DIGITAL_GROUPS = [
  'misky_catalog_experiencias_digitales',
  'misky_catalog_invitaciones_digitales',
] as const;

const getGroupId = async (q: QueryInterface, code: string): Promise<number | null> => {
  const [row] = await q.sequelize.query<GroupRow>(
    'SELECT id FROM customization_groups WHERE code = :code LIMIT 1',
    { type: QueryTypes.SELECT, replacements: { code } },
  );
  return row ? Number(row.id) : null;
};

const ensureSharedLink = async (q: QueryInterface, productId: number, groupId: number): Promise<void> => {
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
    'SELECT MAX(sort_order) AS max_sort_order FROM product_customization_groups WHERE product_id = :productId',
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

/** Evita repetir el bloque físico cuando el producto ya lo gestiona por presentación. */
export const up = async ({ context: q }: MigrationParams<QueryInterface>): Promise<void> => {
  const physicalGroupId = await getGroupId(q, PHYSICAL_GROUP);
  const digitalGroupIds = (await Promise.all(DIGITAL_GROUPS.map((code) => getGroupId(q, code))))
    .filter((id): id is number => id !== null);
  if (!physicalGroupId || digitalGroupIds.length === 0) return;

  const products = await q.sequelize.query<ProductRow>(
    `SELECT id FROM products WHERE family = 'CAKE' AND status = 'ACTIVE' AND deleted_at IS NULL`,
    { type: QueryTypes.SELECT },
  );
  for (const product of products) {
    const [variantPhysical] = await q.sequelize.query<CountRow>(
      `SELECT COUNT(*) AS count
       FROM product_customization_groups pcg
       JOIN customization_groups cg ON cg.id = pcg.group_id
       WHERE pcg.product_id = :productId AND pcg.variant_id IS NOT NULL
         AND pcg.is_active = 1
         AND (cg.id = :physicalGroupId OR LOWER(cg.name) = 'adicionales')`,
      { type: QueryTypes.SELECT, replacements: { productId: product.id, physicalGroupId } },
    );
    if (Number(variantPhysical?.count ?? 0) > 0) {
      await q.sequelize.query(
        `UPDATE product_customization_groups
         SET is_active = 0, updated_at = NOW()
         WHERE product_id = :productId AND group_id = :physicalGroupId AND variant_id IS NULL`,
        { replacements: { productId: product.id, physicalGroupId } },
      );
    } else {
      await ensureSharedLink(q, Number(product.id), physicalGroupId);
    }
    for (const groupId of digitalGroupIds) await ensureSharedLink(q, Number(product.id), groupId);
  }
};

/** Los enlaces históricos se conservan para no modificar pedidos ya registrados. */
export const down = async (): Promise<void> => undefined;
