# CouchKit Fetch

Search torrents through Prowlarr and manage Transmission downloads from the couch.
Version 0.1.0 includes a controller-friendly interface, English and Russian on-screen
keyboards, and configurable service connections. Media organization is planned for a later release.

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

## Controls

Use the D-pad or left stick to move, A to select and B to return.
Use the bottom row to switch between ЙЦУКЕН and QWERTY, clear, insert a space, delete or search.

- Left and Right move between tabs or keys. Up and Down move through lists and actions.
- X on setup or Search toggles larger text. F3 also toggles text size.
- Y cycles between seed count, smallest first and largest first while keeping the selected result.
- On the keyboard, X deletes a character and Y submits. B stops a pending search and keeps your draft. Press B while editing to discard edits.
- RB opens downloads. Progress, speed and ETA refresh every three seconds while visible. Y refreshes immediately.
- LB returns to the selected result or unfinished keyboard draft. A opens a transfer and B cancels. Start opens the exit confirmation.
- After sending, focus stays on the Downloads tab. Press Down to select a transfer. If the list fails to refresh, press Y to retry without sending again.
- Keyboard shortcuts include F2 for Y and Shift+Enter to submit from the on-screen keyboard.

## Development

Launch with `--demo` to use sample data without contacting either service.

Run `python3 tests/connections.py` for mocked service tests. After building, run `bash tests/packaging.sh` to check for stale files. Run `bash tests/desktop-smoke.sh` in a graphical session with
`desktop-file-validate` available. It installs an isolated copy in a temporary directory under `work/`
and simulates input without contacting the media services.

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
