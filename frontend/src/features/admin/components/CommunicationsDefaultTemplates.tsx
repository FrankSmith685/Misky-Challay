import { useRef, useState } from 'react';
import { FileCheck2, RefreshCw, WandSparkles } from 'lucide-react';
import { Alert } from '@components/ui/Alert';
import { Badge } from '@components/ui/Badge';
import { Button } from '@components/ui/Button';
import { Input } from '@components/ui/Input';
import { getApiErrorMessage } from '@services/api/client';
import {
  communicationsApi,
  EVENT_LABELS,
  type DefaultTemplateResult,
  type MessagingSettings,
} from '../services/communications.service';

export function CommunicationsDefaultTemplates({
  settings,
  disabledReason,
  onSaved,
}: {
  settings: MessagingSettings;
  disabledReason: string;
  onSaved: (settings: MessagingSettings) => void;
}) {
  const [accountId, setAccountId] = useState(settings.config.businessAccountId ?? '');
  const [operation, setOperation] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<DefaultTemplateResult | null>(null);
  const locked = useRef(false);
  const checks = settings.config.templateChecks;
  const states = Object.entries(checks?.templates ?? {});
  const approved = states.filter(
    ([, item]) => item.status === 'APPROVED' && item.compatible,
  ).length;
  const pending = states.filter(([, item]) => item.status === 'PENDING').length;
  const reason =
    disabledReason ||
    (!settings.config.testMode ? 'La preparación se realiza en modo de prueba.' : '');
  const run = async (kind: 'install' | 'create' | 'sync') => {
    if (locked.current || reason || (kind !== 'install' && !/^\d+$/.test(accountId))) return;
    locked.current = true;
    setOperation(kind);
    setError('');
    try {
      if (kind === 'install') onSaved(await communicationsApi.installDefaultTemplates());
      else {
        const response = await communicationsApi.syncDefaultTemplates(accountId, kind === 'create');
        setResult(response);
        onSaved(response.settings);
      }
    } catch (cause) {
      setError(getApiErrorMessage(cause));
    } finally {
      locked.current = false;
      setOperation('');
    }
  };
  return (
    <section
      className="mb-5 grid min-w-0 gap-4 rounded-card border border-line bg-surface-muted p-4 sm:p-5"
      aria-label="Preparación de plantillas predeterminadas"
    >
      <div className="flex items-start gap-3">
        <WandSparkles className="mt-1 size-5 shrink-0 text-brand-700" />
        <div>
          <h3 className="text-base font-bold text-ink">
            Plantillas predeterminadas de Misky Challay
          </h3>
          <p className="mt-1 text-sm leading-6 text-ink-muted">
            Los 19 avisos de pagos, pedidos, diseños y experiencias QR ya tienen un texto y sus dos
            variables definidos. Crea los que faltan en Meta y conecta cada plantilla con su aviso.
          </p>
        </div>
      </div>
      {reason && <Alert variant="info">{reason}</Alert>}
      {error && (
        <Alert variant="danger">
          {error} Si se perdió la respuesta, actualiza la aprobación antes de volver a crear.
        </Alert>
      )}
      <Input
        label="Cuenta de WhatsApp (WABA) para las predeterminadas"
        shrinkLabel
        inputMode="numeric"
        maxLength={60}
        value={accountId}
        onChange={(event) => {
          setAccountId(event.target.value.trim());
          setResult(null);
        }}
        disabled={Boolean(operation)}
        hint="Identificador de la cuenta que contiene tu número emisor. El sistema verifica esa relación antes de crear las plantillas."
      />
      <div className="flex flex-wrap gap-3">
        {!checks && (
          <Button
            type="button"
            variant="outline"
            disabled={Boolean(reason) || Boolean(operation)}
            loading={operation === 'install'}
            onClick={() => void run('install')}
          >
            Preparar nombres y textos
          </Button>
        )}
        <Button
          type="button"
          leftIcon={<WandSparkles size={16} />}
          disabled={Boolean(reason) || Boolean(operation) || !/^\d+$/.test(accountId)}
          loading={operation === 'create'}
          onClick={() => void run('create')}
        >
          Crear y conectar predeterminadas
        </Button>
        <Button
          type="button"
          variant="outline"
          leftIcon={<RefreshCw size={16} />}
          disabled={Boolean(reason) || Boolean(operation) || !/^\d+$/.test(accountId)}
          loading={operation === 'sync'}
          onClick={() => void run('sync')}
        >
          Actualizar aprobación y conexiones
        </Button>
      </div>
      {operation && (
        <p role="status" className="text-sm text-ink-muted">
          {operation === 'create'
            ? 'Creando únicamente las plantillas que faltan y comprobando sus conexiones. Puede tardar unos minutos…'
            : 'Consultando y guardando las conexiones de los avisos…'}
        </p>
      )}
      {checks && (
        <div className="flex flex-wrap gap-2" role="status">
          <Badge variant="success">
            {approved} {approved === 1 ? 'aprobada' : 'aprobadas'}
          </Badge>
          <Badge variant="warning">{pending} en revisión</Badge>
          <Badge variant="neutral">{states.length - approved - pending} por completar</Badge>
        </div>
      )}
      {result && (
        <Alert
          variant={
            result.summary.attention ? 'warning' : result.summary.pending ? 'info' : 'success'
          }
        >
          {result.summary.created}{' '}
          {result.summary.created === 1 ? 'plantilla creada' : 'plantillas creadas'} en esta
          operación.{' '}
          {result.summary.pending
            ? `${result.summary.pending} ${result.summary.pending === 1 ? 'pendiente' : 'pendientes'} de Meta. Actualiza la aprobación para conectar las que sean aprobadas.`
            : result.settings.templatesReady
              ? 'Las plantillas activas están aprobadas y conectadas. Puedes revisar los demás requisitos y desactivar el modo de prueba.'
              : 'Revisa las plantillas que requieren atención.'}
        </Alert>
      )}
      {states.length > 0 && (
        <details className="min-w-0 rounded-field border border-line bg-white p-3">
          <summary className="cursor-pointer text-sm font-semibold text-brand-700">
            {states.length === 1
              ? 'Ver estado del aviso'
              : `Ver estado de los ${states.length} avisos`}
          </summary>
          <div className="mt-3 grid gap-3">
            {states.map(([event, item]) => (
              <div
                key={event}
                className="grid min-w-0 gap-1 border-t border-line pt-3 sm:grid-cols-[minmax(0,1fr)_auto]"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">{EVENT_LABELS[event] ?? event}</p>
                  <p className="break-all text-xs text-ink-muted">{item.name}</p>
                  {result?.items.find((entry) => entry.event === event)?.error && (
                    <p className="mt-1 text-xs text-red-700">
                      {result.items.find((entry) => entry.event === event)?.error}
                    </p>
                  )}
                </div>
                <Badge
                  variant={item.status === 'APPROVED' && item.compatible ? 'success' : 'warning'}
                >
                  {item.status === 'APPROVED' && item.compatible
                    ? 'Aprobada y conectada'
                    : item.status === 'PENDING'
                      ? 'En revisión en Meta'
                      : item.status === 'MISSING'
                        ? 'Pendiente de crear'
                        : item.status === 'REJECTED'
                          ? 'Rechazada por Meta'
                          : 'Requiere atención'}
                </Badge>
              </div>
            ))}
          </div>
        </details>
      )}
      <p className="flex items-start gap-2 text-xs leading-5 text-ink-muted">
        <FileCheck2 size={16} className="mt-0.5 shrink-0" />
        El proceso conserva tus canales y plantillas personalizadas. Crear plantillas las presenta a
        revisión en Meta; los envíos reales requieren su aprobación y desactivar el modo de prueba.
      </p>
    </section>
  );
}
