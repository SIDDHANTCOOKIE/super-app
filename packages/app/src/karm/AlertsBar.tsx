import { Box, Button, Typography } from "@mui/material";
import { useState } from "react";

import { useAuthStore } from "../stores";

import { readNotificationsEnabled } from "./notifications";
import { useNotificationPermission } from "./useNotificationPermission";

const LATER = "karm:notifications-not-now";
const saidLater = () => {
  try {
    return localStorage.getItem(LATER) === "true";
  } catch {
    return false;
  }
};

/**
 * Asks for system notifications before the first one is needed: when a call
 * comes in while Karm is out of sight, it's too late to ask.
 */
export function AlertsBar() {
  const pubkey = useAuthStore((s) => s.pubkey);
  const { permission, ask } = useNotificationPermission();
  const [later, setLater] = useState(saidLater);
  if (!pubkey || later || permission !== "default" || !readNotificationsEnabled()) return null;
  return (
    <Box
      role="status"
      sx={{
        ...{ display: "flex", alignItems: "center", gap: 1, px: 2, py: 0.5, flexShrink: 0 },
        ...{ bgcolor: "background.paper", borderBottom: 1, borderColor: "divider" },
      }}
    >
      <Typography sx={{ flex: 1, minWidth: 0, fontSize: 13 }}>
        Allow notifications to hear about calls and messages while Karm is in the background.
      </Typography>
      <Button
        size="small"
        color="inherit"
        sx={{ flexShrink: 0 }}
        onClick={() => {
          setLater(true);
          try {
            localStorage.setItem(LATER, "true");
          } catch {
            /* storage unavailable: asked again next time */
          }
        }}
      >
        Not now
      </Button>
      <Button size="small" variant="contained" onClick={() => void ask()}>
        Allow
      </Button>
    </Box>
  );
}
