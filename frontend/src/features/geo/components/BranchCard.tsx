import { Phone, Store } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { Card } from '@components/ui/Card';
import type { Branch } from '../types';

interface BranchCardProps {
  branch: Branch;
}

export const BranchCard = ({ branch }: BranchCardProps) => {
  const services = [branch.acceptsDelivery && 'Delivery', branch.acceptsPickup && 'Recojo'].filter(Boolean).join(' · ');

  return (
    <Card shadow="none" className="flex h-full flex-wrap items-center justify-between gap-x-5 gap-y-3 p-4 sm:p-5">
      <div className="flex min-w-0 items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-card bg-brand-50 text-brand-700">
          <Store className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h3 className="text-base font-extrabold text-ink">{branch.name}</h3>
          <p className="mt-0.5 text-sm leading-5 text-ink-muted">{branch.addressLine}</p>
          <p className="mt-1.5 text-xs leading-5 text-ink-muted">
            {services && <><span className="font-semibold text-ink">{services}</span> · </>}
            Preparación aprox. {branch.prepMinutes} min
          </p>
        </div>
      </div>
      {branch.phone && (
        <Button
          component="a"
          href={`tel:${branch.phone.replace(/[^\d+]/g, '')}`}
          variant="outline"
          className="w-full sm:w-auto"
          leftIcon={<Phone className="size-4" aria-hidden="true" />}
          aria-label={`Llamar a ${branch.name}`}
        >
          Llamar al local
        </Button>
      )}
    </Card>
  );
};
