import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const { state, ask } = vi.hoisted(() => ({
  state: { permission: "default", pubkey: "a" as string | null },
  ask: vi.fn(),
}));
vi.mock("../stores", () => ({
  useAuthStore: (pick: (s: unknown) => unknown) => pick({ pubkey: state.pubkey }),
}));
vi.mock("./notifications", () => ({
  readNotificationsEnabled: () => localStorage.getItem("karm:notifications-enabled") !== "false",
  notificationPermission: async () => state.permission,
  requestNotificationPermission: ask,
  syncBackgroundWatching: () => {},
}));

import { AlertsBar } from "./AlertsBar";

const show = async () => {
  cleanup();
  await act(async () => void render(<AlertsBar />));
  return screen.queryByRole("status");
};
beforeEach(() => {
  localStorage.clear();
  ask.mockReset();
  Object.assign(state, { permission: "default", pubkey: "a" });
});

it("asks when it's pressed, not by itself", async () => {
  expect(await show()).toBeTruthy();
  expect(ask).not.toHaveBeenCalled();
  ask.mockResolvedValue("granted");
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Allow" })));
  expect(ask).toHaveBeenCalledOnce();
  expect(screen.queryByRole("status")).toBeNull();
});

it("isn't there again after Not now", async () => {
  await show();
  fireEvent.click(screen.getByRole("button", { name: "Not now" }));
  expect(screen.queryByRole("status")).toBeNull();
  expect(await show()).toBeNull();
});

it("isn't there when answered, impossible, turned off or signed out", async () => {
  for (const permission of ["granted", "denied", "unsupported"]) {
    state.permission = permission;
    expect(await show()).toBeNull();
  }
  state.permission = "default";
  localStorage.setItem("karm:notifications-enabled", "false");
  expect(await show()).toBeNull();
  localStorage.clear();
  state.pubkey = null;
  expect(await show()).toBeNull();
});
