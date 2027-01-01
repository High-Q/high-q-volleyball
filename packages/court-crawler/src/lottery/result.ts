/**
 * 抽選の結果の行の扱い（#400）。画面の状態の表記 → 状態の対応と、期限の前日に送るかの判断。
 *
 * 対応表には spike で実際に見た表記だけを書く（design 決定 3）。表にない表記は `unknown` とし、
 * 当たっているかもしれないものとして扱う（前日にも送る）。推測で表記を足さない（#375 の教訓）。
 */
import { isActiveApplication } from "./applied.js";
import type { TargetMonth } from "./format.js";
import type { LotteryResultRow, LotteryResultStatus, SlotView } from "./types.js";

/** 画面の状態の表記（空白を除いたもの）→ 状態。spike（design「spike 結果」）で見た表記だけ。 */
const RESULT_STATUS_BY_TEXT: ReadonlyMap<string, LotteryResultStatus> = new Map([]);

/** 画面の状態の表記から状態を決める。表にない表記は `unknown`。 */
export function classifyResultStatus(text: string): LotteryResultStatus {
  return RESULT_STATUS_BY_TEXT.get(text.replace(/[\s　]+/g, "")) ?? "unknown";
}

/** 画面の行（状態の表記つき）に状態を付ける。 */
export function toResultRow(v: SlotView): LotteryResultRow {
  const status = v.status ?? "";
  return { ...v, status, result: classifyResultStatus(status) };
}

/** 日付の表記（`04/17(土)` / `2027/04/17`）の年と月。読めなければ null。 */
function readYearMonth(monthDay: string): { year: number | null; month: number } | null {
  const m = /(?:(\d{4})\s*[/年-]\s*)?(\d{1,2})\s*[/月-]\s*\d{1,2}/.exec(monthDay);
  return m ? { year: m[1] ? Number(m[1]) : null, month: Number(m[2]) } : null;
}

/**
 * 対象月の行だけを返す（ほかの月と取消済みの行は除く）。日付を読めない行は、対象月かどうか
 * 分からないので残す（状態は `unknown` にする）。黙って落とすと当選を見落としうるため。
 */
export function resultRowsIn(rows: readonly LotteryResultRow[], target: TargetMonth): LotteryResultRow[] {
  const out: LotteryResultRow[] = [];
  for (const r of rows) {
    if (!isActiveApplication(r)) continue;
    const d = readYearMonth(r.monthDay);
    if (!d) {
      out.push({ ...r, result: "unknown" });
      continue;
    }
    if (d.month === target.month && (d.year === null || d.year === target.year)) out.push(r);
  }
  return out;
}

/** 期限の前日に送るか: 当選で未申請か、状態を読めない行が 1 つでもあれば送る（design 決定 3）。 */
export function needsEveReminder(rows: readonly LotteryResultRow[]): boolean {
  return rows.some((r) => r.result === "won_pending" || r.result === "unknown");
}
