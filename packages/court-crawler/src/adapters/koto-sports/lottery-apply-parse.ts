/**
 * 江東区スポーツネットの抽選の「申込内容確認」（gml_c_info_conf）と「抽選申込内容一覧」
 * （gml_s_c_list）の表の読み取り（#399）。
 *
 * どちらも `table.reservation` で、見出しに「日付」「時間」「室場名」の列がある（2026-12-22 の
 * spike で確認）。列の位置は見出しの名前で決め、行は画面の表記のまま返す（照合は
 * run/lottery-apply.ts の sameSlot）。申込一覧の行の形は申込が入ってから確かめる（tasks 7.1）。
 */
import { parse, type HTMLElement } from "node-html-parser";
import type { SlotView } from "../../lottery/types.js";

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
    if (dateCol === undefined || timeCol === undefined || roomCol === undefined) continue;
    for (const tr of table.querySelectorAll("tbody tr")) {
      const tds = tr.querySelectorAll("td");
      const date = tds[dateCol];
      const time = tds[timeCol];
      const room = tds[roomCol];
      if (!date || !time || !room) continue;
      const view = { monthDay: cellText(date), time: cellText(time), roomText: cellText(room) };
      if (view.monthDay && view.time && view.roomText) rows.push(view);
    }
  }
  return rows;
}
