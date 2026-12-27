import { type Result, ok, err } from "@high-q/shared";
import type { ReservationId } from "@high-q/shared";
import { getSupabase } from "@/shared/api/supabase";
import { triggerWaitlistPromotion } from "@/shared/api/waitlist-promotion";

/**
 * reservations への mutation API layer。
 *
 * - toggleCheckin / updateGuestCount: #418 以降は権限つき関数
 *   （admin_set_reservation_checkin / admin_set_reservation_guest_count）を呼ぶ。
 *   更新する列は関数側で絞られ、条件付き UPDATE で多重操作を防ぐ（D3）
 * - cancelByAdmin: status='cancelled' UPDATE。cancelled_at は既存トリガーで自動設定
 *
 * 関連:
 *   openspec/changes/admin-event-detail-screen/specs/admin-event-detail/spec.md
 *   openspec/changes/admin-event-detail-screen/design.md (D3, D4)
 *   openspec/changes/admin-staff-role/specs/role-permissions/spec.md
 */

export type MutationErrorCode =
  | "NETWORK_ERROR"
  | "SERVER_ERROR"
  | "PERMISSION_DENIED"
  | "ALREADY_UPDATED";

export interface MutationError {
  code: MutationErrorCode;
  message: string;
}

function classifyError(error: { code?: string; message: string }): MutationErrorCode {
  if (error.code === "42501" || /permission/i.test(error.message)) {
    return "PERMISSION_DENIED";
  }
  return "SERVER_ERROR";
}

/**
 * チェックイン状態をトグル（権限 reservations.checkin）。
 *
 * - `currentCheckedIn = false` → 未→済: status='attended', checked_in_at=now()
 *   対象は status='reserved' AND checked_in_at IS NULL の行のみ（多重 UPDATE 防御）
 * - `currentCheckedIn = true` → 済→未: status='reserved', checked_in_at=null
 *   対象は status='attended' の行のみ
 *
 * 関数は更新件数を返す。0 件は `ALREADY_UPDATED`（他タブ操作 / 状態不整合）
 */
export async function toggleCheckin(
  reservationId: ReservationId,
  currentCheckedIn: boolean,
): Promise<Result<void, MutationError>> {
  const supabase = getSupabase();

  try {
    const { data, error } = await supabase.rpc("admin_set_reservation_checkin", {
      p_reservation_id: reservationId as unknown as string,
      p_checked_in: !currentCheckedIn,
    });

    if (error) {
      return err({
        code: classifyError(error),
        message: error.message,
      });
    }

    if (data !== 1) {
      return err({
        code: "ALREADY_UPDATED",
        message: `reservation ${reservationId} was already in target state`,
      });
    }

    return ok(undefined);
  } catch (cause) {
    if (cause instanceof TypeError) {
      return err({ code: "NETWORK_ERROR", message: cause.message });
    }
    const message = cause instanceof Error ? cause.message : String(cause);
    return err({ code: "SERVER_ERROR", message });
  }
}

/**
 * admin による同伴者数の更新。
 *
 * `reservations.guest_count` を 0〜5 の範囲で更新（権限 reservations.guest_count.update）。
 * CHECK 制約 (>= 0 AND <= 5) で範囲外は DB 側でも弾かれる。
 */
export async function updateGuestCount(
  reservationId: ReservationId,
  nextCount: number,
): Promise<Result<void, MutationError>> {
  if (nextCount < 0 || nextCount > 5) {
    return err({
      code: "SERVER_ERROR",
      message: `guest_count out of range: ${nextCount}`,
    });
  }
  const supabase = getSupabase();

  try {
    const { error } = await supabase.rpc("admin_set_reservation_guest_count", {
      p_reservation_id: reservationId as unknown as string,
      p_guest_count: nextCount,
    });

    if (error) {
      return err({
        code: classifyError(error),
        message: error.message,
      });
    }

    return ok(undefined);
  } catch (cause) {
    if (cause instanceof TypeError) {
      return err({ code: "NETWORK_ERROR", message: cause.message });
    }
    const message = cause instanceof Error ? cause.message : String(cause);
    return err({ code: "SERVER_ERROR", message });
  }
}

/**
 * admin による予約キャンセル代行。
 *
 * status='cancelled' で UPDATE。cancelled_at はトリガー `set_reservations_cancelled_at`
 * が自動設定する。
 */
export async function cancelByAdmin(
  reservationId: ReservationId,
): Promise<Result<void, MutationError>> {
  const supabase = getSupabase();
  const idStr = reservationId as unknown as string;

  try {
    const { data, error } = await supabase
      .from("reservations")
      .update({ status: "cancelled" })
      .eq("id", idStr)
      .select("event_id");

    if (error) {
      return err({
        code: classifyError(error),
        message: error.message,
      });
    }

    // 枠が空くため、当該イベントのキャンセル待ち繰り上げを fire-and-forget で起動する。
    const eventId = (data?.[0] as { event_id?: string } | undefined)?.event_id;
    if (eventId) {
      try {
        void triggerWaitlistPromotion(eventId);
      } catch {
        // 起動失敗はキャンセル成立を妨げない
      }
    }

    return ok(undefined);
  } catch (cause) {
    if (cause instanceof TypeError) {
      return err({ code: "NETWORK_ERROR", message: cause.message });
    }
    const message = cause instanceof Error ? cause.message : String(cause);
    return err({ code: "SERVER_ERROR", message });
  }
}
