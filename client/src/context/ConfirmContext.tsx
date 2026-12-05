import { createContext, useCallback, useContext, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '../components/ui/Button';
import { Checkbox } from '../components/ui/Checkbox';
import { Dialog } from '../components/ui/Dialog';

interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  danger?: boolean;
  /**
   * An extra choice shown as a checkbox (unticked unless `checked`); `onChange` hears its final
   * state just before the promise resolves.
   */
  option?: { label: string; checked?: boolean; onChange: (checked: boolean) => void };
}

const ConfirmContext = createContext<((o: ConfirmOptions) => Promise<boolean>) | null>(null);

/** `await confirm({...})` resolves true only if the person explicitly confirms. */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const [optionOn, setOptionOn] = useState(false);
  const resolver = useRef<(v: boolean) => void>();
  const cancelRef = useRef<HTMLButtonElement>(null);

  const confirm = useCallback((o: ConfirmOptions) => {
    setOptions(o);
    setOptionOn(!!o.option?.checked);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const close = (result: boolean) => {
    options?.option?.onChange(optionOn);
    resolver.current?.(result);
    resolver.current = undefined;
    setOptions(null);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Dialog
        open={options !== null}
        onClose={() => close(false)}
        title={options?.title ?? ''}
        hideTitle
        placement="center"
        initialFocus={cancelRef}
      >
        {options && (
          <div className="p-5">
            <h2 className="font-medium text-ink">{options.title}</h2>
            {options.message && <p className="mt-2 text-sm text-ink-muted">{options.message}</p>}
            {options.option && (
              <label
                className="mt-4 flex cursor-pointer select-none items-center gap-3 text-sm text-ink-muted"
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest('[role=checkbox]')) return;
                  setOptionOn((v) => !v);
                }}
              >
                <Checkbox checked={optionOn} onChange={setOptionOn} label={options.option.label} />
                {options.option.label}
              </label>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <Button ref={cancelRef} onClick={() => close(false)}>
                Cancel
              </Button>
              <Button variant={options.danger ? 'danger' : 'primary'} onClick={() => close(true)}>
                {options.confirmLabel ?? 'Confirm'}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error('useConfirm must be used inside ConfirmProvider');
  return ctx;
}
