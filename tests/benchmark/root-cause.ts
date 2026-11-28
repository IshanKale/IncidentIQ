export const scenarioExpectations = {
  "database-outage": "database",
  "payment-latency": "payments",
  "payment-config": "payments",
  "dependency-failure": "inventory"
} as const;

export type BenchmarkScenario = keyof typeof scenarioExpectations;

export interface BenchmarkObservation {
  scenario: BenchmarkScenario;
  rankedServices: string[];
  supportingEvidenceIds: string[];
  observedEventIds: string[];
}

export interface BenchmarkScore {
  runs: number;
  topOneCorrect: number;
  topThreeCorrect: number;
  topOneAccuracy: number;
  topThreeAccuracy: number;
  validEvidenceReferences: number;
  totalEvidenceReferences: number;
}

export function scoreRootCauseBenchmark(observations: readonly BenchmarkObservation[]): BenchmarkScore {
  let topOneCorrect = 0;
  let topThreeCorrect = 0;
  let validEvidenceReferences = 0;
  let totalEvidenceReferences = 0;

  for (const observation of observations) {
    const expected = scenarioExpectations[observation.scenario];
    const ranked = observation.rankedServices.map(normalizeService);
    if (ranked[0] === expected) topOneCorrect += 1;
    if (ranked.slice(0, 3).includes(expected)) topThreeCorrect += 1;
    const eventIds = new Set(observation.observedEventIds);
    totalEvidenceReferences += observation.supportingEvidenceIds.length;
    validEvidenceReferences += observation.supportingEvidenceIds.filter((id) => eventIds.has(id)).length;
  }

  const runs = observations.length;
  return {
    runs,
    topOneCorrect,
    topThreeCorrect,
    topOneAccuracy: runs ? topOneCorrect / runs : 0,
    topThreeAccuracy: runs ? topThreeCorrect / runs : 0,
    validEvidenceReferences,
    totalEvidenceReferences
  };
}

function normalizeService(service: string): string {
  const normalized = service.trim().toLowerCase();
  if (["postgres", "postgresql", "db"].includes(normalized)) return "database";
  if (["payment", "payment-service"].includes(normalized)) return "payments";
  if (["inventory-service"].includes(normalized)) return "inventory";
  return normalized;
}
