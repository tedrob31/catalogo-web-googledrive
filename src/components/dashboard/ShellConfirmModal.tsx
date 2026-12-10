'use client';

import { useEffect, useState } from 'react';

interface ShellConfirmModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  warningText?: string;
  requireText?: string;
  countdownSeconds?: number;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warn' | 'accent';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ShellConfirmModal({
  isOpen,
  title,
  message,
  warningText,
  requireText,
  countdownSeconds = 0,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  tone = 'warn',
  busy = false,
  onConfirm,
  onCancel,
}: ShellConfirmModalProps) {
  const [typedText, setTypedText] = useState('');
  const [remainingSeconds, setRemainingSeconds] = useState(0);

  useEffect(() => {
    if (!isOpen) {
      setTypedText('');
      setRemainingSeconds(0);
      return;
    }

    setTypedText('');
    const initial = Math.max(0, Math.floor(countdownSeconds));
    setRemainingSeconds(initial);

    if (initial <= 0) return;

    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [isOpen, countdownSeconds, requireText, title]);

  if (!isOpen) return null;

  const expectedText = requireText?.trim() || '';
  const textMatches =
    !expectedText || typedText.trim().toUpperCase() === expectedText.toUpperCase();
  const isBlocked = busy || remainingSeconds > 0 || !textMatches;

  const confirmCls =
    tone === 'danger'
      ? 'border-shell-danger bg-shell-danger text-shell-accent-ink'
      : tone === 'accent'
        ? 'border-shell-accent bg-shell-accent text-shell-accent-ink'
        : 'border-shell-warn bg-shell-warn text-shell-accent-ink';

  const buttonLabel = busy
    ? 'Procesando…'
    : remainingSeconds > 0
      ? `${confirmLabel} (${remainingSeconds}s)`
      : confirmLabel;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-shell-bg/80 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="shell-confirm-title"
        className="w-full max-w-md rounded-xl border border-shell-line-strong bg-shell-surface p-5 shadow-xl"
      >
        <h3 id="shell-confirm-title" className="text-[15px] font-semibold text-shell-ink">
          {title}
        </h3>
        <p className="mt-2 whitespace-pre-line text-[12.5px] leading-relaxed text-shell-ink-soft">
          {message}
        </p>

        {warningText && (
          <div
            className={`mt-3.5 rounded-lg border px-3 py-2.5 text-[12px] leading-relaxed ${
              tone === 'danger'
                ? 'border-shell-danger/40 bg-shell-danger/10 text-shell-danger'
                : 'border-shell-warn/40 bg-shell-warn/10 text-shell-warn'
            }`}
          >
            {warningText}
          </div>
        )}

        {expectedText && (
          <div className="mt-4 space-y-1.5">
            <label
              htmlFor="shell-confirm-input"
              className="block font-mono text-[10.5px] uppercase tracking-[0.08em] text-shell-muted"
            >
              Escribe <strong className="text-shell-ink">{expectedText}</strong> para confirmar
            </label>
            <input
              id="shell-confirm-input"
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={typedText}
              onChange={(e) => setTypedText(e.target.value)}
              placeholder={expectedText}
              className="w-full rounded-lg border border-shell-line-strong bg-shell-raised px-3 py-2 font-mono text-[12px] text-shell-ink placeholder:text-shell-muted/60 focus:border-shell-accent focus:outline-none"
            />
          </div>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="cursor-pointer rounded-lg border border-shell-line-strong bg-shell-raised px-3.5 py-1.5 text-[12.5px] font-medium text-shell-ink-soft transition hover:text-shell-ink disabled:cursor-not-allowed disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={isBlocked}
            onClick={onConfirm}
            className={`cursor-pointer rounded-lg border px-3.5 py-1.5 text-[12.5px] font-semibold transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 ${confirmCls}`}
          >
            {buttonLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
