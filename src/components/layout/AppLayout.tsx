import React from "react";
import { SkipLink } from "../accessibility/SkipLink";

interface AppLayoutProps {
  children: React.ReactNode;
}

export function AppLayout({ children }: AppLayoutProps): React.ReactElement {
  return (
    <>
      <SkipLink />
      {children}
    </>
  );
}
