/**
 * Acceptance tests: LiveStatusAnnouncement component
 *
 * LiveStatusAnnouncement is an aria-live region that broadcasts order,
 * payment, and activation status changes to screen readers without requiring
 * a full page reload. Urgent statuses use aria-live="assertive"; informational
 * ones use aria-live="polite".
 *
 * Acceptance criteria covered (from Story 8.2 / NFR-22 / NFR-24 / NFR-26):
 *   - Renders an aria-live="polite" region when urgency is "polite" or omitted.
 *   - Renders an aria-live="assertive" region when urgency is "assertive".
 *   - Displays the exact status string passed as the `message` prop.
 *   - Updates the announced message in place when the `message` prop changes,
 *     without requiring a page reload.
 *   - Renders no visible text when message is an empty string.
 *   - Broadcasts "Payment confirmed." for a PAYMENT SUCCESS status (polite).
 *   - Broadcasts "Activation in progress." for an ACTIVATION PENDING status (polite).
 *   - Broadcasts "Payment failed." using urgency="assertive" for terminal failure.
 *
 * These tests FAIL in the red state because:
 *   - The `react` package is not installed.
 *   - `@testing-library/react` and `@testing-library/user-event` are not installed.
 *   - `src/components/accessibility/LiveStatusAnnouncement` does not exist.
 */

/* @jest-environment jsdom */

import React, { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LiveStatusAnnouncement } from "../../src/components/accessibility/LiveStatusAnnouncement";

// Helper: host component that allows toggling message and urgency at runtime
function StatusHost() {
  const [message, setMessage] = useState("Payment confirmed.");
  const [urgency, setUrgency] = useState<"polite" | "assertive">("polite");
  return React.createElement(
    "div",
    null,
    React.createElement(LiveStatusAnnouncement, { message, urgency }),
    React.createElement(
      "button",
      { onClick: () => setMessage("Activation in progress.") },
      "Set activation pending"
    ),
    React.createElement(
      "button",
      {
        onClick: () => {
          setMessage("Payment failed.");
          setUrgency("assertive");
        },
      },
      "Set payment failed"
    ),
    React.createElement(
      "button",
      { onClick: () => setMessage("") },
      "Clear"
    )
  );
}

describe("LiveStatusAnnouncement", () => {
  it('renders an aria-live="polite" region when urgency prop is omitted (default)', () => {
    render(
      React.createElement(LiveStatusAnnouncement, {
        message: "Activation in progress.",
      })
    );
    const textNode = screen.getByText("Activation in progress.");
    const region = textNode.closest("[aria-live]");
    expect(region?.getAttribute("aria-live")).toBe("polite");
  });

  it('renders an aria-live="assertive" region when urgency="assertive"', () => {
    render(
      React.createElement(LiveStatusAnnouncement, {
        message: "Payment failed.",
        urgency: "assertive",
      })
    );
    const textNode = screen.getByText("Payment failed.");
    const region = textNode.closest("[aria-live]");
    expect(region?.getAttribute("aria-live")).toBe("assertive");
  });

  it('renders an aria-live="polite" region when urgency="polite"', () => {
    render(
      React.createElement(LiveStatusAnnouncement, {
        message: "Identity verification completed.",
        urgency: "polite",
      })
    );
    const textNode = screen.getByText("Identity verification completed.");
    const region = textNode.closest("[aria-live]");
    expect(region?.getAttribute("aria-live")).toBe("polite");
  });

  it('displays the exact message "Payment confirmed." passed as the message prop', () => {
    render(
      React.createElement(LiveStatusAnnouncement, {
        message: "Payment confirmed.",
        urgency: "polite",
      })
    );
    expect(screen.getByText("Payment confirmed.")).not.toBeNull();
  });

  it('displays the exact message "Activation in progress." passed as the message prop', () => {
    render(
      React.createElement(LiveStatusAnnouncement, {
        message: "Activation in progress.",
        urgency: "polite",
      })
    );
    expect(screen.getByText("Activation in progress.")).not.toBeNull();
  });

  it("updates the announced message from 'Payment confirmed.' to 'Activation in progress.' without a page reload", async () => {
    const user = userEvent.setup();
    render(React.createElement(StatusHost));

    // Initial message is present
    expect(screen.getByText("Payment confirmed.")).not.toBeNull();

    // Change the message in-place without a page reload
    await user.click(
      screen.getByRole("button", { name: "Set activation pending" })
    );

    expect(screen.queryByText("Payment confirmed.")).toBeNull();
    expect(screen.getByText("Activation in progress.")).not.toBeNull();
  });

  it("switches urgency to assertive and message to 'Payment failed.' in the same render cycle", async () => {
    const user = userEvent.setup();
    render(React.createElement(StatusHost));

    await user.click(
      screen.getByRole("button", { name: "Set payment failed" })
    );

    const textNode = screen.getByText("Payment failed.");
    const region = textNode.closest("[aria-live]");
    expect(region?.getAttribute("aria-live")).toBe("assertive");
    expect(screen.getByText("Payment failed.")).not.toBeNull();
  });

  it("renders no visible text content when message is an empty string", () => {
    render(
      React.createElement(LiveStatusAnnouncement, {
        message: "",
        urgency: "polite",
      })
    );
    // The live region must be present in the DOM but contain no announcement text
    const liveRegions = document.querySelectorAll("[aria-live]");
    expect(liveRegions.length).toBeGreaterThan(0);
    liveRegions.forEach((region) => {
      expect((region as HTMLElement).textContent?.trim()).toBe("");
    });
  });

  it("clears announcement text when message transitions from 'Payment confirmed.' to empty string", async () => {
    const user = userEvent.setup();
    render(React.createElement(StatusHost));

    expect(screen.getByText("Payment confirmed.")).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "Clear" }));

    expect(screen.queryByText("Payment confirmed.")).toBeNull();
  });
});
