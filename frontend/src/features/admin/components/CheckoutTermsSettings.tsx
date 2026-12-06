import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileCheck2 } from 'lucide-react';
import { LoadError } from '@components/common/LoadError';
import { Alert } from '@components/ui/Alert';
import { Button } from '@components/ui/Button';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { FormSaveBar } from '@components/ui/FormSaveBar';
import { FormSection } from '@components/ui/FormSection';
import { Input } from '@components/ui/Input';
import { Textarea } from '@components/ui/Textarea';
import { ROUTES } from '@constants/routes';
import { formatDate } from '@lib/format';
import { checkoutTermsApi, type CheckoutTerms } from '@services/checkoutTerms';
import { subscriptionTermsApi } from '@services/customerJourney';
import { useSettingsEditor } from '../hooks/useSettingsEditor';
import type { PolicyDocument, PolicyEditorStatus } from './CustomerPoliciesSettings';
import { SettingsLoading } from './businessSettings/SettingsEditorForm';

const toTermsForm = (data: CheckoutTerms) => data;

export function CheckoutTermsSettings({
  document,
  onStatusChange,
}: {
  document: 'CHECKOUT' | 'SUBSCRIPTION';
  onStatusChange: (document: PolicyDocument, status: PolicyEditorStatus) => void;
}) {
  const subscription = document === 'SUBSCRIPTION';
  const api = subscription ? subscriptionTermsApi : checkoutTermsApi;
  const editor = useSettingsEditor<CheckoutTerms, CheckoutTerms>(api.get, toTermsForm, api.publish);
  const { form, data, dirty, saving, loading, reload, discard } = editor;
  const confirm = useConfirm();
  const [validation, setValidation] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  useEffect(() => {
    onStatusChange(document, { dirty, busy: saving || (Boolean(data) && loading) });
  }, [data, dirty, document, loading, onStatusChange, saving]);

  if (!form || !data)
    return loading ? (
      <SettingsLoading>Cargando términos…</SettingsLoading>
    ) : (
      <LoadError
        title="No pudimos cargar los términos"
        message={editor.error}
        onRetry={() => void reload()}
      />
    );

  const reset = () => {
    discard();
    setValidation('');
  };
  const refresh = async () => {
    if (dirty) {
      const { confirmed } = await confirm({
        title: 'Recargar publicación',
        message: 'Se descartarán los cambios pendientes de este documento.',
        confirmLabel: 'Recargar y descartar',
      });
      if (!confirmed) return;
    }
    if (await reload()) reset();
  };
  const publish = async () => {
    if (!dirty || saving || loading) return;
    if (
      form.title.trim().length < 3 ||
      form.content.trim().length < 50 ||
      form.acceptanceLabel.trim().length < 10
    ) {
      setValidation(
        'Completa el título, el contenido (al menos 50 caracteres) y el texto de aceptación (al menos 10 caracteres).',
      );
      return;
    }
    setValidation('');
    await editor.save();
  };

  return (
    <form
      className="grid min-w-0 gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void publish();
      }}
    >
      <FormSection
        density="compact"
        icon={FileCheck2}
        title={
          subscription
            ? 'Términos y condiciones de suscripción'
            : 'Términos y condiciones de compra'
        }
        description={
          subscription
            ? 'Publica el texto que el cliente acepta al contratar una suscripción.'
            : 'Publica el texto que el cliente acepta al confirmar un pedido en web o app.'
        }
      >
        <fieldset disabled={saving || loading} className="grid min-w-0 gap-4">
          <p className="text-sm text-ink-muted">
            Versión publicada: {data.version} · {formatDate(data.publishedAt)}
          </p>
          <Input
            label="Título del documento"
            maxLength={160}
            value={form.title}
            onChange={(event) => editor.change({ title: event.target.value })}
          />
          <Textarea
            label="Contenido de los términos"
            rows={14}
            maxLength={60000}
            value={form.content}
            onChange={(event) => editor.change({ content: event.target.value })}
          />
          <Input
            label="Texto de la casilla de aceptación"
            maxLength={300}
            value={form.acceptanceLabel}
            onChange={(event) => editor.change({ acceptanceLabel: event.target.value })}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              aria-expanded={showPreview}
              onClick={() => setShowPreview((current) => !current)}
            >
              Vista previa
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="max-w-full"
              sx={{ whiteSpace: 'normal' }}
              onClick={() => void refresh()}
            >
              Recargar publicación
            </Button>
            <Button
              component={Link}
              to={subscription ? '/terminos?documento=suscripcion' : ROUTES.terms}
              target="_blank"
              rel="noopener noreferrer"
              variant="ghost"
              className="max-w-full"
              sx={{ whiteSpace: 'normal' }}
            >
              Ver documento público
            </Button>
          </div>
          {showPreview && (
            <article className="min-w-0 rounded-field border border-line bg-surface-muted p-4 [overflow-wrap:anywhere]">
              <h4 className="text-lg font-bold">{form.title}</h4>
              <p className="mt-3 whitespace-pre-wrap text-sm leading-7">{form.content}</p>
              <p className="mt-4 border-t border-line pt-3 text-sm">☐ {form.acceptanceLabel}</p>
            </article>
          )}
        </fieldset>
      </FormSection>
      {(validation || editor.saveError || editor.error) && (
        <Alert variant="danger">{validation || editor.saveError || editor.error}</Alert>
      )}
      <FormSaveBar
        dirty={dirty}
        saving={saving}
        disabled={loading}
        saveLabel="Publicar nueva versión"
        savedLabel={`Versión ${data.version}`}
        onDiscard={reset}
      />
    </form>
  );
}
