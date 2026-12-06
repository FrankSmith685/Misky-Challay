import type { ComponentProps, ReactNode, Ref } from 'react';
import ListSubheader from '@mui/material/ListSubheader';
import { Link } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@lib/cn';
import { Badge, type BadgeVariant } from './Badge';
import { Button } from './Button';
import { ListToolbar } from './ListToolbar';
import { Select, SelectOption } from './Select';
import './ResponsiveSectionNav.css';

interface SectionItem {
  value: string;
  label: string;
  icon?: LucideIcon;
  to?: string;
  status?: { label: string; variant: BadgeVariant };
  pending?: boolean;
}

interface SectionGroup {
  label?: string;
  items: readonly SectionItem[];
}

interface SectionIndex {
  blocks: ReadonlyArray<{ id: string; title: string }>;
  current?: string;
  onVisit: (id: string) => void;
}

type ResponsiveSectionNavProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
} & (
  | { variant?: 'horizontal'; items: readonly SectionItem[] }
  | {
      variant: 'sidebar';
      groups: readonly SectionGroup[];
      navigationLabel: string;
      toolbarRef?: Ref<HTMLDivElement>;
      index?: SectionIndex;
      search?: ComponentProps<typeof ListToolbar>['search'] & { emptyMessage: string };
      showStatusInOptions?: boolean;
      stackContentFields?: boolean;
      children: ReactNode;
    }
);

const activeSectionAppearance = {
  '&[aria-current="page"]': {
    bgcolor: 'var(--color-brand-50)',
    color: 'var(--color-brand-800)',
    boxShadow: 'inset 0 0 0 1px var(--color-brand-200)',
    '&:hover': { bgcolor: 'var(--color-brand-100)' },
  },
};

const sidebarItemAppearance = {
  justifyContent: 'flex-start',
  alignItems: 'flex-start',
  color: 'text.primary',
  px: 1.25,
  py: 1,
  textAlign: 'left',
  whiteSpace: 'normal',
  lineHeight: 1.4,
};

function BlockLinks({ blocks, current, onVisit }: SectionIndex) {
  return (
    <nav aria-label="En esta sección" className="mt-2 border-t border-line pt-3">
      <p className="px-2.5 text-xs font-semibold text-ink-muted">En esta sección</p>
      <ul className="mt-1 grid gap-0.5">
        {blocks.map(({ id, title }) => (
          <li key={id}>
            <a
              href={`#${id}`}
              aria-current={current === id ? 'location' : undefined}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                onVisit(id);
              }}
              className={cn(
                'block rounded-field border-l-2 px-2.5 py-2 text-sm leading-5 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600',
                current === id
                  ? 'border-brand-600 bg-brand-50 font-semibold text-brand-800'
                  : 'border-transparent text-ink-muted hover:bg-surface-muted hover:text-ink',
              )}
            >
              {title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Shared section navigation for administrative workspaces and long settings forms. */
export const ResponsiveSectionNav = (props: ResponsiveSectionNavProps) => {
  const { label, value, onChange, disabled } = props;
  const sidebar = props.variant === 'sidebar';
  const index = sidebar ? props.index : undefined;
  const search = sidebar ? props.search : undefined;
  const stackContentFields = !sidebar || props.stackContentFields !== false;
  const groups: readonly SectionGroup[] = sidebar ? props.groups : [{ items: props.items }];
  const options = groups.flatMap(({ items }) => items);
  const active = options.find((item) => item.value === value);
  const DesktopMenu = sidebar ? 'aside' : 'div';
  const searchField = search && (
    <ListToolbar compact ariaLabel={search.label} search={search} className="border-0 bg-transparent p-0 shadow-none" />
  );
  const emptySearch = search && options.length === 0;
  const emptyMessage = emptySearch && <p role="status" className="px-2.5 py-2 text-sm text-ink-muted">{search.emptyMessage}</p>;

  return (
    <div
      className={cn('responsive-section-nav min-w-0', sidebar ? 'responsive-section-nav-sidebar' : 'responsive-section-nav-horizontal')}
      data-ui-field-layout={stackContentFields ? 'stacked' : undefined}
      data-ui-responsive-section-nav
    >
      <div className={sidebar ? 'responsive-section-nav-layout' : undefined}>
        <div
          ref={sidebar ? props.toolbarRef : undefined}
          role={sidebar ? 'navigation' : undefined}
          aria-label={sidebar ? label : undefined}
          data-ui-field-layout={stackContentFields ? undefined : 'stacked'}
          className="responsive-section-nav-toolbar min-w-0 rounded-card border border-line bg-surface px-3 py-2"
        >
          {searchField}
          {emptySearch ? emptyMessage : (
            <Select
              label={label}
              value={search && !active ? '' : value}
              disabled={disabled}
              wrapValue={sidebar}
              slotProps={sidebar ? { select: { renderValue: () => active?.label ?? '' } } : undefined}
              onChange={(event) => onChange(event.target.value)}
            >
              {groups.flatMap(({ label: groupLabel, items }) => [
                ...(groupLabel ? [<ListSubheader key={`group-${groupLabel}`}>{groupLabel}</ListSubheader>] : []),
                ...items.map((item) => (
                  <SelectOption key={item.value} value={item.value}>
                    {item.label}
                    {item.pending ? ' · Cambios pendientes' : ''}
                    {sidebar && props.showStatusInOptions && item.status ? ` · ${item.status.label}` : ''}
                  </SelectOption>
                )),
              ])}
            </Select>
          )}
          {index && (
            <div className="responsive-section-nav-block-select min-w-0">
              <Select label="Ir a un bloque" value={index.current ?? ''} wrapValue disabled={disabled}>
                {index.blocks.map(({ id, title }) => (
                  <SelectOption key={id} value={id} onClick={() => requestAnimationFrame(() => index.onVisit(id))}>
                    {title}
                  </SelectOption>
                ))}
              </Select>
            </div>
          )}
        </div>

        <DesktopMenu
          className={cn('responsive-section-nav-menu min-w-0 rounded-card border border-line bg-surface', sidebar ? 'p-2.5 shadow-e1' : 'p-1.5', search && 'scroll-pt-14')}
        >
          {searchField && <div className="sticky top-0 z-10 bg-surface pb-2">{searchField}</div>}
          <nav aria-label={sidebar ? props.navigationLabel : label} data-ui-section-nav-menu>
            {groups.map(({ label: groupLabel, items }) => (
              <div
                key={groupLabel ?? 'sections'}
                className={sidebar ? 'grid gap-1 border-b border-line py-2 first:pt-0 last:border-0 last:pb-0' : 'flex flex-wrap gap-1'}
              >
                {groupLabel && <p className="px-2.5 pt-1 text-xs font-semibold text-ink-muted">{groupLabel}</p>}
                {items.map(({ value: itemValue, label: itemLabel, to, icon: Icon, status, pending }) => (
                  <Button
                    key={itemValue}
                    variant="ghost"
                    disabled={disabled}
                    aria-current={itemValue === value ? 'page' : undefined}
                    sx={sidebar ? { ...sidebarItemAppearance, ...activeSectionAppearance } : activeSectionAppearance}
                    {...(to ? { component: Link, to } : { type: 'button', onClick: () => onChange(itemValue) })}
                  >
                    <span className={sidebar ? 'flex min-w-0 items-start gap-2.5' : 'inline-flex items-center gap-2'}>
                      {Icon && <Icon aria-hidden="true" className={cn('size-4 shrink-0', sidebar && 'mt-0.5')} />}
                      <span className="grid min-w-0 justify-items-start gap-1">
                        <span>{itemLabel}</span>
                        {status && itemValue !== value && <Badge variant={status.variant}>{status.label}</Badge>}
                        {pending && <Badge variant="warning">Cambios pendientes</Badge>}
                      </span>
                    </span>
                  </Button>
                ))}
              </div>
            ))}
            {emptyMessage}
          </nav>
          {index && <BlockLinks {...index} />}
        </DesktopMenu>
        {sidebar && props.children}
      </div>
    </div>
  );
};
