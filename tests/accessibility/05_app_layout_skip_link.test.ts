/**
 * Acceptance tests: AppLayout wires SkipLink on every route
 *
 * The shared layout shell (AppLayout) must render SkipLink unconditionally
 * as the first child so that keyboard users can bypass the navigation header
 * on every page without each screen needing to include it explicitly.
 *
 * Acceptance criteria covered (from Story 8.2 / NFR-22 / NFR-24 / NFR-26):
 *   - AppLayout renders a SkipLink anchor before any other content.
 *   - SkipLink is the first focusable element when Tab is pressed.
 *   - SkipLink href is "#main-content".
 */

/* @jest-environment jsdom */

import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppLayout } from "../../src/components/layout/AppLayout";

describe("AppLayout — SkipLink integration", () => {
  it('renders a SkipLink anchor with href="#main-content" before page content', () => {
    render(
      React.createElement(
        AppLayout,
        null,
        React.createElement("nav", null, React.createElement("a", { href: "/home" }, "Home")),
        React.createElement("main", { id: "main-content" }, "Page content")
      )
    );
    const allLinks = screen.getAllByRole("link");
    expect(allLinks[0].getAttribute("href")).toBe("#main-content");
  });

  it("renders SkipLink even when children contain multiple nav elements", () => {
    render(
      React.createElement(
        AppLayout,
        null,
        React.createElement("nav", null, React.createElement("a", { href: "/catalog" }, "Catalog")),
        React.createElement("nav", null, React.createElement("a", { href: "/support" }, "Support")),
        React.createElement("main", { id: "main-content" }, "content")
      )
    );
    const skipLink = screen.getByRole("link", { name: /skip to main content/i });
    expect(skipLink.getAttribute("href")).toBe("#main-content");
  });

  it("makes SkipLink the first Tab stop — keyboard users reach it before navigation", async () => {
    const user = userEvent.setup();
    render(
      React.createElement(
        AppLayout,
        null,
        React.createElement("nav", null, React.createElement("a", { href: "/home" }, "Home")),
        React.createElement("main", { id: "main-content" }, "content")
      )
    );
    await user.tab();
    const skipLink = screen.getByRole("link", { name: /skip to main content/i });
    expect(document.activeElement).toBe(skipLink);
  });
});
