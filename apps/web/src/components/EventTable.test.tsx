import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { TelemetryEvent } from "@incidentiq/contracts";
import { EventTable } from "./EventTable";

const event = (id: string, message: string): TelemetryEvent => ({
  id,
  timestamp: "2026-11-28T10:00:00.000Z",
  service: "payments",
  severity: "error",
  message,
  eventType: "e",
  metadata: {}
});

describe("EventTable", () => {
  it("freezes the list while paused and reports how many events arrived", () => {
    const { rerender } = render(<EventTable events={[event("a", "first")]} full />);
    fireEvent.click(screen.getByRole("button", { name: /pause/i }));
    rerender(<EventTable events={[event("a", "first"), event("b", "second")]} full />);
    expect(screen.queryByText("second")).not.toBeInTheDocument();
    expect(screen.getByText(/paused, 1 new/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /resume/i }));
    expect(screen.getByText("second")).toBeInTheDocument();
  });

  it("expands and highlights a linked event even beyond the row limit", () => {
    Element.prototype.scrollIntoView = vi.fn();
    const events = Array.from({ length: 8 }, (_, index) => event(`e${index}`, `message ${index}`));
    const { container } = render(<EventTable events={events} focusId="e0" />);
    expect(screen.getByText("message 0")).toBeInTheDocument();
    expect(container.querySelector("#event-e0")).toHaveClass("focused");
    expect(screen.getByRole("button", { name: /message 0/ })).toHaveAttribute("aria-expanded", "true");
  });

  it("marks only events the privacy firewall would redact", () => {
    render(<EventTable events={[event("a", "Authorization: Bearer abcdefghijkl"), event("b", "plain timeout")]} />);
    expect(screen.getAllByLabelText(/privacy firewall redacts/)).toHaveLength(1);
  });
});
