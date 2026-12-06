import { forwardRef, type TextareaHTMLAttributes } from 'react';
import TextField from '@mui/material/TextField';
import { compactTextareaAppearance, outlinedFieldAppearance } from './fieldAppearance';

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  shrinkLabel?: boolean;
  error?: string;
  hint?: string;
  density?: 'default' | 'compact';
  /** Permite que el campo crezca con el texto hasta el límite de filas. */
  maxRows?: number;
}

/** Campo multilinea de producto sobre MUI, con el mismo tema, foco y errores que Input. */
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ label, shrinkLabel = false, error, hint, className, id, rows = 4, maxRows, density = 'default', ...props }, ref) => {
    const textareaId = id ?? props.name;
    const {
      onChange,
      onBlur,
      name,
      value,
      defaultValue,
      disabled,
      required,
      autoFocus,
      placeholder,
      maxLength,
      minLength,
      readOnly,
    } = props;

    return (
      <TextField
        id={textareaId}
        inputRef={ref}
        label={label}
        error={Boolean(error)}
        helperText={error ?? hint}
        multiline
        rows={maxRows === undefined ? rows : undefined}
        minRows={maxRows === undefined ? undefined : rows}
        maxRows={maxRows}
        fullWidth
        className={className}
        sx={[outlinedFieldAppearance, density === 'compact' && compactTextareaAppearance]}
        name={name}
        value={value}
        defaultValue={defaultValue}
        disabled={disabled}
        required={required}
        autoFocus={autoFocus}
        placeholder={placeholder}
        onChange={onChange}
        onBlur={onBlur}
        slotProps={{
          inputLabel: shrinkLabel ? { shrink: true } : undefined,
          htmlInput: {
            'aria-label': props['aria-label'],
            ...(props['aria-describedby'] ? { 'aria-describedby': props['aria-describedby'] } : {}),
            maxLength,
            minLength,
            readOnly,
            'aria-invalid': Boolean(error),
          },
        }}
      />
    );
  },
);

Textarea.displayName = 'Textarea';
