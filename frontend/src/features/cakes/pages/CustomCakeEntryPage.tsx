import { Link, Navigate } from 'react-router-dom';
import { CakeSlice } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { EmptyState } from '@components/common/EmptyState';
import { ModuleLoader } from '@components/common/PageLoader';
import { ROUTES } from '@constants/routes';
import { useCustomCakeProduct } from '../hooks/useCustomCakeProduct';

/** Resuelve la torta publicada desde el catálogo, sin duplicar su ficha ni su slug. */
const CustomCakeEntryPage = () => {
  const { product, loading, error, retry } = useCustomCakeProduct();
  if (loading) return <ModuleLoader />;
  if (product)
    return <Navigate to={ROUTES.cake(product.slug)} replace state={{ customCakeEntry: true }} />;
  return (
    <section className="container-shell py-12">
      <EmptyState
        icon={CakeSlice}
        title={error ? 'No pudimos abrir el personalizador' : 'Pronto podrás crear tu torta'}
        description={
          error ||
          'Estamos preparando las opciones. Mientras tanto, explora los productos disponibles.'
        }
        action={
          error ? (
            <Button onClick={retry}>Reintentar</Button>
          ) : (
            <Button component={Link} to={ROUTES.menu}>
              Explorar catálogo
            </Button>
          )
        }
      />
    </section>
  );
};
export default CustomCakeEntryPage;
