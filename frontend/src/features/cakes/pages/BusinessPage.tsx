import { BusinessQuotePanel } from '../components/BusinessQuotePanel';
import { useAppState } from '@context/AppStateContext';

/** Flujo empresarial centrado en una única acción: solicitar una cotización. */
const BusinessPage = () => {
  const { address, deliveryType, pickupBranch } = useAppState();
  const selectedLocation = deliveryType === 'PICKUP' ? pickupBranch?.name : address?.line1;

  return (
    <section className="container-shell py-6 sm:py-10" aria-label="Cotización para empresas">
      <div className="mx-auto max-w-5xl">
        <BusinessQuotePanel selectedLocation={selectedLocation} />
      </div>
    </section>
  );
};

export default BusinessPage;
