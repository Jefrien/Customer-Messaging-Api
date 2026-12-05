import { useCallback, useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { api } from "../lib/api";

type PushState =
  | "inactive"
  | "unavailable"
  | "registering"
  | "enabled"
  | "denied"
  | "failed";

interface PushNotificationOptions {
  authenticated: boolean;
  onConversationNotification: (conversationId: string) => void;
  onReceived: () => void;
}

export function usePushNotifications({
  authenticated,
  onConversationNotification,
  onReceived,
}: PushNotificationOptions) {
  const [state, setState] = useState<PushState>("inactive");
  const token = useRef<string | null>(null);

  useEffect(() => {
    setState(
      Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android"
        ? "inactive"
        : "unavailable",
    );
  }, []);

  useEffect(() => {
    if (!authenticated || !Capacitor.isNativePlatform()) return;
    let active = true;
    const registration = PushNotifications.addListener(
      "registration",
      ({ value }) => {
        if (!active) return;
        token.current = value;
        void api
          .registerPushDevice(
            value,
            Capacitor.getPlatform() === "ios" ? "IOS" : "ANDROID",
          )
          .then(() => setState("enabled"))
          .catch(() => setState("failed"));
      },
    );
    const registrationError = PushNotifications.addListener(
      "registrationError",
      () => {
        if (active) setState("failed");
      },
    );
    const received = PushNotifications.addListener(
      "pushNotificationReceived",
      () => onReceived(),
    );
    const action = PushNotifications.addListener(
      "pushNotificationActionPerformed",
      ({ notification }) => {
        const conversationId = notification.data?.conversationId;
        if (typeof conversationId === "string")
          onConversationNotification(conversationId);
      },
    );
    void PushNotifications.checkPermissions()
      .then((permission) => {
        if (active && permission.receive === "granted")
          void PushNotifications.register();
      })
      .catch(() => undefined);
    return () => {
      active = false;
      void Promise.all(
        [registration, registrationError, received, action].map(
          async (listener) => (await listener).remove(),
        ),
      );
    };
  }, [authenticated, onConversationNotification, onReceived]);

  const enable = useCallback(async () => {
    if (state === "unavailable") return;
    setState("registering");
    try {
      if (!Capacitor.isNativePlatform())
        throw new Error("Push notifications require the mobile app");
      const permission = await PushNotifications.checkPermissions();
      const result =
        permission.receive === "granted"
          ? permission
          : await PushNotifications.requestPermissions();
      if (result.receive !== "granted") {
        setState("denied");
        return;
      }
      await PushNotifications.register();
    } catch {
      setState("failed");
    }
  }, [state]);

  const unregisterCurrentDevice = useCallback(async () => {
    if (!token.current) return;
    try {
      await api.removePushDevice(token.current);
    } catch {
      /* Device cleanup can be retried after the next login. */
    }
    token.current = null;
  }, []);

  return { state, enable, unregisterCurrentDevice };
}
