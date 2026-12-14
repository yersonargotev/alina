import { describe, expect, it, mock } from "bun:test";

const getUser = mock();
const getRoleHomePath = mock((role: string) => `/${role}`);

mock.module("@/functions/get-user", () => ({
  getUser,
}));

mock.module("@/lib/role-navigation", () => ({
  getRoleHomePath,
}));

const { createRoleGuard } = await import("./role-guard");

describe("createRoleGuard", () => {
  it("allows admin users when the route requires admin", async () => {
    const session = {
      user: {
        id: "user-1",
        role: "admin",
      },
    };
    getUser.mockResolvedValueOnce(session);

    const result = await createRoleGuard(["admin"])();

    expect(result.userRole).toBe("admin");
    expect(result.session).toBeDefined();
    expect((result.session.user as { id: string }).id).toBe("user-1");
  });

  it("redirects to login when the server rejects the session", async () => {
    getUser.mockRejectedValueOnce(new Error("Unauthorized"));

    await expect(createRoleGuard(["admin"])()).rejects.toMatchObject({
      options: {
        statusCode: 307,
        to: "/login",
      },
    });
  });

  it("redirects non-admin users to their role home", async () => {
    getUser.mockResolvedValueOnce({
      user: {
        id: "user-2",
        role: "mesera",
      },
    });

    await expect(createRoleGuard(["admin"])()).rejects.toMatchObject({
      options: {
        statusCode: 307,
        to: "/mesera",
      },
    });

    expect(getRoleHomePath).toHaveBeenCalledWith("mesera");
  });
});
