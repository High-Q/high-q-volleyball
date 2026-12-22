// 体育館抽選の LINE 返信の解釈・判断・返事の文面（Issue #399）
//
// DB や通信を持たない関数だけを置き、vitest で確かめる。Edge Function 本体
// （koto-lottery-line-webhook/index.ts）が DB の読み書きと LINE / GitHub への通信を行う。

/** 抽選の申込上限（土日祝・夜間で 2 件まで）。court-crawler の LOTTERY_APPLY_LIMIT と同じ値。 */
export const LOTTERY_APPLY_LIMIT = 2;

/** 返信を解釈した結果。 */
export type ParsedReply =
  | { kind: "recommended" }
  | { kind: "numbers"; numbers: number[] }
  | { kind: "decline" }
  | { kind: "too_many"; count: number }
  | { kind: "unknown" };

/** 番号の並び（`,`・`、`・空白区切り）。NFKC のあとに当てるので全角の数字・記号も通る。 */
const NUMBERS_PATTERN = /^\d+(?:[,、\s]+\d+)*$/;

/**
 * 返信の本文を解釈する。全角・半角の違いをならし（NFKC）、前後の空白を除いてから読む。
 * `OK` → おすすめ、`NG` → 申し込まない、数字の並び → 番号（重複はまとめ、2 件まで）。
 * 番号が一覧にあるかどうかは、ここでは確かめない（{@link decideLotteryReply} で確かめる）。
 */
export function parseLotteryReply(text: string): ParsedReply {
  const normalized = text.normalize("NFKC").trim().toLowerCase();
  if (normalized === "ok") return { kind: "recommended" };
  if (normalized === "ng") return { kind: "decline" };
  if (!NUMBERS_PATTERN.test(normalized)) return { kind: "unknown" };
  const numbers = [...new Set(normalized.split(/[,、\s]+/).map(Number))];
  if (numbers.length > LOTTERY_APPLY_LIMIT) return { kind: "too_many", count: numbers.length };
  return { kind: "numbers", numbers };
}
