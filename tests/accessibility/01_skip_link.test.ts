/**
 * Acceptance tests: SkipLink component
 *
 * SkipLink renders a visually-hidden-until-focused anchor at the top of every
 * page pointing to #main-content, allowing keyboard users to bypass the
 * navigation header on all routes.
 *
 * Acceptance criteria covered (from Story 8.2 / NFR-22 / NFR-24 / NFR-26):
 *   - SkipLink is rendered on every page before the navigation header.
 *   - The anchor href is "#main-content".
 *   - The anchor carries a CSS class that positions it off-screen by default
 *     (visually hidden until focused).
 *   - The link is keyboard-focusable (not inert, not aria-hidden).
 *   - Tab from the document body lands on SkipLink as the first focusable element.
 *
 * These tests FAIL in the red state because:
 *   - The `react` package is not installed.
 *   - `@testing-library/react` and `@testing-library/user-event` are not installed.
 *   - `src/components/accessibility/SkipLink` does not exist.
 */

/* @jest-environment jsdom */

import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SkipLink } from "../../src/components/accessibility/SkipLink";

describe("SkipLink", () => {
  it('renders an anchor with href="#main-content"', () => {
    render(React.createElement(SkipLink));
    const link = screen.getByRole("link", { name: /skip to main content/i });
    expect(link.getAttribute("href")).toBe("#main-content");
  });

  it("renders before any other interactive element in the DOM order", () => {
    render(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(SkipLink),
        React.createElement(
          "nav",
          null,
          React.createElement("a", { href: "/home" }, "Home")
        ),
        React.createElement("main", { id: "main-content" }, "content")
      )
    );
    const allLinks = screen.getAllByRole("link");
    // SkipLink anchor must be the first link in document order
    expect(allLinks[0].getAttribute("href")).toBe("#main-content");
  });

  it("carries a CSS class that hides it visually by default", () => {
    render(React.createElement(SkipLink));
    const link = screen.getByRole("link", { name: /skip to main content/i });
    // The component must apply a visually-hidden class name so it is
    // off-screen until focused (e.g. "skip-link", "sr-only", "visually-hidden")
    expect(link.className).toMatch(
      /skip[-_]?link|sr[-_]?only|visually[-_]?hidden/i
    );
  });

  it("is not aria-hidden — keyboard users must be able to discover it", () => {
    render(React.createElement(SkipLink));
    const link = screen.getByRole("link", { name: /skip to main content/i });
    expect(link.getAttribute("aria-hidden")).not.toBe("true");
  });

  it("is reachable by Tab key: receives focus as the first element tabbed to", async () => {
    const user = userEvent.setup();
    render(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(SkipLink),
        React.createElement(
          "nav",
          null,
          React.createElement("a", { href: "/home" }, "Home")
        ),
        React.createElement("main", { id: "main-content" }, "content")
      )
    );
    await user.tab();
    const link = screen.getByRole("link", { name: /skip to main content/i });
    expect(document.activeElement).toBe(link);
  });
});
