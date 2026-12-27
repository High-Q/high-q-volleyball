import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ok, err, unsafeMemberId } from "@high-q/shared";

/**
 * MemberRoleSection のコンポーネントテスト (#418)。
 * 4 状態・管理者で非表示・ロール一覧のチェックボックス・確認ダイアログ経由の付け外しを確認する。
 */

const { fetchRolesMock, fetchStateMock, assignMock, revokeMock, toastMock } =
  vi.hoisted(() => ({
    fetchRolesMock: vi.fn(),
    fetchStateMock: vi.fn(),
    assignMock: vi.fn(),
    revokeMock: vi.fn(),
    toastMock: vi.fn(),
  }));

vi.mock("@/entities/member", () => ({
  fetchAssignableRoles: fetchRolesMock,
  fetchMemberRoleState: fetchStateMock,
  assignMemberRole: assignMock,
  revokeMemberRole: revokeMock,
}));

vi.mock("@/shared/ui/useToast", () => ({
  useToast: () => ({ toast: toastMock, toasts: { value: [] }, dismiss: vi.fn() }),
}));

import MemberRoleSection from "./MemberRoleSection.vue";

const MEMBER = unsafeMemberId("11111111-1111-4111-8111-111111111111");
const ADMIN = unsafeMemberId("22222222-2222-4222-8222-222222222222");
const ROLES = [
  { id: "role-staff", key: "staff", name: "副幹事", description: "イベントの閲覧・参加者の確認" },
  { id: "role-treasurer", key: "treasurer", name: "会計", description: "会費の確認" },
];
let wrapper: VueWrapper | null = null;

function mountSection() {
  wrapper = mount(MemberRoleSection, {
    props: { memberId: MEMBER, memberName: "山田 太郎", adminMemberId: ADMIN },
    attachTo: document.body,
  });
  return wrapper;
}

function checkbox(w: VueWrapper, key: string) {
  return w.find(`[data-testid="member-role-checkbox-${key}"]`);
}

function confirmButton(): HTMLButtonElement {
  return document.body.querySelector('[data-testid="member-role-confirm"]') as HTMLButtonElement;
}

beforeEach(() => {
  vi.clearAllMocks();
  fetchRolesMock.mockResolvedValue(ok(ROLES));
  fetchStateMock.mockResolvedValue(ok({ isAdmin: false, roleIds: ["role-staff"] }));
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  document.body.innerHTML = "";
});

describe("MemberRoleSection — 状態", () => {
  it("取得中は Skeleton", () => {
    fetchStateMock.mockReturnValue(new Promise(() => {}));
    const w = mountSection();
    expect(w.find('[data-testid="member-role-loading"]').exists()).toBe(true);
  });

  it("roles 表のロールを説明つきのチェックボックス一覧で出し、割り当て済みにチェックが付く", async () => {
    const w = mountSection();
    await flushPromises();
    const text = w.find('[data-testid="member-role-list"]').text();
    expect(text).toContain("副幹事");
    expect(text).toContain("イベントの閲覧・参加者の確認");
    expect(text).toContain("会計");
    expect(checkbox(w, "staff").attributes("data-state")).toBe("checked");
    expect(checkbox(w, "treasurer").attributes("data-state")).toBe("unchecked");
  });

  it("ロールが 0 件なら案内文", async () => {
    fetchRolesMock.mockResolvedValue(ok([]));
    const w = mountSection();
    await flushPromises();
    expect(w.find('[data-testid="member-role-empty"]').text()).toContain(
      "設定できる運営ロールがありません",
    );
  });

  it("取得失敗はエラー表示と再読み込み", async () => {
    fetchStateMock.mockResolvedValue(err({ code: "SERVER_ERROR", message: "x" }));
    const w = mountSection();
    await flushPromises();
    const error = w.find('[data-testid="member-role-error"]');
    expect(error.attributes("role")).toBe("alert");
    expect(error.text()).toContain("再読み込み");
  });

  it("対象が管理者ならセクションを描画しない", async () => {
    fetchStateMock.mockResolvedValue(ok({ isAdmin: true, roleIds: [] }));
    const w = mountSection();
    await flushPromises();
    expect(w.find('[data-testid="member-role-section"]').exists()).toBe(false);
  });
});

describe("MemberRoleSection — 付け外し", () => {
  it("未割り当てのロールを押す → 確認ダイアログで確定すると任命され roleChanged を emit", async () => {
    assignMock.mockResolvedValue(ok(undefined));
    const w = mountSection();
    await flushPromises();

    await checkbox(w, "treasurer").trigger("click");
    await flushPromises();
    const dialog = document.body.querySelector('[role="alertdialog"]');
    expect(dialog?.textContent).toContain("山田 太郎 さんを会計にします");
    expect(dialog?.textContent).toContain("会費の確認");

    confirmButton().click();
    await flushPromises();

    expect(assignMock).toHaveBeenCalledWith(MEMBER, "role-treasurer", ADMIN);
    expect(w.emitted("roleChanged")).toHaveLength(1);
    // 既存の副幹事は残ったまま、会計が加わる（複数ロール）
    expect(checkbox(w, "staff").attributes("data-state")).toBe("checked");
    expect(checkbox(w, "treasurer").attributes("data-state")).toBe("checked");
  });

  it("割り当て済みのロールを押す → 確定で解除", async () => {
    revokeMock.mockResolvedValue(ok(undefined));
    const w = mountSection();
    await flushPromises();

    await checkbox(w, "staff").trigger("click");
    await flushPromises();
    expect(document.body.querySelector('[role="alertdialog"]')?.textContent).toContain(
      "山田 太郎 さんの副幹事を解除します",
    );
    confirmButton().click();
    await flushPromises();

    expect(revokeMock).toHaveBeenCalledWith(MEMBER, "role-staff");
    expect(checkbox(w, "staff").attributes("data-state")).toBe("unchecked");
  });

  it("確認ダイアログでキャンセルするとチェック状態も割り当ても変わらない", async () => {
    const w = mountSection();
    await flushPromises();

    await checkbox(w, "treasurer").trigger("click");
    await flushPromises();
    const cancel = Array.from(
      document.body.querySelectorAll('[role="alertdialog"] button'),
    ).find((b) => b.textContent?.trim() === "キャンセル") as HTMLButtonElement;
    cancel.click();
    await flushPromises();

    expect(assignMock).not.toHaveBeenCalled();
    expect(w.emitted("roleChanged")).toBeUndefined();
    expect(checkbox(w, "treasurer").attributes("data-state")).toBe("unchecked");
  });
});
