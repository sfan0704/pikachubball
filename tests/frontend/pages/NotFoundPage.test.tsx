/**
 * @vitest-environment happy-dom
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { describe, expect, it } from "vitest";
import NotFound from "../../../client/src/pages/NotFoundPage";

describe("NotFoundPage", () => {
  it("says in plain words that the page doesn't exist", () => {
    render(<NotFound />);

    expect(screen.getByRole("heading", { name: "This page doesn't exist" })).toBeInTheDocument();
    expect(screen.queryByText(/router/i)).not.toBeInTheDocument();
  });

  it("links back to the app's opening address", async () => {
    const location = memoryLocation({ path: "/nope", record: true });
    render(
      <Router hook={location.hook}>
        <NotFound />
      </Router>
    );

    await userEvent.click(screen.getByRole("link", { name: "Go to Matchup" }));

    expect(location.history).toEqual(["/nope", "/"]);
  });
});
