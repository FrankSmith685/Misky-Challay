import type { RefObject } from 'react';

export function focusAdminRecordView(ref: RefObject<HTMLElement>) {
  requestAnimationFrame(() => {
    ref.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
    ref.current?.focus({ preventScroll: true });
  });
}
