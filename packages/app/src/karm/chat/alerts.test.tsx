import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SnackbarProvider } from "notistack";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { heard, system, dismiss, soon, phone, tones, declined, chats } = vi.hoisted(() => ({
  heard: new Set<(news: unknown) => void>(),
  system: vi.fn(),
  dismiss: vi.fn(),
  soon: vi.fn(),
  phone: { on: false },
  /** Sounds started, and how many are on now. */
  tones: { started: 0, on: 0 },
  declined: new Set<() => void>(),
  chats: { now: [] as unknown[], me: null as string | null },
}));
vi.mock("./chatStore", () => ({
  followAccount: () => () => {},
  onNews: (l: (news: unknown) => void) => {
    heard.add(l);
    return () => heard.delete(l);
  },
  useChatStore: (pick: (s: unknown) => unknown) =>
    pick({ me: chats.me, chats: chats.now, addresses: () => [] }),
}));
vi.mock("../agentStore", () => ({ useAgentStore: { getState: () => ({ projects: [] }) } }));
vi.mock("../../lib/profileCache", () => ({
  useProfileName: () => "Ann",
  profileNameSoon: soon,
}));
vi.mock("../notifications", async (original) => ({
  ...(await original<object>()),
  showSystemNotification: system,
  dismissNotification: dismiss,
  watchDeclinedCalls: (l: () => void) => {
    declined.add(l);
    return () => declined.delete(l);
  },
  watchChatsWhileClosed: async () => {},
}));
vi.mock("../platform", async (original) => ({
  ...(await original<object>()),
  isPhoneApp: () => phone.on,
}));

import { useBell } from "../bell";
import { useMeetStore } from "../meet/meetStore";
import { callText, meetLink } from "../meet/room";
import { NotificationBell } from "../NotificationBell";

import { useAlerts } from "./alerts";
import { ChatNews } from "./ChatNews";
import type { News } from "./chatStore";
import { useRinging } from "./Ringing";

const key = `32301:${"a".repeat(64)}:launch`;
const secret = "0123456789abcdef";
const news = (text: string, secondsAgo = 0) =>
  act(async () => {
    const at = Date.now() - secondsAgo * 1000;
    const message = { id: `m${Math.random()}`, from: "b".repeat(64), at, text };
    for (const l of heard)
      l({
        chat: { key, name: "Launch", path: "/projects/shared/launch" },
        message,
      } as unknown as News);
  });
const call = (secondsAgo = 0) => news(callText(secret), secondsAgo);
const Where = () => {
  const { pathname, hash } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output>{pathname + hash}</output>
      <button onClick={() => navigate(`/meet#${secret}`)}>tapped the notification</button>
    </>
  );
};
class FakeAudio {
  state = "running";
  currentTime = 0;
  destination = {};
  constructor() {
    tones.started++;
    tones.on++;
  }
  resume = async () => {};
  close = async () => void tones.on--;
  createOscillator = () => ({
    ...{ frequency: {}, connect: (to: unknown) => to, start: () => {}, stop: () => {} },
  });
  createGain = () => ({
    gain: { setValueAtTime: () => {}, linearRampToValueAtTime: () => {} },
    connect: (to: unknown) => to,
  });
}
const sight = async (focused: boolean, visible = focused) => {
  vi.spyOn(document, "hasFocus").mockReturnValue(focused);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(visible ? "visible" : "hidden");
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
};
const otherTab = (what: string) =>
  act(async () => {
    window.dispatchEvent(new StorageEvent("storage", { key: "karm:call-handled", newValue: what }));
  });
const ringId = () => useRinging.getState().call!.id;
const ringing = () => screen.queryByRole("alertdialog", { name: "Incoming call" });

beforeEach(() => {
  localStorage.clear();
  system.mockReset();
  dismiss.mockClear();
  soon.mockReset().mockResolvedValue("Ann");
  vi.stubGlobal("AudioContext", FakeAudio);
  Object.assign(tones, { started: 0, on: 0 });
  phone.on = false;
  Object.assign(chats, { now: [], me: null });
  useBell.setState({ items: [] });
  useMeetStore.setState({ stage: "none" });
  useAlerts.setState({ messages: true, calls: true, muted: [] });
  useRinging.setState({ call: null });
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  render(
    <MemoryRouter>
      <SnackbarProvider>
        <ChatNews />
        <NotificationBell />
        <Where />
      </SnackbarProvider>
    </MemoryRouter>,
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("news from chats", () => {
  it("is shown in Karm, and outside it only when nobody is looking", async () => {
    await news("hello");
    screen.getByText("Ann in Launch: hello");
    expect(system).not.toHaveBeenCalled();
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    await news("are you there?");
    expect(system).toHaveBeenCalledWith(
      expect.objectContaining({ id: key, title: "Launch", body: "Ann: are you there?" }),
    );
  });

  it("rings for a call, and Join opens it", async () => {
    await call();
    expect(ringing()).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    expect(ringing()).toBeNull();
    screen.getByText(`/meet#${secret}`);
  });

  it("stops when declined, and by itself", async () => {
    await call();
    fireEvent.click(screen.getByRole("button", { name: "Decline" }));
    expect(ringing()).toBeNull();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await call();
    expect(ringing()).toBeTruthy();
    act(() => vi.advanceTimersByTime(31_000));
    expect(ringing()).toBeNull();
  });

  it("doesn't ring for a call from before, or for a long word", async () => {
    await call(100);
    expect(ringing()).toBeNull();
    screen.getByText("Ann started a call in Launch");
    await news("congratulations");
    screen.getByText("Ann in Launch: congratulations");
  });

  it("doesn't ring for a message with a meeting link in it", async () => {
    await news(`Call moved to Friday 3pm, bring the budget: ${meetLink(secret)}`);
    expect(ringing()).toBeNull();
    screen.getByText(/Ann in Launch: Call moved to Friday 3pm, bring the budget/);
  });

  it("is quiet for a muted chat, and for what's turned off", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    useAlerts.getState().mute(key, true);
    await news("muted");
    await call();
    useAlerts.getState().mute(key, false);
    useAlerts.getState().change({ calls: false });
    await call();
    useAlerts.getState().change({ calls: true, messages: false });
    await news("off");
    expect(ringing()).toBeNull();
    expect(screen.queryByText(/Ann/)).toBeNull();
    expect(system).not.toHaveBeenCalled();
    await call();
    expect(ringing()).toBeTruthy();
  });
});

describe("the ringing", () => {
  it("can be silenced, and the call still joined", async () => {
    await call();
    expect(tones.on).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "Silence" }));
    expect(tones.on).toBe(0);
    expect(ringing()).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Silence" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    screen.getByText(`/meet#${secret}`);
  });

  it("isn't started over, or made longer, by silencing", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await call();
    act(() => vi.advanceTimersByTime(20_000));
    fireEvent.click(screen.getByRole("button", { name: "Silence" }));
    act(() => vi.advanceTimersByTime(11_000));
    expect(ringing()).toBeNull();
    expect(tones.started).toBe(1);
  });

  it("makes no sound after any way it can end", async () => {
    await call();
    fireEvent.click(screen.getByRole("button", { name: "Decline" }));
    expect(tones.on).toBe(0);
    await call();
    act(() => declined.forEach((l) => l()));
    expect([ringing(), tones.on]).toEqual([null, 0]);
    await call();
    act(() => useMeetStore.setState({ stage: "lobby" }));
    expect([ringing(), tones.on]).toEqual([null, 0]);
    act(() => useMeetStore.setState({ stage: "none" }));
    await call();
    cleanup();
    expect(tones.on).toBe(0);
  });

  it("stops when its page opens where Karm can't make calls itself", async () => {
    await call();
    // The meeting's page never gets to the lobby there.
    fireEvent.click(screen.getByText("tapped the notification"));
    expect(useMeetStore.getState().stage).toBe("none");
    expect([ringing(), tones.on]).toEqual([null, 0]);
  });

  it("stops in every tab when answered or silenced in one", async () => {
    await call();
    await otherTab("stop another");
    expect(ringing()).toBeTruthy();
    await otherTab(`silence ${ringId()}`);
    expect(ringing()).toBeTruthy();
    expect(tones.on).toBe(0);
    await otherTab(`stop ${ringId()}`);
    expect(ringing()).toBeNull();
  });

  it("is one call at a time", async () => {
    await call();
    const first = ringId();
    await call();
    expect(ringId()).toBe(first);
    expect(tones.on).toBe(1);
    screen.getByText("Ann started a call in Launch");
  });

  it("doesn't ring while in a meeting", async () => {
    act(() => useMeetStore.setState({ stage: "in" }));
    await call();
    expect([ringing(), tones.started]).toEqual([null, 0]);
    screen.getByText("Ann started a call in Launch");
  });

  it("names the caller in the tab's title, only meanwhile", async () => {
    document.title = "Karm";
    await call();
    expect(document.title).toBe("Ann is calling");
    fireEvent.click(screen.getByRole("button", { name: "Decline" }));
    expect(document.title).toBe("Karm");
  });
});

describe("a call while nobody is looking", () => {
  it("is told by the system, also when they look away later, and once", async () => {
    await call();
    expect(system).not.toHaveBeenCalled();
    await sight(false, true);
    await sight(false, false);
    expect(system).toHaveBeenCalledTimes(1);
    expect(system).toHaveBeenCalledWith(
      expect.objectContaining({ id: ringId(), title: "Ann is calling", ring: true }),
    );
    // Back: Karm shows it.
    await sight(true);
    expect(dismiss).toHaveBeenCalledWith(ringId());
    expect(ringing()).toBeTruthy();
  });

  it("isn't told once it was declined while the name was looked up", async () => {
    let known = (_: string) => {};
    soon.mockReturnValue(new Promise((r) => (known = r)));
    await sight(false);
    await call();
    act(() => declined.forEach((l) => l()));
    await act(async () => known("Ann"));
    expect(system).not.toHaveBeenCalled();
  });

  it("takes it down again if it ended before it was shown", async () => {
    let shown = () => {};
    system.mockReturnValue(new Promise<void>((r) => (shown = r)));
    await sight(false);
    await call();
    const id = ringId();
    act(() => declined.forEach((l) => l()));
    dismiss.mockClear();
    await act(async () => shown());
    expect(dismiss).toHaveBeenCalledWith(id);
  });

  it("is rung by the phone's notification or by Karm, never both", async () => {
    phone.on = true;
    await sight(false);
    await call();
    expect(system).toHaveBeenCalledTimes(1);
    expect(tones.on).toBe(0);
    await sight(true);
    expect(dismiss).toHaveBeenCalledWith(ringId());
    expect(tones.on).toBe(1);
    await sight(false);
    expect(tones.on).toBe(0);
    expect(system).toHaveBeenCalledTimes(2);
  });
});

describe("the bell", () => {
  const bell = () => screen.getByRole("button", { name: /^Notifications/ });

  it("keeps a missed call, which can still be joined", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await call();
    act(() => vi.advanceTimersByTime(31_000));
    expect(bell()).toHaveAccessibleName("Notifications, 1 new");
    fireEvent.click(bell());
    fireEvent.click(screen.getByRole("button", { name: /Ann called/ }));
    screen.getByText(`/meet#${secret}`);
    expect(useBell.getState().items.every((i) => i.read)).toBe(true);
  });

  it("doesn't count a call that was answered or declined", async () => {
    await call();
    fireEvent.click(screen.getByRole("button", { name: "Decline" }));
    expect(bell()).toHaveAccessibleName("Notifications");
  });

  it("has a chat once, with its newest message, and nothing of a muted one", async () => {
    await news("one");
    await news("two");
    expect(useBell.getState().items.map((i) => i.chat?.text)).toEqual(["two"]);
    useAlerts.getState().mute(key, true);
    await news("three");
    expect(useBell.getState().items.map((i) => i.chat?.text)).toEqual(["two"]);
  });

  it("forgets what was said when the account goes", async () => {
    await news("secret plan");
    cleanup();
    expect(useBell.getState().items).toEqual([]);
  });
});
