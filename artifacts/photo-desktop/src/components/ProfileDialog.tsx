import { useRef, useState } from "react";
import { useAuth } from "../lib/auth-store";
import { changePassword, changeUsername, type MaxNetServicePreference } from "../lib/api";
import { THEME_OPTIONS, useThemeMode } from "../lib/theme";
import { TIME_ZONE_OPTIONS } from "../lib/time-settings";
import { ProfileDialogFrame } from "./ProfileDialogFrame";

interface Props { onClose: () => void; mobile?: boolean; }

function fileToDataUrl(file: File, maxSize = 512): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.85));
      };
      img.onerror = reject;
      img.src = reader.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function fileToDataUrlRaw(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function ProfileDialog({ onClose, mobile = false }: Props) {
  const { user, updateProfile } = useAuth();
  const { theme, setTheme, themeSaving, themeError } = useThemeMode();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [color, setColor] = useState(user?.backgroundColor || "#008080");
  const [timeZone, setTimeZone] = useState(user?.timeZone || "");
  const [bio, setBio] = useState(user?.bio || "");
  const [bioNotice, setBioNotice] = useState<string | null>(null);
  const [servicePreference, setServicePreference] = useState<MaxNetServicePreference | "">(user?.servicePreference ?? "");
  const [servicePreferenceNotice, setServicePreferenceNotice] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null);
  const [newUsername, setNewUsername] = useState("");
  const [usernamePassword, setUsernamePassword] = useState("");
  const [usernameNotice, setUsernameNotice] = useState<string | null>(null);
  const avatarRef = useRef<HTMLInputElement>(null);
  const bgRef = useRef<HTMLInputElement>(null);
  const darkBgRef = useRef<HTMLInputElement>(null);

  if (!user) return null;

  async function pickAvatar(file: File) {
    setBusy(true); setErr(null);
    try {
      // Store at higher resolution so small chat/forum displays stay sharp.
      const dataUrl = await fileToDataUrl(file, 384);
      await updateProfile({ avatarUrl: dataUrl });
    } catch (e: any) { setErr(e?.message || "Failed"); }
    finally { setBusy(false); }
  }

  async function pickBg(file: File) {
    setBusy(true); setErr(null);
    try {
      const dataUrl = await fileToDataUrl(file, 1600);
      await updateProfile({ backgroundUrl: dataUrl, backgroundColor: null });
    } catch (e: any) { setErr(e?.message || "Failed"); }
    finally { setBusy(false); }
  }

  async function pickDarkBg(file: File) {
    setBusy(true); setErr(null);
    try {
      const dataUrl = await fileToDataUrl(file, 1600);
      await updateProfile({ darkBackgroundUrl: dataUrl });
    } catch (e: any) { setErr(e?.message || "Failed"); }
    finally { setBusy(false); }
  }

  async function applyColor() {
    setBusy(true); setErr(null);
    try { await updateProfile({ backgroundColor: color, backgroundUrl: null }); }
    catch (e: any) { setErr(e?.message || "Failed"); }
    finally { setBusy(false); }
  }

  async function clearAvatar() {
    setBusy(true);
    try { await updateProfile({ avatarUrl: null }); }
    finally { setBusy(false); }
  }

  async function clearBg() {
    setBusy(true);
    try { await updateProfile({ backgroundUrl: null, darkBackgroundUrl: null, backgroundColor: null }); }
    finally { setBusy(false); }
  }

  async function clearLightBg() {
    setBusy(true); setErr(null);
    try { await updateProfile({ backgroundUrl: null }); }
    catch (e: any) { setErr(e?.message || "Failed"); }
    finally { setBusy(false); }
  }

  async function clearDarkBg() {
    setBusy(true); setErr(null);
    try { await updateProfile({ darkBackgroundUrl: null }); }
    catch (e: any) { setErr(e?.message || "Failed"); }
    finally { setBusy(false); }
  }

  async function applyTimeZone(value: string) {
    setTimeZone(value);
    setBusy(true); setErr(null);
    try {
      await updateProfile({ timeZone: value || null });
    } catch (e: any) {
      setErr(e?.message || "Failed to save time zone");
    } finally {
      setBusy(false);
    }
  }

  async function applyBio() {
    setBusy(true); setErr(null); setBioNotice(null);
    try {
      await updateProfile({ bio: bio.slice(0, 280) });
      setBioNotice("Profile description saved.");
    } catch (e: any) {
      setErr(e?.message || "Could not save profile description.");
    } finally { setBusy(false); }
  }

  async function applyServicePreference(value: string) {
    const next = value as MaxNetServicePreference | "";
    setServicePreference(next);
    setBusy(true); setErr(null); setServicePreferenceNotice(null);
    try {
      await updateProfile({ servicePreference: next || null });
      setServicePreferenceNotice("Service preference saved.");
    } catch (e: any) {
      setServicePreference(useAuth.getState().user?.servicePreference ?? "");
      setErr(e?.message || "Could not save service preference.");
    } finally {
      setBusy(false);
    }
  }

  async function applyPassword() {
    setBusy(true); setErr(null); setPasswordNotice(null);
    if (newPassword !== confirmPassword) {
      setErr("New passwords do not match.");
      setBusy(false);
      return;
    }
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordNotice("Password changed.");
    } catch (e: any) {
      setErr(e?.message || "Could not change password");
    } finally {
      setBusy(false);
    }
  }

  async function applyUsername() {
    if (!newUsername.trim() || !usernamePassword) return;
    setBusy(true); setErr(null); setUsernameNotice(null);
    try {
      const result = await changeUsername(usernamePassword, newUsername);
      await useAuth.getState().refresh();
      setNewUsername("");
      setUsernamePassword("");
      setUsernameNotice(`Username changed to ${result.username}.`);
    } catch (e: any) {
      setErr(e?.message || "Could not change username");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ProfileDialogFrame title={`Profile Settings — ${user.username}`} mobile={mobile} onClose={onClose}>
        <div className="win98-inset bg-[#c0c0c0] min-h-0 flex-1 overflow-y-auto p-3 text-sm" data-testid="profile-settings-content">
          <div className="flex flex-col gap-3">
          <div className="flex items-center gap-3">
            {user.avatarUrl
              ? <img src={user.avatarUrl} alt="" className="w-16 h-16 win98-inset object-cover" style={{ imageRendering: "auto" }} />
              : <div className="w-16 h-16 win98-inset bg-gray-300 flex items-center justify-center text-2xl">?</div>}
            <div className="flex flex-col gap-1 flex-1">
              <button className="win98-button px-2 py-0.5" disabled={busy} onClick={() => avatarRef.current?.click()}>
                Change Avatar...
              </button>
              <button className="win98-button px-2 py-0.5 text-xs" disabled={busy} onClick={clearAvatar}>
                Remove Avatar
              </button>
            </div>
            <input ref={avatarRef} type="file" accept="image/*" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void pickAvatar(f); e.target.value = ""; }} />
          </div>

          <div className="border-t border-gray-400 pt-2">
            <div className="font-bold mb-1">Light Mode Background</div>
            <div className="flex flex-col gap-1">
              <button className="win98-button px-2 py-0.5" disabled={busy} onClick={() => bgRef.current?.click()}>
                Upload Background Image...
              </button>
              <input ref={bgRef} type="file" accept="image/*" className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void pickBg(f); e.target.value = ""; }} />
              <div className="flex items-center gap-2 mt-1">
                <span>Solid color:</span>
                <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="win98-inset" />
                <button className="win98-button px-2 py-0.5" disabled={busy} onClick={applyColor}>Apply</button>
              </div>
              <button className="win98-button px-2 py-0.5 text-xs self-start" disabled={busy || !user.backgroundUrl} onClick={clearLightBg}>
                Reset Light Background
              </button>
            </div>
          </div>
          <div className="border-t border-gray-400 pt-2">
            <div className="font-bold mb-1">Dark Mode Background</div>
            <div className="text-[11px] text-gray-700 mb-1">
              Used only while dark mode is enabled. If empty, the site’s dark default is used.
            </div>
            <button className="win98-button px-2 py-0.5" disabled={busy} onClick={() => darkBgRef.current?.click()}>
              Upload Dark Background Image...
            </button>
            <input ref={darkBgRef} type="file" accept="image/*" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void pickDarkBg(f); e.target.value = ""; }} />
            <button className="win98-button px-2 py-0.5 text-xs self-start mt-1" disabled={busy || !user.darkBackgroundUrl} onClick={clearDarkBg}>
              Reset Dark Background
            </button>
          </div>
          <button className="win98-button px-2 py-0.5 text-xs self-start" disabled={busy || (!user.backgroundUrl && !user.darkBackgroundUrl && !user.backgroundColor)} onClick={clearBg}>
            Reset All Backgrounds
          </button>
          <div className="border-t border-gray-400 pt-2">
            <div className="font-bold mb-1">Profile description</div>
            <p className="text-[11px] text-gray-700 mb-1">A short introduction shown on your Network profile (up to 280 characters).</p>
            <textarea
              className="win98-inset w-full min-h-16 p-1"
              maxLength={280}
              value={bio}
              disabled={busy}
              onChange={(event) => setBio(event.target.value)}
              aria-label="Profile description"
              data-testid="input-profile-description"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px]">{bio.length}/280</span>
              <button className="win98-button px-2 py-0.5 text-xs" disabled={busy || bio === (user.bio || "")} onClick={() => void applyBio()} data-testid="button-save-profile-description">
                {busy ? "Saving…" : "Save description"}
              </button>
            </div>
            {bioNotice && <div className="text-green-700 text-xs" role="status">{bioNotice}</div>}
          </div>
          <div className="border-t border-gray-400 pt-2">
            <div className="font-bold mb-1">Preferred MaxNet service</div>
            <p className="text-[11px] text-gray-700 mb-1">Choose what you prefer; this appears publicly and does not show your current activity.</p>
            <select
              className="win98-inset w-full px-1 py-0.5"
              value={servicePreference}
              disabled={busy}
              onChange={(event) => void applyServicePreference(event.target.value)}
              aria-label="Preferred MaxNet service"
              data-testid="select-service-preference"
            >
              <option value="">Not set</option>
              <option value="website">Website</option>
              <option value="companion_app">Companion app</option>
              <option value="both">Both</option>
            </select>
            {servicePreferenceNotice && <div className="text-green-700 text-xs mt-1" role="status">{servicePreferenceNotice}</div>}
          </div>
          <div className="border-t border-gray-400 pt-2">
            <div className="font-bold mb-1">Username</div>
            <div className="text-[11px] text-gray-700 mb-1">
              Changing your username also updates your personal page address. Your current password is required.
            </div>
            <div className="flex flex-col gap-1">
              <input
                className="win98-inset px-1 py-0.5"
                placeholder={`New username (current: ${user.username})`}
                value={newUsername}
                disabled={busy}
                onChange={(e) => setNewUsername(e.target.value)}
              />
              <input
                className="win98-inset px-1 py-0.5"
                type="password"
                autoComplete="current-password"
                placeholder="Current password"
                value={usernamePassword}
                disabled={busy}
                onChange={(e) => setUsernamePassword(e.target.value)}
              />
              <button
                className="win98-button px-2 py-0.5 text-xs self-start"
                disabled={busy || !newUsername.trim() || !usernamePassword}
                onClick={() => void applyUsername()}
              >
                Change Username
              </button>
              {usernameNotice && <div className="text-green-700 text-xs">{usernameNotice}</div>}
            </div>
          </div>
          <div className="border-t border-gray-400 pt-2">
            <div className="font-bold mb-1">Password</div>
            <div className="flex flex-col gap-1">
              <input
                className="win98-inset px-1 py-0.5"
                type="password"
                autoComplete="current-password"
                placeholder="Current password"
                value={currentPassword}
                disabled={busy}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
              <input
                className="win98-inset px-1 py-0.5"
                type="password"
                autoComplete="new-password"
                placeholder="New password (4-128 characters)"
                value={newPassword}
                disabled={busy}
                onChange={(e) => setNewPassword(e.target.value)}
              />
              <input
                className="win98-inset px-1 py-0.5"
                type="password"
                autoComplete="new-password"
                placeholder="Confirm new password"
                value={confirmPassword}
                disabled={busy}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
              <button
                className="win98-button px-2 py-0.5 text-xs self-start"
                disabled={busy || !currentPassword || !newPassword || !confirmPassword}
                onClick={() => void applyPassword()}
              >
                Change Password
              </button>
              {passwordNotice && <div className="text-green-700 text-xs">{passwordNotice}</div>}
            </div>
          </div>
          <div className="border-t border-gray-400 pt-2">
            <div className="font-bold mb-1">Display</div>
            <label className="flex flex-col gap-1">
              <span>Display theme</span>
              <select
                className="win98-inset w-full px-1 py-1"
                value={theme}
                onChange={(e) => setTheme(e.target.value as Parameters<typeof setTheme>[0])}
                data-testid="select-profile-display-theme"
              >
                {THEME_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
              <p className="mt-1 text-[10px]" role="status">
                {themeSaving ? "Saving theme…" : themeError ? "Your previous theme has been restored." : "Saved to your account; applies across the desktop and your signed-in devices."}
              </p>
              {themeError && <p className="mt-1 text-xs text-red-700" role="alert">{themeError}</p>}
            </label>
            <div className="text-xs text-gray-600 mt-1">
              Applies across the desktop, windows, and launcher.
            </div>
            <label className="flex items-center gap-2 mt-2">
              <span className="shrink-0">Time zone:</span>
              <select
                className="win98-inset min-w-0 flex-1 px-1 py-0.5"
                value={timeZone}
                disabled={busy}
                onChange={(e) => void applyTimeZone(e.target.value)}
              >
                {TIME_ZONE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
            <div className="text-xs text-gray-600 mt-1">
              Dates and times across the site use this setting.
            </div>
          </div>
          {err && <div className="text-red-700 text-xs">{err}</div>}
          </div>
        </div>
    </ProfileDialogFrame>
  );
}
