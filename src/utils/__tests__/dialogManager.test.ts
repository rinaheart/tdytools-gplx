import { describe, expect, it, vi } from 'vitest';
import {
  createDialogManager,
  getFocusableElements,
  type DialogContainerLike,
  type DialogDocumentLike,
  type DialogWindowLike,
  type FocusableElementLike
} from '../dialogManager';

interface MockElement extends FocusableElementLike {
  label: string;
  attrs: Record<string, string>;
  display?: string;
  visibility?: string;
  inInertSubtree?: boolean;
  inDisabledFieldset?: boolean;
  hasRects?: boolean;
  focusCount: number;
}

function createMockEnv() {
  const doc: DialogDocumentLike = {
    activeElement: null,
    body: {
      style: {
        overflow: '',
        paddingRight: ''
      }
    },
    documentElement: {
      clientWidth: 1425
    }
  };

  const win: DialogWindowLike = {
    innerWidth: 1440,
    getComputedStyle: (el: unknown) => {
      const m = el as MockElement;
      return {
        display: m.display ?? 'block',
        visibility: m.visibility ?? 'visible'
      };
    }
  };

  const makeEl = (
    label: string,
    opts: Partial<Omit<MockElement, 'label' | 'focus' | 'focusCount' | 'attrs'>> & {
      attrs?: Record<string, string>;
    } = {}
  ): MockElement => {
    const el: MockElement = {
      label,
      tabIndex: opts.tabIndex ?? 0,
      disabled: opts.disabled ?? false,
      hidden: opts.hidden ?? false,
      isConnected: opts.isConnected ?? true,
      attrs: opts.attrs ?? {},
      display: opts.display,
      visibility: opts.visibility,
      inInertSubtree: opts.inInertSubtree,
      inDisabledFieldset: opts.inDisabledFieldset,
      hasRects: opts.hasRects ?? true,
      focusCount: 0,
      focus() {
        el.focusCount += 1;
        doc.activeElement = el;
      },
      getAttribute(name: string) {
        return name in el.attrs ? el.attrs[name] : null;
      },
      hasAttribute(name: string) {
        return name in el.attrs;
      },
      closest(selector: string) {
        if (selector.includes('[inert]') && el.inInertSubtree) return {};
        if (selector.includes('fieldset[disabled]') && el.inDisabledFieldset) return {};
        return null;
      },
      getClientRects() {
        return { length: el.hasRects ? 1 : 0 };
      }
    };
    return el;
  };

  const makeContainer = (label: string, children: MockElement[]): DialogContainerLike & MockElement => {
    const base = makeEl(label, { tabIndex: -1 });
    return Object.assign(base, {
      querySelectorAll: () => children,
      contains: (node: unknown) => node === base || children.includes(node as MockElement)
    });
  };

  return { doc, win, makeEl, makeContainer };
}

function makeKeyEvent(key: string, shiftKey = false) {
  let prevented = false;
  let stopped = false;
  return {
    key,
    shiftKey,
    preventDefault: () => {
      prevented = true;
    },
    stopPropagation: () => {
      stopped = true;
    },
    get defaultPrevented() {
      return prevented;
    },
    get propagationStopped() {
      return stopped;
    }
  };
}

describe('dialogManager (AUD-10 AccessibleDialog core)', () => {
  it('moves focus into first focusable element on open and skips disabled/hidden/inert elements', () => {
    const { doc, win, makeEl, makeContainer } = createMockEnv();
    const trigger = makeEl('trigger-button');
    trigger.focus();

    const disabledBtn = makeEl('disabled-btn', { disabled: true });
    const hiddenInput = makeEl('hidden-input', { hidden: true });
    const displayNoneLink = makeEl('display-none-link', { display: 'none' });
    const inertSelect = makeEl('inert-select', { inInertSubtree: true });
    const fieldsetDisabledTextarea = makeEl('fieldset-disabled-textarea', { inDisabledFieldset: true });
    const firstInput = makeEl('first-input');
    const selectEl = makeEl('select-el');
    const textareaEl = makeEl('textarea-el');
    const linkEl = makeEl('link-el');
    const confirmBtn = makeEl('confirm-btn');

    const container = makeContainer('dialog-1', [
      disabledBtn,
      hiddenInput,
      displayNoneLink,
      inertSelect,
      fieldsetDisabledTextarea,
      firstInput,
      selectEl,
      textareaEl,
      linkEl,
      confirmBtn
    ]);

    const focusables = getFocusableElements(container, win);
    expect(focusables.map(e => (e as MockElement).label)).toEqual([
      'first-input',
      'select-el',
      'textarea-el',
      'link-el',
      'confirm-btn'
    ]);

    const manager = createDialogManager({ doc, win });
    manager.open({
      id: 'dlg-1',
      container,
      closeOnEscape: true,
      onRequestClose: vi.fn()
    });

    expect(doc.activeElement).toBe(firstInput);
    expect(doc.body?.style.overflow).toBe('hidden');
    expect(doc.body?.style.paddingRight).toBe('15px');
  });

  it('traps Tab and Shift+Tab strictly inside dialog without escaping to background', () => {
    const { doc, win, makeEl, makeContainer } = createMockEnv();
    const backgroundBtn = makeEl('background-btn');
    const firstBtn = makeEl('first-btn');
    const middleInput = makeEl('middle-input');
    const lastBtn = makeEl('last-btn');

    const container = makeContainer('dialog-trap', [firstBtn, middleInput, lastBtn]);
    const manager = createDialogManager({ doc, win });

    backgroundBtn.focus();
    manager.open({
      id: 'dlg-trap',
      container,
      closeOnEscape: true,
      onRequestClose: vi.fn()
    });

    expect(doc.activeElement).toBe(firstBtn);

    // Shift+Tab from first wraps to last
    const shiftTabFromFirst = makeKeyEvent('Tab', true);
    expect(manager.handleKeyDown('dlg-trap', shiftTabFromFirst)).toBe(true);
    expect(shiftTabFromFirst.defaultPrevented).toBe(true);
    expect(doc.activeElement).toBe(lastBtn);

    // Tab from last wraps back to first
    const tabFromLast = makeKeyEvent('Tab', false);
    expect(manager.handleKeyDown('dlg-trap', tabFromLast)).toBe(true);
    expect(tabFromLast.defaultPrevented).toBe(true);
    expect(doc.activeElement).toBe(firstBtn);

    // Tab from middle lets native tab proceed
    middleInput.focus();
    const tabFromMiddle = makeKeyEvent('Tab', false);
    expect(manager.handleKeyDown('dlg-trap', tabFromMiddle)).toBe(false);
    expect(tabFromMiddle.defaultPrevented).toBe(false);

    // If focus tries to escape to background, handleFocusIn pulls it right back inside
    manager.handleFocusIn('dlg-trap', backgroundBtn);
    expect(doc.activeElement).toBe(firstBtn);
  });

  it('respects closeOnEscape true vs false', () => {
    const { doc, win, makeEl, makeContainer } = createMockEnv();
    const container = makeContainer('dialog-esc', [makeEl('ok')]);
    const onRequestClose = vi.fn();
    const manager = createDialogManager({ doc, win });

    manager.open({
      id: 'dlg-esc',
      container,
      closeOnEscape: false,
      onRequestClose
    });

    const escBlocked = makeKeyEvent('Escape');
    expect(manager.handleKeyDown('dlg-esc', escBlocked)).toBe(true);
    expect(escBlocked.defaultPrevented).toBe(true);
    expect(onRequestClose).not.toHaveBeenCalled();

    manager.update('dlg-esc', { closeOnEscape: true });
    const escAllowed = makeKeyEvent('Escape');
    expect(manager.handleKeyDown('dlg-esc', escAllowed)).toBe(true);
    expect(onRequestClose).toHaveBeenCalledTimes(1);
  });

  it('restores focus to original trigger and unlocks body scroll on close or unmount', () => {
    const { doc, win, makeEl, makeContainer } = createMockEnv();
    if (doc.body) {
      doc.body.style.overflow = 'auto';
      doc.body.style.paddingRight = '4px';
    }
    const trigger = makeEl('open-modal-trigger');
    trigger.focus();

    const container = makeContainer('dialog-close', [makeEl('close-btn')]);
    const manager = createDialogManager({ doc, win });

    manager.open({
      id: 'dlg-close',
      container,
      closeOnEscape: true,
      onRequestClose: vi.fn()
    });

    expect(doc.body?.style.overflow).toBe('hidden');
    expect(manager.getOpenCount()).toBe(1);

    // Simulating unmount cleanup while dialog is open
    manager.close('dlg-close');

    expect(manager.getOpenCount()).toBe(0);
    expect(doc.body?.style.overflow).toBe('auto');
    expect(doc.body?.style.paddingRight).toBe('4px');
    expect(doc.activeElement).toBe(trigger);
  });

  it('handles dialogs with zero focusable elements safely', () => {
    const { doc, win, makeEl, makeContainer } = createMockEnv();
    const trigger = makeEl('trigger');
    trigger.focus();

    const container = makeContainer('empty-dialog', [
      makeEl('disabled-only', { disabled: true })
    ]);
    const manager = createDialogManager({ doc, win });

    manager.open({
      id: 'dlg-empty',
      container,
      closeOnEscape: true,
      onRequestClose: vi.fn()
    });

    // Focus falls back to container itself (tabIndex=-1)
    expect(doc.activeElement).toBe(container);

    const tabEvt = makeKeyEvent('Tab', false);
    expect(manager.handleKeyDown('dlg-empty', tabEvt)).toBe(true);
    expect(tabEvt.defaultPrevented).toBe(true);
    expect(doc.activeElement).toBe(container);

    const shiftTabEvt = makeKeyEvent('Tab', true);
    expect(manager.handleKeyDown('dlg-empty', shiftTabEvt)).toBe(true);
    expect(doc.activeElement).toBe(container);

    manager.close('dlg-empty');
    expect(doc.activeElement).toBe(trigger);
  });

  it('manages multiple nested dialogs without focus or scroll-lock conflicts', () => {
    const { doc, win, makeEl, makeContainer } = createMockEnv();
    const outerTrigger = makeEl('outer-trigger');
    outerTrigger.focus();

    const dlg1OpenNestedBtn = makeEl('dlg1-open-nested');
    const dlg1CancelBtn = makeEl('dlg1-cancel');
    const dlg1Container = makeContainer('dlg-1', [dlg1OpenNestedBtn, dlg1CancelBtn]);

    const dlg2CloseBtn = makeEl('dlg2-close');
    const dlg2Container = makeContainer('dlg-2', [dlg2CloseBtn]);

    const onClose1 = vi.fn();
    const onClose2 = vi.fn();
    const manager = createDialogManager({ doc, win });

    manager.open({
      id: 'dlg-1',
      container: dlg1Container,
      closeOnEscape: true,
      onRequestClose: onClose1
    });
    expect(doc.activeElement).toBe(dlg1OpenNestedBtn);
    expect(doc.body?.style.overflow).toBe('hidden');

    // Open second dialog from button inside first dialog
    manager.open({
      id: 'dlg-2',
      container: dlg2Container,
      closeOnEscape: true,
      onRequestClose: onClose2
    });
    expect(manager.getOpenCount()).toBe(2);
    expect(manager.isTopMost('dlg-1')).toBe(false);
    expect(manager.isTopMost('dlg-2')).toBe(true);
    expect(doc.activeElement).toBe(dlg2CloseBtn);

    // Escape should only close top-most dialog (dlg-2)
    expect(manager.handleKeyDown('dlg-1', makeKeyEvent('Escape'))).toBe(false);
    expect(onClose1).not.toHaveBeenCalled();

    expect(manager.handleKeyDown('dlg-2', makeKeyEvent('Escape'))).toBe(true);
    expect(onClose2).toHaveBeenCalledTimes(1);

    // Closing dlg-2 restores focus to dlg1OpenNestedBtn AND keeps body scroll locked
    manager.close('dlg-2');
    expect(manager.getOpenCount()).toBe(1);
    expect(manager.isTopMost('dlg-1')).toBe(true);
    expect(doc.activeElement).toBe(dlg1OpenNestedBtn);
    expect(doc.body?.style.overflow).toBe('hidden');

    // Closing dlg-1 restores focus to outerTrigger AND unlocks body scroll
    manager.close('dlg-1');
    expect(manager.getOpenCount()).toBe(0);
    expect(doc.activeElement).toBe(outerTrigger);
    expect(doc.body?.style.overflow).toBe('');
  });

  it('supports initialFocusElement when provided and skips disconnected trigger safely', () => {
    const { doc, win, makeEl, makeContainer } = createMockEnv();
    const trigger = makeEl('transient-trigger');
    trigger.focus();

    const firstBtn = makeEl('first');
    const preferredBtn = makeEl('preferred');
    const container = makeContainer('dlg-pref', [firstBtn, preferredBtn]);
    const manager = createDialogManager({ doc, win });

    manager.open({
      id: 'dlg-pref',
      container,
      closeOnEscape: true,
      onRequestClose: vi.fn(),
      initialFocusElement: preferredBtn
    });

    expect(doc.activeElement).toBe(preferredBtn);

    // Simulate trigger unmounted before dialog closes
    trigger.isConnected = false;
    manager.close('dlg-pref');
    expect(trigger.focusCount).toBe(1); // Only the initial focus before open, not re-focused after disconnect
  });

  it('restores explicit previousActiveElement even when native showModal already shifted focus into dialog', () => {
    const { doc, win, makeEl, makeContainer } = createMockEnv();
    const trigger = makeEl('native-trigger');
    const closeBtn = makeEl('close-inside');
    const container = makeContainer('dlg-native', [closeBtn]);
    const manager = createDialogManager({ doc, win });

    trigger.focus();
    const capturedBeforeShowModal = doc.activeElement;
    // Simulate native <dialog>.showModal() moving focus inside before manager.open()
    closeBtn.focus();
    expect(doc.activeElement).toBe(closeBtn);

    manager.open({
      id: 'dlg-native',
      container,
      closeOnEscape: true,
      onRequestClose: vi.fn(),
      previousActiveElement: capturedBeforeShowModal
    });

    manager.close('dlg-native');
    expect(doc.activeElement).toBe(trigger);
  });
});
