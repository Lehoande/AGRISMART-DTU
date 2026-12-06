// Start browser-only synchronization after the current effect flush.
export function deferEffect(synchronize: () => void | (() => void)) {
  let cancelled = false;
  let cleanup: void | (() => void);

  queueMicrotask(() => {
    if (!cancelled) cleanup = synchronize();
  });

  return () => {
    cancelled = true;
    cleanup?.();
  };
}
