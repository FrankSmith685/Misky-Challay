import { z } from 'zod';
import { ApiError } from '@shared/errors/ApiError';
import {
  COMMUNICATION_EVENTS,
  messagingConfigService,
  type templateChecksSchema,
} from './communications.config';
import { defaultWhatsappTemplate } from './communications.defaults';

const accountId = z
  .string()
  .trim()
  .regex(/^\d+$/, 'Usa el identificador numérico de la cuenta de WhatsApp (WABA).')
  .max(60);
export const templateListSchema = z.object({
  businessAccountId: accountId.optional(),
  after: z.string().max(2048).optional(),
});
export const defaultTemplateSetupSchema = z.object({
  businessAccountId: accountId.optional(),
  createMissing: z.boolean().default(false),
});
export const templateCreateSchema = z.object({
  businessAccountId: accountId.optional(),
  name: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .regex(/^[a-z0-9_]+$/, 'Usa minúsculas, números y guiones bajos.'),
  category: z.enum(['UTILITY', 'MARKETING']),
  body: z
    .string()
    .trim()
    .min(10)
    .max(1024)
    .superRefine((text, context) => {
      const variables = [...text.matchAll(/\{\{([^{}]+)\}\}/g)].map((match) => match[1]);
      const remainder = text.replace(/\{\{[^{}]+\}\}/g, '');
      if (variables.join(',') !== '1,2' || /[{}]/.test(remainder))
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Incluye {{1}} y {{2}}, una vez cada una y en ese orden: referencia y enlace.',
        });
    }),
  exampleReference: z.string().trim().min(1).max(100),
  exampleUrl: z
    .string()
    .trim()
    .max(1000)
    .url()
    .refine((value) => /^https:\/\//i.test(value), 'Usa un enlace HTTPS de ejemplo.'),
});
type Runtime = Awaited<ReturnType<typeof messagingConfigService.runtime>>;
type GraphPage<T> = { data: T[]; paging?: { next?: string; cursors?: { after?: string } } };
type Component = {
  type: string;
  format?: string;
  text?: string;
  buttons?: Array<{ type?: string; url?: string }>;
};
export interface MetaTemplate {
  id: string;
  name: string;
  language: string;
  status: string;
  category: string;
  body: string;
  compatible: boolean;
}

async function graph<T>(
  runtime: Runtime,
  path: string,
  params: Record<string, string> = {},
  body?: unknown,
): Promise<T> {
  const url = new URL(`https://graph.facebook.com/${runtime.config.graphVersion}/${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  let response: Response;
  try {
    response = await fetch(url.toString(), {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${runtime.accessToken}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new ApiError(
      502,
      body
        ? 'No pudimos confirmar la creación en Meta. Actualiza la lista antes de volver a enviar para evitar duplicados.'
        : 'No pudimos consultar Meta. Conservamos tus datos; vuelve a intentarlo.',
      'META_UNAVAILABLE',
    );
  }
  const result = (await response.json().catch(() => null)) as
    ({ error?: { code?: number } } & Record<string, unknown>) | null;
  if (!response.ok || !result || result.error) {
    const code = result?.error?.code;
    if (code === 190)
      throw ApiError.badRequest(
        'El token de Meta venció o fue revocado. Reemplázalo en Conexión con Meta.',
      );
    if (code === 10 || (code !== undefined && code >= 200 && code <= 299))
      throw ApiError.forbidden(
        'El token necesita whatsapp_business_management y acceso a esta cuenta de WhatsApp. Revisa los activos del usuario del sistema en Meta.',
      );
    if (response.status === 429 || code === 80008)
      throw ApiError.tooManyRequests(
        'Meta limitó temporalmente las solicitudes. Espera antes de volver a intentarlo.',
      );
    throw ApiError.badRequest(
      body
        ? `Meta no aceptó la plantilla (código ${Number.isInteger(code) ? code : response.status}). Comprueba el nombre, sus ejemplos y si ya existe en este idioma.`
        : `Meta no pudo consultar esta cuenta (código ${Number.isInteger(code) ? code : response.status}). Comprueba el identificador WABA y los permisos del token.`,
    );
  }
  return result as T;
}

async function context(requestedId?: string, override?: Runtime) {
  const runtime = override ?? (await messagingConfigService.runtime());
  const id = accountId.safeParse(requestedId || runtime.config.businessAccountId);
  if (!id.success)
    throw ApiError.unprocessable(
      'Agrega el identificador de la cuenta de WhatsApp (WABA). Es distinto del identificador del número y del de la app.',
    );
  if (
    !runtime.accessToken ||
    !/^\d+$/.test(runtime.config.phoneNumberId) ||
    !/^v\d+\.\d+$/.test(runtime.config.graphVersion)
  )
    throw ApiError.unprocessable(
      'Guarda primero el número, la versión Graph y el access token en Conexión con Meta.',
    );
  // Verify ownership before listing or creating: templates are account assets, not phone assets.
  let after = '';
  const seen = new Set<string>();
  for (let page = 0; page < 20; page += 1) {
    const phones = await graph<
      GraphPage<{ id: string; display_phone_number?: string; verified_name?: string }>
    >(runtime, `${id.data}/phone_numbers`, {
      fields: 'id,display_phone_number,verified_name',
      limit: '100',
      ...(after ? { after } : {}),
    });
    const phone = phones.data?.find((item) => item.id === runtime.config.phoneNumberId);
    if (phone) {
      const account = await graph<{ id: string; name?: string }>(runtime, id.data, {
        fields: 'id,name',
      });
      return {
        runtime,
        id: id.data,
        account: {
          id: id.data,
          name: account.name ?? '',
          phone: phone.display_phone_number ?? '',
          verifiedName: phone.verified_name ?? '',
        },
      };
    }
    const next = phones.paging?.next && phones.paging.cursors?.after;
    if (!next || seen.has(next)) break;
    seen.add(next);
    after = next;
  }
  throw ApiError.unprocessable(
    'Esta cuenta WABA no contiene el número emisor guardado. Selecciona la cuenta de ese número para evitar crear plantillas en la cuenta de prueba.',
  );
}

function normalizeTemplate(
  item: {
    id: string;
    name: string;
    language: string;
    status: string;
    category: string;
    parameter_format?: string;
    components?: Component[];
  },
  language: string,
): MetaTemplate {
  const components = item.components ?? [];
  const body = components.find((component) => component.type.toUpperCase() === 'BODY')?.text ?? '';
  const variables = [...body.matchAll(/\{\{([^{}]+)\}\}/g)].map((match) => match[1]);
  const compatible =
    item.language === language &&
    item.parameter_format !== 'NAMED' &&
    variables.join(',') === '1,2' &&
    !components.some((component) => {
      const type = component.type.toUpperCase();
      if (type === 'BODY' || type === 'FOOTER') return false;
      if (type === 'HEADER')
        return component.format !== 'TEXT' || /\{\{/.test(component.text ?? '');
      // Current dispatcher only supplies BODY parameters. Media and interactive components need another payload.
      return true;
    });
  return {
    id: item.id,
    name: item.name,
    language: item.language,
    status: item.status,
    category: item.category,
    body,
    compatible,
  };
}

export const metaTemplateService = {
  async prepareDefaults(input: z.infer<typeof defaultTemplateSetupSchema>, actorId?: number) {
    const { runtime, id, account } = await context(input.businessAccountId);
    if (!runtime.config.testMode)
      throw ApiError.conflict('La preparación de plantillas requiere el modo de prueba.');
    const remote = await allTemplates(runtime, id);
    const items: Array<MetaTemplate & { event: string; created: boolean; error?: string }> = [];
    let stopped = false;
    for (const event of COMMUNICATION_EVENTS) {
      const definition = defaultWhatsappTemplate(event);
      const configured = runtime.config.events[event]?.template.trim();
      const name = configured || definition.name;
      let item = remote.find(
        (entry) => entry.name === name && entry.language === runtime.config.language,
      );
      let created = false;
      let error: string | undefined;
      if (
        !item &&
        input.createMissing &&
        !stopped &&
        (!configured || configured === definition.name)
      ) {
        try {
          item = await createInAccount(runtime, id, { ...definition, businessAccountId: id });
          remote.push(item);
          created = true;
        } catch (cause) {
          stopped = true;
          error =
            cause instanceof ApiError
              ? cause.message
              : 'No se pudo confirmar la creación. Consulta las plantillas antes de reintentar.';
        }
      }
      if (configured && configured !== definition.name && !item)
        error =
          'La plantilla personalizada no existe en esta cuenta o idioma. Se conservó su asignación.';
      items.push({
        ...(item ?? {
          id: '',
          name,
          language: runtime.config.language,
          body: definition.body,
          category: 'UTILITY',
          status: error ? 'ERROR' : 'MISSING',
          compatible: false,
        }),
        event,
        created,
        ...(error ? { error } : {}),
      });
    }
    const checks = {
      businessAccountId: id,
      language: runtime.config.language,
      checkedAt: new Date().toISOString(),
      templates: Object.fromEntries(
        items.map((item) => [
          item.event,
          { name: item.name, status: item.status, compatible: item.compatible },
        ]),
      ),
    };
    const settings = await messagingConfigService.applyTemplateSetup(
      runtime.config,
      checks,
      actorId,
    );
    return {
      account,
      items,
      settings,
      summary: {
        total: items.length,
        created: items.filter((item) => item.created).length,
        approved: items.filter((item) => item.status === 'APPROVED' && item.compatible).length,
        pending: items.filter((item) => item.status === 'PENDING').length,
        attention: items.filter(
          (item) => (item.status !== 'APPROVED' && item.status !== 'PENDING') || !item.compatible,
        ).length,
      },
    };
  },
  async verifyForActivation(runtime: Runtime): Promise<z.infer<typeof templateChecksSchema>> {
    const { id } = await context(runtime.config.businessAccountId, runtime);
    const remote = await allTemplates(runtime, id);
    const templates = Object.fromEntries(
      Object.entries(runtime.config.events).map(([event, rule]) => {
        const item = remote.find(
          (item) => item.name === rule.template && item.language === runtime.config.language,
        );
        return [
          event,
          {
            name: rule.template,
            status: item?.status ?? 'MISSING',
            compatible: item?.compatible ?? false,
          },
        ];
      }),
    );
    const invalid = Object.entries(runtime.config.events)
      .filter(
        ([event, rule]) =>
          rule.whatsapp &&
          (templates[event]?.status !== 'APPROVED' || !templates[event]?.compatible),
      )
      .map(([event]) => event);
    if (invalid.length)
      throw ApiError.unprocessable(
        `Meta todavía no tiene plantillas aprobadas y compatibles para: ${invalid.join(', ')}. Conservamos el modo de prueba.`,
      );
    return {
      businessAccountId: id,
      language: runtime.config.language,
      checkedAt: new Date().toISOString(),
      templates,
    };
  },
  async list(input: z.infer<typeof templateListSchema> = {}) {
    const { runtime, id, account } = await context(input.businessAccountId);
    const result = await graph<GraphPage<Parameters<typeof normalizeTemplate>[0]>>(
      runtime,
      `${id}/message_templates`,
      {
        fields: 'id,name,language,status,category,components',
        limit: '50',
        ...(input.after ? { after: input.after } : {}),
      },
    );
    if (!Array.isArray(result.data))
      throw new ApiError(
        502,
        'Meta devolvió una lista de plantillas no válida.',
        'META_UNAVAILABLE',
      );
    return {
      account,
      items: result.data.map((item) => normalizeTemplate(item, runtime.config.language)),
      next: result.paging?.next ? (result.paging.cursors?.after ?? null) : null,
    };
  },
  async create(raw: z.infer<typeof templateCreateSchema>) {
    const input = templateCreateSchema.parse(raw);
    const { runtime, id, account } = await context(input.businessAccountId);
    return { account, template: await createInAccount(runtime, id, input) };
  },
};

async function allTemplates(runtime: Runtime, id: string) {
  const items: MetaTemplate[] = [];
  let after = '';
  const seen = new Set<string>();
  for (let page = 0; page < 100; page += 1) {
    const result = await graph<GraphPage<Parameters<typeof normalizeTemplate>[0]>>(
      runtime,
      `${id}/message_templates`,
      {
        fields: 'id,name,language,status,category,components',
        limit: '100',
        ...(after ? { after } : {}),
      },
    );
    if (!Array.isArray(result.data))
      throw new ApiError(
        502,
        'Meta devolvió una lista de plantillas no válida.',
        'META_UNAVAILABLE',
      );
    items.push(...result.data.map((item) => normalizeTemplate(item, runtime.config.language)));
    if (!result.paging?.next) return items;
    const next = result.paging.cursors?.after;
    if (!next || seen.has(next)) break;
    seen.add(next);
    after = next;
  }
  throw new ApiError(
    502,
    'No se pudo consultar la lista completa de Meta. No creamos plantillas para evitar duplicados.',
    'META_UNAVAILABLE',
  );
}

async function createInAccount(
  runtime: Runtime,
  id: string,
  input: z.infer<typeof templateCreateSchema>,
): Promise<MetaTemplate> {
  const result = await graph<{ id?: string; status?: string; category?: string }>(
    runtime,
    `${id}/message_templates`,
    {},
    {
      name: input.name,
      language: runtime.config.language,
      category: input.category,
      parameter_format: 'POSITIONAL',
      components: [
        {
          type: 'BODY',
          text: input.body,
          example: { body_text: [[input.exampleReference, input.exampleUrl]] },
        },
      ],
    },
  );
  if (!result.id)
    throw new ApiError(
      502,
      'Meta no confirmó la plantilla. Consulta la lista antes de volver a enviarla.',
      'META_UNAVAILABLE',
    );
  return {
    id: result.id,
    name: input.name,
    language: runtime.config.language,
    status: result.status ?? 'PENDING',
    category: result.category ?? input.category,
    body: input.body,
    compatible: true,
  };
}
