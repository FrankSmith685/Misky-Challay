import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@components/ui/Button';
import { Card } from '@components/ui/Card';
import { ROUTES } from '@constants/routes';
import { BranchCard } from '../components/BranchCard';
import { CoverageChecker } from '../components/CoverageChecker';
import { CoverageHero } from '../components/CoverageHero';
import { geoApi } from '../services/geo.service';
import type { Branch } from '../types';

const CoveragePage = () => {
  const navigate = useNavigate();
  const [branches, setBranches] = useState<Branch[]>([]);
  const [isLoadingBranches, setIsLoadingBranches] = useState(true);
  const [branchesError, setBranchesError] = useState(false);

  const loadBranches = useCallback(async () => {
    setIsLoadingBranches(true);
    setBranchesError(false);
    try {
      setBranches(await geoApi.getBranches());
    } catch {
      setBranches([]);
      setBranchesError(true);
    } finally {
      setIsLoadingBranches(false);
    }
  }, []);

  useEffect(() => {
    void loadBranches();
  }, [loadBranches]);

  return (
    <div className="container-shell py-5 sm:py-8 lg:py-10">
      <CoverageHero />

      <section id="verificar-cobertura" aria-labelledby="coverage-form-title" className="mt-4 sm:mt-6">
        <h2 id="coverage-form-title" className="sr-only">Consulta de cobertura</h2>
        <CoverageChecker onContinue={() => navigate(ROUTES.menu)} />
      </section>

      <section id="locales" tabIndex={-1} aria-labelledby="coverage-branches-title" className="mt-8 border-t border-line pt-5 sm:mt-12 sm:pt-7">
        <h2 id="coverage-branches-title" className="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
          Locales
        </h2>
        {branches.some((branch) => branch.acceptsPickup) && (
          <p className="mt-1 text-sm leading-6 text-ink-muted">
            Si prefieres recoger tu pedido, podrás elegir un local con recojo al comprar.
          </p>
        )}

        {isLoadingBranches ? (
          <Card shadow="none" className="mt-4" role="status">
            <p className="text-sm text-ink-muted">Cargando locales…</p>
          </Card>
        ) : branchesError ? (
          <Card shadow="none" className="mt-4 flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
            <p className="text-sm text-ink" role="status">No pudimos cargar los locales.</p>
            <Button variant="outline" leftIcon={<RefreshCw className="size-4" />} onClick={() => void loadBranches()}>
              Reintentar
            </Button>
          </Card>
        ) : branches.length === 0 ? (
          <Card shadow="none" className="mt-4">
            <p className="text-sm text-ink-muted">Aún no hay locales publicados.</p>
          </Card>
        ) : (
          <ul className="mt-4 grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,21rem),1fr))] sm:gap-4">
            {branches.map((branch) => (
              <li key={branch.id} className="min-w-0">
                <BranchCard branch={branch} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};

export default CoveragePage;
