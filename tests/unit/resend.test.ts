import { describe, expect, it } from "vitest";
import { deliveryOf } from "../../src/lib/reports/delivery";
import { emailSettings, mayEmail, sendOutcome } from "../../src/lib/resend/rules";

const env = {
  RESEND_API_KEY: "re_x",
  EMAIL_FROM: "a@b.example",
  REPORT_SENDING_SECRET: "x".repeat(32),
};

describe("email settings", () => {
  it("is off without a key, a sender and a long enough sending secret", () => {
    expect(emailSettings({ ...env, REPORT_SENDING_SECRET: "short" })).toBeNull();
    expect(emailSettings({})).toBeNull();
    expect(emailSettings({ RESEND_API_KEY: "re_x" })).toBeNull();
  });

  it("writes only to allowed addresses outside production", () => {
    for (const VERCEL_ENV of [undefined, "preview", "development"]) {
      const settings = emailSettings({
        ...env,
        VERCEL_ENV,
        EMAIL_ALLOW_LIST: "Me@Example.com, @own.example",
      })!;
      expect(mayEmail(settings, "me@example.com")).toBe(true);
      expect(mayEmail(settings, "anyone@own.example")).toBe(true);
      expect(mayEmail(settings, "customer@example.com")).toBe(false);
      expect(mayEmail(settings, "x@notown.example")).toBe(false);
    }
    expect(mayEmail(emailSettings(env)!, "customer@example.com")).toBe(false);
    expect(mayEmail(emailSettings({ ...env, VERCEL_ENV: "production" })!, "c@example.com")).toBe(true);
  });

  it("only sends to the provider or to this machine", () => {
    expect(emailSettings({ ...env, RESEND_BASE_URL: "https://elsewhere.example" })).toBeNull();
    expect(emailSettings({ ...env, RESEND_BASE_URL: "http://127.0.0.1.evil.example" })).toBeNull();
    expect(emailSettings({ ...env, RESEND_BASE_URL: "http://127.0.0.1:3199" })!.unrestricted).toBe(true);
  });
});

describe("what the provider's answer means", () => {
  const failed = (statusCode: number | null) =>
    sendOutcome({ data: null, error: { statusCode, message: "no" } }).kind;

  it("is accepted only with an id", () => {
    expect(sendOutcome({ data: { id: "e1" }, error: null })).toEqual({ kind: "accepted", id: "e1" });
    expect(sendOutcome({ data: {}, error: null }).kind).toBe("unknown");
  });

  it("is in doubt whenever the email may have been taken", () => {
    for (const status of [null, 409, 500, 502, 503]) expect(failed(status)).toBe("unknown");
    for (const status of [400, 401, 403, 422, 429]) expect(failed(status)).toBe("rejected");
  });
});

describe("how a sent report fared", () => {
  it("takes the worst news, in any order of arrival", () => {
    expect(deliveryOf([])).toBe("accepted");
    expect(deliveryOf(["delayed", "delivered"])).toBe("delivered");
    expect(deliveryOf(["bounced", "delivered"])).toBe("bounced");
    expect(deliveryOf(["delivered", "complained"])).toBe("complained");
  });
});
