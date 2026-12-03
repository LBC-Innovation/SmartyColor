// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user: { displayName: "Sam", email: "sam@example.com" } }) }));

import { ConfirmButton } from "@/components/v2/studio/order/BookOrderPanel";
import type { BookOrder } from "@/components/v2/studio/order/useBookOrder";

afterEach(cleanup);

const order = { shortfallCents: 0, balanceCents: 0 } as unknown as BookOrder;

describe("ConfirmButton", () => {
  it("offers support under the button, opening the contact-for-help form", () => {
    render(<ConfirmButton order={order} blocker="Choose how pictures sit on the page." onConfirm={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Review and order" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "Reach out for support" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText("Contact for help")).toBeTruthy();
  });
});
