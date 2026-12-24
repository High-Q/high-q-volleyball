import type { Period, SortDir, SortKey } from "@/entities/event";
import type { EventVisibility, VenueId } from "@high-q/shared";

/**
 * /events のフィルタ・検索・ソート・ページの全状態。URL クエリと双方向同期される。
 *
 * 関連: openspec/changes/admin-events-list-screen/specs/admin-events-list/spec.md
 */
export interface FilterState {
  period: Period;
  venueId?: VenueId;
  visibility?: EventVisibility;
  search: string;
  sort: SortKey;
  dir: SortDir;
  page: number;
}

/**
 * 初期状態。`dir` は既定の期間「今後」に対応する値で、期間ごとの既定は
 * `defaultDirFor` が決める。
 */
export const DEFAULT_FILTER: FilterState = {
  period: "upcoming",
  search: "",
  sort: "date",
  dir: "asc",
  page: 1,
};

/**
 * 期間ごとの既定のソート方向。「今後」は次の開催が先頭に来る asc、
 * 過去を含むそれ以外の期間は直近が先頭に来る desc。
 *
 * 関連: openspec/changes/admin-events-list-default-sort-by-period/design.md (D1)
 */
export function defaultDirFor(period: Period): SortDir {
  return period === "upcoming" ? "asc" : "desc";
}
