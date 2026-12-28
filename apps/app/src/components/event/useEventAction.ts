import { useState } from "react";
import { toast } from "sonner-native";
import { useAuth } from "../../auth/auth-context";

/** Sends one change for an event, then reloads the page. Returns whether it worked. */
export function useEventAction(eventId: string, onChanged: () => Promise<void> | void) {
  const { api } = useAuth();
  const [isBusy, setIsBusy] = useState(false);

  async function run(path: string, method: "POST" | "PATCH" | "DELETE", body?: unknown): Promise<boolean> {
    setIsBusy(true);
    try {
      await api(`/events/${eventId}/${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
      await onChanged();
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    } finally {
      setIsBusy(false);
    }
  }

  return { run, isBusy };
}
