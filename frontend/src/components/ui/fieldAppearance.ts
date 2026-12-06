import type { SxProps, Theme } from '@mui/material/styles';

export const stackedFieldAppearance = {
  '[data-ui-field-layout="stacked"] &': {
    '& > .MuiInputLabel-outlined': {
      position: 'static',
      transform: 'none',
      maxWidth: '100%',
      margin: '0 0 6px',
      color: 'text.primary',
      fontSize: 14,
      fontWeight: 600,
      lineHeight: '20px',
      overflow: 'visible',
      whiteSpace: 'normal',
      overflowWrap: 'anywhere',
    },
    '& > .MuiInputLabel-outlined.Mui-focused': { color: 'primary.dark' },
    '& > .MuiInputLabel-outlined.Mui-error': { color: 'error.main' },
    '& > .MuiInputLabel-outlined.Mui-disabled': { color: 'text.disabled' },
    '& > .MuiOutlinedInput-root': { minHeight: 48, fontSize: 16, lineHeight: '24px' },
    '& > .MuiOutlinedInput-root > input.MuiOutlinedInput-input': {
      height: 24,
      paddingBlock: '12px',
      lineHeight: '24px',
    },
    '& > .MuiOutlinedInput-root.MuiAutocomplete-inputRoot': {
      paddingTop: 0,
      paddingBottom: 0,
      paddingLeft: 0,
      '& > input.MuiAutocomplete-input': { padding: '12px', lineHeight: '24px' },
    },
    '& > .MuiOutlinedInput-root > :is(.MuiSelect-select, .MuiNativeSelect-select)': {
      boxSizing: 'border-box',
      minHeight: 48,
      paddingBlock: '12px',
      lineHeight: '24px',
    },
    '& > .MuiOutlinedInput-root.MuiInputBase-multiline': {
      minHeight: 112,
      padding: '12px',
    },
    '& > .MuiOutlinedInput-root > .MuiOutlinedInput-notchedOutline': {
      top: 0,
      '& > legend': { display: 'none' },
    },
    '& > .MuiFormHelperText-root': {
      fontSize: 13,
      lineHeight: '18px',
      marginTop: '4px',
      marginInline: '2px',
      overflowWrap: 'anywhere',
    },
  },
} satisfies SxProps<Theme>;

export const outlinedFieldAppearance = {
  '& .MuiInputLabel-outlined:not(.MuiInputLabel-shrink)': {
    transform: 'translate(12px, 10px) scale(1)',
  },
  '& .MuiInputLabel-outlined.MuiInputLabel-shrink': {
    transform: 'translate(12px, -9px) scale(.75)',
  },
  '& .MuiOutlinedInput-input': { lineHeight: 'max(24px, 1.25em)' },
  '& input.MuiOutlinedInput-input': { height: 'max(24px, 1.25em)' },
  '& textarea.MuiOutlinedInput-input': { lineHeight: 1.5 },
  '& .MuiOutlinedInput-root.MuiInputBase-multiline': { padding: '10px 12px' },
  '& .MuiFormHelperText-root': { marginInline: '2px', overflowWrap: 'anywhere' },
  ...stackedFieldAppearance,
} satisfies SxProps<Theme>;

export const compactTextareaAppearance = {
  '[data-ui-field-layout="stacked"] &': {
    '& > .MuiOutlinedInput-root.MuiInputBase-multiline': {
      minHeight: 0,
      padding: '10px 12px',
      '& > .MuiOutlinedInput-input': { padding: 0 },
    },
  },
} satisfies SxProps<Theme>;
