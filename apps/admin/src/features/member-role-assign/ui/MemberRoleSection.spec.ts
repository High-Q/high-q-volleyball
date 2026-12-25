import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ok, err, unsafeMemberId } from "@high-q/shared";

/**
 * MemberRoleSection のコンポーネントテスト (#418)。
 * 4 状態・管理者で非表示・確認ダイアログ経由の任命 / 解除を確認する。
 */

const { fetchStateMock, assignMock, revokeMock, toastMock } = vi.hoisted(() => ({
  fetchStateMock: vi.fn(),
  assignMock: vi.fn(),
  revokeMock: vi.fn(),
  toastMock: vi.fn(),
}));

vi.mock("@/entities/member", () => ({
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
let wrapper: VueWrapper | null = null;

function mountSection() {
  wrapper = mount(MemberRoleSection, {
    props: { memberId: MEMBER, memberName: "山田 太郎", adminMemberId: ADMIN },
    attachTo: document.body,
  });
  return wrapper;
}

beforeEach(() => {
  vi.clearAllMocks();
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

  it("割り当てなしは「運営ロールはありません」と任命ボタン", async () => {
    fetchStateMock.mockResolvedValue(ok({ isAdmin: false, roleKeys: [] }));
    const w = mountSection();
    await flushPromises();
    expect(w.text()).toContain("運営ロールはありません");
    expect(
      w.find('[data-testid="member-role-assign"]').attributes("aria-label"),
    ).toBe("山田 太郎 を副幹事に任命");
  });

  it("副幹事は Badge と解除ボタン", async () => {
    fetchStateMock.mockResolvedValue(ok({ isAdmin: false, roleKeys: ["staff"] }));
    const w = mountSection();
    await flushPromises();
    expect(w.find('[data-testid="member-role-staff"]').text()).toContain("副幹事");
    expect(w.find('[data-testid="member-role-revoke"]').exists()).toBe(true);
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
    fetchStateMock.mockResolvedValue(ok({ isAdmin: true, roleKeys: [] }));
    const w = mountSection();
    await flushPromises();
    expect(w.find('[data-testid="member-role-section"]').exists()).toBe(false);
  });
});

describe("MemberRoleSection — 任命・解除", () => {
  it("任命ボタン → 確認ダイアログで確定すると任命され roleChanged を emit", async () => {
    fetchStateMock.mockResolvedValue(ok({ isAdmin: false, roleKeys: [] }));
    assignMock.mockResolvedValue(ok(undefined));
    const w = mountSection();
    await flushPromises();

    await w.find('[data-testid="member-role-assign"]').trigger("click");
    await flushPromises();
    const dialog = document.body.querySelector('[role="alertdialog"]');
    expect(dialog?.textContent).toContain("山田 太郎 さんを副幹事にします");

    (document.body.querySelector('[data-testid="member-role-confirm"]') as HTMLButtonElement).click();
    await flushPromises();

    expect(assignMock).toHaveBeenCalledWith(MEMBER, "staff", ADMIN);
    expect(w.emitted("roleChanged")).toHaveLength(1);
    expect(w.find('[data-testid="member-role-staff"]').exists()).toBe(true);
  });

  it("確認ダイアログでキャンセルすると何も変わらない", async () => {
    fetchStateMock.mockResolvedValue(ok({ isAdmin: false, roleKeys: ["staff"] }));
    const w = mountSection();
    await flushPromises();

    await w.find('[data-testid="member-role-revoke"]').trigger("click");
    await flushPromises();
    const cancel = Array.from(
      document.body.querySelectorAll('[role="alertdialog"] button'),
    ).find((b) => b.textContent?.trim() === "キャンセル") as HTMLButtonElement;
    cancel.click();
    await flushPromises();

    expect(revokeMock).not.toHaveBeenCalled();
    expect(w.emitted("roleChanged")).toBeUndefined();
  });
});
