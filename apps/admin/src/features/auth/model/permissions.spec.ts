import { describe, expect, it } from "vitest";
import { PERMISSIONS, isPermission } from "./permissions";

describe("PERMISSIONS", () => {
  it("DB の permissions seed と同じ 10 キーを持つ (#418)", () => {
    expect([...PERMISSIONS].sort()).toEqual([
      "announcements.copy",
      "events.read",
      "events.write",
      "members.contact.read",
      "members.read",
      "participants.read",
      "reservations.cancel",
      "reservations.checkin",
      "reservations.guest_count.update",
      "roles.assign",
    ]);
  });

  it("isPermission は既知キーのみ true", () => {
    expect(isPermission("events.read")).toBe(true);
    expect(isPermission("events.unknown")).toBe(false);
    expect(isPermission("")).toBe(false);
  });
});
