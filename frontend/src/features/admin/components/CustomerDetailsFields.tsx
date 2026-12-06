import { Checkbox } from '@components/ui/Checkbox';
import { Button } from '@components/ui/Button';
import { customerDetailsFor, type CustomerDetails, type CustomerDetailsContext } from '@features/catalog/customerDetails';

export function CustomerDetailsFields({ product, value, onChange, disabled }: {
  product: CustomerDetailsContext; value: CustomerDetails | null; onChange: (value: CustomerDetails | null) => void; disabled?: boolean;
}) {
  const fields = customerDetailsFor({ ...product, customerDetailsJson: value });
  const cakeByOrder = product.family === 'CAKE' && product.preparationMode !== 'READY_STOCK';
  const choices: Array<[keyof CustomerDetails, string]> = [
    ['notes', 'Solicitar indicaciones generales (opcional)'],
    ...(cakeByOrder ? [['inscription', 'Permitir dedicatoria sobre la torta'], ['occasion', 'Preguntar la ocasión'], ['finish', 'Permitir indicaciones de colores y acabado']] as Array<[keyof CustomerDetails, string]> : []),
  ];
  return <fieldset disabled={disabled} className="grid min-w-0 gap-3 rounded-card border border-line bg-surface-muted/30 p-4">
    <legend className="px-1 text-sm font-bold text-ink">Detalles que puede indicar el cliente</legend>
    <p className="text-xs leading-5 text-ink-muted">{cakeByOrder
      ? 'Activa solo lo que puedes atender en esta torta. Tortas y Tortas 24 horas conservan su configuración por producto.'
      : 'Este producto no solicita detalles por defecto. Puedes permitir indicaciones generales; sus sabores, variedades o surtidos se configuran en los grupos de opciones.'}</p>
    {choices.map(([key, label]) => <Checkbox key={key} label={label} checked={fields[key]} onChange={event => onChange({ ...fields, [key]: event.target.checked })} />)}
    <p className="text-xs text-ink-muted">{Object.values(fields).some(Boolean) ? 'El cliente verá únicamente los campos habilitados; todos son opcionales.' : 'Sin campos habilitados, la compra continúa directamente al carrito después de elegir las opciones.'}</p>
    <Button variant="ghost" size="sm" className="justify-self-start" disabled={value === null} onClick={() => onChange(null)}>Usar valores de la categoría</Button>
  </fieldset>;
}
