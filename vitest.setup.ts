import { vi } from "vitest";

// Next's "server-only" guard throws outside a React Server Component build; tests import server code directly.
vi.mock("server-only", () => ({}));
