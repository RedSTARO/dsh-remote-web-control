# Remote web control / 远程网页控制

Serves this running Desktop Host's normal Web UI through an optional password-protected listener. Same Host, same sessions; no second `dsh web`, no session-file copying.

- Off by default; optionally starts automatically with DSH.
- A saved custom password or a generated random password is the only credential. Anyone holding it has full owner capability (tools, files, terminal, plugins, settings, approvals). This is not a read-only or sandboxed mode.
- Stop closes the network listener and disconnects clients; it does not cancel submitted tasks or undo completed actions.

## Install

Provision the host once with `sh provision.sh 192.168.2.5` in this directory (Node.js and OpenSSL 3). Substitute the host's LAN IPv4. Install the **`plugin` subdirectory** from Plugins → Add plugin. The server certificate, private keys and CA are in `~/.config/remotedsh-https/`. Never distribute private keys. DroidSpaces renews the leaf automatically; on other hosts renew it before its 365-day expiry with the same command and reopen the listener.

## Use

1. Settings → Remote web control.
2. Start remote access. On DroidSpaces the host follows the current Wi-Fi address; other platforms use a fixed, certified LAN IPv4. Legacy wildcards `::` and `0.0.0.0` bind only the certified address. HTTPS and WSS accept clients from any reachable subnet on port `3081`, with no fallback to HTTP or another port.
3. For RemoteDSH, [import this host's certificate](#android-remotedsh) first. Open the HTTPS address shown in Settings in the app or in a browser that trusts this host's CA, then sign in with the access password. Only share the public CA certificate, never a private key.

### Wi-Fi roaming on DroidSpaces / 换网连接

客户端不限来源网段，能连接主机 3081 端口即可打开登录页。换网后重新打开「固定入口」并登录。主机在 Wi-Fi 断开时暂停监听，恢复后自动重新绑定。跨网段时 `.local` 可能无法解析，请在 RemoteDSH 中改用「当前 Wi-Fi 地址」，或用信任主机 CA 的浏览器打开。连接不可信网络前请停用远程访问。

- Every two seconds the host checks `wlan0`. It waits if there is no single private IPv4, never switches to cellular or VPN, and closes the old listener, sessions and name publisher on a network change. Stop cancels automatic recovery. The active password remains unchanged across Wi-Fi changes.
- The original private CA signs both the new IP and `remotedsh-<id>.local`, where the ID is the first 12 lowercase hex digits of its SHA-256 fingerprint. Only the IPv4 record is published via Wi-Fi mDNS (UDP 5353); all Web traffic stays on TLS port 3081. Name publishing retries independently of the IP listener. Reopen the same URL and sign in again after a network change.
- mDNS replies stay on the local link. If the name does not resolve across subnets, update this device's address to the current IP in RemoteDSH or open it in a browser that trusts the same CA. The plugin does not change routes, firewall rules or client isolation. Stop access before joining untrusted Wi-Fi.

- After signing in at a remote URL, go to **Settings → Remote web control** to change and save settings for the next start. This does not restart the listener, change the password in use, or disconnect clients. Start and Stop remain on the host UI.
- After signing in at a remote URL, use **Add workspace**. Browse folders in the page or enter an absolute host path (for example, `D:\Projects` for another drive), then select the folder. DSH adopts the selected host path. Desktop keeps its native picker. No other local extension is required.
- On Windows, while the listener is active the Host is prevented from automatic idle sleep. The display setting is checked by default: about three seconds after remote access starts, the host display turns off (host input turns it back on, and it is not turned off again until the listener restarts). Uncheck it to keep the host display on instead; this also overrides the Windows display idle timeout. Either way the Host stays awake, and stopping releases the sleep request without changing the power plan. Manual sleep, hibernation, shutdown, and lid actions can still interrupt access.

For LAN access leave the public URL blank. Configuring a public HTTPS origin does not open a tunnel. Any existing proxy must reach the certified LAN origin over verified HTTPS with its matching Host, WSS upgrades and streaming enabled.

### Android RemoteDSH

Remote web control **0.5.0** and RemoteDSH **1.5.0** support multiple hosts with independent CA certificates. Provision each host separately. Do not copy a certificate directory from another host. There is no need to install a system CA on Android or rebuild the APK.

1. On the **trusted host itself**, open **Settings → Remote web control**, start the listener and choose **Download certificate (.cer)**. Transfer `RemoteDSH-<12 lowercase hex digits>-CA.cer` to your phone through a trusted channel. You can also download another copy in signed-in remote settings. Never bypass a TLS warning to obtain the first copy.
2. Long-press the RemoteDSH icon → **Change URL** → **Import certificate** (长按 RemoteDSH 图标 → 更换网址 → 导入证书). Select the `.cer` file. Check the host name and enter the displayed HTTPS address in the import dialog, not under **Original URLs** (原有网址). Prefer `https://remotedsh-<id>.local:3081` where available. Fixed-IP hosts require the certified LAN address, e.g. `https://192.168.2.5:3081`.
3. Compare the **entire SHA-256 fingerprint** on the phone with the trusted host's screen, not just the short ID in the filename. Only if they match, check the box and tap **Trust and save** (信任并保存).
4. Saving does not connect automatically. In the device list, tap **Connect** (连接) for this host and sign in with its password. If `.local` does not resolve, open the device details and switch to the current Wi-Fi IP. Repeat for each additional host.

The download is a DER copy of the public CA verified for the running listener, not the server certificate. If it is unavailable, check provisioning, start the listener, reconnect Wi-Fi if needed and refresh status. Renewing the server certificate or changing IP does not require importing the same CA again. A CA change requires a new, independently verified import.

### Connection discovery

- `GET /__remote-dsh/connections` requires a valid HTTPS session cookie and returns `{ version: 1, probeKey, urls }`. Only the certified LAN IP and active stable HTTPS name are advertised to the app. Logins are bound to the original host.
- `HEAD /__remote-dsh/probe` needs no cookie or password. Supply a fresh 32-character lowercase hex `X-RemoteDSH-Nonce`. A valid request returns `204` and a lowercase hex `X-RemoteDSH-Proof`: HMAC-SHA256 with the 64 ASCII characters of `probeKey` as the key and `remotedsh-probe-v1:` followed by the nonce as the message. Both routes send `Cache-Control: no-store`; proxies must forward the request and response headers unchanged.

The probe key lives in its own DSH credential record and survives listener/DSH restarts and password changes. It verifies a gateway response but cannot sign in or replace HTTPS.

## How it works

One password-gated HTTPS/WSS server in the Host process reuses `connection`, `webServer`, `typertGateway` and `clientModules`: static resources, API calls, uploads/downloads, WebSocket streams (terminal, live state) and `/plugins/events` all traverse the same path. Each login is an independent owner Peer. The session cookie is Secure, HttpOnly and host-only.

Host and signed-in remote settings use the existing `POST /remote-web-control/control` status response (`Cache-Control: no-store`). The optional `caCertificate` contains only `filename`, `fingerprint256` and `derBase64`. The browser decodes it into a temporary download link, with no anonymous download endpoint.

Since 0.5.1 the plugin isolates HTTPS/WSS listener registration from the DSH hot-reload transaction, including auto-start, retries and Wi-Fi changes. No Host patch is required. Reopen an existing listener to apply the change. Only the listener is detached; configuration writes still use the Host's transaction queue. If a transactional Host offers neither `hmr.withoutTransaction` nor the known `hmr.executing` async store, startup reports a compatibility error instead of opening a broken listener.

Closing the Desktop window usually only hides it to the tray, so the listener stays reachable; quitting from the tray stops it with the Host process.

## Limitations

- Any device that can reach the listener can attempt to sign in. Use a strong, unique password: a leaked password grants full control of the Harness instance.
- To auto-start, enter a custom password of at least 12 characters, select “Start automatically when DSH starts”, and save. Saved passwords are kept in the DSH credential store and are not shown in settings. Stopping the listener does not clear this preference.
