import { Link } from 'react-router-dom';
import { WandSparkles } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { ROUTES } from '@constants/routes';
import { MENU_SEO } from '@features/home/content/menuSeo';

export const MenuHero = ({ customView = false }: { customView?: boolean }) => (
  <section className="relative overflow-hidden border-b border-line bg-white" aria-labelledby="catalog-title">
    <div className="pointer-events-none absolute -right-32 -top-28 size-[26rem] rounded-full bg-accent-100/70 blur-3xl" />
    <div className="pointer-events-none absolute -bottom-40 left-[34%] size-[22rem] rounded-full bg-tertiary-50 blur-3xl" />

    <div className="container-shell relative py-4 sm:py-6 lg:py-8">
      <p className="inline-flex items-center gap-2 text-label-xs font-black uppercase tracking-[.18em] text-brand-700">
        <span className="h-px w-7 bg-accent-500" aria-hidden="true" />
        {customView ? 'Diseño acompañado' : 'Misky Challay'}
      </p>
      <h1 id="catalog-title" className="mt-1.5 max-w-[20rem] text-[clamp(1.7rem,7.2vw,2.1rem)] font-black leading-[1.02] tracking-[-.05em] text-ink sm:max-w-3xl sm:text-4xl">
        {customView ? 'Diseña una torta que se sienta tuya.' : MENU_SEO.heading}
      </h1>
      <p className="mt-1.5 max-w-xl text-[13px] leading-5 text-ink-muted sm:mt-2 sm:text-sm">
        {customView ? 'Elige sabores, rellenos y detalles para crear tu torta.' : 'Busca una opción, revisa el precio y elige cómo recibirla.'}
      </p>
      <div className="mt-3 sm:mt-4">
        {customView ? (
          <Button component="a" href="#catalogo" size="md" className="w-full sm:w-auto">Ver productos</Button>
        ) : (
          <Button
            component={Link}
            to={ROUTES.menuMode('CUSTOM')}
            size="md"
            variant="primary"
            className="w-full sm:w-auto"
            leftIcon={<WandSparkles size={16} />}
          >
            Crea tu torta
          </Button>
        )}
      </div>
    </div>
  </section>
);
