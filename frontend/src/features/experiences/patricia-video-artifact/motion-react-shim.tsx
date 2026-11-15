import { createElement, forwardRef, Fragment, type ComponentType, type ReactNode } from 'react';

type MotionProps = Record<string, unknown> & { children?: ReactNode };

const motionComponent = (tag: string): ComponentType<MotionProps> =>
  forwardRef<HTMLElement, MotionProps>((props, ref) => {
    const { initial: _initial, animate: _animate, exit: _exit, transition: _transition, layout: _layout, ...domProps } = props;
    return createElement(tag, { ...domProps, ref });
  });

/** Compatibility adapter for the standalone ZIP artifact when motion is absent locally. */
export const motion = new Proxy<Record<string, ComponentType<MotionProps>>>({} as Record<string, ComponentType<MotionProps>>, {
  get: (_target, tag: string) => motionComponent(tag),
});

export function AnimatePresence({ children }: { children?: ReactNode; mode?: string }) {
  return <Fragment>{children}</Fragment>;
}

export function useReducedMotion(): boolean {
  return false;
}

