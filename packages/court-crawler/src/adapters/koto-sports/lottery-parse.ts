/**
 * 江東区スポーツネット「抽選申込状況」（gml_c_datetime_sel）の読み取り（#398）。
 *
 * 1 画面 = 1 日。行が「施設 室場」、列が時間帯で、枠のあるセルは `<a class="number">応募数/枠数</a>`、
 * 枠のないセル（貸出なし・休館）は `td.ng` の「Ｘ」。大体育室の枠数は半面 2 面ぶんで 2 になる
 * （半面・全面は申込の次の画面「最大利用区分選択」で選ぶ）。表示日は見出しの令和表記から読む。
 */
import { parse, type HTMLElement } from "node-html-parser";
import { parseReiwaDate } from "./parse.js";
import type { LotteryCell } from "../../lottery/filter.js";
import type { TimeBand } from "../../lottery/types.js";

/** 列の開始時刻 → 時間帯（午前 9:00 / 午後 13:00 / 夜間 18:00）。それ以外のつなぎ区分は null。 */
export const BAND_BY_START: Record<string, TimeBand> = {
  "09:00": "morning",
  "13:00": "afternoon",
  "18:00": "night",
};

export function startTime(th: HTMLElement): string | null {
  const m = /(\d{1,2}):(\d{2})/.exec(th.text);
  return m ? `${(m[1] ?? "").padStart(2, "0")}:${m[2]}` : null;
}

/** 列番号（`tr0td{n}` / `tr{r}td{n}` の n）。 */
export function columnOf(el: HTMLElement): string | null {
  return /^tr\d+td(\d+)$/.exec(el.getAttribute("id") ?? "")?.[1] ?? null;
}

/** 行見出し `<th><strong>施設</strong><br>室場</th>` を施設名・室場名に分ける。 */
export function splitRowHeader(th: HTMLElement): { facilityName: string; roomName: string } | null {
  const strong = th.querySelector("strong");
  if (!strong) return null;
  const facilityName = strong.text.trim();
  const roomName = th.text.replace(strong.text, "").replace(/[\s　]+/g, " ").trim();
  return facilityName && roomName ? { facilityName, roomName } : null;
}

/** 抽選の枠の表を読み取る。表示日や表が読めなければ 0 件。 */
export function parseLotteryCells(html: string): LotteryCell[] {
  const slotDate = parseReiwaDate(html);
  if (!slotDate) return [];
  const root = parse(html);

  const bands = new Map<string, TimeBand | null>();
  for (const th of root.querySelectorAll("thead th")) {
    const col = columnOf(th);
    if (!col) continue;
    const start = startTime(th);
    bands.set(col, start ? (BAND_BY_START[start] ?? null) : null);
  }
  if (bands.size === 0) return [];

  const cells: LotteryCell[] = [];
  for (const tr of root.querySelectorAll("tbody tr")) {
    const th = tr.querySelector("th");
    const header = th ? splitRowHeader(th) : null;
    if (!header) continue;
    for (const td of tr.querySelectorAll("td")) {
      const col = columnOf(td);
      if (!col || !bands.has(col)) continue;
      const m = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(td.querySelector("a.number")?.text ?? "");
      if (!m) continue;
      cells.push({
        ...header,
        slotDate,
        timeBand: bands.get(col) ?? null,
        applicants: Number(m[1]),
        capacity: Number(m[2]),
      });
    }
  }
  return cells;
}
