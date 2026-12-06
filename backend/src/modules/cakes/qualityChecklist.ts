/** Revisión de la torta terminada, independiente del inventario y del catálogo. */
export const qualityChecklistComplete = (
  checklist: Record<string, boolean> | null,
  hasPhoto: boolean,
  requiresReference: boolean,
): boolean => {
  const required = ['size', 'message', 'colors', 'packaging', ...(requiresReference ? ['reference'] : [])];
  return hasPhoto && required.every((key) => checklist?.[key] === true);
};
