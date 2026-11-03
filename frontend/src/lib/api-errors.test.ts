import { describe, expect, it } from "vitest";
import { apiErrorMessage } from "./api-errors";

describe("apiErrorMessage", () => {
  it("formats structured Pydantic validation errors without object coercion", () => {
    const message = apiErrorMessage({ detail: [{
      loc: ["body", "overrides", 1, "replacement", "warnings"],
      msg: "Extra inputs are not permitted",
    }] }, "Could not save changes.");

    expect(message).toBe("overrides.1.replacement.warnings: Extra inputs are not permitted");
    expect(message).not.toContain("[object Object]");
  });

  it("uses string API details directly and falls back for unknown errors", () => {
    expect(apiErrorMessage({ detail: "The requested change is invalid." }, "Fallback")).toBe("The requested change is invalid.");
    expect(apiErrorMessage({ detail: {} }, "Fallback")).toBe("Fallback");
  });
});
