/**
 * 参加者表で出し分ける操作・項目（#418）。
 *
 * 呼び出し側（EventParticipantsWidget）が権限キーから組み立てて渡す。
 * 権限が無い項目は描画しない / 読み取り表示にする。
 *
 * 関連: openspec/changes/admin-staff-role/specs/admin-event-detail/spec.md
 */
export interface ParticipantAbilities {
  /** メール列（members.contact.read） */
  readonly contact: boolean;
  /** 氏名から会員詳細シートを開く（members.read） */
  readonly memberDetail: boolean;
  /** キャンセル代行（reservations.cancel） */
  readonly cancel: boolean;
  /** チェックイン切替（reservations.checkin）。無ければ「済 / 未」を読み取り表示 */
  readonly checkin: boolean;
  /** 同伴数の増減（reservations.guest_count.update）。無ければ数値を読み取り表示 */
  readonly guestCount: boolean;
}
