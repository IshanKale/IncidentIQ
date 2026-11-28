import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Service } from "@incidentiq/contracts";
import { demoServices } from "../data/demo";
import { layoutServices, ServiceMap } from "./ServiceMap";

const service = (id: string, dependencies: string[], health: Service["health"] = "healthy"): Service => ({
  id,
  name: id,
  health,
  dependencies,
  lastSeen: "2026-11-28T10:00:00.000Z"
});

describe("ServiceMap", () => {
  it("renders configured services and truthful dependency label", () => {
    render(<ServiceMap services={demoServices()} />);
    expect(screen.getByRole("img", { name: /service dependency graph/i })).toBeInTheDocument();
    expect(screen.getByText(/arrows point to dependencies/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /PostgreSQL: healthy/i })).toBeInTheDocument();
  });

  it("places each service right of everything that calls it", () => {
    const { positions } = layoutServices(demoServices());
    const x = (id: string) => positions.get(id)?.x ?? Number.NaN;
    expect(x("gateway")).toBeLessThan(x("orders"));
    expect(x("orders")).toBeLessThan(x("payments"));
    expect(x("payments")).toBe(x("inventory"));
    expect(x("inventory")).toBeLessThan(x("database"));
  });

  it("lays out services it has never seen and survives dependency cycles", () => {
    const services = [service("edge", ["search"]), service("search", ["cache", "edge"]), service("cache", [], "unknown")];
    const { positions } = layoutServices(services);
    expect(positions.size).toBe(3);
    render(<ServiceMap services={services} />);
    expect(screen.getByRole("button", { name: "cache: unknown" })).toBeInTheDocument();
  });
});
