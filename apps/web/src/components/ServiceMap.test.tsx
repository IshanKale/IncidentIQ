import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { demoServices } from "../data/demo";
import { ServiceMap } from "./ServiceMap";

describe("ServiceMap", () => {
  it("renders configured services and truthful dependency label", () => {
    render(<ServiceMap services={demoServices()}/>);
    expect(screen.getByRole("img", { name: /service dependency graph/i })).toBeInTheDocument();
    expect(screen.getByText(/arrows point to dependencies/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /PostgreSQL: healthy/i })).toBeInTheDocument();
  });
});
