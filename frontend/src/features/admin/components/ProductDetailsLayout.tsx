import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/** La foto pasa a una columna propia solo cuando los campos conservan espacio suficiente. */
export function ProductDetailsLayout({ children, media }: {
  children: ReactNode;
  media: (layout: 'inline' | 'stacked') => ReactNode;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState<'single' | 'side' | 'wide'>('single');
  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    const measure = (width: number) => setColumns(width >= 1088 ? 'wide' : width >= 832 ? 'side' : 'single');
    measure(element.getBoundingClientRect().width);
    const observer = new ResizeObserver(([entry]) => measure(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const sidePanel = columns !== 'single';
  return <div ref={container} className="grid min-w-0 items-start gap-5" data-product-details-layout={columns}
    style={{ gridTemplateColumns: sidePanel ? `minmax(0, 1fr) ${columns === 'wide' ? 340 : 280}px` : 'minmax(0, 1fr)' }}>
    {children}
    <div className="min-w-0">{media(sidePanel ? 'stacked' : 'inline')}</div>
  </div>;
}
