import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const useQuery = vi.fn();
vi.mock("convex/react", () => ({ useQuery: (...args: unknown[]) => useQuery(...args) }));

import { PublicToolBrowser } from "@/components/public/public-tool-browser";

describe("PublicToolBrowser", () => {
  beforeEach(() => useQuery.mockReset());

  it("shows a loading state while the query is pending", () => {
    useQuery.mockReturnValue(undefined);
    render(<PublicToolBrowser />);
    expect(screen.getByLabelText("Loading tools")).toHaveAttribute("aria-busy", "true");
  });

  it("renders only name and category, even if extra fields leak into the data", () => {
    useQuery.mockReturnValue([
      // Extra fields simulate a backend regression; the UI must not render them.
      { name: "Cordless drill", category: "Power Tools", ownerEmail: "owner@example.com", ownerName: "Maya Owner" },
      { name: "Camping stove", category: "Camping" },
    ]);
    render(<PublicToolBrowser />);
    const list = screen.getByTestId("public-tool-list");
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(within(list).getByText("Cordless drill")).toBeInTheDocument();
    expect(within(list).getByText("Power Tools")).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("owner@example.com");
    expect(document.body.textContent).not.toContain("Maya Owner");
  });

  it("passes the selected category to the query and marks the filter pressed", async () => {
    useQuery.mockReturnValue([]);
    render(<PublicToolBrowser />);
    expect(useQuery).toHaveBeenLastCalledWith(expect.anything(), { category: undefined });

    await userEvent.click(screen.getByRole("button", { name: "Garden" }));
    expect(useQuery).toHaveBeenLastCalledWith(expect.anything(), { category: "Garden" });
    expect(screen.getByRole("button", { name: "Garden" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("No garden tools yet")).toBeInTheDocument();
  });
});
