export interface PrivacyPolicy {
  customerIdentifiers?: string[];
  redactEmails?: boolean;
}

export interface Redaction {
  type: RedactionType;
  placeholder: string;
  original: string;
}

export interface SanitizationResult {
  original: string;
  sanitized: string;
  redactedCount: number;
  redactions: Redaction[];
  safeForCloud: boolean;
}

type RedactionType = "PRIVATE_KEY" | "CONNECTION" | "TOKEN" | "SECRET" | "EMAIL" | "CUSTOMER_ID";

const PATTERNS: ReadonlyArray<{ type: RedactionType; expression: RegExp }> = [
  { type: "PRIVATE_KEY", expression: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/gu },
  { type: "CONNECTION", expression: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s"'<>]+/giu },
  { type: "TOKEN", expression: /\b(?:authorization\s*[:=]\s*)?bearer\s+[A-Za-z0-9._~+/=-]{8,}/giu },
  { type: "TOKEN", expression: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/gu },
  { type: "SECRET", expression: /\b(?:api[_-]?key|access[_-]?key|client[_-]?secret|password|passwd|pwd|database_password)\s*[:=]\s*["']?[^\s,"'};]{4,}["']?/giu },
  { type: "TOKEN", expression: /\b(?:AIza[0-9A-Za-z_-]{20,}|gh[opsu]_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9_-]{20,})\b/gu },
  { type: "EMAIL", expression: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/giu }
];

const RESIDUAL_HIGH_RISK = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/iu,
  /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s"'<>]+/iu,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/u,
  /\b(?:authorization\s*[:=]\s*)?bearer\s+[A-Za-z0-9._~+/=-]{8,}/iu
];

export class DeterministicPrivacyFirewall {
  private readonly placeholders = new Map<string, string>();
  private readonly counters = new Map<RedactionType, number>();
  private readonly policy: Required<PrivacyPolicy>;

  constructor(policy: PrivacyPolicy = {}) {
    this.policy = {
      customerIdentifiers: policy.customerIdentifiers ?? [],
      redactEmails: policy.redactEmails ?? true
    };
  }

  sanitize(input: string): SanitizationResult {
    let sanitized = input;
    const redactions: Redaction[] = [];
    const patterns = this.policy.redactEmails ? PATTERNS : PATTERNS.filter(({ type }) => type !== "EMAIL");

    for (const { type, expression } of patterns) {
      sanitized = sanitized.replace(expression, (original) => this.replace(original, type, redactions));
    }
    for (const identifier of this.policy.customerIdentifiers.filter((value) => value.length >= 3)) {
      sanitized = sanitized.replace(new RegExp(escapeRegExp(identifier), "gu"), (original) => this.replace(original, "CUSTOMER_ID", redactions));
    }

    return {
      original: input,
      sanitized,
      redactedCount: redactions.length,
      redactions,
      safeForCloud: !RESIDUAL_HIGH_RISK.some((pattern) => pattern.test(sanitized))
    };
  }

  preview(input: string): Pick<SanitizationResult, "original" | "sanitized" | "redactedCount" | "safeForCloud"> {
    const { original, sanitized, redactedCount, safeForCloud } = this.sanitize(input);
    return { original, sanitized, redactedCount, safeForCloud };
  }

  private replace(original: string, type: RedactionType, redactions: Redaction[]): string {
    const key = `${type}\0${original}`;
    let placeholder = this.placeholders.get(key);
    if (!placeholder) {
      const next = (this.counters.get(type) ?? 0) + 1;
      this.counters.set(type, next);
      placeholder = `[REDACTED_${type}_${next}]`;
      this.placeholders.set(key, placeholder);
    }
    redactions.push({ type, placeholder, original });
    return placeholder;
  }
}

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}
