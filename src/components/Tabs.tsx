import { useId, type ReactNode } from "react";
import { cx } from "./ui";

export type TabItem<K extends string> = { key: K; label: string; count?: number };

/** Keyboard-operable tabs (arrow keys move between them) with their panel. */
export function Tabs<K extends string>({
  label,
  items,
  value,
  onChange,
  children,
}: {
  label: string;
  items: TabItem<K>[];
  value: K;
  onChange: (key: K) => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="jp-tabbox">
      <div className="jp-tabs" role="tablist" aria-label={label}>
        {items.map((item, index) => (
          <button
            key={item.key}
            id={`${id}-${item.key}`}
            type="button"
            role="tab"
            aria-selected={value === item.key}
            aria-controls={`${id}-panel`}
            tabIndex={value === item.key ? 0 : -1}
            className={cx("jp-tab", value === item.key && "is-active")}
            onClick={() => onChange(item.key)}
            onKeyDown={(event) => {
              const delta = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
              if (!delta) return;
              const next = items[(index + delta + items.length) % items.length];
              onChange(next.key);
              document.getElementById(`${id}-${next.key}`)?.focus();
            }}
          >
            {item.label}
            {item.count !== undefined && item.count > 0 && <span className="jp-tab-count">{item.count}</span>}
          </button>
        ))}
      </div>
      <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${value}`} className="jp-tabpanel">
        {children}
      </div>
    </div>
  );
}
