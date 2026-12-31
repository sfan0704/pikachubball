/**
 * @vitest-environment happy-dom
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { NameCell, PlayerName } from "../../../../client/src/features/report/NameCell";

describe("a player's name in a report table", () => {
  it("is shortened to see and whole to hear", () => {
    render(<PlayerName name="Casey Knoll" />);
    expect(screen.getByText("C. Knoll")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("Casey Knoll")).toHaveClass("sr-only");
  });

  it("is said once when there is nothing to shorten", () => {
    const { container } = render(<NameCell name={<PlayerName name="Knoll" />} />);
    expect(container.textContent).toBe("Knoll");
  });
});
