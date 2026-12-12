import { describe, expect, it } from "vitest";

import { normalizeBaseUrl } from "../src/auth.ts";

describe("resource/issuer URL config", () => {
  it("normalizes the configured base URL and rejects bad values", () => {
    expect(
      normalizeBaseUrl("https://learn-mcp-step-04.example.workers.dev/"),
    ).toBe("https://learn-mcp-step-04.example.workers.dev");

    expect(() => normalizeBaseUrl("")).toThrow(/BETTER_AUTH_URL/);
    expect(() => normalizeBaseUrl("not-a-url")).toThrow(/BETTER_AUTH_URL/);
    expect(() => normalizeBaseUrl("ftp://example.com")).toThrow(/http\(s\)/);
  });
});
