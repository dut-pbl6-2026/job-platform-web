import { useId, type ReactNode } from "react";
import { cx } from "./ui";

export type TabItem<K extends string> = { key: K; label: string; count?: number };

type TabBarProps<K extends string> = {
  label: string;
  items: TabItem<K>[];
  value: K;
  onChange: (key: K) => void;
  /** Prefix for tab/panel ids. Pass the same value to a page-owned panel's id and aria-labelledby. */
  idBase?: string;
  className?: string;
};

/** The tab list alone, with arrow-key navigation. Used by Tabs, and by screens that place the panel elsewhere. */
export function TabBar<K extends string>({ label, items, value, onChange, idBase, className }: TabBarProps<K>) {
  const autoId = useId();
  const id = idBase ?? autoId;
  return (
    <div className={cx("jp-tabs", className)} role="tablist" aria-label={label}>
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
  );
}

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
      <TabBar idBase={id} label={label} items={items} value={value} onChange={onChange} />
      <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${value}`} className="jp-tabpanel">
        {children}
      </div>
    </div>
  );
}
