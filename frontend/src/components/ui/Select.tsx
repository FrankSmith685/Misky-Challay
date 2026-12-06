import { forwardRef, type ReactNode } from 'react';
import MenuItem, { type MenuItemProps } from '@mui/material/MenuItem';
import TextField, { type TextFieldProps } from '@mui/material/TextField';
import type { SxProps, Theme } from '@mui/material/styles';
import { outlinedFieldAppearance } from './fieldAppearance';

interface SelectProps extends Omit<TextFieldProps, 'select' | 'error' | 'helperText'> {
  label?: string;
  error?: string;
  hint?: string;
  wrapValue?: boolean;
}

const selectAppearance = {
  '& .MuiOutlinedInput-root :is(.MuiSelect-select, .MuiNativeSelect-select)': {
    display: 'block',
    minWidth: 0,
    paddingInline: '12px 40px',
    textOverflow: 'ellipsis',
  },
  '& :is(.MuiSelect-icon, .MuiNativeSelect-icon)': { right: 14, fontSize: 20, color: 'var(--color-ink-muted)' },
  '& :is(.MuiSelect-icon, .MuiNativeSelect-icon).Mui-disabled': { color: 'text.disabled' },
} satisfies SxProps<Theme>;

const wrappedValueAppearance = {
  '& .MuiOutlinedInput-root .MuiSelect-select': {
    whiteSpace: 'normal',
    overflowWrap: 'anywhere',
  },
} satisfies SxProps<Theme>;

export const selectSummaryAppearance = (compact = false) => ({
  '& .MuiOutlinedInput-root': { minHeight: compact ? 48 : 56, bgcolor: 'background.paper' },
  '& .MuiOutlinedInput-root .MuiSelect-select': {
    minHeight: compact ? 48 : 56,
    whiteSpace: compact ? 'nowrap' : 'normal',
    padding: compact ? '5px 34px 5px 8px !important' : '8px 34px 8px 10px !important',
  },
  '& .MuiOutlinedInput-notchedOutline': { borderColor: 'var(--color-brand-200)' },
  '& .MuiSelect-icon': { right: 10, color: 'var(--color-brand-700)' },
}) satisfies SxProps<Theme>;

export const SelectSummary = ({ icon, label, value, compact = false, children }: {
  icon: ReactNode;
  label: string;
  value: string;
  compact?: boolean;
  children?: ReactNode;
}) => (
  <span className="flex w-full min-w-0 items-center gap-2">
    <span aria-hidden="true" className={`grid shrink-0 place-items-center rounded-card bg-brand-50 text-brand-700 ${compact ? 'size-7' : 'size-8'}`}>
      {icon}
    </span>
    <span className="min-w-0 flex-1">
      <span className={`block font-bold uppercase tracking-wide text-brand-700 ${compact ? 'truncate text-[10px] leading-3' : 'text-[11px] leading-4'}`}>
        {label}
      </span>
      <span className={`block font-bold text-ink ${compact ? 'truncate whitespace-nowrap text-[13px] leading-4' : 'break-words whitespace-normal text-[13px] leading-5'}`}>
        {value}
      </span>
      {children}
    </span>
  </span>
);

const optionAppearance = {
  minHeight: 44,
  whiteSpace: 'normal',
  overflowWrap: 'anywhere',
  '&.Mui-selected': {
    bgcolor: 'var(--color-brand-50)',
    color: 'var(--color-brand-800)',
    fontWeight: 650,
    boxShadow: 'inset 2px 0 var(--color-brand-600)',
    '&:hover': { bgcolor: 'var(--color-brand-100)' },
  },
  '&.Mui-focusVisible': {
    outline: '2px solid var(--color-brand-600)',
    outlineOffset: '-2px',
  },
} satisfies SxProps<Theme>;

/** Apariencia del selector compartida por todos los usos de Select. */
export const Select = forwardRef<HTMLDivElement, SelectProps>(
  ({ label, error, hint, wrapValue = false, fullWidth = true, size = 'medium', children, sx, ...props }, ref) => (
    <TextField
      select
      inputRef={ref}
      label={label}
      error={Boolean(error)}
      helperText={error ?? hint}
      fullWidth={fullWidth}
      size={size}
      {...props}
      sx={[outlinedFieldAppearance, selectAppearance, wrapValue && wrappedValueAppearance, ...(Array.isArray(sx) ? sx : sx ? [sx] : [])]}
    >
      {children}
    </TextField>
  ),
);

Select.displayName = 'Select';

/** Opcion individual del selector; evita mezclar etiquetas HTML nativas. */
export const SelectOption = ({ sx, ...props }: MenuItemProps) => (
  <MenuItem {...props} sx={[optionAppearance, ...(Array.isArray(sx) ? sx : sx ? [sx] : [])]} />
);
