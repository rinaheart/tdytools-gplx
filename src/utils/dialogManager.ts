export interface FocusableElementLike {
  tabIndex: number;
  disabled?: boolean;
  hidden?: boolean;
  isConnected?: boolean;
  focus: (options?: { preventScroll?: boolean }) => void;
  getAttribute?: (name: string) => string | null;
  hasAttribute?: (name: string) => boolean;
  closest?: (selector: string) => unknown;
  getClientRects?: () => { length: number };
}

export interface DialogContainerLike extends FocusableElementLike {
  querySelectorAll: (selector: string) => Iterable<FocusableElementLike> | ArrayLike<FocusableElementLike>;
  contains: (node: unknown) => boolean;
}

export interface DialogDocumentLike {
  activeElement: FocusableElementLike | null;
  body?: {
    style: {
      overflow: string;
      paddingRight: string;
    };
  };
  documentElement?: {
    clientWidth: number;
  };
}

export interface DialogWindowLike {
  innerWidth?: number;
  getComputedStyle?: (el: unknown) => { display?: string; visibility?: string };
}

export interface DialogStackEntry {
  id: string;
  container: DialogContainerLike;
  previousActiveElement: FocusableElementLike | null;
  closeOnEscape: boolean;
  onRequestClose: () => void;
}

export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'summary',
  'iframe',
  'audio[controls]',
  'video[controls]',
  '[contenteditable=""]',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])'
].join(', ');

export function isElementFocusable(
  el: FocusableElementLike,
  win?: DialogWindowLike
): boolean {
  if (!el || typeof el.focus !== 'function') return false;
  if (el.disabled) return false;
  if (el.hidden) return false;

  if (typeof el.getAttribute === 'function') {
    const tabIdxAttr = el.getAttribute('tabindex');
    if (tabIdxAttr !== null && Number(tabIdxAttr) < 0) return false;
    if (el.getAttribute('aria-hidden') === 'true') return false;
    if (el.getAttribute('disabled') !== null) return false;
  }

  if (typeof el.hasAttribute === 'function') {
    if (el.hasAttribute('disabled') || el.hasAttribute('inert') || el.hasAttribute('hidden')) {
      return false;
    }
  }

  if (typeof el.closest === 'function') {
    if (el.closest('[inert], [hidden], [aria-hidden="true"]')) return false;
    if (el.closest('fieldset[disabled]')) return false;
  }

  const resolvedWin =
    win ?? (typeof window !== 'undefined' ? (window as unknown as DialogWindowLike) : undefined);
  if (resolvedWin && typeof resolvedWin.getComputedStyle === 'function') {
    try {
      const style = resolvedWin.getComputedStyle(el);
      if (style && (style.display === 'none' || style.visibility === 'hidden')) {
        return false;
      }
    } catch {
      // Ignore synthetic elements in unit tests that aren't real DOM Nodes
    }
  }

  if (typeof el.getClientRects === 'function') {
    const rects = el.getClientRects();
    if (rects && rects.length === 0) return false;
  }

  return true;
}

export function getFocusableElements(
  container: DialogContainerLike,
  win?: DialogWindowLike
): FocusableElementLike[] {
  const raw = Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR));
  return raw.filter(el => isElementFocusable(el, win));
}

export interface DialogManagerOptions {
  doc?: DialogDocumentLike;
  win?: DialogWindowLike;
}

export interface DialogManager {
  open: (entry: Omit<DialogStackEntry, 'previousActiveElement'> & {
    initialFocusElement?: FocusableElementLike | null;
    previousActiveElement?: FocusableElementLike | null;
  }) => void;
  close: (id: string, options?: { restoreFocus?: boolean }) => void;
  update: (
    id: string,
    patch: Partial<Pick<DialogStackEntry, 'closeOnEscape' | 'onRequestClose'>>
  ) => void;
  isTopMost: (id: string) => boolean;
  getOpenCount: () => number;
  handleKeyDown: (
    id: string,
    event: { key: string; shiftKey?: boolean; preventDefault: () => void; stopPropagation?: () => void }
  ) => boolean;
  handleFocusIn: (id: string, target: FocusableElementLike | null) => void;
}

export function createDialogManager(options: DialogManagerOptions = {}): DialogManager {
  const stack: DialogStackEntry[] = [];
  let savedBodyOverflow: string | null = null;
  let savedBodyPaddingRight: string | null = null;
  let scrollLocked = false;

  const getDoc = (): DialogDocumentLike | undefined =>
    options.doc ?? (typeof document !== 'undefined' ? (document as unknown as DialogDocumentLike) : undefined);

  const getWin = (): DialogWindowLike | undefined =>
    options.win ?? (typeof window !== 'undefined' ? (window as unknown as DialogWindowLike) : undefined);

  const lockBodyScroll = () => {
    if (scrollLocked) return;
    const doc = getDoc();
    const win = getWin();
    if (!doc?.body) return;

    savedBodyOverflow = doc.body.style.overflow;
    savedBodyPaddingRight = doc.body.style.paddingRight;

    const scrollbarWidth =
      win?.innerWidth && doc.documentElement?.clientWidth
        ? Math.max(0, win.innerWidth - doc.documentElement.clientWidth)
        : 0;

    doc.body.style.overflow = 'hidden';
    if (scrollbarWidth > 0 && !savedBodyPaddingRight) {
      doc.body.style.paddingRight = `${scrollbarWidth}px`;
    }
    scrollLocked = true;
  };

  const unlockBodyScroll = () => {
    if (!scrollLocked) return;
    const doc = getDoc();
    if (doc?.body) {
      doc.body.style.overflow = savedBodyOverflow ?? '';
      doc.body.style.paddingRight = savedBodyPaddingRight ?? '';
    }
    savedBodyOverflow = null;
    savedBodyPaddingRight = null;
    scrollLocked = false;
  };

  const focusIntoDialog = (
    container: DialogContainerLike,
    preferred?: FocusableElementLike | null
  ) => {
    const win = getWin();
    if (preferred && container.contains(preferred) && isElementFocusable(preferred, win)) {
      preferred.focus({ preventScroll: true });
      return;
    }

    const focusables = getFocusableElements(container, win);
    if (focusables.length > 0) {
      focusables[0].focus({ preventScroll: true });
    } else {
      container.focus({ preventScroll: true });
    }
  };

  const isTopMost = (id: string): boolean => {
    return stack.length > 0 && stack[stack.length - 1].id === id;
  };

  const open: DialogManager['open'] = ({
    id,
    container,
    closeOnEscape,
    onRequestClose,
    initialFocusElement,
    previousActiveElement: explicitPreviousActiveElement
  }) => {
    const existingIdx = stack.findIndex(item => item.id === id);
    if (existingIdx !== -1) {
      stack[existingIdx].container = container;
      stack[existingIdx].closeOnEscape = closeOnEscape;
      stack[existingIdx].onRequestClose = onRequestClose;
      return;
    }

    const doc = getDoc();
    const previousActiveElement =
      explicitPreviousActiveElement !== undefined
        ? explicitPreviousActiveElement
        : (doc?.activeElement ?? null);

    if (stack.length === 0) {
      lockBodyScroll();
    }

    stack.push({
      id,
      container,
      previousActiveElement,
      closeOnEscape,
      onRequestClose
    });

    focusIntoDialog(container, initialFocusElement);
  };

  const close: DialogManager['close'] = (id, closeOpts = {}) => {
    const idx = stack.findIndex(item => item.id === id);
    if (idx === -1) return;

    const wasTopMost = idx === stack.length - 1;
    const [removed] = stack.splice(idx, 1);

    if (stack.length === 0) {
      unlockBodyScroll();
    }

    const shouldRestore = closeOpts.restoreFocus ?? true;
    if (!shouldRestore || !wasTopMost) return;

    const prev = removed.previousActiveElement;
    if (prev && typeof prev.focus === 'function' && prev.isConnected !== false) {
      const topAfter = stack[stack.length - 1];
      // If another dialog remains open beneath us, only restore if prev lives inside it; otherwise focus into it
      if (!topAfter || topAfter.container.contains(prev)) {
        prev.focus({ preventScroll: true });
        return;
      }
    }

    const topAfter = stack[stack.length - 1];
    if (topAfter) {
      focusIntoDialog(topAfter.container);
    }
  };

  const update: DialogManager['update'] = (id, patch) => {
    const entry = stack.find(item => item.id === id);
    if (!entry) return;
    if (patch.closeOnEscape !== undefined) entry.closeOnEscape = patch.closeOnEscape;
    if (patch.onRequestClose !== undefined) entry.onRequestClose = patch.onRequestClose;
  };

  const handleKeyDown: DialogManager['handleKeyDown'] = (id, event) => {
    if (!isTopMost(id)) return false;
    const entry = stack[stack.length - 1];

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation?.();
      if (entry.closeOnEscape) {
        entry.onRequestClose();
      }
      return true;
    }

    if (event.key !== 'Tab') return false;

    const doc = getDoc();
    const win = getWin();
    const focusables = getFocusableElements(entry.container, win);

    if (focusables.length === 0) {
      event.preventDefault();
      entry.container.focus({ preventScroll: true });
      return true;
    }

    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = doc?.activeElement ?? null;
    const activeInside = active !== null && entry.container.contains(active);

    if (event.shiftKey) {
      if (!activeInside || active === first || active === entry.container) {
        event.preventDefault();
        last.focus({ preventScroll: true });
        return true;
      }
    } else {
      if (!activeInside || active === last) {
        event.preventDefault();
        first.focus({ preventScroll: true });
        return true;
      }
    }

    return false;
  };

  const handleFocusIn: DialogManager['handleFocusIn'] = (id, target) => {
    if (!isTopMost(id)) return;
    const entry = stack[stack.length - 1];
    if (!target || entry.container.contains(target)) return;
    focusIntoDialog(entry.container);
  };

  return {
    open,
    close,
    update,
    isTopMost,
    getOpenCount: () => stack.length,
    handleKeyDown,
    handleFocusIn
  };
}

export const sharedDialogManager = createDialogManager();
