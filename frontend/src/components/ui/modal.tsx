'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /**
   * When true, enables light-dismiss on backdrop click (`closedby="any"` + Safari fallback).
   * Leave false (default: `closedby="closerequest"`) for destructive confirmations.
   */
  dismissible?: boolean;
  closedBy?: 'any' | 'closerequest' | 'none';
  children: ReactNode;
  footer?: ReactNode;
  maxWidthClassName?: string;
}

export function Modal({
  open,
  onClose,
  title,
  dismissible = false,
  closedBy,
  children,
  footer,
  maxWidthClassName = 'max-w-lg',
}: ModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const resolvedClosedBy = closedBy ?? (dismissible ? 'any' : 'closerequest');

  // Synchronize open prop with native top-layer showModal() / close()
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') {
          dialog.showModal();
        } else {
          dialog.setAttribute('open', '');
        }
      }
    } else if (dialog.open) {
      if (typeof dialog.close === 'function') {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
    }
  }, [open]);

  // Listen to native close event and reset returnValue to avoid stale values
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };

    dialog.addEventListener('close', handleClose);
    return () => dialog.removeEventListener('close', handleClose);
  }, [onClose]);

  // Safari fallback for closedby="any" when HTMLDialogElement.prototype.closedBy is unsupported
  useEffect(() => {
    if (resolvedClosedBy !== 'any') return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (
      typeof HTMLDialogElement !== 'undefined' &&
      'closedBy' in HTMLDialogElement.prototype
    ) {
      return;
    }

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    let pressedOutside = false;
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        if (typeof dialog.close === 'function') {
          dialog.close();
        } else {
          dialog.removeAttribute('open');
          onClose();
        }
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, [resolvedClosedBy, onClose]);

  const handleCloseClick = () => {
    const dialog = dialogRef.current;
    if (dialog && typeof dialog.close === 'function' && dialog.open) {
      dialog.close();
    } else {
      onClose();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: resolvedClosedBy } as Record<string, unknown>)}
      className={`m-auto w-[calc(100%-2rem)] ${maxWidthClassName} rounded-2xl border border-[var(--sl-border)] bg-[var(--sl-surface)] text-[var(--sl-ink)] p-0 shadow-2xl open:flex open:flex-col max-h-[calc(100dvh-2rem)]`}
    >
      <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--sl-border)] shrink-0">
        <h1
          id={titleId}
          className="font-display text-lg font-bold tracking-tight text-[var(--sl-ink)]"
        >
          {title}
        </h1>
        <button
          type="button"
          onClick={handleCloseClick}
          aria-label="Close dialog"
          className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg px-2.5 text-sm font-medium text-[var(--sl-ink-muted)] hover:bg-[var(--sl-surface-subtle)] hover:text-[var(--sl-ink)]"
        >
          Close
        </button>
      </div>

      <div className="p-5 overflow-y-auto flex-1 space-y-4">{children}</div>

      {footer && (
        <div className="px-5 py-4 border-t border-[var(--sl-border)] bg-[var(--sl-surface-subtle)]/50 rounded-b-2xl flex flex-wrap items-center justify-end gap-2.5 shrink-0">
          {footer}
        </div>
      )}
    </dialog>
  );
}
