"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

export function Modal({ title, wide = false, onClose, children }: { title: string; wide?: boolean; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => dialog?.close(); }, []);
  return createPortal(
    <dialog className={wide ? "aero-dialog wide" : "aero-dialog"} ref={ref} aria-label={title} onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header><h2>{title}</h2><button type="button" onClick={onClose} aria-label="Close">×</button></header>
      {children}
    </dialog>, document.body);
}
