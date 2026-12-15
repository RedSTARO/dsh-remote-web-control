# Remote web control / 远程网页控制

Serves this running Desktop Host's normal Web UI through an optional password-protected listener. Same Host, same sessions; no second `dsh web`, no session-file copying.

- Off by default; optionally starts automatically with DSH.
- A saved custom password or a generated random password is the only credential. Anyone holding it has full owner capability (tools, files, terminal, plugins, settings, approvals). This is not a read-only or sandboxed mode.
- Stop closes the network listener and disconnects clients; it does not cancel submitted tasks or undo completed actions.

## Install

Choose the **`plugin` subdirectory** (not the repository root) in Desktop's Plugins → Add plugin, then restart Desktop.

## Use

1. Settings → Remote web control.
2. Keep the default bind `::` (IPv4 and IPv6) and port `3081`, or use `0.0.0.0` for IPv4 only, then start. Port `0` picks an available port at each start; use a fixed port for a reverse proxy.
3. Copy the shown password and open one of the listed URLs (for example `http://192.168.1.10:3081`).

- After signing in at a remote URL, go to **Settings → Remote web control** to change and save settings for the next start. This does not restart the listener, change the password in use, or disconnect clients. Start and Stop remain on the host UI.
- After signing in at a remote URL, use **Add workspace**. With Remote environments installed, the home workspace menu calls it **Add host workspace**. Browse folders in the page or enter an absolute host path (for example, `D:\Projects` for another drive), then select the folder. This selects a folder on the host running DSH, not this device or an SSH/WSL environment. The Desktop app still uses its native picker.
- On Windows, while the listener is active the Host is prevented from automatic idle sleep. The display setting is checked by default: about three seconds after remote access starts, the host display turns off (host input turns it back on, and it is not turned off again until the listener restarts). Uncheck it to keep the host display on instead; this also overrides the Windows display idle timeout. Either way the Host stays awake, and stopping releases the sleep request without changing the power plan. Manual sleep, hibernation, shutdown, and lid actions can still interrupt access.

For public access, put an HTTPS reverse proxy in front of the listener, enable WebSocket upgrade and streaming (no buffering), and set the public URL field to that HTTPS origin. Preserve the public `Host` or set `X-Forwarded-Proto: https` so HTTPS logins get Secure cookies. Direct HTTP logins on other hosts still work; plain HTTP does not encrypt the password.

### Android RemoteDSH

Sign in from RemoteDSH using one reachable URL. The app keeps that URL, learns the other paths from the same gateway, and races the known paths on a cold start to select the first one that proves it reaches the same DSH instance. An HTTPS pairing keeps HTTP paths saved but does not select them unless the user enables them. The app does not copy login sessions or passwords across routes; changing the hostname or IP may require signing in again.

- `GET /__remote-dsh/connections` requires an existing session cookie. It returns `{ version: 1, probeKey, urls }`, with the configured public origin and applicable LAN IPv4/IPv6 origins. Loopback, unspecified and link-local addresses are omitted from this list; Desktop's links are unchanged.
- `HEAD /__remote-dsh/probe` needs no cookie or password. Supply a fresh 32-character lowercase hex `X-RemoteDSH-Nonce`. A valid request returns `204` and a lowercase hex `X-RemoteDSH-Proof`: HMAC-SHA256 with the 64 ASCII characters of `probeKey` as the key and `remotedsh-probe-v1:` followed by the nonce as the message. Both routes send `Cache-Control: no-store`; proxies must forward the request and response headers unchanged.

The probe key lives in its own DSH credential record and survives listener/DSH restarts and password changes. It verifies a gateway response but cannot sign in or replace HTTPS.

## How it works

The plugin starts a password-gated HTTP/WS reverse proxy inside the Host process and reuses `connection`, `webServer`, `typertGateway` and `clientModules`: static resources, API calls, uploads/downloads, WebSocket streams (terminal, live state) and `/plugins/events` all traverse the same path. Each login is an independent owner Peer.

Closing the Desktop window usually only hides it to the tray, so the listener stays reachable; quitting from the tray stops it with the Host process.

## Limitations

- One password, no second factor, audit log, rate limit or IP allowlist. A leaked password is full control of the Harness instance.
- To auto-start, enter a custom password of at least 12 characters, select “Start automatically when DSH starts”, and save. Saved passwords are kept in the DSH credential store and are not shown in settings. Stopping the listener does not clear this preference.
