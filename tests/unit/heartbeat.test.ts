import { describe, expect, it, vi } from "vitest";
import { pingHeartbeat } from "@/lib/reports/heartbeat";

describe("the heartbeat after a scheduled run", () => {
  it("does nothing unless an https address is set", async () => {
    const send = vi.fn();
    expect(await pingHeartbeat(undefined, send)).toBe(false);
    expect(await pingHeartbeat("  ", send)).toBe(false);
    expect(await pingHeartbeat("http://invented.example/ping", send)).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it("pings the address, and a failure never breaks the run", async () => {
    const send = vi.fn().mockResolvedValueOnce({ ok: true }).mockRejectedValueOnce(new Error("down"));
    expect(await pingHeartbeat("https://invented.example/ping", send)).toBe(true);
    expect(send.mock.calls[0][0]).toBe("https://invented.example/ping");
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    expect(await pingHeartbeat("https://invented.example/ping", send)).toBe(false);
  });
});
