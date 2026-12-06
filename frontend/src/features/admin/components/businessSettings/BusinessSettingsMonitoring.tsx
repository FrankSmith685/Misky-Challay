import { useRef, useState } from 'react';
import { CheckCircle2, History, PlugZap, RefreshCw, TriangleAlert } from 'lucide-react';
import { LoadError } from '@components/common/LoadError';
import { Alert } from '@components/ui/Alert';
import { Button } from '@components/ui/Button';
import { Card } from '@components/ui/Card';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { FormGrid, FormSection } from '@components/ui/FormSection';
import { StatusBadge, type StatusMap } from '@components/ui/StatusBadge';
import { formatDate } from '@lib/format';
import { getApiErrorMessage } from '@services/api/client';
import { refreshBusinessInfo } from '@services/businessInfo';
import type { useBusinessProfile } from '../../hooks/useBusinessSettingsEditors';
import { useSettingsResource } from '../../hooks/useSettingsEditor';
import { settingsAdminApi, type SettingRevision } from '../../services/settingsAdmin.service';
import { SettingsLoading } from './SettingsEditorForm';
import { settingsBlocks } from './businessSettingsBlocks';

const INTEGRATION_STATES: StatusMap = {
  READY: { label: 'Lista', variant: 'success' },
  DEVELOPMENT: { label: 'Modo desarrollo', variant: 'neutral' },
  ACTION_REQUIRED: { label: 'Requiere acción', variant: 'warning' },
};

const NOTIFICATION_STATES: StatusMap = {
  SENT: { label: 'Enviado', variant: 'success' },
  FAILED: { label: 'Falló', variant: 'danger' },
};

export function BusinessIntegrationSettings() {
  const { data, setData, loading, error, reload } = useSettingsResource(
    settingsAdminApi.getIntegrations,
  );
  const [checkError, setCheckError] = useState('');
  const [checking, setChecking] = useState(false);

  const check = async () => {
    setChecking(true);
    setCheckError('');
    try {
      setData(await settingsAdminApi.checkIntegrations());
    } catch (cause) {
      setCheckError(getApiErrorMessage(cause));
    } finally {
      setChecking(false);
    }
  };

  if (!data)
    return loading ? (
      <SettingsLoading>Cargando integraciones…</SettingsLoading>
    ) : (
      <LoadError
        title="No pudimos consultar las integraciones"
        message={error}
        onRetry={() => void reload()}
      />
    );
  const actionRequired = data.integrations.filter(
    (item) => item.status === 'ACTION_REQUIRED',
  ).length;

  return (
    <div className="grid min-w-0 gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="min-w-0 flex-1 basis-48 text-sm leading-6 text-ink-muted">
          Última comprobación · {formatDate(data.checkedAt)}
        </p>
        <Button
          variant="outline"
          className="w-full sm:w-auto"
          sx={{ whiteSpace: 'normal' }}
          leftIcon={<RefreshCw className="size-4" />}
          isLoading={checking}
          onClick={() => void check()}
        >
          Comprobar conexiones
        </Button>
      </div>
      {checkError && (
        <Alert variant="danger" title="No pudimos comprobar las conexiones">
          {checkError}
        </Alert>
      )}
      {actionRequired > 0 && (
        <Alert variant="warning">
          {actionRequired === 1
            ? 'Hay una integración que requiere atención.'
            : `Hay ${actionRequired} integraciones que requieren atención.`}
        </Alert>
      )}
      {data.integrations.length === 0 && <Alert>Aún no hay integraciones para comprobar.</Alert>}
      <FormGrid minColumnWidth={300}>
        {data.integrations.map((item) => (
          <Card key={item.key} shadow="none" className="min-w-0">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-2">
                <PlugZap className="mt-0.5 size-4 shrink-0 text-brand-700" />
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <h3 className="font-bold text-ink">{item.name}</h3>
                  <p className="text-sm text-ink-muted">{item.provider}</p>
                </div>
              </div>
              <StatusBadge status={item.status} map={INTEGRATION_STATES} />
            </div>
            <p className="mt-3 text-sm leading-6 text-ink-muted [overflow-wrap:anywhere]">
              {item.detail}
            </p>
          </Card>
        ))}
      </FormGrid>
    </div>
  );
}

const getBusinessRevisions = () => settingsAdminApi.revisions('business');

export function BusinessHistorySettings({
  business,
}: {
  business: ReturnType<typeof useBusinessProfile>;
}) {
  const confirm = useConfirm();
  const history = useSettingsResource(settingsAdminApi.getNotificationHistory);
  const revisions = useSettingsResource(getBusinessRevisions);
  const [restoring, setRestoring] = useState<number | null>(null);
  const [restoreError, setRestoreError] = useState('');
  const [restoredVersion, setRestoredVersion] = useState<number | null>(null);
  const restoreLock = useRef(false);

  const restore = async (revision: SettingRevision) => {
    if (!business.data || restoreLock.current) return;
    const currentVersion = business.data.isConfigured ? business.data.version : undefined;
    restoreLock.current = true;
    try {
      const { confirmed } = await confirm({
        tone: 'danger',
        title: `Restaurar versión ${revision.version}`,
        message: business.dirty
          ? 'Se publicarán los datos de esta versión y se descartarán los cambios pendientes de Datos del negocio.'
          : 'Los datos de esta versión se publicarán en el sitio, los documentos legales y el Libro de Reclamaciones.',
        confirmLabel: 'Restaurar versión',
      });
      if (!confirmed) return;
      setRestoreError('');
      setRestoredVersion(null);
      setRestoring(revision.id);
      const restored = await business.commit(() =>
        settingsAdminApi.rollbackBusiness(revision.id, currentVersion),
      );
      if (!restored) return;
      setRestoredVersion(revision.version);
      void refreshBusinessInfo();
      void revisions.reload();
    } catch (cause) {
      setRestoreError(getApiErrorMessage(cause));
    } finally {
      setRestoring(null);
      restoreLock.current = false;
    }
  };

  return (
    <div className="grid min-w-0 gap-4">
      <FormSection
        density="compact"
        {...settingsBlocks.history.versions}
        tabIndex={-1}
        icon={History}
        description="Consulta qué versión se guardó y restaura una anterior cuando sea necesario."
      >
        <div className="grid gap-3">
          {restoreError && (
            <Alert variant="danger" title="No se pudo restaurar la versión">
              {restoreError}
            </Alert>
          )}
          {restoredVersion !== null && (
            <Alert variant="success">
              Se publicaron los datos de la versión {restoredVersion}.
            </Alert>
          )}
          {business.error && (
            <Alert variant="warning" title="Consulta los datos vigentes antes de restaurar">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void business.reload()}
              >
                Reintentar datos del negocio
              </Button>
            </Alert>
          )}
          {revisions.loading && !revisions.data && (
            <SettingsLoading>Cargando versiones…</SettingsLoading>
          )}
          {revisions.error && (
            <LoadError
              title="No pudimos cargar las versiones"
              message={revisions.error}
              onRetry={() => void revisions.reload()}
            />
          )}
          {revisions.data?.length === 0 && !revisions.error && (
            <p className="text-sm text-ink-muted">Todavía no hay versiones registradas.</p>
          )}
          {revisions.data?.map((revision) => (
            <div
              key={revision.id}
              className="flex min-w-0 flex-wrap items-center gap-3 rounded-field border border-line bg-surface-muted p-3"
            >
              <div className="min-w-0 flex-1 basis-40 text-sm [overflow-wrap:anywhere]">
                <p className="font-bold">Versión {revision.version}</p>
                <p className="mt-0.5 text-ink-muted">
                  {formatDate(revision.createdAt)}
                  {revision.reason ? ` · ${revision.reason}` : ''}
                </p>
              </div>
              <Button
                className="w-full sm:w-auto"
                variant="outline"
                aria-label={`Restaurar versión ${revision.version}`}
                disabled={restoring !== null || business.saving || !business.data}
                isLoading={restoring === revision.id}
                onClick={() => void restore(revision)}
              >
                Restaurar
              </Button>
            </div>
          ))}
        </div>
      </FormSection>

      <FormSection
        density="compact"
        {...settingsBlocks.history.notifications}
        tabIndex={-1}
        description="Revisa qué se envió y consulta el detalle de los fallos."
      >
        <div className="grid min-w-0 gap-4">
          <Button
            className="w-full sm:w-auto sm:justify-self-end"
            variant="outline"
            isLoading={history.loading}
            leftIcon={<RefreshCw className="size-4" />}
            onClick={() => void history.reload()}
          >
            Actualizar envíos
          </Button>
          {history.loading && !history.data && <SettingsLoading>Cargando envíos…</SettingsLoading>}
          {history.error && (
            <LoadError
              title="No pudimos cargar el historial de envíos"
              message={history.error}
              onRetry={() => void history.reload()}
            />
          )}
          {history.data && (
            <>
              <FormGrid minColumnWidth={200}>
                <div className="flex items-center justify-between gap-2 rounded-field bg-surface-muted p-3">
                  <p className="text-sm text-ink-muted">Entregas registradas</p>
                  <span className="inline-flex items-center gap-2 font-extrabold">
                    <CheckCircle2 className="size-4 text-brand-700" />
                    {history.data.totals.sent}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-field bg-surface-muted p-3">
                  <p className="text-sm text-ink-muted">Envíos fallidos</p>
                  <span className="inline-flex items-center gap-2 font-extrabold">
                    <TriangleAlert className="size-4 text-red-700" />
                    {history.data.totals.failed}
                  </span>
                </div>
              </FormGrid>
              {history.data.recent.length === 0 && (
                <p className="py-4 text-center text-sm text-ink-muted">
                  Todavía no se han registrado envíos.
                </p>
              )}
              <ul className="grid min-w-0 gap-2">
                {history.data.recent.map((item) => (
                  <li
                    key={item.id}
                    className="grid min-w-0 gap-2 rounded-field border border-line p-3 [overflow-wrap:anywhere]"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="min-w-0 flex-1 basis-40 text-sm font-bold text-ink">
                        {item.subject}
                      </p>
                      <StatusBadge status={item.status} map={NOTIFICATION_STATES} />
                    </div>
                    <p className="text-sm text-ink-muted">{item.recipient}</p>
                    <p className="text-xs leading-5 text-ink-muted">
                      {formatDate(item.sentAt ?? item.createdAt)} ·{' '}
                      {item.provider ?? 'Sin proveedor'} · {item.channel.replaceAll('_', ' + ')} ·{' '}
                      {item.template}
                    </p>
                    {item.errorMessage && (
                      <details className="min-w-0 rounded-field bg-surface-muted p-2.5 text-sm">
                        <summary className="cursor-pointer font-semibold text-red-700">
                          Ver detalle del fallo
                        </summary>
                        <p className="mt-2 whitespace-pre-wrap leading-6 text-ink">
                          {item.errorMessage}
                        </p>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </FormSection>
    </div>
  );
}
