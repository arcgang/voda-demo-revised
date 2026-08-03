import React, { useEffect, useRef } from "react";

interface FieldError {
  fieldId: string;
  message: string;
}

interface FieldErrorSummaryProps {
  errors: FieldError[];
}

export function FieldErrorSummary({
  errors,
}: FieldErrorSummaryProps): React.ReactElement {
  const firstErrorFieldRef = useRef<string | null>(null);

  useEffect(() => {
    if (errors.length === 0) return;
    const firstId = errors[0].fieldId;
    firstErrorFieldRef.current = firstId;
    const el = document.getElementById(firstId);
    if (el) {
      el.focus();
    }
  }, [errors]);

  return (
    <div role="alert" aria-live="assertive">
      {errors.length > 0 && (
        <ul>
          {errors.map((err) => (
            <li key={err.fieldId}>{err.message}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
