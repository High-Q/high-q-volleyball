/**
 * 抽選の申込一覧の行の扱い（#399）。置き換え（承認にない申込の取消）と、通知の「いまの申込」に使う。
 */
import { LOTTERY_FACILITIES } from "../adapters/koto-sports/lottery-facilities.js";
import type { TargetMonth } from "./format.js";
import type { SlotView, TimeBand } from "./types.js";

const BAND_LABEL_BY_START: Record<string, string> = {
  "09:00": "午前",
  "13:00": "午後",
  "18:00": "夜間",
};

/** 申込一覧の行が、いま有効な申込か（申込状態に「取消」を含む行は除く。状態の列がなければ有効）。 */
export function isActiveApplication(v: SlotView): boolean {
  return !v.status || !/取消|取り消/.test(v.status);
}

/** 日付の表記（`04/17(土)` / `2027/04/17`）から年・月・日を読む。 */
function readMonthDay(monthDay: string): { year: number | null; month: number; day: number } | null {
  const m = /(?:(\d{4})\s*[/年-]\s*)?(\d{1,2})\s*[/月-]\s*(\d{1,2})/.exec(monthDay);
  if (!m) return null;
  return { year: m[1] ? Number(m[1]) : null, month: Number(m[2]), day: Number(m[3]) };
}

/** 対象月の有効な申込だけを返す（ほかの月・取消済み・日付の読めない行は除く）。 */
export function activeApplicationsIn(rows: readonly SlotView[], target: TargetMonth): SlotView[] {
  return rows.filter((v) => {
    const d = readMonthDay(v.monthDay);
    return (
      !!d &&
      d.month === target.month &&
      (d.year === null || d.year === target.year) &&
      isActiveApplication(v)
    );
  });
}

/** 行の時間帯（開始時刻）。午前・午後・夜間でなければ null。 */
export function appliedTimeBand(v: SlotView): TimeBand | null {
  const m = /(\d{1,2}):(\d{2})/.exec(v.time);
  if (!m) return null;
  const start = `${(m[1] ?? "").padStart(2, "0")}:${m[2]}`;
  return ({ "09:00": "morning", "13:00": "afternoon", "18:00": "night" } as const)[start as "09:00"] ?? null;
}

/** 行を `4/17(土) 午後 深川` の形にする。知らない施設・時間は画面の表記をそのまま使う。 */
export function appliedSlotLabel(v: SlotView): string {
  const date = v.monthDay.replace(/^(?:\d{4}\s*[/年-]\s*)?0?(\d{1,2})\s*[/月-]\s*0?(\d{1,2})/, "$1/$2");
  const start = /(\d{1,2}):(\d{2})/.exec(v.time);
  const band =
    (start && BAND_LABEL_BY_START[`${(start[1] ?? "").padStart(2, "0")}:${start[2]}`]) ||
    v.time.replace(/\s+/g, "");
  const room = v.roomText.replace(/[\s　]+/g, "");
  const facility = [...LOTTERY_FACILITIES]
    .sort((a, b) => b.name.length - a.name.length)
    .find((f) => room.startsWith(f.name));
  const place = facility ? facility.shortName : v.roomText.replace(/\s*半面.*$/, "").trim();
  return `${date} ${band} ${place}`;
}

function compactRoom(roomText: string): string {
  return roomText.replace(/[\s　]+/g, "");
}

/** 申込一覧の行と、取消の確認画面の行が同じ申込か（日付・開始時刻・室場名で比べる。状態は見ない）。 */
export function sameApplication(a: SlotView, b: SlotView): boolean {
  const da = readMonthDay(a.monthDay);
  const db = readMonthDay(b.monthDay);
  const sa = /(\d{1,2}):(\d{2})/.exec(a.time);
  const sb = /(\d{1,2}):(\d{2})/.exec(b.time);
  return (
    !!da &&
    !!db &&
    da.month === db.month &&
    da.day === db.day &&
    !!sa &&
    !!sb &&
    Number(sa[1]) === Number(sb[1]) &&
    sa[2] === sb[2] &&
    compactRoom(a.roomText) === compactRoom(b.roomText)
  );
}
