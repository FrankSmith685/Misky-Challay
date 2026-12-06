import { useEffect, useRef, useState } from 'react';
import { FileCheck2, Plus, RefreshCw } from 'lucide-react';
import { Alert } from '@components/ui/Alert';
import { Badge, type BadgeVariant } from '@components/ui/Badge';
import { Button } from '@components/ui/Button';
import { Input } from '@components/ui/Input';
import { Modal } from '@components/ui/Modal';
import { Select, SelectOption } from '@components/ui/Select';
import { Tabs } from '@components/ui/Tabs';
import { Textarea } from '@components/ui/Textarea';
import { getApiErrorMessage } from '@services/api/client';
import {
  communicationsApi,
  ORDER_TEMPLATE_SUGGESTIONS,
  type MessagingConfig,
  type TemplateDraft,
  type TemplatePage,
} from '../services/communications.service';
import './CommunicationsTemplates.css';

const messages: Record<string, string> = {
  PAYMENT_PENDING: 'Tu pedido {{1}} está pendiente de pago.',
  PAYMENT_REMINDER: 'Te recordamos que el pago de tu pedido {{1}} sigue pendiente.',
  PAYMENT_FAILED: 'No se completó el intento de pago de tu pedido {{1}}.',
  PAYMENT_EXPIRED: 'El plazo de pago de tu pedido {{1}} ha vencido.',
  PAYMENT_REPORTED: 'Recibimos el reporte de pago de tu pedido {{1}}. Está pendiente de revisión.',
  PAYMENT_OBSERVED:
    'El reporte de pago de tu pedido {{1}} necesita una corrección. Revisa las observaciones.',
  PAYMENT_APPROVED: 'Verificamos el pago de tu pedido {{1}}.',
  PAYMENT_REJECTED:
    'El reporte de pago de tu pedido {{1}} fue rechazado. Revisa el motivo en el detalle.',
  PAYMENT_REFUNDED: 'Registramos una devolución para tu pedido {{1}}. Revisa su detalle.',
  ORDER_RECEIVED: 'Recibimos tu pedido {{1}}. El pago está pendiente de confirmación.',
  ORDER_CONFIRMED: 'Tu pedido {{1}} está confirmado.',
  ORDER_PREPARING: 'Tu pedido {{1}} está en preparación.',
  ORDER_READY: 'Tu pedido {{1}} está listo para entregar.',
  ORDER_OUT_FOR_DELIVERY: 'Tu pedido {{1}} está en reparto.',
  ORDER_DELIVERED: 'Tu pedido {{1}} fue entregado.',
  ORDER_CANCELLED: 'Tu pedido {{1}} fue cancelado.',
  DESIGN_QUOTED: 'La cotización de tu solicitud de diseño {{1}} está disponible.',
  EXPERIENCE_REVIEW_READY: 'La experiencia QR de tu pedido {{1}} está lista para tu revisión.',
  EXPERIENCE_PUBLISHED: 'La experiencia QR de tu pedido {{1}} está publicada.',
};
const statusLabels: Record<string, [string, BadgeVariant]> = {
  APPROVED: ['Aprobada', 'success'],
  PENDING: ['En revisión', 'warning'],
  REJECTED: ['Rechazada', 'danger'],
  PAUSED: ['Pausada', 'warning'],
  DISABLED: ['Deshabilitada', 'danger'],
  PENDING_DELETION: ['Por eliminar', 'neutral'],
};
export function CommunicationsTemplates({
  config,
  eventKey,
  label,
  canManage,
  onAccount,
  onChoose,
  onClose,
}: {
  config: MessagingConfig;
  eventKey: string;
  label: string;
  canManage: boolean;
  onAccount: (id: string) => void;
  onChoose: (template: string) => void;
  onClose: () => void;
}) {
  const [accountId, setAccountId] = useState(config.businessAccountId ?? '');
  const [page, setPage] = useState<TemplatePage | null>(null);
  const [view, setView] = useState('list');
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [created, setCreated] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [draft, setDraft] = useState<TemplateDraft>(() => ({
    businessAccountId: config.businessAccountId ?? '',
    name:
      config.events[eventKey]?.template ||
      (eventKey === 'PAYMENT_PENDING' ? 'pedido_pendiente_pago' : eventKey.toLowerCase()),
    category: 'UTILITY',
    body:
      ORDER_TEMPLATE_SUGGESTIONS[eventKey] ??
      `Hola, somos Misky Challay. ${messages[eventKey] ?? 'Hay una actualización sobre tu pedido {{1}}.'} Puedes revisar los detalles en {{2}}. Gracias por tu pedido.`,
    exampleReference: 'PED-0001',
    exampleUrl: 'https://example.com/cuenta/pedidos/PED-0001',
  }));
  const mounted = useRef(true);
  const revision = useRef(0);
  const busy = useRef(false);
  const request = useRef<AbortController | null>(null);
  const verified = Boolean(page && page.account.id === accountId);
  const field = <K extends keyof TemplateDraft>(key: K, value: TemplateDraft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setCreated(false);
    setNotice('');
  };
  const load = async (append = false) => {
    if (!canManage || busy.current || !/^\d+$/.test(accountId)) return;
    const version = ++revision.current;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    busy.current = true;
    setLoading(true);
    setError('');
    try {
      const result = await communicationsApi.templates(
        accountId,
        append ? (page?.next ?? undefined) : undefined,
        controller.signal,
      );
      if (!mounted.current || revision.current !== version) return;
      setPage((current) => ({
        ...result,
        items:
          append && current
            ? [
                ...new Map(
                  [...current.items, ...result.items].map((item) => [item.id, item]),
                ).values(),
              ]
            : result.items,
      }));
      onAccount(result.account.id);
      setNeedsRefresh(false);
    } catch (cause) {
      if (mounted.current && revision.current === version && !controller.signal.aborted)
        setError(getApiErrorMessage(cause));
    } finally {
      if (mounted.current && revision.current === version) {
        setLoading(false);
        busy.current = false;
      }
    }
  };
  useEffect(() => {
    mounted.current = true;
    if (canManage && /^\d+$/.test(accountId)) void load();
    return () => {
      mounted.current = false;
      revision.current += 1;
      request.current?.abort();
      busy.current = false;
    };
    // Opening the manager loads the saved account once. Edits require an explicit consultation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const send = async () => {
    if (busy.current || !verified || !canManage || created || needsRefresh) return;
    if (!/^[a-z0-9_]{1,60}$/.test(draft.name.trim())) {
      setError('Usa un nombre con minúsculas, números y guiones bajos (máximo 60 caracteres).');
      return;
    }
    const variables = [...draft.body.matchAll(/\{\{([^{}]+)\}\}/g)].map((match) => match[1]);
    if (
      draft.body.trim().length < 10 ||
      draft.body.length > 1024 ||
      variables.join(',') !== '1,2' ||
      /[{}]/.test(draft.body.replace(/\{\{[^{}]+\}\}/g, ''))
    ) {
      setError(
        'El mensaje debe incluir {{1}} y {{2}}, una vez cada una y en ese orden, y tener hasta 1024 caracteres.',
      );
      return;
    }
    if (!draft.exampleReference.trim() || draft.exampleReference.length > 100) {
      setError('Completa una referencia de ejemplo de hasta 100 caracteres.');
      return;
    }
    try {
      if (new URL(draft.exampleUrl).protocol !== 'https:' || draft.exampleUrl.length > 1000)
        throw new Error();
    } catch {
      setError('Completa un enlace HTTPS válido como ejemplo.');
      return;
    }
    busy.current = true;
    setSending(true);
    setError('');
    setNotice('');
    try {
      const result = await communicationsApi.createTemplate({
        ...draft,
        name: draft.name.trim(),
        businessAccountId: accountId,
      });
      if (!mounted.current) return;
      setPage((current) => ({
        account: result.account,
        items: [
          result.template,
          ...(current?.items.filter((item) => item.id !== result.template.id) ?? []),
        ],
        next: current?.next ?? null,
      }));
      setCreated(true);
      setView('list');
      setSearch('');
      setNotice(
        result.template.status === 'APPROVED'
          ? 'Meta aprobó la plantilla. Ya puedes seleccionarla para este aviso.'
          : 'Plantilla presentada a Meta. Actualiza la lista para consultar su aprobación. Podrás seleccionarla cuando esté aprobada.',
      );
    } catch (cause) {
      if (mounted.current) {
        setError(`${getApiErrorMessage(cause)} Actualiza las plantillas antes de volver a enviar.`);
        setNeedsRefresh(true);
      }
    } finally {
      busy.current = false;
      if (mounted.current) setSending(false);
    }
  };
  const items =
    page?.items.filter((item) =>
      `${item.name} ${item.body}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
    ) ?? [];
  return (
    <Modal
      isOpen
      onClose={() => {
        if (!sending) onClose();
      }}
      title="Plantillas de WhatsApp"
      icon={FileCheck2}
      eyebrow={label}
      description="Crea y consulta tus plantillas desde Superadmin. Meta revisa y aprueba cada solicitud."
      maxWidth="lg"
      fullScreenAt="md"
      density="compact"
      disableBackdropClose
      actions={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={sending}>
            Cerrar
          </Button>
          {view === 'create' && (
            <Button
              type="button"
              onClick={() => void send()}
              loading={sending}
              disabled={!verified || !canManage || loading || created || needsRefresh}
            >
              Enviar a revisión en Meta
            </Button>
          )}
        </>
      }
    >
      <div className="communications-templates" data-ui-field-layout="stacked">
        {!canManage && (
          <Alert variant="warning">
            Guarda primero los cambios de conexión y de idioma. Usaremos el access token guardado en
            el servidor.
          </Alert>
        )}
        <div className="templates-account-form">
          <Input
            label="Identificador de la cuenta de WhatsApp (WABA)"
            shrinkLabel
            value={accountId}
            maxLength={60}
            inputMode="numeric"
            hint="Se configura una vez. Está en Meta → Configuración del negocio → Cuentas → Cuentas de WhatsApp. Es distinto del Phone Number ID."
            onChange={(event) => {
              revision.current += 1;
              request.current?.abort();
              busy.current = false;
              setLoading(false);
              setAccountId(event.target.value.trim());
              setPage(null);
              setNotice('');
              setCreated(false);
            }}
            disabled={sending}
          />
          <Button
            type="button"
            variant="outline"
            leftIcon={<RefreshCw size={16} />}
            loading={loading}
            disabled={!canManage || sending || !/^\d+$/.test(accountId)}
            onClick={() => void load()}
          >
            {verified ? 'Actualizar plantillas' : 'Consultar cuenta'}
          </Button>
        </div>
        {page && (
          <div className="templates-account" role="status">
            <FileCheck2 size={20} aria-hidden="true" />
            <div>
              <strong>{page.account.name || 'Cuenta de WhatsApp verificada'}</strong>
              <p>
                {page.account.phone} {page.account.verifiedName && `· ${page.account.verifiedName}`}{' '}
                · Idioma: {config.language}
              </p>
              <small>
                La cuenta contiene el número emisor guardado. Guarda comunicaciones para conservar
                su identificador.
              </small>
            </div>
          </div>
        )}
        {error && <Alert variant="danger">{error}</Alert>}
        {needsRefresh && !error && (
          <Alert variant="warning">
            Actualiza las plantillas para comprobar el resultado de la solicitud anterior antes de
            volver a enviar.
          </Alert>
        )}
        {notice && <Alert variant="success">{notice}</Alert>}
        <Tabs
          value={view}
          onChange={(value) => {
            if (!sending) {
              setView(value);
              setError('');
            }
          }}
          items={[
            { value: 'list', label: 'Plantillas de la cuenta' },
            { value: 'create', label: 'Crear plantilla' },
          ]}
        />
        {view === 'list' ? (
          <div className="templates-list-panel">
            {page && (
              <Input
                label="Buscar plantilla"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            )}
            {!page && !loading && (
              <div className="templates-empty">
                <FileCheck2 size={30} />
                <h3>Conecta tu cuenta de WhatsApp</h3>
                <p>
                  Consulta el identificador WABA para ver sus plantillas y comprobar el número
                  emisor.
                </p>
              </div>
            )}
            {loading && !page && <p role="status">Consultando la cuenta y sus plantillas…</p>}
            {page && items.length === 0 && (
              <div className="templates-empty">
                <h3>
                  {search
                    ? 'No encontramos plantillas con ese nombre'
                    : 'Esta cuenta todavía no tiene plantillas'}
                </h3>
                <p>
                  {search
                    ? 'Prueba otra búsqueda o carga más resultados.'
                    : 'Puedes crear la primera con el texto sugerido para este aviso.'}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  leftIcon={<Plus size={16} />}
                  onClick={() => setView('create')}
                >
                  Crear plantilla
                </Button>
              </div>
            )}
            {items.map((item) => {
              const status = statusLabels[item.status] ?? [item.status, 'neutral'];
              return (
                <article key={item.id} className="templates-item">
                  <div className="templates-item-heading">
                    <div>
                      <h3>{item.name}</h3>
                      <p>
                        {item.language} ·{' '}
                        {item.category === 'UTILITY'
                          ? 'Utilidad'
                          : item.category === 'MARKETING'
                            ? 'Marketing'
                            : item.category}
                      </p>
                    </div>
                    <Badge variant={status[1] as BadgeVariant}>{status[0]}</Badge>
                  </div>
                  <p className="templates-item-body">{item.body}</p>
                  <div className="templates-item-action">
                    <p>
                      {!item.compatible
                        ? 'Requiere el mismo idioma y dos variables en el cuerpo: referencia y enlace, sin componentes interactivos.'
                        : item.status !== 'APPROVED'
                          ? 'Podrás usarla cuando Meta la apruebe y esté activa.'
                          : 'Compatible con este aviso.'}
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={
                        !canManage ||
                        loading ||
                        sending ||
                        !item.compatible ||
                        item.status !== 'APPROVED'
                      }
                      aria-label={`Usar plantilla ${item.name}`}
                      onClick={() => {
                        onChoose(item.name);
                        onClose();
                      }}
                    >
                      Usar esta plantilla
                    </Button>
                  </div>
                </article>
              );
            })}
            {page?.next && (
              <Button
                type="button"
                variant="outline"
                loading={loading}
                disabled={sending}
                onClick={() => void load(true)}
              >
                Cargar más plantillas
              </Button>
            )}
          </div>
        ) : (
          <div className="templates-editor">
            <div className="templates-editor-fields">
              <Input
                label="Nombre de la plantilla"
                shrinkLabel
                value={draft.name}
                maxLength={60}
                hint="Minúsculas, números y guiones bajos. Debe ser único para este idioma."
                onChange={(event) => field('name', event.target.value)}
                disabled={sending}
              />
              <Select
                label="Categoría"
                value={draft.category}
                onChange={(event) =>
                  field('category', event.target.value as TemplateDraft['category'])
                }
                disabled={sending}
              >
                <SelectOption value="UTILITY">Utilidad · pedidos, pagos y solicitudes</SelectOption>
                <SelectOption value="MARKETING">Marketing · promociones</SelectOption>
              </Select>
              <Textarea
                label="Mensaje de WhatsApp"
                rows={6}
                value={draft.body}
                maxLength={1024}
                hint="{{1}}: número de pedido o solicitud. {{2}}: enlace al detalle. Conserva ambas variables, en ese orden."
                onChange={(event) => field('body', event.target.value)}
                disabled={sending}
              />
              <div className="templates-examples">
                <Input
                  label="Referencia de ejemplo"
                  shrinkLabel
                  value={draft.exampleReference}
                  maxLength={100}
                  onChange={(event) => field('exampleReference', event.target.value)}
                  disabled={sending}
                />
                <Input
                  label="Enlace HTTPS de ejemplo"
                  shrinkLabel
                  type="url"
                  value={draft.exampleUrl}
                  maxLength={1000}
                  onChange={(event) => field('exampleUrl', event.target.value)}
                  disabled={sending}
                />
              </div>
              <p className="templates-help">
                Usa ejemplos ficticios para la revisión. Al enviar cada aviso, el sistema reemplaza
                las variables por sus datos reales.
              </p>
              <Alert variant="info">
                Enviar a revisión crea una plantilla real en Meta, incluso con el modo de prueba
                activado. La aprobación depende de Meta.
              </Alert>
            </div>
            <aside className="templates-preview" aria-label="Vista previa del mensaje">
              <h3>Vista previa</h3>
              <div className="templates-preview-bubble">
                {draft.body
                  .replace(/\{\{1\}\}/g, draft.exampleReference || '{{1}}')
                  .replace(/\{\{2\}\}/g, draft.exampleUrl || '{{2}}')}
              </div>
              <p>
                Idioma: {config.language} ·{' '}
                {draft.category === 'UTILITY' ? 'Utilidad' : 'Marketing'}
              </p>
            </aside>
          </div>
        )}
      </div>
    </Modal>
  );
}
