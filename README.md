# CouchKit Fetch

Search torrents through Prowlarr and manage Transmission downloads from the couch.
Version 0.2.0 adds a local media Library to the desktop app. You can use it
without connecting either service.

## Build for Linux x86-64

Requires Bash, curl, sha256sum, unzip and tar. The build downloads a pinned
Electron runtime and verifies its checksum before packaging the app.

```bash
bash desktop/build.sh
```

Copy `dist/couchkit-fetch-linux-x64.tar.gz` to your Linux PC or Bazzite VM.
From the folder containing the archive, run

```bash
tar xzf couchkit-fetch-linux-x64.tar.gz
bash couchkit-fetch/install.sh
```

Launch **CouchKit Fetch** from the applications menu. To update, quit the app
and repeat the installation. Existing Harbor installations remain separate.

## Steam

Choose **Games → Add a Non-Steam Game → CouchKit Fetch**. If needed, browse
to `~/.local/share/couchkit-fetch/couchkit-fetch`. Use the Gamepad layout
and leave Proton disabled. Use `--windowed` to launch in a window.

## Connect

On first launch, **Connect** checks both services. Open **Settings** beside Downloads to change either connection later.
Live mode requires Python 3 on the machine running Fetch.

- For [CouchKit Setup](https://github.com/sciapan/couchkit-setup), leave the
  defaults and choose Connect. Fetch reads the API key on demand from the
  local rootless Podman container named `prowlarr`.
- For other installations, enter the service base URLs, including any proxy
  prefix (for example `https://media.example.org/prowlarr`). Fetch appends
  `/api/v1/…` and `/transmission/rpc` itself. Use HTTPS for remote credentials.
- Enter the Prowlarr API key from Settings → General. Auto-detection is only
  available at `http://localhost:9696` or `http://127.0.0.1:9696`. Supply a
  Transmission username and password if required.
- Type or paste into a field, or press A for the on-screen keyboard. Y accepts
  an edit and B cancels. Clear a saved secret with Backspace on the empty
  field or Clear on the on-screen keyboard, then reconnect.
- Configure your indexers and select that same Transmission server as the
  default download client in Prowlarr. Fetch does not change that setting.

After Connect, the header shows each active service separately. A check mark
means the service responded successfully, a cross means a check or queue read
failed, and a hollow circle means a check is pending. Rejected commands trigger
a separate connection check. Open Settings for failure details. While you
edit settings, the indicators refer to the active connections until Connect
succeeds. Fetch checks saved connections on startup, when the window becomes
visible, and every 30 seconds while visible.

Successful connections skip setup on later launches. Fetch uses the desktop
keyring through Electron safeStorage for manual secrets. If secure storage is
unavailable, Fetch warns you and keeps the new connection for this session
only. Any previous saved connection remains in place. Exiting Fetch leaves
downloads running.

## Library

Choose **Library** at startup or use the Library tab after connecting. The desktop
app uses Python 3 with SQLite. The browser prototype and demo do not access media.

1. Confirm the source folders and preferred methods. Fetch suggests
   `~/Downloads/CouchKit/complete` (Hardlink) and `~/Videos` (Copy). Use the
   actual host path for a custom Transmission mount. Remote downloads must be
   mounted locally. Add other drives as separate sources and avoid overlapping
   folders. Only point Fetch at completed files.
2. Choose a writable library root (default `~/Media/Library`). Save to create
   or open **`.couchkit.db` in that root**. Back up this file with your library.
   It tracks imports per file, including absolute source names, relative
   destinations, confirmed metadata and method. Source paths and preferences
   stay in Fetch's local settings. If a source is offline, choose **Edit source**
   to correct the path or reconnect the drive and choose **Retry scan**.
3. Pick a video or folder in Unorganized. Choose a method, edit metadata and
   review every destination before confirming. Use Y (F2) to review, B to go
   back and Y on the list to rescan. Only explicit confirmation imports media.
   Scans skip hidden folders, symbolic links and the destination subtree.
4. For mixed folders, exclude unrelated videos and organize the rest in a
   second pass. Fetch focuses the first video with missing episode numbers.
   Samples, trailers and extras require explicit inclusion when detected.
   Check inferred titles, years and episode numbers. Use sequential
   numbering for a single season in the displayed order. Matching sidecars
   such as `Film.ru.srt` travel with the video. Kodi can use the resulting
   `Movies` and `TV Shows` folders as separate sources.

Hardlink keeps seeding and shares video data with the original. Editing either
file changes both. Different mounts, subvolumes and some filesystems can prevent
linking even when the devices match. Choose Copy if linking fails. Copy keeps
independent files. Move also makes independent copies and needs temporary space
for the whole batch, even on the same drive. It checks file identity, size and
modification time before removing originals. Never choose Move for active torrents.

During import, Fetch shows the current file, file count and copy progress.
Keep Fetch open and drives connected until it finishes. Copy and Move stage the
batch before publishing files. An interruption during copying may leave hidden
`.couchkit-*.part` files on drives without anonymous temporary files or for large
batches. They are excluded from scans. If Fetch stops while publishing files,
the next scan checks the import journal in the library database and recognizes
completed files. Review the remaining files and import them again. Recovery
keeps the originals even for Move. Check the library before deleting any duplicates.
Don't edit the source or destination during import.
Existing files are never replaced. Renaming or modifying a copied file outside
Fetch may cause its source to reappear as unorganized.

Fetch suggests titles, years and episode numbers from filenames offline.
Review and correct them before importing. Once you configure and scan the
video sources in Kodi, Kodi can retrieve artwork and descriptions.

## Set up Kodi

Launch the Kodi Flatpak once to initialize its main profile, then close it.
Choose **Save and review Kodi setup** in Library settings for a new destination,
or **Set up Kodi** for a saved one. Review the path and proposed changes. Choose **Confirm Kodi setup** to
create missing Movies and TV Shows folders and register them as video sources.
Fetch adds a per-user read-only Flatpak permission for the saved library root
if it is hidden. Existing read-write access is preserved.

Fetch backs up an existing `sources.xml` beside the original in
`~/.var/app/tv.kodi.Kodi/data/userdata/` before editing it. Repeating setup
keeps existing paths and names. Changing the library does not remove old
sources or permissions. If a step fails, folders or access may already have
been added. Resolve the reported issue and retry.

Open **Kodi → Videos → Files** and set the content type and information
provider for each source. Run a library scan in Kodi when ready. Fetch does
not edit Kodi's video database or scan settings.

### Undo Kodi setup

Close Kodi and choose **Library settings → Undo Kodi setup** for the saved
library. Check the proposed removals and choose **Confirm Undo**. Fetch stores
its setup record in the local desktop profile for this library and path. It
only removes matching sources it added. It backs up the current sources file
before editing, preserving unrelated changes. Edited, missing or ambiguous
sources are skipped and the permission is retained in those cases.

Undo removes the recorded read-only grant if it still matches, restoring an
explicit denial if one existed. It leaves other permissions, media files,
folders, and Kodi library records in place. Setup from older versions without
a local record cannot be undone automatically. If you switch libraries,
select the original library again before undoing its setup.

## Controls

Use the D-pad or left stick to move, A to select and B to return.
Use the bottom row to switch between ЙЦУКЕН and QWERTY, clear, insert a space, delete or search.

- Left and Right move between tabs or keys. Up and Down move through lists and actions.
- X on setup or Search toggles larger text. F3 also toggles text size.
- Y cycles between seed count, smallest first and largest first while keeping the selected result.
- On the keyboard, X deletes a character and Y submits. B stops a pending search and keeps your draft. Press B while editing to discard edits.
- RB opens Downloads, then Library. Progress, speed and ETA refresh every three seconds while visible. Y refreshes immediately.
- LB returns to the selected result or unfinished keyboard draft. A opens a transfer and B cancels. Start opens the exit confirmation.
- After sending, focus stays on the Downloads tab. Press Down to select a transfer. If the list fails to refresh, press Y to retry without sending again.
- Keyboard shortcuts include F2 for Y and Shift+Enter to submit from the on-screen keyboard.

## Development

Launch with `--demo` to use sample data without contacting either service.

Run `bash tests/verify-release.sh` with Node.js, Python 3 and the build tools
installed. It checks syntax, runs the automated tests, builds the archive twice,
compares the results, checks archive permissions and tests installer rollback.
It prints the SHA-256 digest of the tested build.

Run `bash tests/desktop-smoke.sh` in a graphical session with
`desktop-file-validate` available. It installs an isolated copy under `work/`,
disables the system keyring for the test process and simulates the services.
Test credential persistence separately on the target desktop.

Use a release candidate version such as `0.2.0-rc.1` for trial builds.
Repeat both checks with the final version before publishing.

## Browser prototype

From this project folder run `python3 app/server.py` and open http://127.0.0.1:8765 in a browser on the same computer. Demo mode only uses sample data and resets on reload. Try searching for Big Buck Bunny.

Use D-pad or left stick to move, A to select and B to return. LB opens search and RB refreshes downloads. Keyboard equivalents are arrows, Enter and Escape. Choose Search on the final keyboard row to submit. Use F11 for fullscreen. If your controller is redirected to the VM, the host browser cannot use it.

## Live test in Bazzite

Copy the app directory to Bazzite. Run the following from its parent directory in Bash with Prowlarr and Transmission running on the guest. Get the key from Prowlarr Settings → General. Paste it at the hidden prompt, never into chat.

```bash
read -rsp 'Prowlarr API key: ' key
PROWLARR_API_KEY="$key" python3 app/server.py --live
unset key
```

Open the same URL inside Bazzite. Check both service indicators and compare Downloads with Transmission. Search for a permitted release and confirm only if you want to start a real download. Search uses Prowlarr’s configured indexers and default download client. Transmission RPC is expected on localhost port 9091 without authentication. Open Downloads for automatic progress updates. Stop with Ctrl+C. Run only on a trusted local machine as local users can also access this interface.
