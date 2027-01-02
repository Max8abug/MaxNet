import { useEffect, useRef, useState } from "react";
import type { DesktopState } from "@workspace/api-client-react";
import { Settings2, Loader2, LogOut, Globe, RotateCw } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { PaneFrame } from "./pane-frame";
import { HomeScreenCard } from "@/components/home-screen-card";
import { ProfileAvatar } from "@/components/mx-avatar";
import { useSite, useAct, errMsg, getPrefs, setPrefs, SCREENS } from "@/lib/maxnet";
import { ACCOUNT_URL, IN_BROWSER } from "@/lib/account";
import { APP_VERSION, useAppUpdate } from "@/lib/android";
import { useNarrow } from "@/lib/phone";
import { useToast } from "@/hooks/use-toast";

type ServicePreference = "website" | "companion_app" | "both";

export function SettingsPane({ state, onLogin }: { state?: DesktopState; onLogin: () => void }) {
  const user = state?.user;
  const [bio, setBio] = useState(""); const [tz, setTz] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [servicePreference, setServicePreference] = useState<ServicePreference | "">("");
  const init = useRef<string | null>(null);
  useEffect(() => { if (user && init.current !== user.username) { init.current = user.username; setBio(user.bio ?? ""); setTz(user.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone); setServicePreference(user.servicePreference ?? ""); } }, [user]);
  const [prefs, setP] = useState(getPrefs());
  const upd = (p: Partial<typeof prefs>) => { const n = { ...prefs, ...p }; setP(n); setPrefs(n); };
  const site = useSite(); const act = useAct(); const { toast } = useToast();
  const [err, setErr] = useState<string | null>(null);
  const narrow = useNarrow();
  const zones = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [tz];
  return (
    <PaneFrame title="Profile Settings" kicker="you, as the network sees you" icon={<Settings2 className="h-5 w-5" />}>
      <div className="mx-auto max-w-xl space-y-5">
        {user ? (
          <section className="rounded-2xl border-2 border-foreground bg-card p-5">
            <div className="flex flex-wrap items-center gap-4"><ProfileAvatar name={user.username} url={user.avatarUrl} size={64} online />
              <div className="min-w-[10rem] flex-1"><p className="font-display text-2xl font-extrabold" data-testid="text-profile-username">{user.username}</p><p className="text-xs text-muted-foreground">{IN_BROWSER
                ? <a href={ACCOUNT_URL} className="font-bold underline" data-testid="link-account">Change picture, username or password</a>
                : "Avatar is managed on the main site."}</p></div>
              <button onClick={async () => { try { await act.run({ action: "logout" }); toast({ title: "Signed out" }); } catch (x) { toast({ title: "Sign out failed", description: errMsg(x), variant: "destructive" }); } }} className="flex items-center gap-1 rounded-xl border-2 border-foreground px-3 py-1.5 text-sm font-bold hover:bg-destructive hover:text-destructive-foreground" data-testid="button-logout"><LogOut className="h-4 w-4" />Sign out</button>
            </div>
            <form className="mt-5 space-y-3" onSubmit={async (e) => { e.preventDefault(); setErr(null);
              try { await site.run("/auth/profile", "PATCH", { bio, timeZone: tz, servicePreference: servicePreference || null }, []); toast({ title: "Profile saved" }); } catch (x) { setErr(errMsg(x)); } }}>
              <label className="block"><span className="font-mono text-xs uppercase tracking-widest">Bio</span>
                <textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={3} maxLength={280} className="mt-1 w-full rounded-xl border-2 border-foreground bg-background px-3 py-2 outline-none" data-testid="input-bio" /></label>
              <label className="block"><span className="font-mono text-xs uppercase tracking-widest">Preferred MaxNet service</span>
                <select value={servicePreference} onChange={(e) => setServicePreference(e.target.value as ServicePreference | "")} className="mt-1 w-full rounded-xl border-2 border-foreground bg-background px-3 py-2" data-testid="select-service-preference">
                  <option value="">Not set</option><option value="website">Website</option><option value="companion_app">Companion app</option><option value="both">Both</option>
                </select>
                <span className="mt-1 block text-xs text-muted-foreground">This public preference is selected by you; it is not live status.</span>
              </label>
              <label className="block"><span className="flex items-center gap-1 font-mono text-xs uppercase tracking-widest"><Globe className="h-3 w-3" />Time zone</span>
                <select value={tz} onChange={(e) => setTz(e.target.value)} className="mt-1 w-full rounded-xl border-2 border-foreground bg-background px-3 py-2" data-testid="select-timezone">{zones.map((z) => <option key={z} value={z}>{z}</option>)}</select></label>
              {err && <p className="text-sm text-destructive" data-testid="text-profile-error">{err}</p>}
              <button disabled={site.pending} className="sticker sticker-hover flex items-center gap-2 rounded-xl bg-primary px-5 py-2 font-bold text-primary-foreground" data-testid="button-save-profile">{site.pending && <Loader2 className="h-4 w-4 animate-spin" />}Save profile</button>
            </form>
          </section>
        ) : (
          <section className="rounded-2xl border-2 border-foreground bg-accent/60 p-6 text-center">
            <p className="font-display text-3xl font-extrabold">Who goes there?</p>
            <p className="mt-1 text-sm">Sign in with your MaxNet account to edit your bio, service preference, and time zone.</p>
            <button onClick={onLogin} className="sticker sticker-hover mx-auto mt-4 rounded-xl bg-primary px-5 py-2 font-bold text-primary-foreground" data-testid="button-settings-login">Sign in</button>
          </section>
        )}
        <section className="rounded-2xl border-2 border-foreground bg-card p-5">
          <h3 className="font-display text-xl font-extrabold">{narrow ? "This device" : "This computer"}</h3>
          <p className="mb-3 text-xs text-muted-foreground">Stored locally, just for this app.</p>
           <div className="flex flex-wrap items-center gap-3 border-t-2 border-dashed border-foreground/15 py-3">
             <div className="min-w-[10rem] flex-1"><p className="font-semibold">Screen</p><p className="text-xs text-muted-foreground">Green monitor, grey Windows 98, or its dark mode.</p></div>
             <div className="flex gap-1.5" role="group" aria-label="Screen">
               {SCREENS.map((screen) => (
                 <button key={screen} type="button" aria-pressed={prefs.screen === screen} onClick={() => upd({ screen })} data-testid={"button-screen-" + screen}
                   className={"sticker sticker-hover min-h-10 px-3 text-sm font-bold capitalize " + (prefs.screen === screen ? "bg-primary text-primary-foreground" : "bg-card")}>{screen}</button>
               ))}
             </div>
           </div>
           <Row label="24-hour clock" sub="Switch the desk clock off AM/PM."><Switch checked={prefs.h24} onCheckedChange={(v) => upd({ h24: v })} data-testid="switch-24h" /></Row>
           <Row label="Compact messages" sub="Tighter spacing in chats."><Switch checked={prefs.compact} onCheckedChange={(v) => upd({ compact: v })} data-testid="switch-compact" /></Row>
           <Row label="Rank colors" sub="Show names in chats in the color of their rank."><Switch checked={prefs.rankColors} onCheckedChange={(v) => upd({ rankColors: v })} data-testid="switch-rank-colors" /></Row>
        </section>
        {APP_VERSION && <AppVersion />}
        <HomeScreenCard signedIn={!!user} />
        {state?.siteUrl && <p className="text-center font-mono text-xs text-muted-foreground">connected to {state.siteUrl}</p>}
      </div>
    </PaneFrame>
  );
}
function AppVersion() {
  const { able, result, check } = useAppUpdate();
  const said = !able ? "It looks for a newer version by itself." : result === "looking" ? "Looking…" : result === "none" ? "You have the newest version." : result === "failed" ? "Couldn't look just now. Try again in a moment."
    : result === "found" ? "There is a newer version. Your phone is asking about it." : "It also looks by itself, about once an hour.";
  return (
    <section className="rounded-2xl border-2 border-foreground bg-card p-5" data-testid="section-app-version">
      <h3 className="font-display text-xl font-extrabold">MaxNet app</h3>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <div className="min-w-[10rem] flex-1">
          <p className="font-semibold" data-testid="text-app-version">Version {APP_VERSION}</p>
          <p className={"text-xs " + (result === "failed" ? "text-destructive" : "text-muted-foreground")} role="status" data-testid="text-app-update">{said}</p>
        </div>
        {able && <button type="button" disabled={result === "looking"} onClick={check} className="sticker sticker-hover flex min-h-11 items-center gap-2 px-4 text-sm font-bold" data-testid="button-check-update">{result === "looking" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCw className="h-4 w-4" />}Check for updates</button>}
      </div>
    </section>
  );
}
function Row({ label, sub, children }: { label: string; sub: string; children: React.ReactNode }) {
  return <div className="flex items-center gap-3 border-t-2 border-dashed border-foreground/15 py-3"><div className="flex-1"><p className="font-semibold">{label}</p><p className="text-xs text-muted-foreground">{sub}</p></div>{children}</div>;
}
