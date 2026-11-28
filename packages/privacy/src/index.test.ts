import { describe, expect, it } from "vitest";
import { DeterministicPrivacyFirewall } from "./index.js";

describe("DeterministicPrivacyFirewall", () => {
  it("redacts common credentials and contact data", () => {
    const firewall = new DeterministicPrivacyFirewall();
    const result = firewall.sanitize([
      "Authorization: Bearer super-secret-token-value",
      "DATABASE_PASSWORD=hunter22",
      "postgres://admin:pass@database:5432/orders",
      "contact=user@example.com"
    ].join("\n"));
    expect(result.sanitized).not.toContain("super-secret-token-value");
    expect(result.sanitized).not.toContain("hunter22");
    expect(result.sanitized).not.toContain("admin:pass");
    expect(result.sanitized).not.toContain("user@example.com");
    expect(result.redactedCount).toBe(4);
    expect(result.safeForCloud).toBe(true);
  });

  it("uses stable placeholders across correlated entries", () => {
    const firewall = new DeterministicPrivacyFirewall();
    const first = firewall.sanitize("email=owner@example.com");
    const second = firewall.sanitize("actor owner@example.com failed login");
    expect(first.redactions[0]?.placeholder).toBe(second.redactions[0]?.placeholder);
  });

  it("redacts configured customer identifiers literally", () => {
    const firewall = new DeterministicPrivacyFirewall({ customerIdentifiers: ["tenant.+42"] });
    const result = firewall.sanitize("tenant.+42 failed; tenantXX42 unaffected");
    expect(result.sanitized).toContain("[REDACTED_CUSTOMER_ID_1]");
    expect(result.sanitized).toContain("tenantXX42");
  });

  it("fails closed for malformed private keys", () => {
    const firewall = new DeterministicPrivacyFirewall();
    const result = firewall.sanitize("-----BEGIN PRIVATE KEY-----\nunterminated-secret");
    expect(result.safeForCloud).toBe(false);
  });
});
