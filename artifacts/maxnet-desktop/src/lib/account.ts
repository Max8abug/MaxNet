import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getGetDesktopStateQueryKey } from "@workspace/api-client-react";
import { watchAccount } from "./account-sync";

// The installed app shows only this interface, not the monitor room or account terminal.
export const IN_BROWSER = !/\bElectron\//.test(navigator.userAgent);
/** The phone app keeps the account page, which it needs for registering, but has no monitor room to quit to. */
export const IN_ANDROID_APP = /\bMaxNetApp\//.test(navigator.userAgent);
export const ACCOUNT_URL = "/account";

/** Follows sign-ins, sign-outs and profile changes made in other MaxNet tabs. */
export function useSharedAccount(username: string | undefined, loaded: boolean) {
  const qc = useQueryClient();
  useEffect(() => watchAccount(() => void qc.invalidateQueries({ queryKey: getGetDesktopStateQueryKey() })), [qc]);
  // Never leave one account's messages on screen for the next one.
  const last = useRef<string | undefined>(undefined);
  const known = useRef(false);
  useEffect(() => {
    if (!loaded) return;
    if (known.current && last.current !== username) {
      void qc.resetQueries({ queryKey: ["/api/desktop/messages"] });
      void qc.resetQueries({ queryKey: ["/api/desktop/site"] });
    }
    known.current = true;
    last.current = username;
  }, [qc, username, loaded]);
}
