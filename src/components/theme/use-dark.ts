"use client";

import * as React from "react";

/** Tema aplikasi (kelas `dark` pada <html>), diikuti saat diganti. Untuk pustaka yang perlu diberi tahu temanya. */
export const useDark = () =>
  React.useSyncExternalStore(
    (notify) => {
      const observer = new MutationObserver(notify);

      observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

      return () => observer.disconnect();
    },
    () => document.documentElement.classList.contains("dark"),
    () => false,
  );
