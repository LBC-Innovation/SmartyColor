// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const updateProject = vi.fn();
vi.mock("@/lib/library/client", () => ({ updateProject: (...args: unknown[]) => updateProject(...args) }));
vi.mock("@/lib/track", () => ({ track: vi.fn() }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user: null }) }));
// The theme examples and editor fetch and animate; this test is about the game choice.
vi.mock("@/components/v2/book-packages/ThemeExamples", () => ({ ThemeExamples: () => null }));
vi.mock("@/components/v2/book-packages/WizardProgress", () => ({ WizardProgress: () => null }));
vi.mock("@/components/v2/book-packages/ThemeEditor", () => ({
  ThemeField: () => null,
  useThemeEditor: () => [
    { text: "", setText: vi.fn(), pick: vi.fn(), saving: false, error: null, setError: vi.fn(), save: vi.fn(), starter: null },
    { current: null },
  ],
}));

import { ThemeStep } from "@/components/v2/book-packages/ThemeStep";

beforeEach(() => {
  updateProject.mockReset();
});
afterEach(cleanup);

describe("ThemeStep", () => {
  // Regression (Dec 2026): the wizard saved the difficulty to the server only, so the studio kept
  // "no game" in memory and checkout sent books without their Seek & Find pages.
  it("tells the studio about the saved Seek & Find difficulty before leaving", async () => {
    const saved = { difficulty: "challenging", title: null, locked: false };
    updateProject.mockResolvedValue({ data: { id: "album-1", seek: saved }, error: null });
    const onSeekSaved = vi.fn();
    const onDone = vi.fn();
    render(<ThemeStep albumId="album-1" initialTheme={null} onSeekSaved={onSeekSaved} onDone={onDone} />);

    fireEvent.click(screen.getByRole("radio", { name: /Challenging/ }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    await waitFor(() => expect(onDone).toHaveBeenCalledWith(false));
    expect(updateProject).toHaveBeenCalledWith("album-1", { seekDifficulty: "challenging" });
    expect(onSeekSaved).toHaveBeenCalledWith(saved);
    expect(onSeekSaved.mock.invocationCallOrder[0]).toBeLessThan(onDone.mock.invocationCallOrder[0]);
  });

  it("doesn't report a game that failed to save", async () => {
    updateProject.mockResolvedValue({ data: null, error: { message: "nope" } });
    const onSeekSaved = vi.fn();
    const onDone = vi.fn();
    render(<ThemeStep albumId="album-1" initialTheme={null} onSeekSaved={onSeekSaved} onDone={onDone} />);

    fireEvent.click(screen.getByRole("radio", { name: /Challenging/ }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    await screen.findByText("nope");
    expect(onSeekSaved).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });
});
