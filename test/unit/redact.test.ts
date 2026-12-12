import { describe, it, expect } from "vitest";
import { redact } from "../../src/core/index.js";

describe("redact", () => {
  it("redacts common secret formats", () => {
    const cases: [string, string][] = [
      ["aws", "key=AKIAIOSFODNN7EXAMPLE here"],
      ["github", "token ghp_" + "a".repeat(36)],
      ["openai", "sk-" + "A1b2C3d4E5f6G7h8I9j0K1l2"],
      ["anthropic", "sk-ant-api03-" + "abcDEF123_-".repeat(4)],
      ["jwt", "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U"],
      ["private key", "-----BEGIN RSA PRIVATE KEY-----\nMIIEow\n-----END RSA PRIVATE KEY-----"],
      ["url creds", "postgres://admin:s3cretPass@db.example.com:5432/app"],
      ["env", "DATABASE_PASSWORD=hunter2hunter2"],
      ["bearer", "Authorization: Bearer abcdefghijklmnop1234567890"],
    ];
    for (const [name, input] of cases) {
      const { text, report } = redact(input);
      expect(report.total, name).toBeGreaterThan(0);
      expect(text, name).toContain("[REDACTED");
    }
  });
  it("keeps the variable name and url host when redacting", () => {
    expect(redact("API_KEY=abcd1234efgh5678").text).toMatch(/API_KEY=\[REDACTED:secret\]/);
    expect(redact("postgres://u:pw12345@host/db").text).toContain("@host/db");
  });
  it("does not redact normal code, paths, hashes, uuids", () => {
    const safe = [
      "const result = computeTotalPriceForAllItems(items)",
      "/usr/local/lib/node_modules/some-package/index.js",
      "commit 3f786850e387550fdab836ed7e6dc881de23001b",
      "id 123e4567-e89b-12d3-a456-426614174000",
      "src/components/UserProfileSettingsPanel.tsx line 42",
    ];
    for (const s of safe) expect(redact(s).text, s).toBe(s);
  });
  it("flags high-entropy tokens", () => {
    const { text, report } = redact("secret blob: aZ9xQ2mP7rT4vW1yB6nC3dF8gH5jK0lM");
    expect(text).toContain("[REDACTED:high-entropy]");
    expect(report.findings.some((f) => f.type === "high-entropy")).toBe(true);
  });
  it("is idempotent", () => {
    const once = redact("AKIAIOSFODNN7EXAMPLE and password=abcdef123456").text;
    expect(redact(once).text).toBe(once);
  });
  it("handles empty and huge input", () => {
    expect(redact("").text).toBe("");
    const big = "word ".repeat(200_000);
    expect(redact(big).text.length).toBe(big.length);
  });
});
