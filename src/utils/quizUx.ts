export function scrollToTop(behavior: 'smooth' | 'auto' = 'smooth'): void {
  if (typeof window === 'undefined') return;
  const prefersReduced =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({
    top: 0,
    behavior: prefersReduced ? 'auto' : behavior
  });
}

export function isShortcutBlocked(e: KeyboardEvent): boolean {
  if (e.defaultPrevented) return true;
  if (e.metaKey || e.ctrlKey || e.altKey) return true;
  const target = e.target as HTMLElement | null;
  if (
    target &&
    (target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT' ||
      target.isContentEditable)
  ) {
    return true;
  }
  if (
    target &&
    typeof target.closest === 'function' &&
    target.closest('[role="tablist"]') &&
    (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End')
  ) {
    return true;
  }
  if (
    typeof document !== 'undefined' &&
    document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')
  ) {
    return true;
  }
  return false;
}

const OPTION_KEY_MAP: Record<string, number> = {
  '1': 0,
  '2': 1,
  '3': 2,
  '4': 3,
  a: 0,
  b: 1,
  c: 2,
  d: 3
};

export function getOptionIndexFromKey(key: string): number | undefined {
  return OPTION_KEY_MAP[key.toLowerCase()];
}

export function detectHorizontalSwipe(
  startX: number,
  startY: number,
  endX: number,
  endY: number
): 'next' | 'prev' | null {
  const dx = endX - startX;
  const dy = endY - startY;
  if (Math.abs(dx) > 64 && Math.abs(dx) > Math.abs(dy) * 1.5) {
    return dx < 0 ? 'next' : 'prev';
  }
  return null;
}

export function formatUnansweredPreview(numbers: number[], maxShown = 8): string {
  if (numbers.length === 0) return '';
  const shown = numbers.slice(0, maxShown).join(', ');
  return numbers.length > maxShown ? `câu ${shown}, …` : `câu ${shown}`;
}
