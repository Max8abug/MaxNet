import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useAuth } from "@/lib/auth-store";
import {
  changePassword, changeUsername, fetchNotificationSettings, requestNotificationEmail, saveNotificationPreferences, submitDeviceAppeal,
  type AuthUser, type NotificationChannelPreferences, type NotificationPreferences,
} from "@/lib/api";
import { announceAccountChange, watchAccount } from "@/lib/account-sync";
import { fileToDataUrl } from "@/lib/image-upload";
import { THEME_OPTIONS, useThemeMode } from "@/lib/theme";
import { TIME_ZONE_OPTIONS } from "@/lib/time-settings";
import { MonoPicture } from "./MonoPicture";
import { NOTIFICATION_DEFAULTS } from "./NotificationPreferences";
import "./AccountTerminal.css";

const SOCIAL_URL = `${import.meta.env.BASE_URL}companion/`;

/** Runs one account action at a time and reports it on the bottom line. True when it worked. */
type Run = (action: () => Promise<unknown>, done: string) => Promise<boolean>;
interface PanelProps { user: AuthUser; busy: boolean; run: Run }

const TABS = ["Account", "Picture", "Profile", "Display", "Alerts", "Security"] as const;
type Tab = (typeof TABS)[number];

export default function AccountTerminal({ onEnter, onQuit }: { onEnter: () => void; onQuit?: () => void }) {
  const { user, loading } = useAuth();
  const [tab, setTab] = useState<Tab>("Account");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ text: string; bad?: boolean } | null>(null);
  const working = useRef(false);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void useAuth.getState().refresh();
    const title = document.title;
    document.title = "Account — MaxNet";
    const stop = watchAccount(() => { if (!working.current) void useAuth.getState().sync(); });
    return () => { stop(); document.title = title; };
  }, []);

  // A different account, or none, starts again from the first page.
  useEffect(() => { setTab("Account"); }, [user?.id]);
  useEffect(() => { panelRef.current?.scrollTo(0, 0); }, [tab, user?.id]);

  const run: Run = async (action, done) => {
    if (working.current) return false;
    working.current = true;
    setBusy(true);
    setStatus(null);
    try {
      await action();
      setStatus({ text: done });
      return true;
    } catch (error: any) {
      setStatus({ text: error?.message || "That did not work. Please try again.", bad: true });
      return false;
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  const panel: PanelProps | null = user && { user, busy, run };
  return (
    <main className="at">
      <header className="at-top">
        <h1>MAXNET ACCOUNTS</h1>
        <p>{user ? `Signed in: ${user.username}` : loading ? "" : "Not signed in"}</p>
        <button className="at-key" onClick={onQuit} data-testid="button-account-quit">QUIT</button>
      </header>
      <div className="at-body">
        {user && (
          <nav className="at-nav" aria-label="Account pages">
            {TABS.map((name) => (
              <button key={name} aria-current={tab === name ? "page" : undefined} onClick={() => { setTab(name); setStatus(null); }}>
                {name}
              </button>
            ))}
          </nav>
        )}
        <div className="at-panel" ref={panelRef}>
          {loading ? <p>READING ACCOUNT...</p>
            : !panel ? <SignIn busy={busy} run={run} />
              : <div key={panel.user.id}>
                {tab === "Account" && <Overview {...panel} onEnter={onEnter} />}
                {tab === "Picture" && <PicturePage {...panel} />}
                {tab === "Profile" && <ProfilePage {...panel} />}
                {tab === "Display" && <DisplayPage {...panel} />}
                {tab === "Alerts" && <AlertsPage {...panel} />}
                {tab === "Security" && <SecurityPage {...panel} />}
              </div>}
        </div>
      </div>
      <footer className="at-status">
        <span role="status">{busy ? "WORKING..." : status && !status.bad ? status.text : ""}</span>
        <span role="alert">{!busy && status?.bad ? <><strong>ERROR</strong> {status.text}</> : null}</span>
        {!busy && !status && <span aria-hidden="true">READY </span>}
        <span className="at-caret" aria-hidden="true">█</span>
      </footer>
    </main>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="at-field"><span>{label}</span>{children}</label>;
}

/** Radio buttons drawn as text; browser drop-down lists would bring their own colours. */
function Picks<T extends string>({ legend, name, options, value, disabled, onPick }: {
  legend: string; name: string; options: readonly { value: T; label: string; swatch?: string }[]; value: T; disabled?: boolean; onPick: (value: T) => void;
}) {
  return (
    <fieldset className="at-picks">
      <legend className="sr-only">{legend}</legend>
      {options.map((option) => (
        <label className="at-pick" key={option.value}>
          <input type="radio" name={name} checked={value === option.value} disabled={disabled} onChange={() => onPick(option.value)} />
          <i aria-hidden="true">{value === option.value ? "(•)" : "( )"}</i>
          {option.swatch && <span className="at-swatch" style={{ background: option.swatch }} aria-hidden="true" />}
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}

function SignIn({ busy, run }: { busy: boolean; run: Run }) {
  const { login, signup } = useAuth();
  const [joining, setJoining] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [appeal, setAppeal] = useState<"no" | "needed" | "sent">("no");
  const [message, setMessage] = useState("");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      if (joining && password !== again) throw new Error("The two passwords do not match.");
      try {
        await (joining ? signup : login)(username, password);
      } catch (error: any) {
        if (error?.code === "DEVICE_APPEAL_REQUIRED") setAppeal("needed");
        throw error;
      }
      // The site answers without an error even when the browser refuses its cookie.
      if (!useAuth.getState().user) throw new Error("Your browser did not keep the sign-in. Check that cookies are allowed.");
    }, joining ? "Account created. You are signed in." : "Signed in.");
  };
  const change = (next: boolean) => { setJoining(next); setAppeal("no"); setAgain(""); };

  return (
    <>
      <h2>{joining ? "CREATE ACCOUNT" : "SIGN IN"}</h2>
      <p>One account for MaxNet OS and MaxNet Social. Sign in here and you are signed in to both.</p>
      <form onSubmit={submit}>
        <Field label="Username">
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={32} required autoFocus />
        </Field>
        <Field label={joining ? "Password (8 to 128 characters)" : "Password"}>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={joining ? "new-password" : "current-password"} required />
        </Field>
        {joining && (
          <Field label="Password again">
            <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" required />
          </Field>
        )}
        <div className="at-row">
          <button className="at-key at-main" disabled={busy}>{joining ? "CREATE ACCOUNT" : "SIGN IN"}</button>
          <button type="button" className="at-key" onClick={() => change(!joining)}>{joining ? "I HAVE AN ACCOUNT" : "CREATE ACCOUNT"}</button>
        </div>
      </form>
      {appeal === "needed" && !joining && (
        <form className="at-box" onSubmit={(event) => {
          event.preventDefault();
          void run(async () => { await submitDeviceAppeal(username, password, message); setAppeal("sent"); }, "Appeal sent.");
        }}>
          <h3>ADMIN REVIEW REQUIRED</h3>
          <p>Your password was accepted, but this device is paused until an admin reviews it.</p>
          <Field label="Why should this account be allowed here?">
            <textarea value={message} maxLength={2000} required onChange={(e) => setMessage(e.target.value)} />
          </Field>
          <div className="at-row"><button className="at-key at-main" disabled={busy || !message.trim()}>SEND APPEAL</button></div>
        </form>
      )}
      {appeal === "sent" && <p>Your appeal was sent to the admins. Try signing in again after it has been reviewed.</p>}
    </>
  );
}

function Overview({ user, busy, run, onEnter }: PanelProps & { onEnter: () => void }) {
  return (
    <>
      <h2>{user.username.toUpperCase()}</h2>
      <div className="at-frames">
        <MonoPicture src={user.avatarUrl || null} width={64} height={64} label="Your picture" />
        <dl className="at-list">
          <dt>Account no.</dt><dd>{user.id}</dd>
          <dt>Rank</dt><dd>{user.isAdmin ? "Administrator" : user.rank || "Member"}</dd>
          <dt>About</dt><dd>{user.bio || "Nothing written yet"}</dd>
        </dl>
      </div>
      <p>This sign-in covers MaxNet OS and MaxNet Social in this browser.</p>
      <div className="at-row">
        <button className="at-key" onClick={onEnter}>OPEN MAXNET OS</button>
        <a className="at-key" href={SOCIAL_URL}>OPEN SOCIAL</a>
      </div>
      <div className="at-row">
        <button className="at-key" disabled={busy} onClick={() => void run(async () => {
          await useAuth.getState().logout();
          // Signing out ignores network errors, so make sure it really happened.
          await useAuth.getState().refresh();
          if (useAuth.getState().user) throw new Error("You are still signed in. Please try again.");
        }, "Signed out of MaxNet OS and Social.")}>SIGN OUT</button>
      </div>
    </>
  );
}

/** Choose, check in amber, then save. `size` is the longest side kept, in pixels. */
function PictureSlot({ current, label, width, height, size, busy, run, onSave, onRemove }: {
  current: string | null; label: string; width: number; height: number; size: number; busy: boolean; run: Run;
  onSave: (dataUrl: string) => Promise<void>; onRemove: () => Promise<void>;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const pick = (file: File | undefined) => {
    if (!file) return;
    void run(async () => {
      try { setPicked(await fileToDataUrl(file, size)); }
      catch { throw new Error("That file could not be read as a picture."); }
    }, "Picture ready. Press SAVE to keep it.");
  };
  return (
    <div className={over ? "at-dropping" : undefined}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files[0]); }}>
      <div className="at-frames">
        <figure><figcaption>NOW</figcaption><MonoPicture src={current} width={width} height={height} label={`Current ${label}`} /></figure>
        {picked && <figure><figcaption>NEW</figcaption><MonoPicture src={picked} width={width} height={height} label={`New ${label}`} /></figure>}
      </div>
      <div className="at-row">
        {picked ? (
          <>
            <button className="at-key at-main" disabled={busy} onClick={() => void run(() => onSave(picked), "Picture saved.").then((ok) => { if (ok) setPicked(null); })}>SAVE</button>
            <button className="at-key" disabled={busy} onClick={() => setPicked(null)}>CANCEL</button>
          </>
        ) : (
          <>
            <label className="at-key at-file">
              CHOOSE PICTURE
              <input type="file" accept="image/*" aria-label={`Choose ${label}`} disabled={busy} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
            <button className="at-key" disabled={busy || !current} onClick={() => void run(onRemove, "Picture removed.")}>REMOVE</button>
          </>
        )}
      </div>
    </div>
  );
}

const save = (data: Parameters<ReturnType<typeof useAuth.getState>["updateProfile"]>[0]) => useAuth.getState().updateProfile(data);

function PicturePage({ user, busy, run }: PanelProps) {
  return (
    <>
      <h2>PROFILE PICTURE</h2>
      <p>This screen only has amber. Everyone else sees your picture in full colour.</p>
      <PictureSlot current={user.avatarUrl || null} label="profile picture" width={112} height={112} size={384} busy={busy} run={run}
        onSave={(avatarUrl) => save({ avatarUrl })} onRemove={() => save({ avatarUrl: null })} />
    </>
  );
}

const SERVICES = [
  { value: "", label: "Not set" }, { value: "website", label: "Website" },
  { value: "companion_app", label: "Companion app" }, { value: "both", label: "Both" },
] as const;

function ProfilePage({ user, busy, run }: PanelProps) {
  const [bio, setBio] = useState(user.bio || "");
  return (
    <>
      <h2>PROFILE</h2>
      <form className="at-box" onSubmit={(e) => { e.preventDefault(); void run(() => save({ bio }), "Description saved."); }}>
        <h3>ABOUT YOU</h3>
        <Field label={`Shown on your Network profile (${bio.length}/280)`}>
          <textarea value={bio} maxLength={280} onChange={(e) => setBio(e.target.value)} />
        </Field>
        <div className="at-row"><button className="at-key at-main" disabled={busy || bio === (user.bio || "")}>SAVE</button></div>
      </form>
      <section className="at-box">
        <h3>PREFERRED SERVICE</h3>
        <p className="at-dim">Anyone can see this. It does not show what you are doing now.</p>
        <Picks legend="Preferred MaxNet service" name="service" options={SERVICES} value={user.servicePreference ?? ""} disabled={busy}
          onPick={(value) => void run(() => save({ servicePreference: value || null }), "Preferred service saved.")} />
      </section>
      <section className="at-box">
        <h3>TIME ZONE</h3>
        <Picks legend="Time zone" name="zone" options={TIME_ZONE_OPTIONS} value={(user.timeZone || "") as (typeof TIME_ZONE_OPTIONS)[number]["value"]} disabled={busy}
          onPick={(value) => void run(() => save({ timeZone: value || null }), "Time zone saved.")} />
      </section>
    </>
  );
}

const COLOURS = [
  ["#008080", "Teal"], ["#000080", "Navy"], ["#3a6ea5", "Blue"], ["#2e6b34", "Green"], ["#7b1f2b", "Maroon"],
  ["#5b3a8c", "Purple"], ["#c06a1c", "Orange"], ["#d8c9a3", "Cream"], ["#808080", "Grey"], ["#000000", "Black"],
] as const;

/** The colour's brightness as an amber shade. */
function amber(hex: string) {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  return `hsl(41 100% ${Math.round(4 + ((r * 0.3 + g * 0.59 + b * 0.11) / 255) * 58)}%)`;
}

function DisplayPage({ user, busy, run }: PanelProps) {
  const { theme, setTheme, themeSaving, themeError } = useThemeMode();
  const [hex, setHex] = useState(user.backgroundColor || "#008080");
  const valid = /^#[0-9a-f]{6}$/i.test(hex);
  return (
    <>
      <h2>DISPLAY</h2>
      <p>How MaxNet OS looks when you are signed in.</p>
      <section className="at-box">
        <h3>THEME</h3>
        <Picks legend="Display theme" name="theme" options={THEME_OPTIONS} value={theme} onPick={setTheme} />
        <p role="status">{themeSaving ? "Saving theme..." : themeError || ""}</p>
      </section>
      <section className="at-box">
        <h3>BACKGROUND PICTURE</h3>
        <PictureSlot current={user.backgroundUrl || null} label="background" width={176} height={110} size={1600} busy={busy} run={run}
          onSave={(backgroundUrl) => save({ backgroundUrl, backgroundColor: null })} onRemove={() => save({ backgroundUrl: null })} />
      </section>
      <section className="at-box">
        <h3>BACKGROUND PICTURE, DARK THEMES</h3>
        <PictureSlot current={user.darkBackgroundUrl || null} label="dark theme background" width={176} height={110} size={1600} busy={busy} run={run}
          onSave={(darkBackgroundUrl) => save({ darkBackgroundUrl })} onRemove={() => save({ darkBackgroundUrl: null })} />
      </section>
      <form className="at-box" onSubmit={(e) => { e.preventDefault(); void run(() => save({ backgroundColor: hex, backgroundUrl: null }), "Background colour saved."); }}>
        <h3>PLAIN BACKGROUND COLOUR</h3>
        <p className="at-dim">Replaces the background picture for light themes. Shades here show brightness only.</p>
        <Picks legend="Background colour" name="colour" options={COLOURS.map(([value, label]) => ({ value: value as string, label, swatch: amber(value) }))} value={hex.toLowerCase()} onPick={setHex} />
        <Field label="Or a colour code">
          <input value={hex} maxLength={7} spellCheck={false} autoCapitalize="none" onChange={(e) => setHex(e.target.value)} aria-invalid={!valid} />
        </Field>
        <div className="at-row">
          <button className="at-key at-main" disabled={busy || !valid || (hex === user.backgroundColor && !user.backgroundUrl)}>USE COLOUR</button>
          <button type="button" className="at-key" disabled={busy || !user.backgroundColor} onClick={() => void run(() => save({ backgroundColor: null }), "Background colour cleared.")}>CLEAR</button>
        </div>
      </form>
    </>
  );
}

const ALERTS = [["directMessages", "Direct messages"], ["siteNews", "Site news"], ["planner", "Planner reminders"]] as const;
const CHAT = [{ value: "all", label: "All messages" }, { value: "mentions", label: "Only @mentions" }, { value: "off", label: "Off" }] as const;

function AlertsPage({ busy, run }: PanelProps) {
  const [settings, setSettings] = useState<NotificationPreferences | null>(null);
  const [email, setEmail] = useState("");
  const [verified, setVerified] = useState(false);
  const [failed, setFailed] = useState(false);
  const load = () => {
    setFailed(false);
    fetchNotificationSettings().then((result) => {
      setSettings({ push: { ...NOTIFICATION_DEFAULTS.push, ...result.preferences?.push }, email: { ...NOTIFICATION_DEFAULTS.email, ...result.preferences?.email } });
      setEmail(result.email);
      setVerified(result.emailVerified);
    }).catch(() => setFailed(true));
  };
  useEffect(load, []);

  if (failed) return <><h2>ALERTS</h2><p>Your alert settings could not be read.</p><button className="at-key" onClick={load}>TRY AGAIN</button></>;
  if (!settings) return <><h2>ALERTS</h2><p>READING...</p></>;

  const update = async (channel: "push" | "email", change: Partial<NotificationChannelPreferences>) => {
    const next = { ...settings, [channel]: { ...settings[channel], ...change } };
    setSettings(next);
    if (!await run(() => saveNotificationPreferences(next), "Alert settings saved.")) setSettings(settings);
  };
  return (
    <>
      <h2>ALERTS</h2>
      <section className="at-box">
        <h3>WHAT AND WHERE</h3>
        <table className="at-alerts">
          <thead><tr><th scope="col">Tell me about</th><th scope="col">Push</th><th scope="col">Email</th></tr></thead>
          <tbody>
            {ALERTS.map(([key, label]) => (
              <tr key={key}>
                <th scope="row">{label}</th>
                {(["push", "email"] as const).map((channel) => (
                  <td key={channel}>
                    <label className="at-pick">
                      <input type="checkbox" checked={settings[channel][key]} disabled={busy} aria-label={`${label} by ${channel}`}
                        onChange={(e) => void update(channel, { [key]: e.target.checked })} />
                      <i aria-hidden="true">{settings[channel][key] ? "[X]" : "[ ]"}</i>
                    </label>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {(["push", "email"] as const).map((channel) => (
        <section className="at-box" key={channel}>
          <h3>CHAT BY {channel.toUpperCase()}</h3>
          <Picks legend={`Chat alerts by ${channel}`} name={`chat-${channel}`} options={CHAT} value={settings[channel].chat} disabled={busy}
            onPick={(chat) => void update(channel, { chat })} />
        </section>
      ))}
      <form className="at-box" onSubmit={(e) => { e.preventDefault(); void run(() => requestNotificationEmail(email), "Verification email sent. Check your inbox."); }}>
        <h3>EMAIL ADDRESS</h3>
        <p className="at-dim">{verified ? "Verified." : "Email alerts start after you verify your address."}</p>
        <Field label="Email">
          <input type="email" autoComplete="email" value={email} required onChange={(e) => { setEmail(e.target.value); setVerified(false); }} />
        </Field>
        <div className="at-row"><button className="at-key at-main" disabled={busy || !email}>{verified ? "SEND AGAIN" : "VERIFY"}</button></div>
      </form>
    </>
  );
}

function SecurityPage({ user, busy, run }: PanelProps) {
  const [name, setName] = useState("");
  const [namePassword, setNamePassword] = useState("");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");

  const rename = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await changeUsername(namePassword, name);
      await useAuth.getState().refresh();
      announceAccountChange();
      setName("");
      setNamePassword("");
    }, "Username changed.");
  };
  const repassword = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      if (next !== again) throw new Error("The two new passwords do not match.");
      await changePassword(current, next);
      setCurrent(""); setNext(""); setAgain("");
    }, "Password changed.");
  };
  return (
    <>
      <h2>SECURITY</h2>
      <form className="at-box" onSubmit={repassword}>
        <h3>PASSWORD</h3>
        <input className="sr-only" type="text" value={user.username} autoComplete="username" readOnly tabIndex={-1} aria-hidden="true" />
        <Field label="Current password"><input type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} /></Field>
        <Field label="New password (8 to 128 characters)"><input type="password" autoComplete="new-password" required value={next} onChange={(e) => setNext(e.target.value)} /></Field>
        <Field label="New password again"><input type="password" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} /></Field>
        <div className="at-row"><button className="at-key at-main" disabled={busy}>CHANGE PASSWORD</button></div>
      </form>
      <form className="at-box" onSubmit={rename}>
        <h3>USERNAME</h3>
        <p>Your page, website, messages and posts all move to the new name. Your old name stays reserved for you: nobody else can take it.</p>
        <Field label={`New username (now ${user.username})`}><input autoComplete="off" autoCapitalize="none" spellCheck={false} minLength={2} maxLength={32} required value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Current password"><input type="password" autoComplete="current-password" required value={namePassword} onChange={(e) => setNamePassword(e.target.value)} /></Field>
        <div className="at-row"><button className="at-key at-main" disabled={busy}>CHANGE USERNAME</button></div>
      </form>
    </>
  );
}
