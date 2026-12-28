import { useState } from "react";
import { APP_FOLDERS, launchApp, useDesktopApps } from "../lib/desktop-apps";
import { PixelIcon } from "../lib/pixel-icons";
import { useDesktopStore } from "../store";
import { AppIcon, placeOnDesktop } from "./AppIcon";

/** The file manager: every app and game this person can open, by folder. */
export function MyComputer({ page }: { page: string }) {
  const apps = useDesktopApps();
  const icons = useDesktopStore((state) => state.icons);
  const removeIcon = useDesktopStore((state) => state.removeIcon);
  const [query, setQuery] = useState("");
  const wanted = query.trim().toLowerCase();
  const shown = apps.filter((app) => app.label.toLowerCase().includes(wanted));

  return (
    <div className="my-computer">
      <div className="my-computer-bar">
        <span className="my-computer-address win98-inset bg-white"><PixelIcon name="mycomputer" />My Computer</span>
        <input type="search" className="win98-inset bg-white px-1" placeholder="Find an app" aria-label="Find an app" value={query} onChange={(event) => setQuery(event.target.value)} />
      </div>
      <div className="my-computer-files win98-inset bg-white">
        {APP_FOLDERS.map((folder) => {
          const inside = shown.filter((app) => app.folder === folder);
          return inside.length > 0 && (
            <section key={folder} aria-label={folder}>
              <h3><PixelIcon name="folder" />{folder}</h3>
              <div className="my-computer-grid">
                {inside.map((app) => {
                  const open = () => launchApp(page, app);
                  const onDesktop = icons.some((icon) => icon.key === app.key);
                  return (
                    <AppIcon key={app.key} app={app} onOpen={open} actions={[
                      { label: "Open", act: open },
                      onDesktop
                        ? { label: "Remove from Desktop", act: () => removeIcon(app.key) }
                        : { label: "Add to Desktop", act: () => placeOnDesktop(app.key) },
                    ]} />
                  );
                })}
              </div>
            </section>
          );
        })}
        {shown.length === 0 && <p>No app is called that.</p>}
      </div>
      <div className="my-computer-status">
        <span>{shown.length} {shown.length === 1 ? "app" : "apps"}</span>
        <span>Drag an icon onto the desktop to keep it there</span>
      </div>
    </div>
  );
}
