import { QueryTypes, type QueryInterface } from 'sequelize';
import type { MigrationParams } from 'umzug';

const previous = {
  homeTitle: 'Tortas personalizadas y postres | Misky Challay',
  homeDescription: 'Crea tu torta con el tamaño, bizcocho y relleno que prefieras. Consulta precios, programa delivery o recojo y sigue tu pedido en Misky Challay.',
};

const updated = {
  homeTitle: 'Tortas personalizadas y artesanales | Misky Challay',
  homeDescription: 'Misky Challay es una pastelería digital artesanal. Personaliza tu torta, elige el sabor y el relleno, y haz tu pedido en línea.',
};

type HomeSeo = typeof previous;
type Content = { seo?: Partial<HomeSeo> };
type Draft = { baseVersion: number; content: Content };

const readJson = <T>(value: T | string): T =>
  typeof value === 'string' ? JSON.parse(value) as T : value;

const refreshSeo = (content: Content, from: HomeSeo, to: HomeSeo): Content => {
  const { seo } = content;
  if (!seo) return content;

  const homeTitle = seo.homeTitle === from.homeTitle ? to.homeTitle : seo.homeTitle;
  const homeDescription = seo.homeDescription === from.homeDescription ? to.homeDescription : seo.homeDescription;
  if (homeTitle === seo.homeTitle && homeDescription === seo.homeDescription) return content;

  return { ...content, seo: { ...seo, homeTitle, homeDescription } };
};

const refreshStorefront = async (q: QueryInterface, from: HomeSeo, to: HomeSeo): Promise<void> => {
  await q.sequelize.transaction(async (transaction) => {
    const [published] = await q.sequelize.query<{ version: number; document: Content | string }>(
      'SELECT version, content_json AS document FROM storefront_settings WHERE id = 1 FOR UPDATE',
      { type: QueryTypes.SELECT, transaction },
    );
    if (!published) return;

    const content = readJson<Content>(published.document);
    const next = refreshSeo(content, from, to);
    if (next === content) return;

    const version = published.version + 1;
    await q.sequelize.query(
      'UPDATE storefront_settings SET content_json = :document, version = :version, updated_at = NOW() WHERE id = 1',
      { replacements: { document: JSON.stringify(next), version }, transaction },
    );

    const [draft] = await q.sequelize.query<{ id: number; payload: Draft | string }>(
      "SELECT id, payload FROM admin_drafts WHERE `key` = 'storefront:global' AND status IN ('DRAFT', 'SCHEDULED') FOR UPDATE",
      { type: QueryTypes.SELECT, transaction },
    );
    if (!draft) return;

    const payload = readJson<Draft>(draft.payload);
    if (payload.baseVersion !== published.version) return;

    await q.sequelize.query(
      'UPDATE admin_drafts SET payload = :payload, updated_at = NOW() WHERE id = :id',
      {
        replacements: {
          id: draft.id,
          payload: JSON.stringify({ ...payload, baseVersion: version, content: refreshSeo(payload.content, from, to) }),
        },
        transaction,
      },
    );
  });
};

export const up = ({ context }: MigrationParams<QueryInterface>) => refreshStorefront(context, previous, updated);
export const down = ({ context }: MigrationParams<QueryInterface>) => refreshStorefront(context, updated, previous);
