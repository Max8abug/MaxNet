import { useState } from "react";
import { Bell, Loader2, Share, Smartphone, SquarePlus, X } from "lucide-react";
import { CAN_INSTALL, INSTALLED, turnOff, turnOn, useNotices } from "@/lib/home-screen";
import { errMsg } from "@/lib/maxnet";
import { useToast } from "@/hooks/use-toast";

const button = "sticker sticker-hover flex min-h-11 shrink-0 items-center justify-center gap-2 px-4 text-sm font-bold";

function useSwitch() {
  const { toast } = useToast();
  const flip = (change: () => Promise<void>) => () => void change().catch((problem) => toast({ title: "That didn't work", description: errMsg(problem), variant: "destructive" }));
  return { on: flip(turnOn), off: flip(turnOff) };
}
function Steps() {
  return (
    <ol className="mt-2 list-inside list-decimal space-y-1.5 text-sm">
      <li>Tap <Share className="mx-0.5 inline h-4 w-4 align-text-bottom" aria-hidden="true" /><b>Share</b> in Safari. It can hide behind the three dots.</li>
      <li>Choose <SquarePlus className="mx-0.5 inline h-4 w-4 align-text-bottom" aria-hidden="true" /><b>Add to Home Screen</b>.</li>
      <li>Open MaxNet from its new icon and sign in there.</li>
    </ol>
  );
}

/** In the settings. */
export function HomeScreenCard({ signedIn }: { signedIn: boolean }) {
  const notices = useNotices(), flip = useSwitch();
  if (!INSTALLED && !CAN_INSTALL) return null;
  return (
    <section className="rounded-2xl border-2 border-foreground bg-card p-5" data-testid="section-home-screen">
      <h3 className="font-display text-xl font-extrabold">MaxNet app</h3>
      {CAN_INSTALL ? <><p className="mt-1 text-sm">Put MaxNet on your Home Screen. It opens like an app and can tell you about messages and calls.</p><Steps /></> : (
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <div className="min-w-[10rem] flex-1">
            <p className="font-semibold">Notifications</p>
            <p className="text-xs text-muted-foreground" role="status" data-testid="text-notices">{notices === "impossible" ? "This device can't show them. An iPhone needs iOS 16.4 or newer."
              : notices === "refused" ? "They are turned off for MaxNet in this device's own settings. Turn them on there, then open MaxNet again."
              : notices === "on" ? "You are told about messages, mentions, invites and calls." : signedIn ? "Be told about messages, mentions, invites and calls." : "Sign in first."}</p>
          </div>
          {(notices === "off" || notices === "busy") && <button type="button" disabled={!signedIn || notices === "busy"} onClick={flip.on} className={button + " bg-primary text-primary-foreground disabled:opacity-50"} data-testid="button-notices-on">{notices === "busy" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bell className="h-4 w-4" />}Turn on</button>}
          {notices === "on" && <button type="button" onClick={flip.off} className={button} data-testid="button-notices-off">Turn off</button>}
        </div>
      )}
    </section>
  );
}

/** Above the chats, until somebody has done it or doesn't want it. */
export function HomeScreenHint({ signedIn }: { signedIn: boolean }) {
  const kept = "maxnet-hint-" + (CAN_INSTALL ? "install" : "notices");
  const [gone, setGone] = useState(() => !!localStorage.getItem(kept)), [open, setOpen] = useState(false);
  const notices = useNotices(), flip = useSwitch();
  if (gone || !(CAN_INSTALL || (INSTALLED && signedIn && (notices === "off" || notices === "busy")))) return null;
  return (
    <section className="mx-2 mb-1 shrink-0 rounded-xl border-2 border-foreground bg-card p-2.5" data-testid="hint-home-screen">
      <div className="flex items-center gap-2.5">
        {CAN_INSTALL ? <Smartphone className="h-5 w-5 shrink-0 text-primary" /> : <Bell className="h-5 w-5 shrink-0 text-primary" />}
        <p className="min-w-0 flex-1 text-sm font-bold">{CAN_INSTALL ? "Use MaxNet as an app" : "Hear about messages and calls"}</p>
        {CAN_INSTALL ? !open && <button type="button" onClick={() => setOpen(true)} className={button} data-testid="button-hint-how">How?</button>
          : <button type="button" disabled={notices === "busy"} onClick={flip.on} className={button + " bg-primary text-primary-foreground"} data-testid="button-hint-on">Turn on</button>}
        <button type="button" onClick={() => { localStorage.setItem(kept, "1"); setGone(true); }} aria-label="Not now" className="grid h-11 w-9 shrink-0 place-items-center" data-testid="button-hint-close"><X className="h-4 w-4" /></button>
      </div>
      {open && <Steps />}
    </section>
  );
}
