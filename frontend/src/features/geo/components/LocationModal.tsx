import { lazy, Suspense, useEffect, useState } from 'react';
import { Modal } from '@components/ui/Modal';
import { Button } from '@components/ui/Button';
import { TableLoader } from '@components/common/PageLoader';
import { useAppState } from '@context/AppStateContext';
import { MapPin, MapPinned, Store } from 'lucide-react';
import { geoApi } from '../services/geo.service';
import type { Branch } from '../types';
import { CoverageMapErrorBoundary } from './CoverageMapErrorBoundary';

const CoverageChecker = lazy(() => import('./CoverageChecker').then((module) => ({ default: module.CoverageChecker })));

/**
 * Modal global de dirección. Se abre desde el header (useAppState.openLocationModal)
 * y al confirmar deja guardados ciudad, dirección y sucursal en el contexto de compra.
 * El visitante puede consultar y confirmar una dirección temporal; la cuenta solo se
 * solicita al intentar pagar el pedido.
 */
export const LocationModal = () => {
  const {
    deliveryType,
    pickupBranch,
    isLocationModalOpen,
    locationModalIntent,
    closeLocationModal,
    setDeliveryType,
    selectPickup,
  } = useAppState();
  const hasPickup = deliveryType === 'PICKUP' && pickupBranch !== null;
  const [choosingPickup, setChoosingPickup] = useState(false);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loadingBranches, setLoadingBranches] = useState(false);
  const [branchesError, setBranchesError] = useState(false);
  const [retry, setRetry] = useState(0);
  const showPickupList = choosingPickup || (deliveryType === 'PICKUP' && !pickupBranch);
  useEffect(() => { if (!isLocationModalOpen) setChoosingPickup(false); }, [isLocationModalOpen]);
  useEffect(() => {
    if (!isLocationModalOpen || !showPickupList) return;
    let active = true;
    setLoadingBranches(true); setBranchesError(false);
    void geoApi.getBranches().then(rows => { if (active) setBranches(rows.filter(branch => branch.acceptsPickup)); })
      .catch(() => { if (active) setBranchesError(true); })
      .finally(() => { if (active) setLoadingBranches(false); });
    return () => { active = false; };
  }, [isLocationModalOpen, showPickupList, retry]);

  return (
    <Modal
      isOpen={isLocationModalOpen}
      onClose={closeLocationModal}
      title={showPickupList ? 'Elige un taller para recoger' : hasPickup ? 'Tu local de recojo' : '¿Dónde lo recibes?'}
      description={showPickupList ? 'Selecciona el taller donde recogerás tu pedido.' : 'Confirma el distrito donde quieres recibir tu pedido.'}
      eyebrow={hasPickup ? 'Recojo seleccionado' : 'Zona de entrega'}
      icon={hasPickup ? Store : MapPinned}
      maxWidth="xl"
      mobileSurface
    >
      {showPickupList ? <section className="space-y-3" aria-label="Talleres para recojo">
        {loadingBranches ? <p role="status">Cargando talleres…</p> : branchesError ? <div role="alert"><p>No pudimos cargar los talleres.</p><Button variant="outline" onClick={() => setRetry(value => value + 1)}>Reintentar</Button></div>
          : branches.length ? branches.map(branch => <button type="button" key={branch.id} onClick={() => {
            selectPickup({ id: branch.id, name: branch.name, addressLine: branch.addressLine }); closeLocationModal();
          }} className="flex min-h-14 w-full items-start gap-3 rounded-field border border-line bg-white p-4 text-left transition-colors hover:border-brand-500 hover:bg-brand-50">
            <Store className="mt-0.5 size-5 shrink-0 text-brand-700" /><span><strong className="block text-sm text-ink">{branch.name}</strong><span className="mt-1 block text-xs text-ink-muted">{branch.addressLine}</span></span>
          </button>) : <p>No hay talleres habilitados para recojo por ahora.</p>}
        <Button variant="ghost" onClick={() => setChoosingPickup(false)}>Volver</Button>
      </section> : hasPickup ? (
        <section role="status" className="rounded-card border border-brand-200 bg-brand-50/60 p-5">
          <div className="flex items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-card bg-brand-700 text-white">
              <Store className="size-5" />
            </span>
            <div>
              <p className="font-black text-ink">{pickupBranch.name}</p>
              <p className="mt-1 flex items-start gap-1.5 text-sm text-ink-muted">
                <MapPin className="mt-0.5 size-4 shrink-0" />
                {pickupBranch.addressLine}
              </p>
              {pickupBranch.distanceKm != null && (
                <p className="mt-1 text-xs font-semibold text-brand-800">
                  A {pickupBranch.distanceKm} km del punto consultado
                </p>
              )}
            </div>
          </div>
          <p className="mt-4 rounded-card bg-white px-3 py-2.5 text-sm font-semibold text-brand-900 ring-1 ring-brand-100">
            Recojo confirmado. No necesitas completar una dirección de entrega.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button onClick={closeLocationModal}>Mantener este local</Button>
            <Button variant="outline" onClick={() => setChoosingPickup(true)}>Elegir otro taller</Button>
            <Button variant="outline" onClick={() => setDeliveryType('DELIVERY')}>
              Cambiar a delivery
            </Button>
          </div>
        </section>
      ) : (
        <div className="location-modal__content">
          <Button
            className="location-modal__pickup-option"
            variant="ghost"
            leftIcon={<Store className="size-4" />}
            onClick={() => setChoosingPickup(true)}
          >
            Prefiero recoger en un taller
          </Button>
          <CoverageMapErrorBoundary>
            <Suspense fallback={<div className="min-h-[360px] place-content-center"><TableLoader /></div>}>
              <CoverageChecker
                onConfirmed={closeLocationModal}
                autoLocateOnOpen={locationModalIntent === 'current'}
              />
            </Suspense>
          </CoverageMapErrorBoundary>
        </div>
      )}
    </Modal>
  );
};
