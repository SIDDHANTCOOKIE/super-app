/**
 * What the bell in the header lists: calls, chat messages and agents' updates, so
 * that they can be found again once their toast is gone. Only kept in memory: on
 * disk, messages would be readable without the account.
 */
import { create } from "zustand";

import type { KarmNotification } from "../ai/acp/acpClient";

const MAX = 50;

export interface BellItem {
  /** Another one with the same id takes its place. */
  id: string;
  at: number;
  read: boolean;
  /** Of a chat: who wrote it, where, and what it opens. */
  chat?: { key: string; name: string; from: string; text: string; path: string };
  /** The chat's message is a call: its room. */
  secret?: string;
  /** From an agent. */
  agent?: KarmNotification;
}

interface Bell {
  /** Newest first. */
  items: BellItem[];
  add(item: Omit<BellItem, "read">): void;
  read(id: string): void;
  readChat(key: string): void;
  readAll(): void;
  /** Another account, or locked. */
  forgetChats(): void;
}

export const useBell = create<Bell>((set, get) => {
  const markRead = (which: (item: BellItem) => boolean) => {
    const { items } = get();
    if (items.some((i) => !i.read && which(i)))
      set({ items: items.map((i) => (!i.read && which(i) ? { ...i, read: true } : i)) });
  };
  return {
    items: [],
    add: (item) =>
      set(({ items }) => ({
        items: [{ ...item, read: false }, ...items.filter((i) => i.id !== item.id)]
          .sort((a, b) => b.at - a.at)
          .slice(0, MAX),
      })),
    read: (id) => markRead((i) => i.id === id),
    readChat: (key) => markRead((i) => i.chat?.key === key),
    readAll: () => markRead(() => true),
    forgetChats: () => {
      if (get().items.some((i) => i.chat)) set({ items: get().items.filter((i) => !i.chat) });
    },
  };
});
