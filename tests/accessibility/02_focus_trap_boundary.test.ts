/**
 * Acceptance tests: FocusTrapBoundary component
 *
 * FocusTrapBoundary wraps modal dialogs and confines Tab/Shift-Tab cycles
 * to its children, preventing keyboard traps by restoring the prior active
 * element when the boundary closes.
 *
 * Acceptance criteria covered (from Story 8.2 / NFR-22 / NFR-24 / NFR-26):
 *   - Focus is confined within the boundary while active=true.
 *   - Tab wraps from the last focusable child back to the first.
 *   - Shift-Tab wraps from the first focusable child back to the last.
 *   - Focus is restored to the previously active element when active transitions
 *     from true to false.
 *   - A boundary with no focusable children does not throw.
 *   - Focus does not escape the boundary when active=true.
 *
 * These tests FAIL in the red state because:
 *   - The `react` package is not installed.
 *   - `@testing-library/react` and `@testing-library/user-event` are not installed.
 *   - `src/components/accessibility/FocusTrapBoundary` does not exist.
 */

/* @jest-environment jsdom */

import React, { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FocusTrapBoundary } from "../../src/components/accessibility/FocusTrapBoundary";

// Helper: renders a modal-like structure wrapped with FocusTrapBoundary
function TestModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return React.createElement(
    "div",
    null,
    React.createElement("button", { id: "trigger" }, "Open modal"),
    React.createElement(
      FocusTrapBoundary,
      { active: open },
      React.createElement(
        "div",
        { role: "dialog", "aria-modal": "true", "aria-label": "test dialog" },
        React.createElement("button", { id: "first-in-trap" }, "First"),
        React.createElement("button", { id: "second-in-trap" }, "Second"),
        React.createElement(
          "button",
          { id: "close-btn", onClick: onClose },
          "Close"
        )
      )
    )
  );
}

function ToggleModal() {
  const [open, setOpen] = useState(false);
  return React.createElement(
    "div",
    null,
    React.createElement(
      "button",
      { id: "open-btn", onClick: () => setOpen(true) },
      "Open"
    ),
    React.createElement(
      FocusTrapBoundary,
      { active: open },
      React.createElement(
        "div",
        { role: "dialog", "aria-modal": "true", "aria-label": "toggle dialog" },
        React.createElement("button", { id: "dialog-a" }, "A"),
        React.createElement("button", { id: "dialog-b" }, "B"),
        React.createElement(
          "button",
          { id: "dialog-close", onClick: () => setOpen(false) },
          "Close"
        )
      )
    )
  );
}

describe("FocusTrapBoundary", () => {
  it("confines Tab to children when active=true: Tab from last child wraps to first child", async () => {
    const user = userEvent.setup();
    render(React.createElement(TestModal, { open: true, onClose: () => {} }));

    const closeBtn = screen.getByRole("button", { name: "Close" });
    closeBtn.focus();
    expect((document.activeElement as HTMLElement | null)?.id).toBe("close-btn");

    // Tab from last focusable child must wrap to first focusable child
    await user.tab();
    expect((document.activeElement as HTMLElement | null)?.id).toBe("first-in-trap");
  });

  it("confines Shift-Tab to children when active=true: Shift-Tab from first child wraps to last child", async () => {
    const user = userEvent.setup();
    render(React.createElement(TestModal, { open: true, onClose: () => {} }));

    const firstBtn = screen.getByRole("button", { name: "First" });
    firstBtn.focus();
    expect((document.activeElement as HTMLElement | null)?.id).toBe("first-in-trap");

    // Shift-Tab from first focusable child must wrap to last focusable child
    await user.tab({ shift: true });
    expect((document.activeElement as HTMLElement | null)?.id).toBe("close-btn");
  });

  it("does not trap focus when active=false", async () => {
    const user = userEvent.setup();
    render(React.createElement(TestModal, { open: false, onClose: () => {} }));

    const trigger = screen.getByRole("button", { name: "Open modal" });
    trigger.focus();

    // Tab should move freely past the boundary children when inactive
    await user.tab();
    // Focus must have moved away from trigger — not looping inside an inactive boundary
    expect((document.activeElement as HTMLElement | null)?.id).not.toBe("trigger");
  });

  it("restores focus to the previously active element when active transitions from true to false", async () => {
    const user = userEvent.setup();
    render(React.createElement(ToggleModal));

    const openBtn = screen.getByRole("button", { name: "Open" });
    openBtn.focus();
    expect((document.activeElement as HTMLElement | null)?.id).toBe("open-btn");

    // Open the modal — focus enters the trap
    await user.click(openBtn);

    // Close the modal via the close button inside the trap
    const closeBtn = screen.getByRole("button", { name: "Close" });
    await user.click(closeBtn);

    // Focus must be restored to the element that had focus before the trap opened
    expect((document.activeElement as HTMLElement | null)?.id).toBe("open-btn");
  });

  it("does not throw when the boundary contains no focusable children", () => {
    expect(() => {
      render(
        React.createElement(
          FocusTrapBoundary,
          { active: true },
          React.createElement("div", null, "No buttons here")
        )
      );
    }).not.toThrow();
  });
});
