import { describe, expect, it } from "vitest";
import { ineligibilityText, isIneligibility } from "@/lib/matching/eligibility";
import { specialtyFor } from "@/lib/domain";

// The rules themselves are in the database: tests/integration/matching.test.ts.
describe("matching", () => {
  it("names the specialty a company lacks", () => {
    expect(ineligibilityText("wrong_specialty", "dental_office")).toBe("Doesn't do medical cleaning");
    expect(ineligibilityText("wrong_specialty", "business_center")).toBe(
      "Doesn't do general office cleaning",
    );
  });

  it("has words for each refusal and knows nothing else is one", () => {
    expect(ineligibilityText("outside_service_area", "medical_office")).toBe("Outside service area");
    expect(ineligibilityText("subscription_paused", "medical_office")).toBe("Subscription is paused");
    expect(isIneligibility("lead_full")).toBe(true);
    expect(isIneligibility("stale")).toBe(false);
    expect(isIneligibility("toString")).toBe(false);
  });

  it("sends medical and dental to medical cleaners, the rest to office cleaners", () => {
    expect(specialtyFor("medical_office")).toBe("medical");
    expect(specialtyFor("dental_office")).toBe("medical");
    expect(specialtyFor("professional_office")).toBe("office");
    expect(specialtyFor("business_center")).toBe("office");
  });
});
