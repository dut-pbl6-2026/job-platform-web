import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

/**
 * Whether a confirmation dialog is open. It closes by itself once the request it started has finished,
 * so a failure is read on the page behind it instead of under the backdrop.
 */
export function useConfirmState(busy: boolean): [boolean, Dispatch<SetStateAction<boolean>>] {
  const [open, setOpen] = useState(false);
  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !busy) setOpen(false);
    wasBusy.current = busy;
  }, [busy]);
  return [open, setOpen];
}
