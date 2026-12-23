/*
 * A closing surface leaves in two steps: the real one is removed at once (focus, Escape and
 * clicks never wait), and an inert copy fades out on top for a moment.
 */
import { useLayoutEffect, type RefObject } from 'react';

const EXIT_MS = 160;
const IDENTITY = /^(aria-|data-)|^(id|name|role|for|href|tabindex)$/;

function neutralise(ghost: HTMLElement): void {
  for (const node of [ghost, ...ghost.querySelectorAll('*')])
    for (const { name } of [...node.attributes])
      if (IDENTITY.test(name)) node.removeAttribute(name);
  ghost.inert = true;
  ghost.setAttribute('aria-hidden', 'true');
}

export function useExit(
  ref: RefObject<HTMLElement | null>,
  kind: 'drawer-left' | 'drawer-right' | 'modal' | 'panel',
): void {
  useLayoutEffect(() => {
    const node = ref.current;
    return () => {
      const parent = node?.parentElement;
      if (!node || !parent || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const ghost = node.cloneNode(true) as HTMLElement;
      const scrolled = [...node.querySelectorAll('*')].map((child) => child.scrollTop);
      queueMicrotask(() => {
        // Still in the page: the effect only re-ran, nothing closed.
        if (node.isConnected || !parent.isConnected) return;
        neutralise(ghost);
        ghost.classList.add('ghost', `ghost-${kind}`);
        parent.append(ghost);
        ghost.querySelectorAll('*').forEach((child, i) => {
          if (scrolled[i]) child.scrollTop = scrolled[i];
        });
        window.setTimeout(() => ghost.remove(), EXIT_MS);
      });
    };
  }, [ref, kind]);
}
