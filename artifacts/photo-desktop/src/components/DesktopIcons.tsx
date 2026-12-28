import { launchApp, MY_COMPUTER, useDesktopApps } from "../lib/desktop-apps";
import { useDesktopStore } from "../store";
import { AppIcon, ICON_CELL } from "./AppIcon";

/** My Computer, and the apps dragged out of it. They are the same on every desktop page. */
export function DesktopIcons({ page }: { page: string }) {
  const icons = useDesktopStore((state) => state.icons);
  const removeIcon = useDesktopStore((state) => state.removeIcon);
  const apps = useDesktopApps();
  const computer = icons.find((icon) => icon.key === MY_COMPUTER.key) ?? { key: MY_COMPUTER.key, x: 6, y: 6 };

  return [computer, ...icons.filter((icon) => icon !== computer)].map((icon) => {
    // An app that is archived, or needs a login this person lacks, keeps its place but is not shown.
    const app = icon.key === MY_COMPUTER.key ? MY_COMPUTER : apps.find((candidate) => candidate.key === icon.key);
    if (!app) return null;
    const open = () => launchApp(page, app);
    return (
      <AppIcon
        key={icon.key}
        app={app}
        onDesktop
        onOpen={open}
        actions={[
          { label: "Open", act: open },
          ...(app === MY_COMPUTER ? [] : [{ label: "Remove from Desktop", act: () => removeIcon(icon.key) }]),
        ]}
        // Kept in view when the browser window is smaller than when it was placed.
        style={{ left: `min(${icon.x}px, 100% - ${ICON_CELL.width}px)`, top: `min(${icon.y}px, 100% - ${ICON_CELL.height + 40}px)` }}
      />
    );
  });
}
