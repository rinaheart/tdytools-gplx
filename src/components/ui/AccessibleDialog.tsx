import React, { useEffect, useId, useLayoutEffect, useRef } from 'react';
import {
  sharedDialogManager,
  type DialogContainerLike,
  type FocusableElementLike
} from '../../utils/dialogManager';

export interface AccessibleDialogProps {
  open: boolean;
  onClose: () => void;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  ariaDescribedBy?: string;
  closeOnEscape?: boolean;
  closeOnBackdropClick?: boolean;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  overlayClassName?: string;
  panelClassName?: string;
  backdropClassName?: string;
  children: React.ReactNode;
}

/**
 * Primitive hội thoại chuẩn WCAG 2.2 AA sử dụng native HTML <dialog> (.showModal())
 * kết hợp sharedDialogManager để đảm bảo:
 * - Top Layer & chặn tương tác nền phía sau (native inertness)
 * - Focus trap chặt cho Tab / Shift+Tab (kể cả khi không có phần tử focusable)
 * - Trả focus về phần tử kích hoạt ban đầu khi đóng
 * - Khóa body scroll theo ref-count an toàn với nhiều dialog chồng nhau
 * - Xử lý Escape & cleanup sạch khi unmount
 */
export const AccessibleDialog: React.FC<AccessibleDialogProps> = ({
  open,
  onClose,
  ariaLabel,
  ariaLabelledBy,
  ariaDescribedBy,
  closeOnEscape = true,
  closeOnBackdropClick = true,
  initialFocusRef,
  overlayClassName = 'flex items-center justify-center p-4',
  panelClassName = '',
  backdropClassName = 'bg-slate-950/70 backdrop-blur-sm',
  children
}) => {
  const dialogId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  const closeOnEscapeRef = useRef(closeOnEscape);
  const initialFocusRefHolder = useRef(initialFocusRef);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    initialFocusRefHolder.current = initialFocusRef;
  }, [initialFocusRef]);

  useEffect(() => {
    closeOnEscapeRef.current = closeOnEscape;
    if (!open) return;
    sharedDialogManager.update(dialogId, {
      closeOnEscape,
      onRequestClose: () => onCloseRef.current()
    });
  }, [open, dialogId, closeOnEscape]);

  useLayoutEffect(() => {
    if (!open) return;

    const dialogEl = dialogRef.current;
    const panelEl = panelRef.current;
    if (!dialogEl || !panelEl) return;

    // Ghi nhận phần tử đang giữ focus TRƯỚC khi showModal() của native <dialog> dịch chuyển focus vào trong
    const triggerBeforeShowModal =
      typeof document !== 'undefined'
        ? (document.activeElement as unknown as FocusableElementLike | null)
        : null;

    // Mở native <dialog> trên Top Layer (nếu trình duyệt hỗ trợ showModal)
    if (typeof dialogEl.showModal === 'function' && !dialogEl.open) {
      try {
        dialogEl.showModal();
      } catch {
        // Fallback nếu dialog đã mở sẵn
        dialogEl.setAttribute('open', '');
      }
    } else if (!dialogEl.open) {
      dialogEl.setAttribute('open', '');
    }

    sharedDialogManager.open({
      id: dialogId,
      container: panelEl as unknown as DialogContainerLike,
      closeOnEscape: closeOnEscapeRef.current,
      onRequestClose: () => onCloseRef.current(),
      previousActiveElement: triggerBeforeShowModal,
      initialFocusElement:
        (initialFocusRefHolder.current?.current as unknown as FocusableElementLike) ?? null
    });

    const handleNativeCancel = (e: Event) => {
      // Chặn đóng tự phát của native <dialog> để React state & closeOnEscape kiểm soát nhất quán
      e.preventDefault();
      if (sharedDialogManager.isTopMost(dialogId) && closeOnEscapeRef.current) {
        onCloseRef.current();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      sharedDialogManager.handleKeyDown(dialogId, e);
    };

    const handleFocusIn = (e: FocusEvent) => {
      sharedDialogManager.handleFocusIn(
        dialogId,
        (e.target as unknown as FocusableElementLike) ?? null
      );
    };

    dialogEl.addEventListener('cancel', handleNativeCancel);
    window.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('focusin', handleFocusIn, true);

    return () => {
      dialogEl.removeEventListener('cancel', handleNativeCancel);
      window.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('focusin', handleFocusIn, true);

      if (dialogEl.open) {
        if (typeof dialogEl.close === 'function') {
          try {
            dialogEl.close();
          } catch {
            dialogEl.removeAttribute('open');
          }
        } else {
          dialogEl.removeAttribute('open');
        }
      }

      sharedDialogManager.close(dialogId, { restoreFocus: true });
    };
  }, [open, dialogId]);

  if (!open) return null;

  const handleOverlayClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!closeOnBackdropClick) return;
    if (e.target === e.currentTarget) {
      onCloseRef.current();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-modal="true"
      aria-label={ariaLabelledBy ? undefined : ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-describedby={ariaDescribedBy}
      className="fixed inset-0 m-0 p-0 w-screen h-screen max-w-none max-h-none bg-transparent text-[var(--text-main)] border-0 overflow-visible z-50 backdrop:bg-transparent"
    >
      <div
        onClick={handleOverlayClick}
        className={`fixed inset-0 ${backdropClassName} ${overlayClassName} animate-fade-in`}
      >
        <div
          ref={panelRef}
          tabIndex={-1}
          onClick={e => e.stopPropagation()}
          className={`focus:outline-none ${panelClassName}`}
        >
          {children}
        </div>
      </div>
    </dialog>
  );
};
