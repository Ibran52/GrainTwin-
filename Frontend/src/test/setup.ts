import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

vi.stubGlobal("ResizeObserver", class {
  constructor(_callback: (entries: unknown[], observer: unknown) => void) {}
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
});
