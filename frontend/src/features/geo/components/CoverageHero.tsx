import { Store } from 'lucide-react';
import { Button } from '@components/ui/Button';

export const CoverageHero = () => (
  <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-line pb-4 sm:pb-6">
    <div className="min-w-0 max-w-2xl">
      <h1 className="text-2xl font-black leading-tight tracking-tight text-ink sm:text-3xl lg:text-4xl">
        ¿Llegamos a tu dirección?
      </h1>
      <p className="mt-1.5 text-sm leading-6 text-ink-muted sm:text-base">
        Consulta si hacemos delivery a tu dirección, cuánto cuesta y el tiempo estimado.
      </p>
    </div>
    <Button
      component="a"
      href="#locales"
      variant="outline"
      leftIcon={<Store className="size-4" aria-hidden="true" />}
    >
      Ver locales
    </Button>
  </header>
);
