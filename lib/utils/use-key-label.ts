"use client";

import { useCallback, useSyncExternalStore } from "react";

/* Kısayol etiketi platforma göre: Mac'te ⌘B, Windows'ta Ctrl+B. Sunucu "Mac
   değil" der, hidrasyondan sonra doğrusuna geçer; useSyncExternalStore bu
   farkı uyarısız yönetir. */
const noop = () => () => {};

export function useKeyLabel() {
  const mac = useSyncExternalStore(noop, () => /Mac|iPhone|iPad|iPod/i.test(navigator.userAgent), () => false);
  return useCallback((key: string, shift = false) => (mac ? `${shift ? "⇧" : ""}⌘${key}` : `Ctrl+${shift ? "Shift+" : ""}${key}`), [mac]);
}
