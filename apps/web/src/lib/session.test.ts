import { describe, expect, it, mock } from "bun:test";

const getUser = mock();

mock.module("@/functions/get-user", () => ({
  getUser,
}));

const { requireSession } = await import("./session");

describe("requireSession", () => {
  it("returns the session the server reports", async () => {
    const session = { user: { id: "user-1", role: "caja" } };
    getUser.mockResolvedValueOnce(session);

    const result: unknown = await requireSession();
    expect(result).toBe(session);
  });

  it("redirects to login when the server rejects the caller as unauthorized", async () => {
    getUser.mockRejectedValueOnce(new Error("Unauthorized"));

    await expect(requireSession()).rejects.toMatchObject({
      options: {
        statusCode: 307,
        to: "/login",
      },
    });
  });

  it("surfaces a failed session lookup instead of treating it as logged out", async () => {
    const failure = new Error("Session lookup failed");
    getUser.mockRejectedValueOnce(failure);

    await expect(requireSession()).rejects.toBe(failure);
  });
});
