import type { Ref } from 'react';
import { Layers3, Package } from 'lucide-react';
import { AdminRecordList, type AdminRecordListItem } from '@features/admin/components/AdminRecordList';

const LIBRARY_DETAILS = {
  services: {
    title: 'Servicios y precios', icon: Package, singular: 'servicio', plural: 'servicios', createLabel: 'Nuevo servicio',
  },
  templates: {
    title: 'Biblioteca de plantillas', icon: Layers3, singular: 'plantilla', plural: 'plantillas', createLabel: 'Nueva plantilla',
  },
} as const;

export function ExperienceLibrary({ kind, editable, onCreate, ...props }: {
  kind: keyof typeof LIBRARY_DETAILS;
  items: AdminRecordListItem[];
  search: string;
  onSearch: (value: string) => void;
  onCreate: () => void;
  headingRef: Ref<HTMLHeadingElement>;
  editable: boolean;
  busy: boolean;
}) {
  return (
    <AdminRecordList
      {...LIBRARY_DETAILS[kind]}
      {...props}
      onCreate={editable ? onCreate : undefined}
      action={editable ? 'Editar' : 'Ver'}
    />
  );
}
