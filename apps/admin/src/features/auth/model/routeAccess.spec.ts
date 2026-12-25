import { describe, expect, it } from "vitest";
import { canAccessRoute } from "./routeAccess";
import type { Permission } from "./permissions";

const admin = { isAdmin: true, permissions: new Set<Permission>() };
const staff = {
  isAdmin: false,
  permissions: new Set<Permission>(["events.read"]),
};
const member = { isAdmin: false, permissions: new Set<Permission>() };
const unknown = { isAdmin: null, permissions: null };

describe("canAccessRoute (#418)", () => {
  it("public ルートは誰でも可", () => {
    expect(canAccessRoute({ public: true }, member)).toBe(true);
    expect(canAccessRoute({ public: true }, unknown)).toBe(true);
  });

  it("権限を宣言したルートはその権限を持てば可", () => {
    const meta = { permission: "events.read" as const };
    expect(canAccessRoute(meta, staff)).toBe(true);
    expect(canAccessRoute(meta, admin)).toBe(true);
    expect(canAccessRoute(meta, member)).toBe(false);
  });

  it("権限を宣言しないルートは管理者専用 (fail-closed)", () => {
    expect(canAccessRoute({}, admin)).toBe(true);
    expect(canAccessRoute({}, staff)).toBe(false);
    expect(canAccessRoute(undefined, staff)).toBe(false);
    expect(canAccessRoute({}, unknown)).toBe(false);
  });
});
