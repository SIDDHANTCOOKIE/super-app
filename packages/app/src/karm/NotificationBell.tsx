import { Badge, Box, Button, ButtonBase, IconButton, Popover, Typography } from "@mui/material";
import { Bell, Bot, MessageSquare, Video } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { useProfileName } from "../lib/profileCache";

import { useBell, type BellItem } from "./bell";
import { openNotification } from "./notifications";
import { useNotificationPermission } from "./useNotificationPermission";

function when(at: number): string {
  const minutes = Math.floor((Date.now() - at) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes} min`;
  const date = new Date(at);
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString([], { day: "numeric", month: "short" });
}

function Item({ item, onOpen }: { item: BellItem; onOpen: () => void }) {
  const { chat, agent, secret } = item;
  const name = useProfileName(chat?.from ?? "");
  const Icon = secret ? Video : chat ? MessageSquare : Bot;
  const title = chat ? (secret ? `${name} called` : chat.name) : agent?.title;
  const body = chat ? (secret ? chat.name : `${name}: ${chat.text}`) : agent?.body;
  return (
    <ButtonBase
      onClick={onOpen}
      sx={{
        ...{ display: "flex", alignItems: "flex-start", gap: 1.25, width: "100%", px: 2, py: 1.25 },
        ...{ textAlign: "left", "&:hover, &:focus-visible": { bgcolor: "action.hover" } },
      }}
    >
      <Box sx={{ color: "text.secondary", mt: 0.25, flexShrink: 0 }}>
        <Icon size={16} />
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography noWrap sx={{ fontSize: 14, fontWeight: 600 }}>
          {title}
        </Typography>
        {body && (
          <Typography noWrap sx={{ fontSize: 13, color: "text.secondary" }}>
            {body}
          </Typography>
        )}
      </Box>
      <Typography sx={{ fontSize: 12, color: "text.secondary", flexShrink: 0, mt: 0.25 }}>
        {when(item.at)}
      </Typography>
    </ButtonBase>
  );
}

/** In the header: what came in, also when its toast or the ringing was missed. */
export function NotificationBell() {
  const items = useBell((s) => s.items);
  const navigate = useNavigate();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const { permission, ask } = useNotificationPermission();
  const unread = items.filter((i) => !i.read).length;
  const close = () => {
    setAnchor(null);
    useBell.getState().readAll();
  };
  const open = (item: BellItem) => {
    close();
    if (item.agent) return openNotification(item.agent);
    if (item.secret) return void navigate(`/meet#${item.secret}`);
    if (item.chat) void navigate(item.chat.path);
  };
  return (
    <>
      <IconButton
        size="small"
        aria-label={unread ? `Notifications, ${unread} new` : "Notifications"}
        aria-haspopup="dialog"
        onClick={(e) => setAnchor(e.currentTarget)}
        sx={{ color: "text.secondary" }}
      >
        <Badge
          badgeContent={unread}
          max={9}
          color="error"
          sx={{ "& .MuiBadge-badge": { fontSize: 10, height: 16, minWidth: 16, px: 0.5 } }}
        >
          <Bell size={18} />
        </Badge>
      </IconButton>
      <Popover
        open={!!anchor}
        anchorEl={anchor}
        onClose={close}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{
          paper: {
            role: "dialog",
            "aria-label": "Notifications",
            sx: { width: "min(360px, calc(100vw - 32px))", maxHeight: "min(480px, 80vh)" },
          },
        }}
      >
        <Typography sx={{ fontWeight: 600, px: 2, pt: 1.5, pb: 0.5 }}>Notifications</Typography>
        {items.map((item) => (
          <Item key={item.id} item={item} onOpen={() => open(item)} />
        ))}
        {!items.length && (
          <Typography sx={{ px: 2, py: 1.5, fontSize: 14, color: "text.secondary" }}>
            Calls, messages and your agents’ updates show up here.
          </Typography>
        )}
        {(permission === "default" || permission === "denied") && (
          <Box
            sx={{
              ...{ display: "flex", alignItems: "center", gap: 1, px: 2, py: 1, mt: 0.5 },
              ...{ borderTop: 1, borderColor: "divider" },
            }}
          >
            <Typography sx={{ flex: 1, fontSize: 13, color: "text.secondary" }}>
              {permission === "denied"
                ? "Karm’s notifications are blocked in this device’s settings. You only see them in here."
                : "Karm can’t alert you yet while it’s in the background."}
            </Typography>
            {permission === "default" && (
              <Button size="small" variant="outlined" onClick={() => void ask()}>
                Allow
              </Button>
            )}
          </Box>
        )}
      </Popover>
    </>
  );
}
