import { useId } from 'react';
import { ChevronDown, Info } from 'lucide-react';
import { cn } from '@lib/cn';

type WasteContext = 'recipe' | 'production' | 'inventory';

const explanations = {
  recipe: {
    title: 'Merma prevista',
    summary: 'Es el porcentaje extra de insumo que calculas para cubrir pérdidas durante la preparación.',
    details: [
      'Por ejemplo, para 100 g de harina con 5 % de merma, el sistema calcula 105 g. Ese total se divide entre el rendimiento de la receta para obtener la cantidad por presentación.',
      'Se usa al calcular las reservas de Inventario, el consumo previsto y el costo estimado. Guardar este porcentaje no descuenta existencias por sí solo.',
      'Usa 0 % si no prevés pérdidas o si la cantidad que escribiste ya las incluye. Así evitas contarlas dos veces.',
    ],
  },
  production: {
    title: 'Merma real en Producción',
    summary: 'Es la cantidad que realmente se desperdició. Se suma a «Usado» y se registra en la unidad del insumo, sin porcentaje.',
    details: [
      'En «Usado» escribe solo lo que aprovechaste y en «Merma real» lo perdido: derrames, restos que no puedes recuperar o recortes desechados.',
      'Por ejemplo, 95 g usados + 5 g de merma = 100 g de salida total. Al guardar, el sistema corrige el inventario y el costo respecto a lo ya registrado.',
      'El plan puede incluir la merma prevista de la receta. Aquí registra el resultado real, sin volver a añadir ese porcentaje. Si no hubo desperdicio, escribe 0.',
    ],
  },
  inventory: {
    title: 'Merma en Inventario',
    summary: 'Es una pérdida real de existencias por daño, vencimiento o desperdicio. Al registrarla se descuenta la cantidad perdida.',
    details: [
      'Escribe la cantidad perdida en la unidad del artículo, por ejemplo g, ml o unidades; aquí no se usa un porcentaje.',
      'Por ejemplo, si tienes 10 unidades registradas y se dañaron 2, registra una merma de 2: quedarán 8. Las reservas para pedidos se conservan; solo puedes descontar existencias disponibles.',
      'El movimiento conserva el motivo y afecta el valor del inventario. Si la pérdida ya se registró en Producción o en una baja de lotes vencidos, no vuelvas a descontarla aquí.',
    ],
  },
} satisfies Record<WasteContext, { title: string; summary: string; details: string[] }>;

/** Definición siempre visible; ejemplos accesibles con clic, toque o teclado. */
export const WasteHelp = ({ context, id, className }: { context: WasteContext; id?: string; className?: string }) => {
  const generatedId = useId();
  const explanation = explanations[context];
  return <details className={cn('group min-w-0 rounded-card border border-brand-100 bg-brand-50/50 text-ink-muted', className)} aria-label={`Ayuda: ${explanation.title}`}>
    <summary className="flex min-h-11 cursor-pointer list-none items-start gap-2 px-3 py-2.5 text-xs leading-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 [&::-webkit-details-marker]:hidden">
      <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-brand-700" />
      <span id={id ?? generatedId} className="min-w-0 flex-1"><strong className="text-brand-800">{explanation.title}.</strong> {explanation.summary}{' '}<span className="ml-1 font-semibold text-brand-700">Ver explicación y ejemplo</span></span>
      <ChevronDown aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-brand-700 transition-transform group-open:rotate-180" />
    </summary>
    <div className="space-y-2 border-t border-brand-100 px-3 py-3 text-xs leading-5 sm:pl-9">
      {explanation.details.map(detail => <p key={detail}>{detail}</p>)}
    </div>
  </details>;
};

const number = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 2 });

/** Vista informativa que usa el mismo margen adicional y rendimiento que la receta. */
export const RecipeWastePreview = ({ quantity, percent, unit, yieldQuantity, className }: { quantity: number; percent: number; unit: string; yieldQuantity: number; className?: string }) => {
  if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(percent) || percent < 0 || percent > 100 || !Number.isInteger(yieldQuantity) || yieldQuantity < 1) return null;
  const extra = quantity * percent / 100;
  const total = quantity * (1 + percent / 100);
  return <p data-recipe-waste-preview className={cn('min-w-0 break-words text-xs leading-5 text-ink-muted', className)}>
    {percent > 0
      ? <>Para la receta: {number.format(quantity)} {unit} + {number.format(extra)} {unit} de merma ({number.format(percent)} %) = <strong className="text-ink">{number.format(total)} {unit}</strong>.</>
      : <>Sin merma prevista: <strong className="text-ink">{number.format(quantity)} {unit}</strong> para la receta.</>}
    {' '}Por presentación: <strong className="text-ink">{number.format(Math.round(total / yieldQuantity * 100) / 100)} {unit}</strong>.
  </p>;
};
