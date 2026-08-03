import React, { useEffect, useRef } from "react";

const FOCUSABLE_SELECTORS =
  'a[href], area[href], input:not([disabled]), select:not([disabled]), ' +
  'textarea:not([disabled]), button:not([disabled]), iframe, object, embed, ' +
  '[contenteditable], [tabindex]:not([tabindex="-1"])';

interface FocusTrapBoundaryProps {
  active: boolean;
  children?: React.ReactNode;
}

export function FocusTrapBoundary({
  active,
  children,
}: FocusTrapBoundaryProps): React.ReactElement {
  const containerRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<Element | null>(null);

  useEffect(() => {
    if (active) {
      previousFocusRef.current = document.activeElement;
      const focusable = getFocusable();
      if (focusable.length > 0) {
        focusable[0].focus();
      }
    } else if (previousFocusRef.current instanceof HTMLElement) {
      previousFocusRef.current.focus();
    }
  }, [active]);

  function getFocusable(): HTMLElement[] {
    if (!containerRef.current) return [];
    return Array.from(
      containerRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTORS)
    );
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLDivElement>): void {
    if (!active || e.key !== "Tab") return;

    const focusable = getFocusable();
    if (focusable.length === 0) return;

    const first = focusable[0];
    const last = focusable[focusable.length - 1];

    if (e.shiftKey) {
      if (document.activeElement === first) {
        e.preventDefault();
        last.focus();
      }
    } else {
      if (document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  return (
    <div ref={containerRef} onKeyDown={handleKeyDown}>
      {children}
    </div>
  );
}
