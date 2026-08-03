import React from "react";

interface LiveStatusAnnouncementProps {
  message: string;
  urgency?: "polite" | "assertive";
}

export function LiveStatusAnnouncement({
  message,
  urgency = "polite",
}: LiveStatusAnnouncementProps): React.ReactElement {
  return (
    <div aria-live={urgency} aria-atomic="true">
      {message}
    </div>
  );
}
