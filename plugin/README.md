# Remote web control / 远程网页控制

Serves this running Desktop Host's normal Web UI through an optional password-protected listener. Same Host, same sessions; no second `dsh web`, no session-file copying.

- Off by default; optionally starts automatically with DSH.
- A saved custom password or a generated random password is the only credential. Anyone holding it has full owner capability (tools, files, terminal, plugins, settings, approvals). This is not a read-only or sandboxed mode.
- Stop closes the network listener and disconnects clients; it does not cancel submitted tasks or undo completed actions.

## Install

Provision the host once with `sh provision.sh 192.168.2.5` in this directory (Node.js and OpenSSL 3). Substitute the host's LAN IPv4. Install the **`plugin` subdirectory** from Plugins → Add plugin. The server certificate, private keys and CA are in `~/.config/remotedsh-https/`. Never distribute private keys. DroidSpaces renews the leaf automatically; on other hosts renew it before its 365-day expiry with the same command and reopen the listener.

## Use

1. Settings → Remote web control.
2. Start remote access. Since 0.6.0, DroidSpaces listens on all IPv4 and IPv6 interfaces at once with the default Host plugin setting `host: '::'`. An explicit non-default setting retains single-wireless-address and loopback mode on DroidSpaces. Other platforms still bind only the fixed, certified LAN IPv4, even for legacy `::` or `0.0.0.0` settings. HTTPS and WSS share port `3081`, with no fallback to HTTP or another port.
3. For RemoteDSH, [import this host's certificate](#android-remotedsh) first. Open the HTTPS address shown in Settings in the app or in a browser that trusts this host's CA, then sign in with the access password. Only share the public CA certificate, never a private key.

### Direct domain and notes / 直连域名和备注

在主机本地「设置 → 远程网页控制」填写直连域名（如 `dsh.example.com`）和可选备注，保存后重新开启。域名须自行解析到主机。RemoteDSH 1.7.0 点「添加地址」，填相同域名和地址备注，保留 HTTPS 和 3081。点主机「…」可编辑或清空地址备注。两端备注独立保存。

Set a domain you control on the local host and point DNS to that host. Save and restart remote access. DroidSpaces renews the server certificate with the same CA. For a fixed host, first run `sh provision.sh 192.168.2.5 dsh.example.com` with the actual address and domain. A separate reverse proxy URL also accepts a bare domain or domain:port, defaulting to HTTPS 443. It never selects a certificate name.

### Android host access / 安卓宿主机访问

运行 DroidSpaces 的手机可以在 RemoteDSH 中选择「添加 IP → 使用本机地址（localhost）」，或用信任原 CA 的浏览器访问 `https://127.0.0.1:3081` 和 `https://localhost:3081`。其他设备请使用对应网络的主机地址。停止远程访问会关闭所有入口。

The phone running DroidSpaces can use `https://localhost:3081` or `https://127.0.0.1:3081` without Wi-Fi. Local access uses the same CA and password, has independent sessions and is never advertised to other devices. Stop closes all access.

### Wi-Fi and hotspot together / 同时使用 Wi-Fi 和热点

`[::]:3081` 表示监听全部 IPv4 和 IPv6 网卡，不是连接网址。Wi-Fi 和热点可同时使用。若自动发现失败，点 RemoteDSH 的「添加 IP」，选择原主机并填写控制设备所在网络对应的主机 IP。连手机热点时通常可用 Wi-Fi 详情中的「网关」。保留 HTTPS 和 3081，保存后点主机卡片。浏览器请使用完整 HTTPS 地址。即使没有列出无线地址，蜂窝网、VPN 或公网 IPv6 也可能接入。请使用强且唯一的口令，在不可信网络上停止远程访问。

- **`[::]:3081` describes the listener, not a URL.** Settings lists private IPv4 addresses by wireless interface. Use the host's Wi-Fi IP from the same router or its hotspot IP from a tethered device. The latter is usually the device's Wi-Fi gateway and need not end in `.1`. In RemoteDSH choose **Add IP** for the same host and save the matching IP with HTTPS and port `3081`.
- A browser that trusts the host CA can also use another reachable address. Enclose IPv6 literals in brackets, e.g. `https://[fd00::5]:3081`, substituting the actual host address. **Cellular, VPN and public IPv6 networks may expose the sign-in page even if no Wi-Fi address is listed.** Use a strong, unique password and stop access on untrusted networks.
- The original CA signs the current addresses and `remotedsh-<id>.local`, where the ID is the first 12 lowercase hex digits of its SHA-256 fingerprint. On each private wireless network, mDNS (UDP 5353) publishes the corresponding IPv4 address. All Web traffic stays on TLS port 3081. If your address disappears, reconnect using a current address and sign in again. Connections on unchanged interfaces remain open.
- mDNS replies stay on the local link. If the name does not resolve across subnets, update this device's address to the current IP in RemoteDSH or open it in a browser that trusts the same CA. The plugin does not change routes, firewall rules or client isolation. Stop access before joining untrusted Wi-Fi.

- After signing in at a remote URL, go to **Settings → Remote web control** to change and save settings for the next start. This does not restart the listener, change the password in use, or disconnect clients. Start and Stop remain on the host UI.
- After signing in at a remote URL, use **Add workspace**. Browse folders in the page or enter an absolute host path (for example, `D:\Projects` for another drive), then select the folder. DSH adopts the selected host path. Desktop keeps its native picker. No other local extension is required.
- On Windows, while the listener is active the Host is prevented from automatic idle sleep. The display setting is checked by default: about three seconds after remote access starts, the host display turns off (host input turns it back on, and it is not turned off again until the listener restarts). Uncheck it to keep the host display on instead; this also overrides the Windows display idle timeout. Either way the Host stays awake, and stopping releases the sleep request without changing the power plan. Manual sleep, hibernation, shutdown, and lid actions can still interrupt access.

Leave the public URL blank unless you use a proxy. This field neither changes the listener scope nor opens a tunnel. A blank URL does not limit DroidSpaces to LAN access. Any existing proxy must reach the certified LAN origin over verified HTTPS with its matching Host, WSS upgrades and streaming enabled.

### Android RemoteDSH

Remote web control **0.5.0** and RemoteDSH **1.5.0** support multiple hosts with independent CA certificates. Provision each host separately. Do not copy a certificate directory from another host. There is no need to install a system CA on Android or rebuild the APK.

1. On the **trusted host itself**, open **Settings → Remote web control**, start the listener and choose **Download certificate (.cer)**. Transfer `RemoteDSH-<12 lowercase hex digits>-CA.cer` to your phone through a trusted channel. You can also download another copy in signed-in remote settings. Never bypass a TLS warning to obtain the first copy.
2. On the home screen of RemoteDSH 1.6.6 or later, tap **Import certificate** (导入证书). Select the `.cer` file. Check the host name and enter only the LAN IPv4 for your network (e.g. `192.168.2.5`) under **Host IP**, keeping HTTPS and port `3081`. Where `.local` discovery works you can leave the IP blank. In 1.5, long-press the icon → **Change URL** → **Import certificate** and use the full HTTPS URL instead.
3. Compare the **entire SHA-256 fingerprint** on the phone with the trusted host's screen, not just the short ID in the filename. Only if they match, check the box and tap **Trust and save** (信任并保存).
4. Saving does not connect automatically. Tap the host card and sign in with its password. If `.local` fails, choose **Add IP** (添加 IP) for this host and save the current LAN IP. Repeat for each additional host.

The download is a DER copy of the public CA verified for the running listener, not the server certificate. If it is unavailable, check provisioning, start the listener, reconnect Wi-Fi if needed and refresh status. Renewing the server certificate or changing IP does not require importing the same CA again. A CA change requires a new, independently verified import.

### Connection discovery

- `GET /__remote-dsh/connections` requires a valid HTTPS session cookie and returns `{ version: 1, probeKey, urls }`. Only the certified LAN addresses and active stable HTTPS name are advertised to the app. This discovery list is not an access filter. Logins are bound to the original host.
- `HEAD /__remote-dsh/probe` needs no cookie or password. Supply a fresh 32-character lowercase hex `X-RemoteDSH-Nonce`. A valid request returns `204` and a lowercase hex `X-RemoteDSH-Proof`: HMAC-SHA256 with the 64 ASCII characters of `probeKey` as the key and `remotedsh-probe-v1:` followed by the nonce as the message. Both routes send `Cache-Control: no-store`; proxies must forward the request and response headers unchanged.

The probe key lives in its own DSH credential record and survives listener/DSH restarts and password changes. It verifies a gateway response but cannot sign in or replace HTTPS.

## How it works

The password-gated HTTPS/WSS listeners in the Host process reuse `connection`, `webServer`, `typertGateway` and `clientModules`: static resources, API calls, uploads/downloads, WebSocket streams (terminal, live state) and `/plugins/events` all traverse the same path. Each login is an independent owner Peer. The session cookie is Secure, HttpOnly and host-only.

If switching sessions repeatedly closes WSS with code `1009`, update RemoteDSH. Since 1.6.8 the app splits large incoming messages for WebView. With RemoteDSH 1.6.9 and gateway 0.5.4, both sides can negotiate `X-RemoteDSH-Mux-Parts: 1` on the existing authenticated WSS upgrade. Large uplinks are then reassembled in order on that socket. Older peers continue using regular JSON messages.

Host and signed-in remote settings use the existing `POST /remote-web-control/control` status response (`Cache-Control: no-store`). The optional `caCertificate` contains only `filename`, `fingerprint256` and `derBase64`. The browser decodes it into a temporary download link, with no anonymous download endpoint.

Since 0.5.1 the plugin isolates HTTPS/WSS listener registration from the DSH hot-reload transaction, including auto-start, retries and Wi-Fi changes. No Host patch is required. Reopen an existing listener to apply the change. Only the listener is detached; configuration writes still use the Host's transaction queue. If a transactional Host offers neither `hmr.withoutTransaction` nor the known `hmr.executing` async store, startup reports a compatibility error instead of opening a broken listener.

Closing the Desktop window usually only hides it to the tray, so the listener stays reachable; quitting from the tray stops it with the Host process.

## Limitations

- Any device that can reach the listener can attempt to sign in. Use a strong, unique password: a leaked password grants full control of the Harness instance.
- To auto-start, enter a custom password of at least 12 characters, select “Start automatically when DSH starts”, and save. Saved passwords are kept in the DSH credential store and are not shown in settings. Stopping the listener does not clear this preference.
