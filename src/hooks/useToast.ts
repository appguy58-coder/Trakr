import { useCallback, useEffect, useRef, useState } from 'react';

export function useToast() {
  const [toast, setToast] = useState<string | null>(null);
  const [toastClosing, setToastClosing] = useState(false);
  const toastTimerRef = useRef<number | null>(null);
  const toastCloseTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    if (toastCloseTimerRef.current !== null) window.clearTimeout(toastCloseTimerRef.current);
    setToastClosing(false);
    setToast(msg);
    toastTimerRef.current = window.setTimeout(() => {
      setToastClosing(true);
      toastCloseTimerRef.current = window.setTimeout(() => {
        setToast(null);
        setToastClosing(false);
      }, 190);
    }, 2400);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      if (toastCloseTimerRef.current !== null) window.clearTimeout(toastCloseTimerRef.current);
    };
  }, []);

  return { toast, toastClosing, showToast };
}
