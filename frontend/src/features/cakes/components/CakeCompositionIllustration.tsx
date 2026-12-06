import { useId } from 'react';

export interface CakeIllustrationExtra {
  name: string;
  quantity: number;
}

const normalize = (text: string) => text.toLocaleLowerCase('es-PE').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const ingredientColors = [
  [/marmoleado/, '#bf8d62'],
  [/chocolate|cacao|fudge|brownie|ganache|cafe|nutella|oreo/, '#8b5139'],
  [/red velvet|fresa|frambues|cereza|frutos rojos/, '#b94e62'],
  [/zanahoria|naranja|durazno|lucuma/, '#e8a26e'],
  [/arandano|mora|uva/, '#946c9b'],
  [/manjar|caramelo|dulce de leche/, '#c0814e'],
  [/maracuya|limon|pina/, '#e9c16f'],
  [/pistacho|menta|matcha/, '#a9b97d'],
  [/platano|vainilla|crema|coco/, '#efdbad'],
] as const;

const ingredientColor = (name: string, fallback: string) => {
  const normalized = normalize(name);
  return ingredientColors.find(([pattern]) => pattern.test(normalized))?.[1] ?? fallback;
};

const icingColors = [
  [/rosa|rosado|fucsia/, '#edbad2'],
  [/azul|celeste/, '#b7d9eb'],
  [/verde/, '#c7dfb6'],
  [/lila|morado|violeta/, '#cdbce5'],
  [/amarillo|dorado/, '#f4daa0'],
] as const;

const light = (color: string, amount: number) => `color-mix(in srgb, ${color}, white ${amount}%)`;
const shade = (color: string, amount: number) => `color-mix(in srgb, ${color}, #613522 ${amount}%)`;
const cakeSide = 'M82 88 C82 105 124 118 180 118 S278 105 278 88 V172 C278 190 233 204 180 204 S82 190 82 172 Z';
const piping = 'M83 91 Q91 111 101 102 Q111 123 123 111 Q135 130 147 117 Q160 134 173 120 Q185 135 197 120 Q209 133 222 116 Q234 128 246 110 Q258 120 268 100 Q274 106 278 92';
const crumbDots = [[95, 126], [111, 132], [127, 138], [152, 143], [181, 147], [207, 145], [233, 140], [256, 134], [269, 124], [101, 169], [124, 176], [150, 184], [184, 187], [219, 184], [246, 177], [265, 170]];
const confettiColors = ['#c2476d', '#52a997', '#e3a23f', '#7161ac'];

export const CakeCompositionIllustration = ({
  flavor,
  filling,
  sizeLabel,
  servings,
  diameterCm,
  description = '',
  extras = [],
}: {
  flavor: string;
  filling: string;
  sizeLabel: string;
  servings?: number | null;
  diameterCm?: number | null;
  description?: string;
  extras?: CakeIllustrationExtra[];
}) => {
  const id = useId().replace(/:/g, '');
  const paint = (name: string) => `url(#${id}-${name})`;
  const sponge = ingredientColor(flavor, '#e6bb88');
  const cream = ingredientColor(filling, '#f4e5bf');
  const icing = icingColors.find(([pattern]) => pattern.test(normalize(description)))?.[1] ?? '#f8ecda';
  const width = diameterCm && diameterCm > 0 ? diameterCm / 20 : servings && servings > 0 ? Math.sqrt(servings / 15) : 1;
  const widthScale = Math.max(.79, Math.min(1.17, width));
  const heightScale = .87 + (widthScale - .79) * .37;
  const extraNames = normalize(extras.map(({ name }) => name).join(' '));
  const hasFruit = /fruta|fresa|cereza|arandano|frambuesa|berries/.test(extraNames);
  const hasTopper = /topper|banderin|letrero/.test(extraNames);
  const hasCandles = /\bvela/.test(extraNames);
  const miniCakes = Math.min(3, extras.filter(({ name }) => /mini\s*torta|cupcake/.test(normalize(name)))
    .reduce((total, { quantity }) => total + quantity, 0));
  const flavorName = normalize(flavor);
  const hasMarbling = /marmoleado/.test(flavorName);
  const hasConfetti = /confetti|confeti/.test(flavorName);
  const hasChips = /chispas|chocochip/.test(flavorName);
  const label = [sizeLabel, `bizcocho: ${flavor || 'por elegir'}`, `relleno: ${filling || 'por elegir'}`];
  if (extras.length) label.push(`complementos: ${extras.map(({ name }) => name).join(', ')}`);

  return (
    <svg viewBox="0 0 360 240" role="img" aria-label={`Torta ilustrativa · ${label.join(' · ')}`} className="aspect-[3/2] w-full">
      <defs>
        <radialGradient id={`${id}-background`} cx="50%" cy="28%" r="75%">
          <stop stopColor="#fffaf2" />
          <stop offset="1" stopColor="#e9dfd3" />
        </radialGradient>
        <linearGradient id={`${id}-sponge`} x2="1" y2="0">
          <stop stopColor={shade(sponge, 27)} />
          <stop offset=".43" stopColor={sponge} />
          <stop offset=".73" stopColor={light(sponge, 20)} />
          <stop offset="1" stopColor={shade(sponge, 15)} />
        </linearGradient>
        <linearGradient id={`${id}-cream`} x2="1" y2="0">
          <stop stopColor={shade(cream, 20)} />
          <stop offset=".48" stopColor={cream} />
          <stop offset=".78" stopColor={light(cream, 30)} />
          <stop offset="1" stopColor={shade(cream, 12)} />
        </linearGradient>
        <linearGradient id={`${id}-icing`} x2=".7" y2="1">
          <stop stopColor={light(icing, 75)} />
          <stop offset=".55" stopColor={icing} />
          <stop offset="1" stopColor={shade(icing, 15)} />
        </linearGradient>
        <linearGradient id={`${id}-plate`} x2="0" y2="1">
          <stop stopColor="#fffdf8" />
          <stop offset="1" stopColor="#eee4d9" />
        </linearGradient>
        <clipPath id={`${id}-side`}><path d={cakeSide} /></clipPath>
      </defs>

      <rect width="360" height="240" fill={paint('background')} />
      <ellipse cx="180" cy="215" rx="147" ry="14" fill="#77583f" opacity=".14" />
      <ellipse cx="180" cy="203" rx="143" ry="22" fill="#d7c7b8" />
      <ellipse cx="180" cy="197" rx="143" ry="24" fill={paint('plate')} />
      <ellipse cx="180" cy="195" rx="122" ry="17" fill="none" stroke="#dacbbb" />

      <g transform={`translate(180 199) scale(${widthScale} ${heightScale}) translate(-180 -199)`}>
        <path d={cakeSide} fill={paint('sponge')} stroke={shade(sponge, 27)} />
        <g clipPath={paint('side')}>
          <path d="M81 125 C125 153 232 155 280 125 V141 C233 172 125 168 81 141 Z" fill={paint('cream')} />
          <path d="M81 159 C124 187 234 190 280 159 V172 C233 203 124 198 81 172 Z" fill={paint('cream')} />
          <path d="M82 143 C125 171 235 174 278 143 M82 174 C123 201 236 201 278 174" fill="none" stroke={shade(cream, 25)} opacity=".33" />
          {crumbDots.map(([x, y], index) => (
            <circle
              key={`${x}-${y}`}
              cx={x}
              cy={y}
              r={hasConfetti || hasChips ? 2 : 1.25}
              fill={hasConfetti ? confettiColors[index % confettiColors.length] : hasChips ? '#704531' : shade(sponge, 50)}
              opacity={hasConfetti || hasChips ? .8 : .25}
            />
          ))}
          {hasMarbling && <path d="M85 119 Q112 109 140 133 T204 137 T278 115 M86 153 Q117 145 150 167 T224 165 T280 147" fill="none" stroke="#784830" opacity=".5" strokeWidth="3.5" />}
        </g>
        <ellipse cx="180" cy="89" rx="98" ry="34" fill={paint('icing')} stroke={shade(icing, 24)} />
        <path d="M111 83 C138 61 213 59 249 81 M114 95 C145 112 211 116 243 99" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" opacity=".57" />
        <path d={piping} fill="none" stroke={shade(icing, 23)} strokeWidth="7" strokeLinecap="round" />
        <path d={piping} transform="translate(0 -2)" fill="none" stroke={light(icing, 65)} strokeWidth="6" strokeLinecap="round" />

        {hasFruit && (
          <g>
            <ellipse cx="180" cy="88" rx="38" ry="11" fill="#6e473c" opacity=".16" />
            <path d="M161 66 C145 63 142 79 153 89 C160 97 170 92 173 79 C176 72 170 67 161 66 Z" fill="#cf5a61" stroke="#a63f53" />
            <path d="M157 67 L151 60 L160 62 L168 58 L165 68" fill="#76946b" />
            <circle cx="192" cy="78" r="12" fill="#9f4d65" />
            <circle cx="209" cy="85" r="9" fill="#655683" />
            <circle cx="184" cy="92" r="7" fill="#655683" />
            <path d="M162 74l-4 3m7 6-3 3m29-10 4-1m11 9 2-2" stroke="#f6b5ae" strokeWidth="1.7" strokeLinecap="round" />
          </g>
        )}

        {hasTopper && (
          <g transform={hasCandles ? 'translate(33 0)' : undefined}>
            <path d="M180 83 V50" stroke="#9a642d" strokeWidth="2.5" strokeLinecap="round" />
            <path d="M180 22 L185 35 L200 36 L189 46 L192 60 L180 52 L168 60 L171 46 L160 36 L175 35 Z" fill="#f1c77b" stroke="#a97a43" />
          </g>
        )}
        {hasCandles && [155, 178, 199].map((x, index) => (
          <g key={x} transform={`translate(${x} ${index === 1 ? 72 : 81})`}>
            <rect x="-3" y="-26" width="6" height="26" rx="2" fill="#a3c5d8" stroke="#658fa6" />
            <path d="M-2 -21 L2 -16 M-2 -12 L2 -7" stroke="#fffaf5" strokeWidth="1.7" />
            <path d="M0 -41 C-9 -31 0 -25 4 -32 C5 -36 1 -37 0 -41 Z" fill="#e3a351" />
          </g>
        ))}
      </g>

      {Array.from({ length: miniCakes }, (_, index) => (
        <g key={index} transform={`translate(${[306, 51, 331][index]} ${index === 2 ? 215 : 202}) scale(1.14)`}>
          <ellipse cy="7" rx="17" ry="4" fill="#9d7c62" opacity=".28" />
          <path d="M-13 -14 V2 C-13 9 13 9 13 2 V-14 Z" fill={paint('sponge')} stroke={shade(sponge, 20)} />
          <path d="M-13 -5 Q0 1 13 -5 V-1 Q0 5 -13 -1 Z" fill={paint('cream')} />
          <ellipse cy="-14" rx="13" ry="5" fill={paint('icing')} stroke={shade(icing, 23)} />
        </g>
      ))}
    </svg>
  );
};
