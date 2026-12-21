import React, { useEffect, useRef, useState } from 'react';

/**
 * Menampilkan angka yang bergerak halus menuju nilai target saat data dimuat atau berubah.
 */
export function AnimatedNumber({
  value,
  formatter = (v) => String(Math.round(v)),
  duration = 620,
  fallback = '—',
}) {
  const numeric = value === null || value === undefined ? NaN : Number(value);
  const isValid = Number.isFinite(numeric);
  const [display, setDisplay] = useState(isValid ? numeric : 0);
  const prevRef = useRef(0);

  useEffect(() => {
    if (!isValid) return undefined;

    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    if (reduceMotion) {
      prevRef.current = numeric;
      setDisplay(numeric);
      return undefined;
    }

    const startVal = prevRef.current;
    const diff = numeric - startVal;
    if (diff === 0) {
      setDisplay(numeric);
      return undefined;
    }

    let frameId = 0;
    const startTime = performance.now();

    const tick = (now) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / duration);
      const eased = 1 - (1 - t) ** 3;
      const current = startVal + diff * eased;
      setDisplay(current);
      if (t < 1) {
        frameId = requestAnimationFrame(tick);
      } else {
        prevRef.current = numeric;
        setDisplay(numeric);
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [isValid, numeric, duration]);

  if (!isValid) return fallback;
  return formatter(display);
}
