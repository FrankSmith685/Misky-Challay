import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Box, Stack, Typography } from '@mui/material';
import { cn } from '@lib/cn';
import { Breadcrumbs, type Crumb } from '@components/ui/Breadcrumbs';

export interface PageHeaderProps {
  eyebrow?: string;
  title: string;
  description?: string;
  icon?: LucideIcon;
  /** Selector de alcance, separado de las acciones del módulo. */
  scope?: ReactNode;
  action?: ReactNode;
  /** Controles en una fila de ancho completo debajo del encabezado. */
  toolbar?: ReactNode;
  /** Separa los controles amplios del título en una fila propia. */
  actionPlacement?: 'inline' | 'below';
  /** Ajusta la distribución y la escala para paneles de trabajo. */
  density?: 'comfortable' | 'compact';
  /** Amplia el selector de alcance cuando el modulo necesita mostrar contexto operativo. */
  wideScope?: boolean;
  /** Migas de pan opcionales, encima del título. */
  crumbs?: Crumb[];
  className?: string;
}

/** Encabezado coherente para pantallas de contenido y operación (con migas opcionales). */
export const PageHeader = ({ eyebrow, title, description, icon: Icon, scope, action, toolbar, actionPlacement = scope ? 'below' : 'inline', density = 'comfortable', wideScope = false, crumbs, className }: PageHeaderProps) => {
  const compact = density === 'compact';
  const compactScopeWidth = wideScope ? 360 : 260;
  const scopeControl = scope && <Box data-ui-page-scope sx={{
    width: { xs: '100%', sm: compact ? compactScopeWidth : wideScope ? 420 : 370 },
    flex: { xs: '1 1 100%', sm: compact ? `1 1 ${wideScope ? 320 : 220}px` : `0 1 ${wideScope ? 420 : 370}px` }, mr: { sm: compact ? 0 : 'auto' },
    ...(compact && { '& [data-ui-branch-selector]': { width: '100%' } }),
  }}>{scope}</Box>;
  return (
  <Box
    component="header"
    data-ui-page-header
    data-density={density}
    className={cn(compact ? 'mb-5' : 'mb-7', className)}
    sx={{
      display: 'flex',
      flexDirection: compact ? 'row' : { xs: 'column', sm: actionPlacement === 'below' ? 'column' : 'row' },
      flexWrap: 'wrap', gap: compact ? '8px 12px' : 2,
      alignItems: compact ? 'center' : { sm: actionPlacement === 'below' ? 'stretch' : 'flex-end' }, justifyContent: 'space-between',
      pb: 2.5, borderBottom: 1, borderColor: 'divider',
    }}
  >
    <Box data-ui-page-summary sx={{ minWidth: 0, flex: compact ? '1 1 10rem' : { xs: '0 1 auto', sm: actionPlacement === 'below' ? '0 1 auto' : '1 1 20rem' }, maxWidth: '100%' }}>
      {crumbs && crumbs.length > 0 && <Breadcrumbs items={crumbs} className="mb-3" />}
      {eyebrow && (
        <Box data-ui-page-eyebrow sx={{ display: 'inline-flex', alignItems: 'center', gap: .75, mb: compact ? .5 : 1, px: compact ? 0 : 1.25, py: compact ? 0 : .55, borderRadius: 'var(--radius-pill)', bgcolor: compact ? 'transparent' : 'primary.50', color: 'primary.dark', maxWidth: '100%' }}>
          {Icon && <Icon size={14} aria-hidden="true" />}
          <Typography component="span" variant={compact ? 'inherit' : undefined} sx={{ fontSize: compact ? 11 : 'var(--type-label)', lineHeight: compact ? 1.4 : undefined, fontWeight: 800, letterSpacing: compact ? '.08em' : '.14em', textTransform: 'uppercase', overflowWrap: 'anywhere' }}>{eyebrow}</Typography>
        </Box>
      )}
      <Typography component="h1" variant="h4" sx={{ fontSize: compact ? { xs: 22, sm: 26 } : { xs: 25, sm: 32 }, overflowWrap: 'anywhere' }}>{title}</Typography>
      {description && <Typography variant={compact ? 'inherit' : undefined} color="text.secondary" sx={{ mt: compact ? .5 : .75, maxWidth: 720, fontSize: compact ? 13 : { xs: 14, sm: 15 }, lineHeight: compact ? 1.5 : undefined }}>{description}</Typography>}
    </Box>
    {(scope || action) && <Stack data-ui-page-actions data-placement={compact ? 'adaptive' : actionPlacement} direction="row" spacing={compact ? 1 : 1.5} useFlexGap sx={{
      alignItems: 'center', justifyContent: { xs: 'flex-start', sm: 'flex-end' }, flexShrink: 1, flexWrap: 'wrap', minWidth: 0,
      width: compact ? 'auto' : { xs: '100%', sm: actionPlacement === 'below' ? '100%' : 'auto' }, maxWidth: '100%',
      ml: compact ? 'auto' : { sm: actionPlacement === 'below' ? 0 : 'auto' },
      ...(!compact && actionPlacement === 'below' && {
        borderTop: 1, borderColor: 'divider', pt: 2,
      }),
      '& > *': { minWidth: 0, maxWidth: '100%' },
    }}>
      {scopeControl}
      {action && (compact || actionPlacement === 'below' ? <Stack data-ui-page-action-buttons direction="row" spacing={compact ? 1 : 1.5} useFlexGap sx={{
        alignItems: 'center', justifyContent: compact ? 'flex-end' : { xs: 'flex-start', sm: 'flex-end' }, flex: compact ? '0 1 auto' : '1 1 auto', flexWrap: 'wrap',
        width: { xs: '100%', sm: 'auto' }, minWidth: 0, maxWidth: '100%',
        '& > *': { minWidth: 0, maxWidth: '100%' },
        '& > .MuiButton-root, & > a, & > select': { width: compact ? 'auto' : { xs: '100%', sm: 'auto' } },
        '& .MuiButton-root': { whiteSpace: 'normal' },
        ...(compact && {
          '& .MuiButton-root, & input:not([aria-hidden="true"], .MuiInputBase-input), & select:not(.MuiInputBase-input)': { minHeight: 44 },
          '& > a': { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minHeight: 44 },
        }),
      }}>{action}</Stack> : action)}
    </Stack>}
    {toolbar && (
      <Box data-ui-page-toolbar sx={{ flexBasis: '100%', width: '100%', minWidth: 0, borderTop: 1, borderColor: 'divider', pt: compact ? { xs: 1, sm: 1.5 } : 1.5, mt: compact ? { xs: 0, sm: 0.25 } : 0 }}>
        {toolbar}
      </Box>
    )}
  </Box>
  );
};
