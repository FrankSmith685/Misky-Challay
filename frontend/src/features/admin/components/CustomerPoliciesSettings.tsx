import { useCallback, useEffect, useState } from 'react';
import { ChoiceGroup, type ChoiceOption } from '@components/ui/ChoiceGroup';
import { CheckoutTermsSettings } from './CheckoutTermsSettings';
import { CustomerCareSettings } from './CustomerCareSettings';

export interface PolicyEditorStatus {
  dirty: boolean;
  busy: boolean;
}

export type PolicyDocument = 'CHECKOUT' | 'SUBSCRIPTION' | 'CARE';

const DOCUMENTS: ChoiceOption<PolicyDocument>[] = [
  { value: 'CHECKOUT', label: 'Condiciones de compra' },
  { value: 'SUBSCRIPTION', label: 'Condiciones de suscripción' },
  { value: 'CARE', label: 'Conservación y posventa' },
];

export function CustomerPoliciesSettings({
  onStatusChange,
}: {
  onStatusChange: (status: PolicyEditorStatus) => void;
}) {
  const [document, setDocument] = useState<PolicyDocument>('CHECKOUT');
  const [visited, setVisited] = useState<ReadonlySet<PolicyDocument>>(() => new Set(['CHECKOUT']));
  const [editors, setEditors] = useState<Partial<Record<PolicyDocument, PolicyEditorStatus>>>({});
  const updateEditor = useCallback((key: PolicyDocument, status: PolicyEditorStatus) => {
    setEditors((current) =>
      current[key]?.dirty === status.dirty && current[key]?.busy === status.busy
        ? current
        : { ...current, [key]: status },
    );
  }, []);
  const dirty = Object.values(editors).some((editor) => editor?.dirty);
  const busy = Object.values(editors).some((editor) => editor?.busy);
  useEffect(() => {
    onStatusChange({ dirty, busy });
  }, [busy, dirty, onStatusChange]);

  const select = (next: PolicyDocument) => {
    setVisited((current) => (current.has(next) ? current : new Set([...current, next])));
    setDocument(next);
  };

  return (
    <div className="grid min-w-0 gap-4">
      <ChoiceGroup
        variant="tile"
        ariaLabel="Políticas del cliente"
        className="grid-cols-1 @min-[600px]:grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))]"
        value={document}
        onChange={select}
        options={DOCUMENTS.map((item) => ({
          ...item,
          hint: editors[item.value]?.dirty ? 'Cambios pendientes' : undefined,
        }))}
      />
      {visited.has('CHECKOUT') && (
        <div hidden={document !== 'CHECKOUT'}>
          <CheckoutTermsSettings document="CHECKOUT" onStatusChange={updateEditor} />
        </div>
      )}
      {visited.has('SUBSCRIPTION') && (
        <div hidden={document !== 'SUBSCRIPTION'}>
          <CheckoutTermsSettings document="SUBSCRIPTION" onStatusChange={updateEditor} />
        </div>
      )}
      {visited.has('CARE') && (
        <div hidden={document !== 'CARE'}>
          <CustomerCareSettings onStatusChange={updateEditor} />
        </div>
      )}
    </div>
  );
}
