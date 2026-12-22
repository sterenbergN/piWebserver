'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode, type RefObject, type SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';
import { useLayer, useVisibleViewport } from '@/components/ui/useSheet';

type ConfirmOptions = {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
};

type AlertOptions = {
  title?: string;
  message: string;
  buttonLabel?: string;
};

type PromptOptions = {
  title: string;
  message?: string;
  /** The box's label. */
  label: string;
  initial?: string;
  placeholder?: string;
  maxLength?: number;
  confirmLabel?: string;
  cancelLabel?: string;
};

type ConfirmState = ConfirmOptions & { resolve: (value: boolean) => void };
type AlertState = AlertOptions & { resolve: () => void };
type PromptState = PromptOptions & { key: number };

function normalizeConfirmInput(input: ConfirmOptions | string): ConfirmOptions {
  if (typeof input === 'string') return { message: input };
  return input;
}

function normalizeAlertInput(input: AlertOptions | string): AlertOptions {
  if (typeof input === 'string') return { message: input };
  return input;
}

/**
 * The site's own confirm, alert and prompt. Put `popup` in what you render, then:
 *   if (await confirm({ message, confirmLabel: 'Delete', danger: true })) …
 *   const name = await prompt({ title: 'Rename', label: 'Name', initial }); // null if they cancelled
 */
export function useSitePopup() {
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [alertState, setAlertState] = useState<AlertState | null>(null);
  const [promptState, setPromptState] = useState<PromptState | null>(null);
  const promptResolverRef = useRef<((value: string | null) => void) | null>(null);
  const promptKey = useRef(0);
  const confirmResolverRef = useRef<((value: boolean) => void) | null>(null);
  const alertResolverRef = useRef<(() => void) | null>(null);

  const confirm = useCallback((options: ConfirmOptions | string) => {
    const normalized = normalizeConfirmInput(options);
    if (confirmResolverRef.current) {
      const prev = confirmResolverRef.current;
      confirmResolverRef.current = null;
      prev(false);
    }
    return new Promise<boolean>((resolve) => {
      confirmResolverRef.current = resolve;
      setConfirmState({
        title: normalized.title || 'Confirm Action',
        message: normalized.message,
        confirmLabel: normalized.confirmLabel || 'Confirm',
        cancelLabel: normalized.cancelLabel || 'Cancel',
        danger: normalized.danger ?? false,
        resolve,
      });
    });
  }, []);

  const showAlert = useCallback((options: AlertOptions | string) => {
    const normalized = normalizeAlertInput(options);
    if (alertResolverRef.current) {
      const prev = alertResolverRef.current;
      alertResolverRef.current = null;
      prev();
    }
    return new Promise<void>((resolve) => {
      alertResolverRef.current = resolve;
      setAlertState({
        title: normalized.title || 'Notice',
        message: normalized.message,
        buttonLabel: normalized.buttonLabel || 'OK',
        resolve,
      });
    });
  }, []);

  /** Asks for a line of text: what they typed, trimmed, or null if they cancelled. The box can't be sent empty. */
  const prompt = useCallback((options: PromptOptions) => {
    promptResolverRef.current?.(null);
    return new Promise<string | null>((resolve) => {
      promptResolverRef.current = resolve;
      setPromptState({ ...options, key: ++promptKey.current });
    });
  }, []);

  const closePrompt = useCallback((value: string | null) => {
    const resolve = promptResolverRef.current;
    promptResolverRef.current = null;
    resolve?.(value);
    setPromptState(null);
  }, []);

  const closeConfirm = useCallback((value: boolean) => {
    if (confirmResolverRef.current) {
      const resolve = confirmResolverRef.current;
      confirmResolverRef.current = null;
      resolve(value);
    }
    setConfirmState(null);
  }, []);

  const closeAlert = useCallback(() => {
    if (alertResolverRef.current) {
      const resolve = alertResolverRef.current;
      alertResolverRef.current = null;
      resolve();
    }
    setAlertState(null);
  }, []);

  useEffect(() => {
    return () => {
      if (confirmResolverRef.current) {
        const resolve = confirmResolverRef.current;
        confirmResolverRef.current = null;
        resolve(false);
      }
      if (alertResolverRef.current) {
        const resolve = alertResolverRef.current;
        alertResolverRef.current = null;
        resolve();
      }
      promptResolverRef.current?.(null);
      promptResolverRef.current = null;
    };
  }, []);

  const popup = useMemo(() => {
    if (!confirmState && !alertState && !promptState) return null;

    // Rendered into <body> so animated (transformed) parents and open sheets
    // can't trap it underneath or off-screen.
    return createPortal(
      <>
        {confirmState && <ConfirmCard state={confirmState} onClose={closeConfirm} />}
        {promptState && <PromptCard key={promptState.key} state={promptState} onClose={closePrompt} />}
        {alertState && <AlertCard state={alertState} onClose={closeAlert} />}
      </>,
      document.body,
    );
  }, [alertState, closeAlert, closeConfirm, closePrompt, confirmState, promptState]);

  return { confirm, showAlert, prompt, popup };
}

// A popup's clicks and submits belong to it. React passes them on to whatever rendered the popup
// even though it sits in <body>, where a click could close the sheet or submit the form around it.
const keepIn = (e: SyntheticEvent) => e.stopPropagation();

function PopupShell({ title, alert, initial, onEscape, children }: {
  title: string;
  /** It interrupts to ask or warn, so screen readers read all of it at once. */
  alert?: boolean;
  initial: RefObject<HTMLElement | null>;
  onEscape: () => void;
  children: ReactNode;
}) {
  const overlay = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  useLayer(panel, onEscape, { kind: 'popup', initial });
  useVisibleViewport(overlay);
  return (
    <div ref={overlay} className="site-popup-backdrop" onClick={keepIn} onMouseDown={keepIn} onPointerDown={keepIn} onTouchStart={keepIn} onKeyDown={keepIn} onSubmit={keepIn}>
      <div ref={panel} tabIndex={-1} className="site-popup-card animate-fade-in" role={alert ? 'alertdialog' : 'dialog'} aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={alert ? `${id}-message` : undefined}>
        <h3 id={`${id}-title`}>{title}</h3>
        <div id={`${id}-message`}>{children}</div>
      </div>
    </div>
  );
}

function ConfirmCard({ state, onClose }: { state: ConfirmState; onClose: (value: boolean) => void }) {
  const cancel = useRef<HTMLButtonElement>(null);
  const yes = useRef<HTMLButtonElement>(null);
  // A stray Enter or Space must not delete anything, so a dangerous question starts on Cancel.
  return (
    <PopupShell title={state.title ?? ''} alert initial={state.danger ? cancel : yes} onEscape={() => onClose(false)}>
      <p>{state.message}</p>
      <div className="site-popup-actions">
        <button ref={cancel} type="button" className="btn btn-secondary" onClick={() => onClose(false)}>{state.cancelLabel}</button>
        <button ref={yes} type="button" className={state.danger ? 'site-popup-danger' : 'btn btn-primary'} onClick={() => onClose(true)}>{state.confirmLabel}</button>
      </div>
    </PopupShell>
  );
}

function AlertCard({ state, onClose }: { state: AlertState; onClose: () => void }) {
  const ok = useRef<HTMLButtonElement>(null);
  return (
    <PopupShell title={state.title ?? ''} alert initial={ok} onEscape={onClose}>
      <p>{state.message}</p>
      <div className="site-popup-actions">
        <button ref={ok} type="button" className="btn btn-primary" onClick={onClose}>{state.buttonLabel}</button>
      </div>
    </PopupShell>
  );
}

function PromptCard({ state, onClose }: { state: PromptState; onClose: (value: string | null) => void }) {
  const [value, setValue] = useState(state.initial ?? '');
  const box = useRef<HTMLInputElement>(null);
  // Like the browser's own prompt: the old text is selected, so typing replaces it.
  useEffect(() => { box.current?.select(); }, []);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (value.trim()) onClose(value.trim());
  };
  return (
    <PopupShell title={state.title} initial={box} onEscape={() => onClose(null)}>
      {state.message && <p>{state.message}</p>}
      <form onSubmit={submit}>
        <label className="site-popup-field">
          {state.label}
          <input ref={box} type="text" value={value} maxLength={state.maxLength} placeholder={state.placeholder} autoComplete="off" onChange={(e) => setValue(e.target.value)} />
        </label>
        <div className="site-popup-actions">
          <button type="button" className="btn btn-secondary" onClick={() => onClose(null)}>{state.cancelLabel ?? 'Cancel'}</button>
          <button type="submit" className="btn btn-primary" disabled={!value.trim()}>{state.confirmLabel ?? 'Save'}</button>
        </div>
      </form>
    </PopupShell>
  );
}
