import { describe, expect, it } from "vitest";
import { resolveHomeRouteName } from "./homeRoute";
import type { Permission } from "./permissions";

function access(isAdmin: boolean | null, permissions: Permission[] | null) {
  return {
    isAdmin,
    permissions: permissions === null ? null : new Set<Permission>(permissions),
  };
}

describe("resolveHomeRouteName (#418)", () => {
  it("管理者はダッシュボード", () => {
    expect(resolveHomeRouteName(access(true, []))).toBe("dashboard");
  });

  it("events.read を持つ副幹事はイベント一覧", () => {
    expect(
      resolveHomeRouteName(access(false, ["events.read", "participants.read"])),
    ).toBe("events");
  });

  it("入れる画面が無ければ null", () => {
    expect(resolveHomeRouteName(access(false, []))).toBeNull();
    expect(resolveHomeRouteName(access(false, ["participants.read"]))).toBeNull();
  });

  it("未判定 (null) も null", () => {
    expect(resolveHomeRouteName(access(null, null))).toBeNull();
  });
});
