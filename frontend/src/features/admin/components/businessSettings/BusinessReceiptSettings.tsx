import { Printer, ReceiptText } from 'lucide-react';
import { Alert } from '@components/ui/Alert';
import { ChoiceGroup, type ChoiceOption } from '@components/ui/ChoiceGroup';
import { FormGrid, FormSection } from '@components/ui/FormSection';
import { Select, SelectOption } from '@components/ui/Select';
import { Switch } from '@components/ui/Switch';
import type { useBusinessReceipts } from '../../hooks/useBusinessSettingsEditors';
import type { ReceiptMode } from '../../services/settingsAdmin.service';
import { SettingsEditorForm } from './SettingsEditorForm';
import { settingsBlocks } from './businessSettingsBlocks';

const RECEIPT_MODES: ChoiceOption<ReceiptMode>[] = [
  {
    value: 'INTERNAL_ONLY',
    label: 'Solo ticket interno',
    hint: 'Resumen operativo imprimible. No tiene validez fiscal.',
  },
  {
    value: 'EXTERNAL_MANUAL',
    label: 'CPE externo manual',
    hint: 'Registra la constancia del comprobante emitido fuera de la plataforma.',
  },
  {
    value: 'INTEGRATED',
    label: 'Integración fiscal',
    hint: 'Reservado para una conexión con un proveedor OSE/PSE.',
  },
];

export function BusinessReceiptSettings({
  editor,
}: {
  editor: ReturnType<typeof useBusinessReceipts>;
}) {
  const { data, form, change } = editor;
  if (!data || !form) return null;
  return (
    <SettingsEditorForm
      {...editor}
      state={data}
      onSave={() => void editor.save()}
      onDiscard={editor.discard}
    >
      <FormSection
        density="compact"
        {...settingsBlocks.receipts.documents}
        tabIndex={-1}
        icon={ReceiptText}
        description="Define el flujo que usan Caja, Cocina y Administración."
      >
        <ChoiceGroup
          variant="tile"
          ariaLabel="Modo de documentos"
          className="grid-cols-1 @min-[600px]:grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))]"
          value={form.mode}
          onChange={(mode) => change({ mode })}
          options={RECEIPT_MODES}
        />
        {form.mode === 'INTERNAL_ONLY' && (
          <Alert variant="info" className="mt-4">
            El ticket interno usa el número del pedido como identificador. Se imprime como documento
            interno.
          </Alert>
        )}
      </FormSection>
      <FormSection
        density="compact"
        {...settingsBlocks.receipts.printing}
        tabIndex={-1}
        icon={Printer}
        description="El equipo abrirá el diálogo de impresión del sistema. La impresión silenciosa requiere un puente ESC/POS."
      >
        <FormGrid maxColumns={2} minColumnWidth={280}>
          <Switch
            checked={form.autoPrintKitchenTicket}
            onChange={(autoPrintKitchenTicket) => change({ autoPrintKitchenTicket })}
            label="Comanda al entrar a Cocina"
            description="Abre la impresión de la comanda cuando llega un pedido nuevo."
          />
          <Switch
            checked={form.autoPrintCustomerTicket}
            onChange={(autoPrintCustomerTicket) => change({ autoPrintCustomerTicket })}
            label="Ticket al marcar listo"
            description="Abre la impresión del resumen interno cuando el pedido pasa a Listo."
          />
        </FormGrid>
        <div className="mt-4 @min-[600px]:max-w-xs">
          <Select
            label="Ancho de papel"
            value={form.paperWidth}
            onChange={(event) =>
              change({ paperWidth: Number(event.target.value) === 58 ? 58 : 80 })
            }
          >
            <SelectOption value={58}>58 mm</SelectOption>
            <SelectOption value={80}>80 mm</SelectOption>
          </Select>
        </div>
      </FormSection>
    </SettingsEditorForm>
  );
}
