import { describe, expect, it, vi } from "vitest";
import { navigateHome } from "./navigateHome";
import type { Permission } from "./permissions";

function makeSession(isAdmin: boolean | null, permissions: Permission[] | null) {
  return {
    isAdmin: { value: isAdmin },
    permissions: {
      value: permissions === null ? null : new Set<Permission>(permissions),
    },
    signOut: vi.fn().mockResolvedValue(undefined),
  };
}

describe("navigateHome (#418)", () => {
  it("管理者は dashboard へ replace", async () => {
    const router = { replace: vi.fn() };
    const session = makeSession(true, []);
    await navigateHome(router, session);
    expect(router.replace).toHaveBeenCalledWith({ name: "dashboard" });
    expect(session.signOut).not.toHaveBeenCalled();
  });

  it("副幹事は events へ replace", async () => {
    const router = { replace: vi.fn() };
    const session = makeSession(false, ["events.read"]);
    await navigateHome(router, session);
    expect(router.replace).toHaveBeenCalledWith({ name: "events" });
  });

  it("入れる画面が無ければサインアウトして not-admin", async () => {
    const router = { replace: vi.fn() };
    const session = makeSession(false, []);
    await navigateHome(router, session);
    expect(session.signOut).toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith({
      name: "login",
      query: { reason: "not-admin" },
    });
  });
});
