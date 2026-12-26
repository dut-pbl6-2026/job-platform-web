import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { Icon, type IconName } from "./Icon";
import { cx } from "./controls";

export type ActionItem = {
  label: string;
  icon?: IconName;
  tone?: "danger";
  to?: string;
  state?: unknown;
  onSelect?: () => void;
  disabled?: boolean;
};

const GAP = 4;
const EDGE = 8;

/**
 * A button that opens a short list of secondary actions, so a row shows one or two controls instead of
 * five. The list is fixed-positioned in a portal, so a scrolling table never clips it. Arrow keys,
 * Home and End move, Esc and Tab close, and focus goes back to the button before an action runs (a
 * dialog opened from here then returns focus to it).
 */
export function ActionMenu({
  label,
  items,
  children,
  className,
  disabled,
}: {
  /** Accessible name of the button. */
  label: string;
  items: ActionItem[];
  /** Button content; the default is the "more" icon. */
  children?: ReactNode;
  className?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    setPos(null);
    if (refocus) buttonRef.current?.focus();
  }, []);

  useLayoutEffect(() => {
    const button = buttonRef.current;
    const menu = menuRef.current;
    if (!open || !button || !menu) return;
    const b = button.getBoundingClientRect();
    const m = menu.getBoundingClientRect();
    const below = b.bottom + GAP;
    const top = below + m.height > window.innerHeight - EDGE ? Math.max(EDGE, b.top - GAP - m.height) : below;
    const left = Math.min(Math.max(EDGE, b.right - m.width), window.innerWidth - m.width - EDGE);
    setPos({ top, left });
  }, [open]);

  // Focus waits for the position: a hidden element cannot take it.
  const placed = pos !== null;
  useEffect(() => {
    if (placed) menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])')?.focus();
  }, [placed]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!menuRef.current?.contains(target) && !buttonRef.current?.contains(target)) close(false);
    };
    // The list does not follow its button: scrolling or resizing closes it.
    const moved = (e: Event) => {
      if (e.type === "scroll" && menuRef.current?.contains(e.target as Node)) return;
      close(false);
    };
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", moved);
    window.addEventListener("scroll", moved, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", moved);
      window.removeEventListener("scroll", moved, true);
    };
  }, [open, close]);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (event.key === "Tab") {
      close(true);
      return;
    }
    const entries = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    if (!entries.length) return;
    const at = entries.indexOf(document.activeElement as HTMLElement);
    const to =
      event.key === "ArrowDown"
        ? (at + 1) % entries.length
        : event.key === "ArrowUp"
          ? (at - 1 + entries.length) % entries.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? entries.length - 1
              : -1;
    if (to < 0) return;
    event.preventDefault();
    entries[to].focus();
  }

  function body(item: ActionItem) {
    return (
      <>
        {item.icon && <Icon name={item.icon} size={16} />}
        {item.label}
      </>
    );
  }

  if (items.length === 0) return null;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={cx(children ? "jp-menu-btn" : "jp-icon-btn", className)}
        aria-label={label}
        title={children ? undefined : label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled}
        onClick={() => (open ? close(false) : setOpen(true))}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {children ?? <Icon name="more" size={20} />}
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            id={menuId}
            className="jp-menu"
            role="menu"
            tabIndex={-1}
            aria-label={label}
            style={pos ? { top: pos.top, left: pos.left } : { top: 0, left: 0, visibility: "hidden" }}
            onKeyDown={onKeyDown}
          >
            {items.map((item) =>
              item.to ? (
                <Link
                  key={item.label}
                  to={item.to}
                  state={item.state}
                  role="menuitem"
                  tabIndex={-1}
                  className={cx("jp-menu-item", item.tone === "danger" && "is-danger")}
                  onClick={() => close(false)}
                >
                  {body(item)}
                </Link>
              ) : (
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  aria-disabled={item.disabled || undefined}
                  className={cx("jp-menu-item", item.tone === "danger" && "is-danger")}
                  onClick={() => {
                    if (item.disabled) return;
                    close(true);
                    item.onSelect?.();
                  }}
                >
                  {body(item)}
                </button>
              ),
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
