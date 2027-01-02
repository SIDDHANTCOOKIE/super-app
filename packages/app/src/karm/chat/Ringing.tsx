import { Box, Button, IconButton, Paper, Tooltip, Typography } from "@mui/material";
import { BellOff, Video } from "lucide-react";
import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { create } from "zustand";

import { profileNameSoon, useProfileName } from "../../lib/profileCache";
import { useBell } from "../bell";
import { follow, looking } from "../looking";
import { useMeetStore } from "../meet/meetStore";
import { secretIn } from "../meet/room";
import { dismissNotification, showSystemNotification, watchDeclinedCalls } from "../notifications";
import { isPhoneApp } from "../platform";

const RING_MS = 30_000;
/** What was done about a call in one tab, for the others. */
const HANDLED = "karm:call-handled";

interface Call {
  /** The message that started it, and its system notification. */
  id: string;
  secret: string;
  from: string;
  /** Of the project. */
  chat: string;
  key: string;
  /** It may go on, but without a sound. */
  silent?: boolean;
}
/** The call this device rings for. */
export const useRinging = create<{ call: Call | null }>(() => ({ call: null }));
const current = (id: string) => useRinging.getState().call?.id === id;
const tellTabs = (what: "stop" | "silence", id: string) => {
  try {
    localStorage.setItem(HANDLED, `${what} ${id}`);
  } catch {
    /* storage unavailable: other tabs ring on for a moment */
  }
};

/** Nobody answered, or it was answered in another tab. */
const end = () => {
  const { call } = useRinging.getState();
  if (!call) return;
  useRinging.setState({ call: null });
  dismissNotification(call.id);
};
/** Joined or declined here. */
const stop = () => {
  const { call } = useRinging.getState();
  if (!call) return;
  end();
  useBell.getState().read(call.id);
  tellTabs("stop", call.id);
};
const silence = () => {
  const { call } = useRinging.getState();
  if (!call) return;
  useRinging.setState({ call: { ...call, silent: true } });
  // On a phone that one rings.
  dismissNotification(call.id);
};

export function startRinging(call: Call): void {
  let handled: string | null = null;
  try {
    handled = localStorage.getItem(HANDLED);
  } catch {
    /* storage unavailable */
  }
  // Another tab was faster.
  if (handled === `stop ${call.id}`) return useBell.getState().read(call.id);
  useRinging.setState({ call: { ...call, silent: handled === `silence ${call.id}` } });
}

/** Out of sight, the system says who calls. In sight, Karm does. */
function followSight({ id, secret, from, chat, key }: Call): () => void {
  let told = false;
  const look = async () => {
    if (looking()) {
      if (told) dismissNotification(id);
      told = false;
      return;
    }
    if (told || useRinging.getState().call?.silent) return;
    told = true;
    const name = await profileNameSoon(from);
    const still = () => told && current(id) && !useRinging.getState().call?.silent;
    if (!still()) return;
    await showSystemNotification({
      ...{ id, title: `${name} is calling`, body: chat, path: `/meet#${secret}` },
      ...{ chat: key, ring: true },
    });
    // Answered meanwhile: asking for permission can take a while.
    if (!still()) dismissNotification(id);
  };
  void look();
  return follow(() => void look());
}

/** Two short tones and a pause, over and over. */
function sound(): () => void {
  let context: AudioContext;
  try {
    context = new AudioContext();
  } catch {
    return () => {};
  }
  const tone = (at: number, pitch: number) => {
    const [source, volume] = [context.createOscillator(), context.createGain()];
    source.frequency.value = pitch;
    volume.gain.setValueAtTime(0, at);
    volume.gain.linearRampToValueAtTime(0.15, at + 0.03);
    volume.gain.setValueAtTime(0.15, at + 0.32);
    volume.gain.linearRampToValueAtTime(0, at + 0.4);
    source.connect(volume).connect(context.destination);
    source.start(at);
    source.stop(at + 0.4);
  };
  const ring = () => {
    // Browsers allow no sound before the first click on the page.
    if (context.state !== "running") return void context.resume().catch(() => {});
    tone(context.currentTime + 0.05, 660);
    tone(context.currentTime + 0.5, 880);
  };
  void context
    .resume()
    .then(ring)
    .catch(() => {});
  const timer = setInterval(ring, 2_500);
  return () => {
    clearInterval(timer);
    void context.close().catch(() => {});
  };
}

/** Someone calls a project you're on. Not a dialog: it mustn't take the key you're about to press. */
export function Ringing() {
  const call = useRinging((s) => s.call);
  const inMeeting = useMeetStore((s) => s.stage !== "none");
  const name = useProfileName(call?.from ?? "");
  const navigate = useNavigate();
  const { pathname, hash } = useLocation();
  const id = call?.id;
  const silent = !!call?.silent;
  // Also where Karm can't make calls itself, and the meeting opens in a browser.
  const there = !!call && pathname === "/meet" && secretIn(hash.slice(1)) === call.secret;

  useEffect(() => watchDeclinedCalls(stop), []);
  useEffect(() => {
    const other = (e: StorageEvent) => {
      const { call: now } = useRinging.getState();
      if (e.key !== HANDLED || !now) return;
      if (e.newValue === `stop ${now.id}`) {
        end();
        useBell.getState().read(now.id);
      } else if (e.newValue === `silence ${now.id}`) silence();
    };
    window.addEventListener("storage", other);
    return () => window.removeEventListener("storage", other);
  }, []);
  useEffect(() => {
    const { call: now } = useRinging.getState();
    if (!id || !now) return;
    const timer = setTimeout(end, RING_MS);
    const unfollow = followSight(now);
    return () => {
      clearTimeout(timer);
      unfollow();
    };
  }, [id]);
  useEffect(() => {
    if (!id || silent) return;
    let quiet: (() => void) | null = null;
    const look = () => {
      // Out of sight on a phone, the notification rings.
      const here = !isPhoneApp() || document.visibilityState === "visible";
      if (here) quiet ??= sound();
      else {
        quiet?.();
        quiet = null;
      }
    };
    look();
    const unfollow = follow(look);
    return () => {
      unfollow();
      quiet?.();
    };
  }, [id, silent]);
  // Shows which of the browser's tabs it is.
  useEffect(() => {
    if (!id) return;
    const before = document.title;
    document.title = `${name} is calling`;
    return () => void (document.title = before);
  }, [id, name]);
  // Joined, here or from the notification.
  useEffect(() => {
    if (inMeeting || there) stop();
  }, [inMeeting, there]);

  if (!call) return null;
  return (
    <Paper
      role="alertdialog"
      aria-label="Incoming call"
      elevation={8}
      sx={{
        ...{ position: "fixed", zIndex: "snackbar", top: 16, left: "50%", p: 2 },
        ...{ transform: "translateX(-50%)", width: "min(380px, calc(100vw - 32px))" },
        ...{ borderRadius: 3 },
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, mb: 1.5 }}>
        <Video size={22} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography noWrap sx={{ fontWeight: 600 }}>
            {name} is calling
          </Typography>
          <Typography noWrap sx={{ fontSize: 13, color: "text.secondary" }}>
            {call.chat}
          </Typography>
        </Box>
        {!silent && (
          <Tooltip title="Silence">
            <IconButton
              size="small"
              aria-label="Silence"
              onClick={() => {
                tellTabs("silence", call.id);
                silence();
              }}
            >
              <BellOff size={18} />
            </IconButton>
          </Tooltip>
        )}
      </Box>
      <Box sx={{ display: "flex", gap: 1 }}>
        <Button fullWidth variant="outlined" color="inherit" onClick={stop}>
          Decline
        </Button>
        <Button
          fullWidth
          variant="contained"
          onClick={() => {
            stop();
            navigate(`/meet#${call.secret}`);
          }}
        >
          Join
        </Button>
      </Box>
    </Paper>
  );
}
