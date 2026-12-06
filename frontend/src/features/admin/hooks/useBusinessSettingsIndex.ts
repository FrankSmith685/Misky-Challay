import { useEffect, useRef, useState } from 'react';
import type { SettingsBlock } from '../components/businessSettings/businessSettingsBlocks';

export function useBusinessSettingsIndex(blocks?: readonly SettingsBlock[]) {
  const jumpScrollTop = useRef<number | null>(null);
  const [current, setCurrent] = useState<string>();

  useEffect(() => {
    if (!blocks?.length) return;
    jumpScrollTop.current = null;
    const targets = blocks.flatMap(({ id }) => {
      const element = document.getElementById(id);
      return element ? [element] : [];
    });
    const fromLast = [...targets].reverse();
    const scrollRoot = document.documentElement;
    let frame: number | null = null;
    const update = () => {
      frame = null;
      // El final de una página corta puede impedir que el destino llegue arriba.
      if (jumpScrollTop.current !== null && Math.abs(window.scrollY - jumpScrollTop.current) < 1)
        return;
      jumpScrollTop.current = null;

      const readingLine = (parseFloat(getComputedStyle(scrollRoot).scrollPaddingTop) || 0) + 12;
      const atBottom =
        window.scrollY > 0 &&
        scrollRoot.scrollHeight - scrollRoot.clientHeight - window.scrollY <= 1;
      const visible = atBottom
        ? targets.at(-1)
        : fromLast.find((element) => element.getBoundingClientRect().top <= readingLine);
      setCurrent((visible ?? targets[0])?.id);
    };
    const schedule = () => {
      frame ??= requestAnimationFrame(update);
    };
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    const observer = new ResizeObserver(schedule);
    targets.forEach((element) => observer.observe(element));
    schedule();

    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      observer.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [blocks]);

  const visitBlock = (id: string) => {
    const target = document.getElementById(id);
    if (!target?.getClientRects().length) return;
    target.scrollIntoView({ block: 'start', behavior: 'instant' });
    target.focus({ preventScroll: true });
    jumpScrollTop.current = window.scrollY;
    setCurrent(id);
  };

  return {
    currentBlock: blocks?.some(({ id }) => id === current) ? current : blocks?.[0]?.id,
    visitBlock,
  };
}
