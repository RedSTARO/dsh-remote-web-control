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
3. Open the HTTPS link shown in Settings using the matching RemoteDSH app or a browser that trusts this host's CA and sign in. Only share the public `ca.pem` or `RemoteDSH-LAN-CA.cer`, and verify the SHA-256 fingerprint independently.

### Wi-Fi roaming on DroidSpaces / 换网连接

客户端不限来源网段，能连接主机 3081 端口即可打开登录页。换网后重新打开「固定入口」并登录。主机在 Wi-Fi 断开时暂停监听，恢复后自动重新绑定。跨网段时 `.local` 可能无法解析，请用信任主机 CA 的浏览器打开「当前 Wi-Fi 地址」。连接不可信网络前请停用远程访问。

- Every two seconds the host checks `wlan0`. It waits if there is no single private IPv4, never switches to cellular or VPN, and closes the old listener, sessions and name publisher on a network change. Stop cancels automatic recovery. The active password remains unchanged across Wi-Fi changes.
- The original private CA signs both the new IP and `remotedsh-<id>.local`, where the ID is the first 12 lowercase hex digits of its SHA-256 fingerprint. Only the IPv4 record is published via Wi-Fi mDNS (UDP 5353); all Web traffic stays on TLS port 3081. Name publishing retries independently of the IP listener. Reopen the same URL and sign in again after a network change.
- mDNS replies stay on the local link. If the name does not resolve across subnets, open the current IP in a browser that trusts the same CA. The plugin does not change routes, firewall rules or client isolation. Stop access before joining untrusted Wi-Fi.

- After signing in at a remote URL, go to **Settings → Remote web control** to change and save settings for the next start. This does not restart the listener, change the password in use, or disconnect clients. Start and Stop remain on the host UI.
- After signing in at a remote URL, use **Add workspace**. With Remote environments installed, the home workspace menu calls it **Add host workspace**. Browse folders in the page or enter an absolute host path (for example, `D:\Projects` for another drive), then select the folder. This selects a folder on the host running DSH, not this device or an SSH/WSL environment. The Desktop app still uses its native picker.
- On Windows, while the listener is active the Host is prevented from automatic idle sleep. The display setting is checked by default: about three seconds after remote access starts, the host display turns off (host input turns it back on, and it is not turned off again until the listener restarts). Uncheck it to keep the host display on instead; this also overrides the Windows display idle timeout. Either way the Host stays awake, and stopping releases the sleep request without changing the power plan. Manual sleep, hibernation, shutdown, and lid actions can still interrupt access.

For LAN access leave the public URL blank. Configuring a public HTTPS origin does not open a tunnel. Any existing proxy must reach the certified LAN origin over verified HTTPS with its matching Host, WSS upgrades and streaming enabled.

### Android RemoteDSH

RemoteDSH 1.4.0 scopes its private CA to the matching stable name and explicitly provisioned compatibility addresses. Upgrade from 1.3.0, which only trusts the original IP. For customized addresses, long-press the icon and choose Change URL, then save the stable URL. It uses WebView's own microphone through the voice toolbar in the composer. No separate recorder or system-wide CA installation is required.

- `GET /__remote-dsh/connections` requires a valid HTTPS session cookie and returns `{ version: 1, probeKey, urls }`. Only the certified LAN IP and active stable HTTPS name are advertised to the app. Logins are bound to the original host.
- `HEAD /__remote-dsh/probe` needs no cookie or password. Supply a fresh 32-character lowercase hex `X-RemoteDSH-Nonce`. A valid request returns `204` and a lowercase hex `X-RemoteDSH-Proof`: HMAC-SHA256 with the 64 ASCII characters of `probeKey` as the key and `remotedsh-probe-v1:` followed by the nonce as the message. Both routes send `Cache-Control: no-store`; proxies must forward the request and response headers unchanged.

The probe key lives in its own DSH credential record and survives listener/DSH restarts and password changes. It verifies a gateway response but cannot sign in or replace HTTPS.

## How it works

One password-gated HTTPS/WSS server in the Host process reuses `connection`, `webServer`, `typertGateway` and `clientModules`: static resources, API calls, uploads/downloads, WebSocket streams (terminal, live state) and `/plugins/events` all traverse the same path. Each login is an independent owner Peer. The session cookie is Secure, HttpOnly and host-only.

Closing the Desktop window usually only hides it to the tray, so the listener stays reachable; quitting from the tray stops it with the Host process.

## Limitations

- Any device that can reach the listener can attempt to sign in. Use a strong, unique password: a leaked password grants full control of the Harness instance.
- To auto-start, enter a custom password of at least 12 characters, select “Start automatically when DSH starts”, and save. Saved passwords are kept in the DSH credential store and are not shown in settings. Stopping the listener does not clear this preference.
