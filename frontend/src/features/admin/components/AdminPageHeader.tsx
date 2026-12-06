import { PageHeader, type PageHeaderProps } from '@components/common/PageHeader';

type AdminPageHeaderProps = Omit<PageHeaderProps, 'actionPlacement' | 'density' | 'wideScope'>;

/** Las acciones acompañan al título. La sucursal y los filtros generales van en la fila inferior. */
export const AdminPageHeader = ({ scope, toolbar, ...props }: AdminPageHeaderProps) => (
  <PageHeader
    {...props}
    density="compact"
    actionPlacement="inline"
    toolbar={scope || toolbar ? (
      <div className="grid min-w-0 gap-3">
        {scope && <div data-ui-page-scope className="min-w-0 max-w-[33.25rem]">{scope}</div>}
        {toolbar}
      </div>
    ) : undefined}
  />
);
