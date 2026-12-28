# MaxNet on your laptop

A private copy of the whole site for working on it: its own database, the server
and the pages, which update as you edit. It works without internet after the
first start, and it never touches the real site. Only this laptop can open it.

## Start it

1. Get the code. On GitHub press **Code > Download ZIP** and unpack it, or clone
   it if you want to push your changes later.
2. Open the `local` folder and start it:
   - **Windows:** double-click `start-windows.cmd`. If Windows warns about it,
     choose **More info > Run anyway**.
   - **Mac:** right-click `start-mac.command`, then **Open**.
   - **Linux:** run `bash local/start.sh` in a terminal.
3. Your browser opens the site. The first start downloads roughly 200 MB (more
   on a Mac), uses about 1.5 GB of disk and needs a few minutes; later ones
   take seconds.

To stop, press Q and then Enter in its window. Nothing else needs installing.

## Using it

- Sign up with your usual admin name to be the admin of this copy. It starts with
  no accounts, posts or uploads.
- To work with real content, download a **Site Backup** from the live site while it
  is up, and restore it here. Backups contain private data, so keep them safe.
- Editing pages (`artifacts/photo-desktop/src`) updates the browser at once. Editing
  the server (`artifacts/api-server/src`, `lib`) or Social
  (`artifacts/maxnet-desktop/src`) rebuilds it; then refresh the page.
- Things that live on the internet (some fonts, YouTube, GIF search) need a
  connection. The game ports are not included.

## Where things are

| Folder | What |
|---|---|
| `local/data` | The database, uploads and logs of this copy. Delete it (while stopped) to start over. |
| `local/tools`, `local/node_modules` | Downloaded tools. |

None of these are committed. If a start fails, the message names the log to read.
