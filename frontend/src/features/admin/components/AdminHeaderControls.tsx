import type { ReactNode } from 'react';
import { RefreshCw, type LucideIcon } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { Select, SelectOption, SelectSummary, selectSummaryAppearance } from '@components/ui/Select';
import { Tooltip } from '@components/ui/Tooltip';

export const AdminHeaderRefreshButton = ({ label = 'Actualizar', onClick, isLoading, disabled }: {
  label?: string;
  onClick: () => void;
  isLoading?: boolean;
  disabled?: boolean;
}) => (
  <Tooltip content={label}>
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-label={label}
      onClick={onClick}
      isLoading={isLoading}
      disabled={disabled}
      leftIcon={<RefreshCw aria-hidden="true" className="size-4" />}
      sx={{ width: 48, minWidth: 48, height: 48, p: 0, '& .MuiButton-startIcon': { m: 0 } }}
    />
  </Tooltip>
);

export const AdminHeaderSelect = <T extends string | number,>({ id, label, ariaLabel = label, icon: Icon, value, options, disabled, onChange }: {
  id?: string;
  label: string;
  ariaLabel?: string;
  icon: LucideIcon;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  disabled?: boolean;
  onChange: (value: T) => void;
}) => (
  <Select
    id={id}
    value={value}
    disabled={disabled}
    onChange={(event) => {
      const option = options.find(({ value: optionValue }) => String(optionValue) === String(event.target.value));
      if (option) onChange(option.value);
    }}
    sx={selectSummaryAppearance()}
    slotProps={{
      select: {
        SelectDisplayProps: { 'aria-label': ariaLabel },
        renderValue: () => (
          <SelectSummary icon={<Icon size={17} />} label={label} value={options.find((option) => option.value === value)?.label ?? ''} />
        ),
      },
    }}
  >
    {options.map((option) => <SelectOption key={option.value} value={option.value}>{option.label}</SelectOption>)}
  </Select>
);

export const AdminReportHeaderFields = ({ ariaLabel, scope, period, children }: {
  ariaLabel: string;
  scope: ReactNode;
  period: ReactNode;
  children?: ReactNode;
}) => (
  <div className="grid min-w-0 max-w-[48rem] gap-3" role="group" aria-label={ariaLabel}>
    <div className="flex min-w-0 flex-wrap items-start gap-3 @min-[600px]:grid @min-[600px]:grid-cols-[minmax(0,1fr)_minmax(0,14rem)]">
      <div data-ui-page-scope className="min-w-0 max-w-full flex-[1_1_max-content]">{scope}</div>
      <div className="min-w-0 max-w-full flex-[1_1_max-content]">{period}</div>
    </div>
    {children}
  </div>
);
