import { useEffect, useRef, type ReactNode } from "react";
import { Icon } from "./ui";

/** After a form that sends an email: what happened, which address, and the next step (children). */
export function CheckInbox({ message, email, children }: { message: string; email: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // The form this replaces had focus: move it to the result.
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="jp-checkmail">
      <div className="jp-checkmail-state" ref={ref} tabIndex={-1} role="status">
        <Icon name="mail" size={32} />
        <p>{message}</p>
        <p className="jp-checkmail-email">{email}</p>
      </div>
      {children}
    </div>
  );
}
