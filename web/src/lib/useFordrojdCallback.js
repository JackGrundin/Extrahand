'use client';

// Returnerar en stabil funktion som samlar ihop (coalescar) snabba anrop och kör det
// underliggande callbacket EN gång, efter att det varit tyst i `fördröjning` ms.
//
// Används för realtids-pingar (Fas 3 i prestandaarbetet): en skur av signaler – t.ex. ett
// schema som materialiserar många tidrapporter samtidigt – ska ge EN omhämtning, inte en per
// signal. Callbacket fångas via ref så att den alltid är aktuell utan att återskapa timern.
import { useCallback, useEffect, useRef } from 'react';

export function useFördröjdCallback(callback, fördröjning = 400) {
  const callbackRef = useRef(callback);
  callbackRef.current = callback;
  const timerRef = useRef(null);

  // Rensa en väntande timer när komponenten avmonteras.
  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    []
  );

  return useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      callbackRef.current?.();
    }, fördröjning);
  }, [fördröjning]);
}
