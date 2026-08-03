/**
 * Acceptance tests: FieldErrorSummary component
 *
 * FieldErrorSummary renders an aria-live="assertive" region that lists field
 * validation messages and programmatically moves focus to the first invalid
 * field when a form submission fails.
 *
 * Acceptance criteria covered (from Story 8.2 / NFR-22 / NFR-24 / NFR-26):
 *   - The container carries aria-live="assertive" so screen readers announce
 *     errors immediately when they appear.
 *   - Each error entry names the specific field message it refers to.
 *   - When errors are present, focus moves programmatically to the first
 *     invalid field (identified by fieldId → DOM id).
 *   - When errors is an empty array, the component renders no list items and
 *     does not move focus.
 *   - The error list contains exactly the messages passed in — no extras.
 *
 * These tests FAIL in the red state because:
 *   - The `react` package is not installed.
 *   - `@testing-library/react` and `@testing-library/user-event` are not installed.
 *   - `src/components/accessibility/FieldErrorSummary` does not exist.
 */

/* @jest-environment jsdom */

import React, { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FieldErrorSummary } from "../../src/components/accessibility/FieldErrorSummary";

interface FieldError {
  fieldId: string;
  message: string;
}

// A minimal form that uses FieldErrorSummary on failed submission
function TestForm() {
  const [errors, setErrors] = useState<FieldError[]>([]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrors([
      { fieldId: "email", message: "Email address is required" },
      { fieldId: "phone", message: "Phone number is required" },
    ]);
  }

  return React.createElement(
    "form",
    { onSubmit: handleSubmit },
    React.createElement(FieldErrorSummary, { errors }),
    React.createElement("label", { htmlFor: "email" }, "Email"),
    React.createElement("input", { id: "email", name: "email", type: "email" }),
    React.createElement("label", { htmlFor: "phone" }, "Phone"),
    React.createElement("input", { id: "phone", name: "phone", type: "tel" }),
    React.createElement("button", { type: "submit" }, "Submit")
  );
}

describe("FieldErrorSummary", () => {
  it('renders a container with aria-live="assertive"', () => {
    const errors: FieldError[] = [
      { fieldId: "first-name", message: "First name is required" },
    ];
    render(
      React.createElement(
        "div",
        null,
        React.createElement("input", { id: "first-name" }),
        React.createElement(FieldErrorSummary, { errors })
      )
    );
    const liveRegion = screen.getByRole("alert");
    expect(liveRegion.getAttribute("aria-live")).toBe("assertive");
  });

  it('renders the message "Email address is required" for fieldId="email"', () => {
    const errors: FieldError[] = [
      { fieldId: "email", message: "Email address is required" },
    ];
    render(
      React.createElement(
        "div",
        null,
        React.createElement("input", { id: "email" }),
        React.createElement(FieldErrorSummary, { errors })
      )
    );
    expect(screen.getByText("Email address is required")).not.toBeNull();
  });

  it("lists exactly 2 items when 2 errors are passed — no extras", () => {
    const errors: FieldError[] = [
      { fieldId: "email", message: "Email address is required" },
      { fieldId: "phone", message: "Phone number is required" },
    ];
    render(
      React.createElement(
        "div",
        null,
        React.createElement("input", { id: "email" }),
        React.createElement("input", { id: "phone" }),
        React.createElement(FieldErrorSummary, { errors })
      )
    );
    const items = screen.getAllByRole("listitem");
    expect(items.length).toBe(2);
  });

  it('moves focus to the first invalid field (id="email") on failed form submission', async () => {
    const user = userEvent.setup();
    render(React.createElement(TestForm));

    const submitBtn = screen.getByRole("button", { name: "Submit" });
    await user.click(submitBtn);

    // After failed submission, focus must be on the first invalid field
    expect((document.activeElement as HTMLElement | null)?.id).toBe("email");
  });

  it("renders no list items and does not move focus when errors is an empty array", () => {
    render(
      React.createElement(
        "div",
        null,
        React.createElement("input", { id: "some-field" }),
        React.createElement(FieldErrorSummary, { errors: [] }),
        React.createElement("button", { id: "other-btn" }, "Other")
      )
    );
    // No error list items should be rendered
    expect(screen.queryByRole("listitem")).toBeNull();
    // Focus was not moved — still on document.body
    expect(document.activeElement).toBe(document.body);
  });

  it('renders the message "Phone number is required" for fieldId="phone"', () => {
    const errors: FieldError[] = [
      { fieldId: "email", message: "Email address is required" },
      { fieldId: "phone", message: "Phone number is required" },
    ];
    render(
      React.createElement(
        "div",
        null,
        React.createElement("input", { id: "email" }),
        React.createElement("input", { id: "phone" }),
        React.createElement(FieldErrorSummary, { errors })
      )
    );
    expect(screen.getByText("Phone number is required")).not.toBeNull();
  });
});
