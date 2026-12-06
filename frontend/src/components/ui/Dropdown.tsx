import { useId, useState, type ReactNode } from 'react';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@lib/cn';
import { Button } from './Button';

export interface DropdownItem {
  label: string;
  icon?: LucideIcon;
  onClick?: () => void;
  danger?: boolean;
}

interface DropdownProps {
  /** Contenido del boton que abre el menu (texto/icono, NO otro boton). */
  trigger: ReactNode;
  items: DropdownItem[];
  align?: 'left' | 'right';
  className?: string;
  disabled?: boolean;
}

/** Menú de acciones con navegación por teclado y posicionamiento dentro de la pantalla. */
export const Dropdown = ({ trigger, items, align = 'left', className, disabled = false }: DropdownProps) => {
  const id = useId();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const open = Boolean(anchor) && !disabled;

  return (
    <div className={cn('inline-block', className)}>
      <Button
        id={`${id}-trigger`}
        type="button"
        variant="outline"
        disabled={disabled}
        onClick={(event) => setAnchor(event.currentTarget)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
      >
        {trigger}
      </Button>

      <Menu
        anchorEl={anchor}
        open={open}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: align }}
        transformOrigin={{ vertical: 'top', horizontal: align }}
        slotProps={{ list: { id, 'aria-labelledby': `${id}-trigger` }, paper: { sx: { mt: .75, minWidth: 176 } } }}
      >
        {items.map((item) => (
          <MenuItem
            key={item.label}
            onClick={() => { setAnchor(null); item.onClick?.(); }}
            sx={{ minHeight: 44, gap: 1, color: item.danger ? 'error.main' : 'text.primary' }}
          >
            {item.icon && <item.icon aria-hidden="true" className="size-4" />}
            {item.label}
          </MenuItem>
        ))}
      </Menu>
    </div>
  );
};
