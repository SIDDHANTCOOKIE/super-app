import { useCallback, useEffect, useState } from "react";

import {
  notificationPermission,
  requestNotificationPermission,
  syncBackgroundWatching,
  type NotificationPermissionStatus,
} from "./notifications";

/** Whether this device lets Karm show system notifications, and asking for it. */
export function useNotificationPermission() {
  const [permission, setPermission] = useState<NotificationPermissionStatus | null>(null);
  useEffect(() => {
    let live = true;
    const look = () =>
      void notificationPermission().then((p) => {
        if (live) setPermission(p);
      });
    look();
    // Changed in Settings, or in the device's own.
    window.addEventListener("focus", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      live = false;
      window.removeEventListener("focus", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, []);
  const ask = useCallback(async () => {
    setPermission(await requestNotificationPermission());
    syncBackgroundWatching();
  }, []);
  return { permission, ask };
}
