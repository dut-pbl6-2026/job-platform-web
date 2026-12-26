import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Category, SearchFacets } from "../types/job";
import { JOB_CATEGORIES } from "../lib/labels";
import { Button, FilterChip } from "./ui";

const FIRST_ROW = 6;

type Props = {
  /** GET /api/categories: a chip is enabled once its backend category is known. */
  categories: Category[];
  /** Backend name of the selected category (`IT`); the page maps it to the id search-svc filters by. */
  selectedName?: string;
  facets?: SearchFacets;
  loadFailed: boolean;
  retrying: boolean;
  onRetry: () => void;
  onSelect: (name: string | undefined) => void;
};

/**
 * The 9 backend categories, one display label each. Replaces the home showcase and the hero
 * category list. Counts only show when search-svc sends category facets (it has none yet), never
 * counted from one page of results.
 */
export function CategoryRow({ categories, selectedName, facets, loadFailed, retrying, onRetry, onSelect }: Props) {
  const { t } = useTranslation();
  const known = (name: string) => categories.some((c) => c.name.toLowerCase() === name.toLowerCase());
  const [all, setAll] = useState(false);
  // One row by default; a selected category further down the list still shows.
  const visible = JOB_CATEGORIES.filter(
    (cat, index) => all || index < FIRST_ROW || cat.name.toLowerCase() === selectedName?.toLowerCase(),
  );
  const countOf = (name: string) => facets?.category?.find((b) => b.value.toLowerCase() === name.toLowerCase())?.count;

  return (
    <div className="jp-cats">
      <h2 className="jp-sr">{t("categories.title")}</h2>
      <ul className="jp-cats-list">
        {visible.map((cat) => {
          const enabled = known(cat.name);
          const pressed = enabled && selectedName?.toLowerCase() === cat.name.toLowerCase();
          return (
            <li key={cat.name}>
              <FilterChip
                pressed={pressed}
                disabled={!enabled}
                count={countOf(cat.name)}
                onClick={() => onSelect(pressed ? undefined : cat.name)}
              >
                {t(cat.labelKey)}
              </FilterChip>
            </li>
          );
        })}
        <li>
          <Button variant="ghost" aria-expanded={all} onClick={() => setAll((value) => !value)}>
            {all ? t("categories.less") : t("categories.more", { count: JOB_CATEGORIES.length - visible.length })}
          </Button>
        </li>
      </ul>
      {loadFailed && (
        <p className="jp-cats-error" role="alert">
          {t("categories.loadFailed")}
          <Button variant="ghost" size="sm" loading={retrying} onClick={onRetry}>
            {retrying ? t("categories.retrying") : t("categories.retry")}
          </Button>
        </p>
      )}
    </div>
  );
}
