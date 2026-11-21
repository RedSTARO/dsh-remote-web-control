# Remote web control / 远程网页控制

Serves this running Desktop Host's normal Web UI through an optional password-protected listener. Same Host, same sessions; no second `dsh web`, no session-file copying.

- Off by default; optionally starts automatically with DSH.
- A saved custom password or a generated random password is the only credential. Anyone holding it has full owner capability (tools, files, terminal, plugins, settings, approvals). This is not a read-only or sandboxed mode.
- Stop closes the network listener and disconnects clients; it does not cancel submitted tasks or undo completed actions.

## Install

Choose the **`plugin` subdirectory** (not the repository root) in Desktop's Plugins → Add plugin, then restart Desktop.

## Use

1. Settings → Remote web control.
2. Keep the default bind `::` (IPv4 and IPv6) and port `3081`, or use `0.0.0.0` for IPv4 only, then start.
3. Copy the shown password and open one of the listed URLs (for example `http://192.168.1.10:3081`).

- Choose a workspace from the remote browser by browsing host folders or entering an absolute host path. This does not open a dialog on the host desktop.
- On Windows, starting remote access attempts to turn off the display and prevents automatic idle sleep while the listener is active. Stopping releases the sleep request without changing the power plan. Manual sleep, hibernation, shutdown, and lid actions can still interrupt access.

For public access, put an HTTPS reverse proxy in front of the listener, enable WebSocket upgrade and streaming (no buffering), and set the public URL field to that HTTPS origin. No identity provider is required, but plain HTTP does not encrypt the password.

## How it works

The plugin starts a password-gated HTTP/WS reverse proxy inside the Host process and reuses `connection`, `webServer`, `typertGateway` and `clientModules`: static resources, API calls, uploads/downloads, WebSocket streams (terminal, live state) and `/plugins/events` all traverse the same path. Each login is an independent owner Peer.

Closing the Desktop window usually only hides it to the tray, so the listener stays reachable; quitting from the tray stops it with the Host process.

## Limitations

- One password, no second factor, audit log, rate limit or IP allowlist. A leaked password is full control of the Harness instance.
- To auto-start, enter a custom password of at least 12 characters, select “Start automatically when DSH starts”, and save. Saved passwords are kept in the DSH credential store and are not shown in settings. Stopping the listener does not clear this preference.
