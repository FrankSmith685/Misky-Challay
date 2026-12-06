import { useId, type ReactNode, type Ref } from 'react';
import { ArrowLeft, ChevronRight, Plus, type LucideIcon } from 'lucide-react';
import { EmptyState } from '@components/common/EmptyState';
import { Button } from '@components/ui/Button';
import { ListToolbar } from '@components/ui/ListToolbar';

export interface AdminRecordListItem {
  id: number;
  name: string;
  description?: string;
  searchText?: string;
  icon: LucideIcon;
  summary: ReactNode;
  onOpen: () => void;
}

const normalizeSearch = (value: string) =>
  value.trim().normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es');

export function AdminRecordBack({ children, onClick, disabled }: {
  children: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Button
      variant="outline"
      size="sm"
      className="w-fit"
      leftIcon={<ArrowLeft aria-hidden="true" size={16} />}
      disabled={disabled}
      sx={{ minHeight: 44 }}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

export function AdminRecordList({ title, icon: Icon, singular, plural, items, search, onSearch, searchPlaceholder = 'Buscar por nombre', createLabel, onCreate, headingRef, action = 'Ver ficha', busy = false }: {
  title: string;
  icon: LucideIcon;
  singular: string;
  plural: string;
  items: AdminRecordListItem[];
  search: string;
  onSearch: (value: string) => void;
  searchPlaceholder?: string;
  createLabel: string;
  onCreate?: () => void;
  headingRef?: Ref<HTMLHeadingElement>;
  action?: string;
  busy?: boolean;
}) {
  const titleId = useId();
  const query = normalizeSearch(search);
  const visibleItems = items.filter(({ name, searchText }) => normalizeSearch(`${name || createLabel} ${searchText ?? ''}`).includes(query));

  return (
    <section
      aria-labelledby={titleId}
      className="@container/admin-record-list min-w-0 rounded-card border border-line bg-surface p-3 shadow-e1 sm:p-5"
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-9 shrink-0 place-items-center rounded-field bg-brand-50 text-brand-700">
            <Icon aria-hidden="true" size={17} />
          </span>
          <h2 id={titleId} ref={headingRef} tabIndex={-1} className="text-base font-extrabold text-ink focus:outline-none">
            {title}
          </h2>
        </div>
        {onCreate && (
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Plus aria-hidden="true" size={15} />}
            disabled={busy}
            sx={{ minHeight: 44 }}
            onClick={onCreate}
          >
            {createLabel}
          </Button>
        )}
      </div>
      <ListToolbar
        compact
        ariaLabel={`Búsqueda de ${plural}`}
        className="mt-3 border-0 p-0 shadow-none"
        search={{ label: `Buscar ${singular}`, placeholder: searchPlaceholder, value: search, onChange: onSearch }}
      />
      <p aria-live="polite" className="sr-only">
        {visibleItems.length} {visibleItems.length === 1 ? singular : plural}
      </p>
      {busy && items.length === 0 ? (
        <p role="status" className="mt-3 px-3 py-4 text-sm text-ink-muted">Cargando {plural}…</p>
      ) : visibleItems.length ? (
        <ul aria-label={`Listado de ${plural}`} className="mt-3 divide-y divide-line rounded-field border border-line">
          {visibleItems.map(({ id, name, description, icon: ItemIcon, summary, onOpen }) => {
            const summaryId = `${titleId}-item-${id}`;
            return (
              <li key={id}>
                <button
                  type="button"
                  aria-label={`${action} ${name || createLabel}`}
                  aria-describedby={summaryId}
                  disabled={busy}
                  onClick={onOpen}
                  className="grid min-h-16 w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-field px-3 py-2.5 text-left text-ink hover:bg-brand-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600 disabled:opacity-60 @min-[650px]/admin-record-list:grid-cols-[minmax(0,1fr)_12rem_5.5rem]"
                >
                  <span className="col-start-1 row-start-1 flex min-w-0 items-center gap-2.5">
                    <span className="grid size-8 shrink-0 place-items-center rounded-field bg-brand-50 text-brand-700">
                      <ItemIcon aria-hidden="true" size={15} />
                    </span>
                    <span className="min-w-0">
                      <span className="block wrap-anywhere text-sm font-bold">{name || createLabel}</span>
                      {description && <span className="mt-0.5 block wrap-anywhere text-xs text-ink-muted">{description}</span>}
                    </span>
                  </span>
                  <span
                    id={summaryId}
                    className="col-start-1 row-start-2 flex min-w-0 flex-wrap items-center gap-2 pl-[2.625rem] @min-[650px]/admin-record-list:col-start-2 @min-[650px]/admin-record-list:row-start-1 @min-[650px]/admin-record-list:pl-0"
                  >
                    {summary}
                  </span>
                  <span className="col-start-2 row-span-2 row-start-1 flex items-center justify-end gap-1.5 text-sm font-semibold text-brand-700 @min-[650px]/admin-record-list:col-start-3 @min-[650px]/admin-record-list:row-span-1">
                    <span className="hidden @min-[650px]/admin-record-list:inline">{action}</span>
                    <ChevronRight aria-hidden="true" size={16} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState
          icon={Icon}
          variant="inset"
          className="mt-3 py-6"
          title={query ? `No encontramos ${plural} que coincidan` : `Aún no hay ${plural}`}
        />
      )}
    </section>
  );
}
