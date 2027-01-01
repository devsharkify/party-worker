import { useEffect } from "react";
import { Platform } from "react-native";
import { useRouter } from "expo-router";
import type { NotificationResponse } from "expo-notifications";
import { useAuth } from "../auth/auth-context";

/** Where a tapped message leads. Other messages just open the app. */
const SCREEN_FOR = { post_ready: "/ready-posts" } as const;

/** Opens the right screen when the worker taps a message, also when the tap starts the app. */
export function useOpenFromPush() {
  const router = useRouter();
  const { user } = useAuth();
  const userId = user?.id;

  useEffect(() => {
    if (Platform.OS === "web" || !userId) return;
    let isStopped = false;
    let stop: (() => void) | undefined;
    void import("expo-notifications")
      .then((Notifications) => {
        if (isStopped) return;
        const open = (response: NotificationResponse | null) => {
          const message = response?.notification;
          const type = message?.request.content.data?.type;
          const screen = SCREEN_FOR[type as keyof typeof SCREEN_FOR];
          if (!message || !screen) return;
          // Otherwise the next start of the app would open it again.
          Notifications.clearLastNotificationResponse();
          // The time of the message makes a screen that is already open load its list again.
          router.navigate({ pathname: screen, params: { at: String(message.date) } });
        };
        open(Notifications.getLastNotificationResponse());
        const listener = Notifications.addNotificationResponseReceivedListener(open);
        stop = () => listener.remove();
      })
      .catch((e: Error) => console.warn(`Messages cannot open screens: ${e.message}`));
    return () => {
      isStopped = true;
      stop?.();
    };
  }, [userId, router]);
}
