import { useState } from 'react';
import { ResponsiveImage } from '@components/common/ResponsiveImage';
import { CakeSlice, Check, Gift, Heart, MessageSquareText, Package, Sparkles } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { formatCurrency } from '@lib/format';
import { cn } from '@lib/cn';
import type { BuilderGroup, BuilderOption } from '@features/builder/types';
import type { CakeBuilderState } from '../hooks/useCakeBuilder';

const iconForAddon = (option: BuilderOption, index: number): LucideIcon => {
  const name = option.name.toLocaleLowerCase('es');
  if (/frut|fresa|cereza|berry/.test(name)) return Heart;
  if (/decor|tem[aá]tic|adorno/.test(name)) return Sparkles;
  if (/t[ií]tul|mensaje|dedicator/.test(name)) return MessageSquareText;
  if (/caja|empaque|premium/.test(name)) return Package;
  if (/regalo|topper/.test(name)) return Gift;
  return [Sparkles, Gift, CakeSlice, MessageSquareText, Package][index % 5];
};

const isIncluded = (group: BuilderGroup, option: BuilderOption, used: number) =>
  option.priceDelta === 0 ||
  (!option.chargeAlways && group.freeQuantity > 0 && used <= group.freeQuantity);

const AddonOptionVisual = ({ option, Icon }: { option: BuilderOption; Icon: LucideIcon }) => {
  const [failedImage, setFailedImage] = useState<string | null>(null);

  return option.imageUrl && option.imageUrl !== failedImage ? (
    <ResponsiveImage
      src={option.imageUrl}
      alt=""
      sizes="64px"
      variant="thumbnail"
      loading="lazy"
      className="cake-addon-row__image"
      style={{ objectPosition: option.imagePosition || 'center' }}
      onError={() => setFailedImage(option.imageUrl ?? null)}
    />
  ) : (
    <Icon className="size-4" strokeWidth={1.8} />
  );
};

export const CakeAddonsPanel = ({
  builder,
  group,
  priceScale,
}: {
  builder: CakeBuilderState;
  group: BuilderGroup;
  priceScale: number;
}) => {
  const used = builder.unitsInGroup(group);
  const selectedIds = builder.selections.map((selection) => selection.optionId);
  const selectedNames = Object.fromEntries(
    group.options.map((option) => [option.id, option.name]),
  );
  const selected = group.options.filter((option) => builder.getQuantity(option.id) > 0);

  return (
    <div className="cake-addons-panel">
      {selected.length === 0 && (
        <p className="cake-addons-panel__intro cake-addons-panel__intro--empty">
          {group.description || 'Puedes agregar detalles opcionales.'}
        </p>
      )}
      <div className="cake-addons-panel__list" role="group" aria-label="Adicionales opcionales">
        {group.options.map((option, index) => {
          const quantity = builder.getQuantity(option.id);
          const active = quantity > 0;
          const conflictId = option.incompatibleWith.find((id) => selectedIds.includes(id));
          const conflict = !active && conflictId !== undefined;
          const blocked = !option.isAvailable || conflict;
          const Icon = iconForAddon(option, index);
          const included = isIncluded(group, option, used);
          const price = option.priceDelta * (option.cakeScaleWithServings ? priceScale : 1);
          return (
            <div
              key={option.id}
              className={cn(
                'cake-addon-row',
                active && 'is-selected',
                blocked && !active && 'is-disabled',
              )}
            >
              <button
                type="button"
                className="cake-addon-row__button"
                aria-label={option.name}
                aria-pressed={active}
                aria-disabled={blocked}
                disabled={blocked}
                onClick={() => builder.toggleOption(group, option.id)}
              >
                <span className="cake-addon-row__check" aria-hidden="true">
                  {active && <Check className="size-3.5" strokeWidth={3} />}
                </span>
                <span className="cake-addon-row__icon" aria-hidden="true">
                  <AddonOptionVisual option={option} Icon={Icon} />
                </span>
                <span className="cake-addon-row__copy">
                  <strong>{option.name}</strong>
                  {option.description && <small>{option.description}</small>}
                </span>
                <span className="cake-addon-row__price">
                  {!option.isAvailable
                    ? 'No disponible'
                    : included
                      ? 'Incluido'
                      : `+ ${formatCurrency(price)}`}
                </span>
              </button>
              {conflict && (
                <p className="cake-addon-row__conflict">
                  No combina con {selectedNames[conflictId!] ?? 'otra selección'}.
                </p>
              )}
            </div>
          );
        })}
      </div>
      <p className="cake-addons-panel__tip">
        Tip: los detalles hacen única tu torta ✨
      </p>
    </div>
  );
};
