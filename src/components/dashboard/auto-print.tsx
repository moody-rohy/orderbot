"use client";

import { useEffect } from "react";

/** Opens the print dialog once the slip has rendered. */
export function AutoPrint() {
  useEffect(() => {
    const id = setTimeout(() => window.print(), 300);
    return () => clearTimeout(id);
  }, []);
  return null;
}
