import { useEffect, useState } from 'react';
import { PackageCheck } from 'lucide-react';
import { LoadError } from '@components/common/LoadError';
import { Alert } from '@components/ui/Alert';
import { Button } from '@components/ui/Button';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { FormSaveBar } from '@components/ui/FormSaveBar';
import { FormSection } from '@components/ui/FormSection';
import { Select, SelectOption } from '@components/ui/Select';
import { Textarea } from '@components/ui/Textarea';
import { catalogApi } from '@features/catalog/services/catalog.service';
import { customerJourneyApi, type CustomerCare } from '@services/customerJourney';
import { useSettingsEditor, useSettingsResource } from '../hooks/useSettingsEditor';
import type { PolicyDocument, PolicyEditorStatus } from './CustomerPoliciesSettings';
import { SettingsLoading } from './businessSettings/SettingsEditorForm';

const toCareForm = (data: CustomerCare) => data;

export function CustomerCareSettings({
  onStatusChange,
}: {
  onStatusChange: (document: PolicyDocument, status: PolicyEditorStatus) => void;
}) {
  const editor = useSettingsEditor(
    customerJourneyApi.care,
    toCareForm,
    customerJourneyApi.publishCare,
  );
  const products = useSettingsResource(catalogApi.getProducts);
  const { data, form, dirty, saving, loading, reload, discard } = editor;
  const confirm = useConfirm();
  const [productId, setProductId] = useState('');
  const [validation, setValidation] = useState('');
  useEffect(() => {
    onStatusChange('CARE', { dirty, busy: saving || (Boolean(data) && loading) });
  }, [data, dirty, loading, onStatusChange, saving]);

  if (!data || !form)
    return loading ? (
      <SettingsLoading>Cargando indicaciones…</SettingsLoading>
    ) : (
      <LoadError
        title="No pudimos cargar las indicaciones"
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
        message: 'Se descartarán las indicaciones pendientes de publicación.',
        confirmLabel: 'Recargar y descartar',
      });
      if (!confirmed) return;
    }
    if (await reload()) reset();
  };
  const changeInstructions = (id: string, value: string) => {
    editor.change((current) => {
      const next = { ...current.productInstructionsJson };
      if (value) next[id] = value;
      else delete next[id];
      return { productInstructionsJson: next };
    });
  };
  const publish = async () => {
    if (!dirty || saving || loading) return;
    if (form.content.trim().length < 20) {
      setValidation('Escribe al menos 20 caracteres en las indicaciones generales.');
      return;
    }
    if (Object.keys(form.productInstructionsJson).length > 200) {
      setValidation('Puedes publicar indicaciones para un máximo de 200 productos.');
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
        icon={PackageCheck}
        title="Conservación y posventa"
        description="El cliente verá estas indicaciones en el detalle de su pedido."
      >
        <fieldset disabled={saving || loading} className="grid min-w-0 gap-4">
          <p className="text-sm text-ink-muted">Versión publicada: {data.version}</p>
          <Textarea
            label="Indicaciones generales de posventa"
            rows={5}
            value={form.content}
            maxLength={6000}
            onChange={(event) => editor.change({ content: event.target.value })}
          />
          {products.error && (
            <LoadError
              title="No pudimos cargar los productos"
              message={products.error}
              onRetry={() => void products.reload()}
            />
          )}
          <Select
            label="Producto"
            value={productId}
            disabled={products.loading || !products.data?.length}
            onChange={(event) => setProductId(event.target.value)}
          >
            <SelectOption value="">Elegir producto</SelectOption>
            {products.data?.map((product) => (
              <SelectOption key={product.id} value={String(product.id)}>
                {product.name}
              </SelectOption>
            ))}
          </Select>
          {productId && (
            <Textarea
              label="Indicaciones del producto"
              rows={3}
              maxLength={3000}
              value={form.productInstructionsJson[productId] ?? ''}
              onChange={(event) => changeInstructions(productId, event.target.value)}
            />
          )}
          {Object.keys(form.productInstructionsJson).length > 0 && (
            <ul className="grid min-w-0 gap-2">
              {Object.entries(form.productInstructionsJson).map(([id, instructions]) => (
                <li
                  key={id}
                  className="flex min-w-0 flex-wrap items-start gap-2 rounded-field border border-line bg-surface-muted p-3"
                >
                  <div className="min-w-0 flex-1 basis-40 text-sm [overflow-wrap:anywhere]">
                    <p className="font-bold">
                      {products.data?.find((product) => String(product.id) === id)?.name ??
                        `Producto #${id}`}
                    </p>
                    <p className="whitespace-pre-wrap text-ink-muted">{instructions}</p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Quitar indicaciones de ${products.data?.find((product) => String(product.id) === id)?.name ?? `producto #${id}`}`}
                    onClick={() => changeInstructions(id, '')}
                  >
                    Quitar
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <Button
            type="button"
            variant="outline"
            className="justify-self-start"
            sx={{ whiteSpace: 'normal' }}
            onClick={() => void refresh()}
          >
            Recargar publicación
          </Button>
        </fieldset>
      </FormSection>
      {(validation || editor.saveError || editor.error) && (
        <Alert variant="danger">{validation || editor.saveError || editor.error}</Alert>
      )}
      <FormSaveBar
        dirty={dirty}
        saving={saving}
        disabled={loading}
        saveLabel="Publicar instrucciones"
        savedLabel={`Versión ${data.version}`}
        onDiscard={reset}
      />
    </form>
  );
}
