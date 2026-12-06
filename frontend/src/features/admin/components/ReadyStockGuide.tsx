import { Link } from 'react-router-dom';
import { PackageCheck } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { FormSection } from '@components/ui/FormSection';
import { usePermissions } from '@hooks/usePermissions';
import { PERM } from '@constants/permissions';
import { ROUTES } from '@constants/routes';
import { finishedInventorySetup } from '@features/catalog/inventorySetup';
import type { AdminProduct } from '../services/catalogAdmin.service';

export const ReadyStockGuide = ({ product, hasUnsavedChanges }: { product: AdminProduct; hasUnsavedChanges: boolean }) => {
  const { can } = usePermissions();
  const example = product.variants.find((variant) => variant.isActive && variant.isDefault)
    ?? product.variants.find((variant) => variant.isActive) ?? product.variants[0];
  const setup = finishedInventorySetup(product.id, product.name, example);

  return (
    <FormSection
      title="Cómo conectar este producto con Inventario"
      description="El producto ya está preparado. Indica qué existencias usarás para atender cada venta antes de publicarlo."
      icon={PackageCheck}
      tone="brand"
    >
      <ol className="grid min-w-0 gap-4 lg:grid-cols-3">
        <li className="min-w-0 rounded-card border border-line bg-white p-4">
          <h4 className="text-sm font-bold text-ink">1. Registra el producto terminado</h4>
          <p className="mt-2 text-xs leading-5 text-ink-muted">Busca si ya existe en Inventario. Si falta, crea el artículo que ya tienes listo para vender:</p>
          <dl className="mt-3 space-y-2 text-xs leading-5">
            <div><dt className="font-bold text-ink">Nombre sugerido</dt><dd className="break-words text-ink-muted">{setup.name}</dd></div>
            <div><dt className="font-bold text-ink">Tipo de artículo</dt><dd className="text-ink-muted">Producto terminado</dd></div>
            <div><dt className="font-bold text-ink">Unidad de control sugerida</dt><dd className="text-ink-muted">{setup.unit === 'und' ? 'und · unidades' : setup.unit}</dd></div>
          </dl>
          {setup.byPortions && <p className="mt-2 text-xs leading-5 text-ink-muted">Cuenta cada producto completo como 1 unidad. Sus porciones indican el contenido que recibe el cliente.</p>}
          {can(PERM.INVENTORY_READ) ? <Button className="mt-4 w-full" size="sm" variant="outline" component={Link} to={setup.href} disabled={hasUnsavedChanges}>Revisar Inventario</Button>
            : <p className="mt-3 text-xs leading-5 text-ink-muted">Pide al responsable de Inventario que registre o habilite este artículo en la sucursal.</p>}
        </li>
        <li className="min-w-0 rounded-card border border-line bg-white p-4">
          <h4 className="text-sm font-bold text-ink">2. Indica cuánto se descuenta</h4>
          <p className="mt-2 text-xs leading-5 text-ink-muted">En Producción → Recetas y tiempos, elige el artículo terminado y la cantidad que necesita cada presentación.</p>
          {example && <p className="mt-3 rounded-field bg-brand-50 p-3 text-xs leading-5 text-brand-900">Ejemplo para «{example.name}»: si controlas el artículo en <strong>{setup.unit}</strong>, registra <strong>{setup.quantity} {setup.unit}</strong> para un rendimiento de <strong>1 presentación</strong>.</p>}
          <p className="mt-2 text-xs leading-5 text-ink-muted">Es una sugerencia: si cuentas paquetes ya armados, usa la cantidad de paquetes. La cantidad debe estar en la misma unidad del artículo de Inventario.</p>
          {can(PERM.CATALOG_CUSTOMIZATION_WRITE) ? <Button className="mt-4 w-full" size="sm" variant="outline" component={Link} to={`${ROUTES.adminCakes}?producto=${product.id}&seccion=recipes`} disabled={hasUnsavedChanges}>Conectar existencias</Button>
            : <p className="mt-3 text-xs leading-5 text-ink-muted">El responsable de Producción debe guardar esta conexión para cada presentación activa.</p>}
        </li>
        <li className="min-w-0 rounded-card border border-line bg-white p-4">
          <h4 className="text-sm font-bold text-ink">3. Registra el saldo y publica</h4>
          <p className="mt-2 text-xs leading-5 text-ink-muted">Selecciona la sucursal y registra en Inventario la cantidad real que ya tienes preparada. El saldo inicial cuenta existencias; el costo de referencia corresponde a 1 {setup.unit}.</p>
          <p className="mt-3 text-xs leading-5 text-ink-muted">El precio de venta se guarda aquí, en Catálogo, por presentación completa.</p>
          <p className="mt-3 text-xs leading-5 text-ink-muted">Después vuelve a esta ficha y pulsa «Activar producto». La venta dependerá de las existencias disponibles y de la disponibilidad de la sucursal.</p>
        </li>
      </ol>
      {hasUnsavedChanges && <p role="status" className="mt-3 text-xs font-semibold text-accent-700">Guarda o descarta los cambios de esta ficha para continuar en Inventario o Producción.</p>}
    </FormSection>
  );
};
