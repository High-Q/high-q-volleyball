/**
 * 江東区スポーツネットの抽選の「申込内容確認」（gml_c_info_conf）と「抽選申込内容一覧」
 * （gml_s_c_list）の表の読み取り（#399）。
 *
 * どちらも `table.reservation` で、見出しに「日付」「時間」「室場名」の列がある（2026-12-22 の
 * spike で確認）。申込一覧には「申込状態」の列もある（2026-12-23 に申込 2 件の画面で確認。
 * 行の間に tr の外の隠し項目があるが、行は tbody の tr だけを読む）。列の位置は見出しの名前で
 * 決め、行は画面の表記のまま返す（照合は run/lottery-apply.ts の sameSlot）。
 */
import { parse, type HTMLElement } from "node-html-parser";
import { BAND_BY_START, columnOf, splitRowHeader, startTime } from "./lottery-parse.js";
import type { LotteryCandidate, SlotView } from "../../lottery/types.js";

function cellText(el: HTMLElement): string {
  // <br> は空白にしてから文字だけにする（「施設名<br>半面（…）」を 1 行に）。
  const text = parse(el.innerHTML.replace(/<br\s*\/?>/gi, " ")).text;
  return text.replace(/[\s　]+/g, " ").trim();
}

/** 見出しの名前 → 列の位置。 */
function headerIndex(table: HTMLElement): Map<string, number> {
  const headRow = table.querySelector("thead tr") ?? table.querySelector("tr");
  const map = new Map<string, number>();
  headRow?.querySelectorAll("th").forEach((th, i) => {
    const name = cellText(th);
    if (name && !map.has(name)) map.set(name, i);
  });
  return map;
}

/** `table.reservation` の各行を、日付・時間・室場名の表記で返す。読めなければ 0 行。 */
export function parseReservationTable(html: string): SlotView[] {
  const root = parse(html);
  const rows: SlotView[] = [];
  for (const table of root.querySelectorAll("table.reservation")) {
    const cols = headerIndex(table);
    const dateCol = cols.get("日付");
    const timeCol = cols.get("時間");
    const roomCol = cols.get("室場名");
    const statusCol = cols.get("申込状態");
    if (dateCol === undefined || timeCol === undefined || roomCol === undefined) continue;
    for (const tr of table.querySelectorAll("tbody tr")) {
      const tds = tr.querySelectorAll("td");
      const date = tds[dateCol];
      const time = tds[timeCol];
      const room = tds[roomCol];
      if (!date || !time || !room) continue;
      const view: SlotView = { monthDay: cellText(date), time: cellText(time), roomText: cellText(room) };
      const status = statusCol === undefined ? undefined : tds[statusCol];
      if (status) view.status = cellText(status);
      if (view.monthDay && view.time && view.roomText) rows.push(view);
    }
  }
  return rows;
}

/** 抽選申込状況で押すセル（`a.number` の id）と、そのセルの応募数・枠数。 */
export interface LotteryCellTarget {
  id: string;
  applicants: number;
  capacity: number;
}

/**
 * 抽選申込状況（1 画面 1 日）の表から、施設・室場・時間帯のセルを探す。
 * 行見出しの施設名・室場名が一致し、列見出しの開始時刻が時間帯に当たるセルの `a.number`。
 * 枠のない（Ｘ の）セルや、id のないセルは null。
 */
export function findLotteryCell(
  html: string,
  target: Pick<LotteryCandidate, "facilityName" | "roomName" | "timeBand">,
): LotteryCellTarget | null {
  const root = parse(html);
  let column: string | null = null;
  for (const th of root.querySelectorAll("thead th")) {
    const col = columnOf(th);
    const start = startTime(th);
    if (col && start && BAND_BY_START[start] === target.timeBand) column = col;
  }
  if (!column) return null;

  for (const tr of root.querySelectorAll("tbody tr")) {
    const th = tr.querySelector("th");
    const header = th ? splitRowHeader(th) : null;
    if (header?.facilityName !== target.facilityName || header.roomName !== target.roomName) continue;
    for (const td of tr.querySelectorAll("td")) {
      if (columnOf(td) !== column) continue;
      const a = td.querySelector("a.number");
      const m = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(a?.text ?? "");
      const id = a?.getAttribute("id");
      if (!a || !m || !id) return null;
      return { id, applicants: Number(m[1]), capacity: Number(m[2]) };
    }
  }
  return null;
}
