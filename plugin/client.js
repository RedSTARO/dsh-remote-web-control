window.__ModuleLoader__.load({
  id: '@local/dsh-remote-web-control',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const LAN_PORT = 3081;
    const dictionaries = {
      en: {
        title: 'Remote web control',
        intro: 'Open this DSH host in a browser on another device. Remote access is off by default.',
        connection: 'Connection settings', close: 'Close',
        warning: 'Full owner access — not a safe or read-only mode',
        authority: 'Any device that can reach port 3081 can open the sign-in page, regardless of its subnet. The password grants full owner permissions, including tools, files, terminals, plugins, settings and approvals. Share it only with people you fully trust.',
        listeningAt: 'Currently listening at', nextStart: 'Settings for the next start',
        waiting: 'Waiting for Wi-Fi. Access will resume automatically. Stop to cancel.', wifi: 'Automatic Wi-Fi address (wlan0)',
        retrying: 'Listener unavailable. Retrying automatically. Stop to cancel.',
        wifiHelp: 'HTTPS and WSS follow the host’s Wi-Fi address on port 3081. The .local name may not resolve across subnets. Stop remote access before joining an untrusted network.',
        wifiStable: 'Stable address', wifiDirect: 'Current Wi-Fi IP',
        wifiReconnect: 'After switching Wi-Fi, reopen the same .local address and sign in again. If the name does not resolve, use the current IP with the same host CA.',
        wifiRemote: 'Long-press the RemoteDSH icon → Change URL, then open the device details to update its address.',
        wifiUnavailable: 'The .local name could not be published. Retrying automatically. In the meantime, use the current IP with the same host CA.',
        wifiRefresh: 'This page updates the Wi-Fi address automatically.',
        wifiNext: 'Password and public URL changes apply on the next manual start, not when the Wi-Fi address changes.',
        caTitle: 'This host’s CA certificate', caRemoteTitle: 'Host CA certificate', caDownload: 'Download certificate (.cer)', caFingerprint: 'SHA-256 fingerprint',
        caTransfer: 'For each new host, download its public certificate from Settings on the trusted host itself and transfer it securely to your phone.',
        caImport: 'On Android with RemoteDSH 1.5.0 or later, long-press the app icon → Change URL → Import certificate. Select the .cer file.',
        caAddress: 'Check the host name and enter this HTTPS address in the import dialog, not under Original URLs:',
        caVerify: 'Compare the full SHA-256 fingerprint on your phone with the host screen. Only if they match, check the box and tap Trust and save.',
        caConnect: 'In the device list, tap Connect for this host and sign in with its password.',
        caFallback: 'If .local does not resolve, open the device details and switch to the current Wi-Fi IP above.',
        caStart: 'Start remote Web UI on the host to download its certificate. If it has not been issued yet, run sh provision.sh <LAN IPv4> in the plugin directory first.',
        caWait: 'The certificate will be available when Wi-Fi reconnects and HTTPS starts.',
        caRetrying: 'The host is retrying automatically. Check the error above. If no certificate has been issued, run sh provision.sh <LAN IPv4> in the plugin directory on the host.',
        caRetry: 'The current certificate is unavailable. Refresh status or check HTTPS on the host.',
        caFailed: 'Could not prepare the download. Try a current browser on the host.',
        nextStartHelp: 'Changes to the address, password and display take effect the next time remote access starts. Saving does not interrupt the current connection.',
        saved: 'Settings saved.', saving: 'Saving settings…', loadingStatus: 'Reading status…',
        hostOnly: 'Start or stop remote access from the host.',
        portHelp: `HTTPS and WSS use only port ${LAN_PORT}. The listener uses the LAN IP in the certificate, even when the saved address is :: or 0.0.0.0.`,
        host: 'LAN address (certificate IPv4)', publicUrl: 'Public URL (optional HTTPS origin)',
        publicHelp: 'Leave blank for LAN access. Use a trusted certificate and an HTTPS URL without a path, query or fragment. Plain HTTP is not supported.',
        status: 'Status', refresh: 'Refresh status', unknown: 'Unknown', disabled: 'Disabled', starting: 'Starting', active: 'Active', stopping: 'Stopping', error: 'Error',
        start: 'Start remote Web UI', stop: 'Stop remote Web UI',
        stopHelp: 'Stop closes network access and disconnects remote clients. It does not cancel tasks already submitted or undo completed actions.',
        urls: 'Open Web UI', clients: 'Connected clients', password: 'Access password — manually select and copy',
        passwordHelp: 'Shown only after starting, and kept only in this page’s memory. Refreshing status does not retrieve it again; reloading this page loses it. Stop and start again to get a new password.',
        customPassword: 'Custom password (at least 12 characters)', passwordSaved: 'Password saved — leave blank to keep it', clearPassword: 'Remove saved password', autoStart: 'Start automatically when DSH starts', save: 'Save settings',
        displayOff: 'Turn off the host display when remote access starts (Windows only)', displayOffHelp: 'Checked by default: starting remote access turns off the host display to save power; host input turns it back on and it does not turn off again. Unchecked: the host display stays on (overriding the Windows display timeout). Either way this Host is kept awake so remote access is not interrupted. Manual sleep, hibernation, shutdown and lid actions can still interrupt it.',
        saveHelp: 'Save to keep these settings across restarts. Auto-start requires a saved custom password. Without a custom password, manual start generates one.',
        manual: 'Status refreshes when this section opens and after actions, not continuously.',
        failure: 'Operation failed', validation: 'Enter a LAN address.',
        pickerTitle: 'Select a workspace folder', pickerHelp: 'Browse folders on the host running DSH, not on this device. You can also paste an absolute path, such as D:\\Projects.',
        pickerPath: 'Host folder path', pickerBrowse: 'Open path', pickerHome: 'Home folder', pickerUp: 'Parent folder',
        pickerLoading: 'Reading host folders…', pickerEmpty: 'No subfolders.', pickerTruncated: 'Only some subfolders are shown. Enter a full path to open a folder not listed here.',
        pickerFailure: 'Could not read this folder. Check that the absolute path exists and can be read on the host.',
        signedOut: 'Your remote session has expired.', saveSignedOut: 'Your remote session has expired. These changes were not saved; sign in with the current password.', signInAgain: 'Sign in again',
        pickerCancel: 'Cancel', pickerSelect: 'Select this folder', pickerAdding: 'Adding workspace…',
        pickerFolders: 'Subfolders', pickerCurrent: 'Browsing:', pickerUnsupported: 'This browser cannot open the workspace picker. Try a current browser.',
      },
      zh: {
        title: '远程网页控制',
        intro: '在其他设备的浏览器中访问这台 DSH 主机。远程访问默认关闭。',
        connection: '连接设置', close: '关闭',
        warning: '完整 owner 权限——不是安全或只读模式',
        authority: '不限制来源网段，能连到主机 3081 端口的设备都能打开登录页。口令持有者拥有完整 owner 权限，可使用工具、文件、终端、插件、设置与审批等能力。请仅将口令交给完全信任的人。',
        listeningAt: '当前监听地址', nextStart: '下次开启时使用的设置',
        waiting: '等待 Wi-Fi 分配内网地址。连接后自动恢复，点击“停止”可取消。', wifi: '自动跟随 Wi-Fi（wlan0）',
        retrying: '监听失败，正在自动重试。点击“停止”可取消。',
        wifiHelp: 'HTTPS 和 WSS 自动跟随主机 Wi-Fi 地址，端口固定为 3081。跨网段时 .local 名称可能无法解析。连接不可信的 Wi-Fi 前请停止远程访问。',
        wifiStable: '固定入口', wifiDirect: '当前 Wi-Fi 地址',
        wifiReconnect: '换网后重新打开同一个 .local 地址并登录即可。若无法解析，请使用当前 IP 地址，仍需信任同一主机的 CA。',
        wifiRemote: '要更新已保存的地址，请长按 RemoteDSH 图标，选择“更换网址”，再打开设备详情。',
        wifiUnavailable: '暂时无法发布 .local 名称，正在自动重试。可先使用当前 IP 地址，仍需信任同一主机的 CA。',
        wifiRefresh: '此页会自动更新 Wi-Fi 地址。',
        wifiNext: '修改口令或公网 URL 后，下次重新开启远程访问时生效。切换 Wi-Fi 不会应用这些更改。',
        caTitle: '本机 CA 证书', caRemoteTitle: '主机 CA 证书', caDownload: '下载证书 (.cer)', caFingerprint: 'SHA-256 指纹',
        caTransfer: '每台主机需单独导入。首次连接请从可信主机的本地设置下载公开证书，通过可信渠道传到手机。',
        caImport: '长按 RemoteDSH 图标 → 更换网址 → 导入证书（需 1.5.0 或更高版本），选择下载的 .cer 文件。',
        caAddress: '在导入窗口确认主机名称，填入以下 HTTPS 地址，不要填到「原有网址」：',
        caVerify: '对照主机屏幕核对手机上的完整 SHA-256 指纹，完全一致后勾选确认，点「信任并保存」。',
        caConnect: '在设备列表中找到这台主机，点「连接」，用该主机的访问口令登录。',
        caFallback: '若 .local 无法解析，请在设备详情中改用上方的当前 Wi-Fi 地址。',
        caStart: '请在主机上开启远程 WebUI 后下载证书。若尚未签发，请先在插件目录运行 sh provision.sh <主机内网 IPv4>。',
        caWait: 'Wi-Fi 连接恢复并开启 HTTPS 后即可下载证书。',
        caRetrying: '主机正在自动重试，请检查上方的错误。若尚未签发证书，请在主机的插件目录运行 sh provision.sh <主机内网 IPv4>。',
        caRetry: '暂时无法确认当前证书。请刷新状态，或在主机上检查 HTTPS 服务。',
        caFailed: '无法准备下载，请在主机上使用新版浏览器重试。',
        nextStartHelp: '地址、口令和熄屏设置在下次开启远程访问时生效。保存不会中断当前连接。',
        saved: '设置已保存。', saving: '正在保存设置…', loadingStatus: '正在读取状态…',
        hostOnly: '手动开启或停止远程访问，请在主机端操作。',
        portHelp: `HTTPS 和 WSS 固定共用 ${LAN_PORT} 端口，无备用端口。旧配置中的 :: 或 0.0.0.0 也只监听证书绑定的内网地址。`,
        host: '监听地址（证书对应的内网 IPv4）', publicUrl: '公网 URL（可选，仅 HTTPS）',
        publicHelp: '仅在内网使用时留空。其他入口必须是可信的 HTTPS 根地址，不含路径、查询或片段。不支持明文 HTTP。',
        status: '当前状态', refresh: '刷新状态', unknown: '未知', disabled: '已关闭', starting: '正在启动', active: '已开启', stopping: '正在停止', error: '错误',
        start: '开启远程 WebUI', stop: '停止远程 WebUI',
        stopHelp: '停止仅关闭网络入口并断开远程客户端，不取消已经提交的任务，也不会回滚已完成的操作。',
        urls: '打开 WebUI', clients: '已连接客户端', password: '访问口令——请手动选择并复制',
        passwordHelp: '仅在开启后显示，仅保留在当前页面内存中。刷新状态不会回读口令；重新加载页面后会丢失。停止后再次开启可生成新口令。',
        customPassword: '自定义口令（至少 12 个字符）', passwordSaved: '已保存口令，留空则保留', clearPassword: '移除已保存的口令', autoStart: 'DSH 启动时自动开启', save: '保存设置',
        displayOff: '开启远程访问时关闭主机显示器（熄屏，仅 Windows）', displayOffHelp: '默认勾选：启动远程访问后约 3 秒自动关闭主机显示器以省电，主机端有输入会点亮显示器且不会再次自动熄屏。取消勾选：主机显示器保持常亮（覆盖系统显示器超时）。两种选择都会阻止系统自动休眠，避免中断远程访问。手动睡眠、休眠、关机或合盖仍可能中断。',
        saveHelp: '保存后设置在重启后仍然有效。自动开启需要保存自定义口令；未设置口令时，手动开启会生成随机口令。',
        manual: '打开此设置和操作后获取状态，不持续轮询。',
        failure: '操作失败', validation: '请填写监听地址。',
        pickerTitle: '选择工作区目录', pickerHelp: '选择运行 DSH 的主机上的目录，而不是当前设备的目录。也可粘贴绝对路径，例如 D:\\Projects。',
        pickerPath: '主机目录路径', pickerBrowse: '打开路径', pickerHome: '主目录', pickerUp: '上一级',
        pickerLoading: '正在读取主机目录…', pickerEmpty: '没有子目录。', pickerTruncated: '仅显示部分子目录，可输入完整路径打开未列出的目录。',
        pickerFailure: '无法读取此目录。请确认主机上的绝对路径存在且可以读取。',
        signedOut: '远程登录已过期。', saveSignedOut: '远程登录已过期，本次未保存。请使用当前访问口令重新登录。', signInAgain: '重新登录',
        pickerCancel: '取消', pickerSelect: '选择此目录', pickerAdding: '正在添加工作区…',
        pickerFolders: '子目录', pickerCurrent: '正在浏览：', pickerUnsupported: '此浏览器无法打开目录选择器，请换用较新版本的浏览器。',
      },
    };
    // Settings and the workspace dialog can mount independently. Keep the DSH
    // button, field and focus treatments identical on both surfaces.
    const controls = `
      :is(.rwc,.rwc-picker) {color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}
      :is(.rwc,.rwc-picker) :is(h2,h3,p) {margin:0}
      :is(.rwc,.rwc-picker) p {color:var(--dsw-alias-label-secondary)}
      :is(.rwc,.rwc-picker) a:not(.rwc-btn) {color:var(--dsw-alias-link);text-underline-offset:2px}
      :is(.rwc,.rwc-picker) :is(button,input,textarea,a,ul):focus-visible {
        outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}
      .rwc-actions {display:flex;gap:8px;flex-wrap:wrap;align-items:center;min-width:0}
      .rwc-btn {box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:4px;
        min-height:36px;max-width:100%;padding:0 14px;border:0;border-radius:var(--dsw-radius-md);
        background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;line-height:22px;
        text-decoration:none;cursor:pointer;box-shadow:inset 0 0 0 var(--dsh-hairline-width,.5px) var(--dsw-alias-border-l3)}
      .rwc-btn:disabled {cursor:not-allowed;opacity:.4}
      .rwc-sm {min-height:28px;padding:0 10px;border-radius:var(--dsw-radius-sm);font-size:12px;line-height:18px}
      .rwc-ghost {box-shadow:none}
      .rwc-primary {background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);box-shadow:none}
      @media (hover:hover) {
        .rwc-btn:hover:not(:disabled) {background:var(--dsw-alias-interactive-bg-hover)}
        .rwc-primary:hover:not(:disabled) {background:var(--dsw-alias-button-primary-hover)}
      }
      .rwc-btn:not(.rwc-primary):active:not(:disabled) {background:var(--dsw-alias-interactive-bg-active)}
      .rwc-primary:active:not(:disabled) {background:var(--dsw-alias-button-primary-hover)}
      .rwc-input {box-sizing:border-box;width:100%;min-width:0;min-height:34px;padding:0 12px;
        border:.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-3);
        font:inherit;font-weight:400;font-size:13px;line-height:1.5;color:var(--dsw-alias-label-primary)}
      .rwc-input::placeholder,.rwc-input:disabled {color:var(--dsw-alias-label-tertiary)}
      .rwc-input:focus {border-color:var(--dsw-alias-state-business-primary)}
      .rwc-input[aria-invalid=true] {border-color:var(--dsw-alias-state-error-primary)}
      :is(.rwc,.rwc-picker) .rwc-error {color:var(--dsw-alias-state-error-primary);font-size:13px;line-height:20px;white-space:pre-wrap}
      .rwc-progress {width:100%;height:4px;accent-color:var(--dsw-alias-state-business-primary)}
      @media (pointer:coarse) {
        .rwc-btn,.rwc-input {min-height:44px}
        .rwc-input {font-size:16px}
      }
      @media (forced-colors:active) {.rwc-btn:not(.rwc-ghost) {border:1px solid ButtonText}}
    `;
    const styles = `${controls}
      .rwc,.rwc-group,.rwc-row,.rwc-field {display:flex;flex-direction:column;min-width:0}
      .rwc {box-sizing:border-box;width:100%;padding:8px 0;gap:28px;font-size:14px;line-height:20px}
      .rwc h2 {font-size:18px;line-height:28px;font-weight:500}
      .rwc header {margin-bottom:-4px}
      .rwc header p {margin-top:4px}
      .rwc-group {gap:10px}
      .rwc h3,.rwc strong {font-size:13px;line-height:22px;font-weight:500}
      .rwc-box {min-width:0;padding:0 16px;border:.5px solid var(--dsw-alias-settings-card-stroke,var(--dsw-alias-border-l4));
        background:var(--dsw-alias-settings-card-fill,var(--dsw-alias-bg-layer-2));border-radius:var(--dsw-radius-xl)}
      .rwc-row {gap:6px;padding:14px 0}
      .rwc-row + .rwc-row {border-top:.5px solid var(--dsw-alias-border-l2)}
      .rwc-warning {display:flex;align-items:flex-start;gap:8px;padding-block:14px}
      .rwc-warning svg {flex:none;margin-top:2px;color:var(--dsw-alias-state-warn-primary)}
      .rwc-warning p {margin-top:4px}
      .rwc p,.rwc ol,.rwc-actions [role=status] {font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
      .rwc-line {display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px 12px}
      .rwc-line > * {min-width:0}
      .rwc-state {display:inline-flex;align-items:baseline;gap:8px}
      .rwc-state::before {content:'';flex:none;width:6px;height:6px;margin-inline:2px;align-self:flex-start;margin-top:7px;
        border-radius:50%;corner-shape:round;background:var(--dsw-alias-state-idle-primary)}
      .rwc-state[data-state=active]::before {background:var(--dsw-alias-state-success-primary)}
      .rwc-state[data-state=waiting]::before {background:var(--dsw-alias-state-warn-primary)}
      .rwc-state[data-state=error]::before {background:var(--dsw-alias-state-error-primary)}
      .rwc-state[data-state=pending]::before {background:var(--dsw-alias-state-business-primary)}
      .rwc-field {gap:6px;font-weight:500;font-size:13px;line-height:1.5}
      .rwc code,.rwc textarea,.rwc bdi {font-family:var(--ds-font-family-code);font-size:12px;line-height:18px;
        color:var(--dsw-alias-label-primary);-webkit-user-select:text;user-select:text}
      .rwc textarea {resize:vertical;padding:8px 12px}
      .rwc ol {padding-inline-start:1.5em;margin:0}
      .rwc li + li {margin-top:6px}
      .rwc-toggle {display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:20px;cursor:pointer}
      .rwc-toggle:has(input:disabled) {cursor:default}
      .rwc-toggle input {margin:0;cursor:inherit;flex:none}
      .rwc-toggle input:disabled {opacity:.5}
      .rwc-check {position:relative;display:inline-flex;flex:none}
      .rwc-check input {appearance:none;box-sizing:border-box;width:16px;height:16px;padding:0;
        border:.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-xs);background:var(--dsw-alias-bg-layer-1)}
      .rwc-check input:checked {background:var(--dsw-alias-button-primary-fill);border-color:var(--dsw-alias-button-primary-fill)}
      .rwc-check svg {position:absolute;inset:0;margin:auto;pointer-events:none;color:var(--dsw-alias-label-primary-foreground)}
      .rwc-check input:not(:checked) + svg {display:none}
      .rwc-check input:disabled + svg {opacity:.5}
      .rwc-switch {appearance:none;box-sizing:border-box;width:36px;height:20px;padding:2px;border:0;
        border-radius:999px;corner-shape:round;background:var(--dsw-alias-border-l3)}
      .rwc-switch::before {content:'';display:block;width:16px;height:16px;border-radius:50%;corner-shape:round;
        background:var(--dsw-alias-switch-thumb,var(--dsw-alias-label-primary-foreground));transition:transform 120ms ease}
      .rwc-switch:checked {background:var(--dsw-alias-brand-primary)}
      .rwc-switch:checked::before {background:var(--dsw-alias-label-primary-foreground);transform:translateX(16px)}
      @media (prefers-reduced-motion:reduce) {.rwc-switch::before {transition:none}}
      @media (forced-colors:active) {
        .rwc-switch,.rwc-check input {appearance:auto}
        .rwc-switch::before,.rwc-check svg {display:none}
      }
      @media (pointer:coarse) {.rwc-toggle {min-height:44px}.rwc textarea {font-size:16px;line-height:22px}}
    `;
    function icon(path, size, strokeWidth = 1.5) {
      return h('svg', { width: size, height: size, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth,
        strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d: path }));
    }
    function SettingsIcon({ size, active }) {
      return icon('M1.5 8V3.5A1.5 1.5 0 0 1 3 2h10a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 13 12H9M1.5 10a4 4 0 0 1 4 4M1.5 7a7 7 0 0 1 7 7M1.5 13.5H2',
        size, active ? 1.6 : 1.35);
    }
    function progress(label) {
      return h('progress', { className: 'rwc-progress', 'aria-label': label });
    }
    // DSH owns requests and path adoption. Only mounted hosts receive a picker;
    // older workspace surfaces do not declare the edit-dialog slot.
    const directorySlots = [
      'sidebar.workspaces.directoryFlow', 'conversation.hero.workspace.directoryFlow',
      'workspace.picker.directoryFlow', 'workspace.dialogs.directoryFlow',
    ];
    const pickerStyles = `${controls}
      .rwc-picker {box-sizing:border-box;width:min(544px,calc(100% - 48px));margin:auto;overflow:auto;
        max-height:calc(100vh - 48px);max-height:calc(100dvh - 2 * max(24px,var(--dsh-frame-overlay-top,24px)));
        padding:22px 24px 24px;border:0;border-radius:var(--dsw-radius-panel);box-shadow:var(--dsw-elevation-prominent);
        font:inherit;font-size:14px;line-height:22px;background:var(--dsw-alias-bg-layer-2)}
      .rwc-picker::backdrop {background:var(--dsw-alias-bg-mask-1);backdrop-filter:var(--dsw-mask-blur)}
      .rwc-picker-content {display:flex;flex-direction:column;gap:12px;min-width:0}
      .rwc-picker header {display:flex;align-items:center;gap:8px;justify-content:space-between}
      .rwc-picker h2 {font-size:16px;line-height:24px;font-weight:500}
      .rwc-picker .rwc-close {padding:0;width:28px;flex:none;color:var(--dsw-alias-label-secondary)}
      .rwc-picker label {display:block;font-size:13px;line-height:20px;font-weight:500;margin:8px 0 6px}
      .rwc-picker input {flex:1 1 10rem;min-height:36px}
      .rwc-picker footer {justify-content:flex-end;margin-top:8px}
      .rwc-picker-list {margin:0;padding:4px;list-style:none;max-height:min(32dvh,17rem);overflow:auto;scroll-padding:4px;
        border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md)}
      .rwc-picker-list:empty {padding:0;border:0}
      .rwc-picker-list:empty:focus-visible {min-height:4px}
      .rwc-picker-list button {width:100%;justify-content:flex-start;gap:8px;padding:6px 8px;text-align:start;
        border-radius:var(--dsw-radius-sm);overflow-wrap:anywhere}
      .rwc-picker-list svg {flex:none;color:var(--dsw-alias-label-secondary)}
      .rwc-picker-list button:focus-visible {outline-offset:-2px}
      .rwc-picker [role=status] {font-size:13px;line-height:20px}
      @media (pointer:coarse) {.rwc-picker input {min-height:44px}.rwc-picker .rwc-close {width:44px}}
    `;
    function DirectoryFlow(props) {
      return props.open ? h(DirectoryDialog, props) : null;
    }
    function DirectoryDialog({ busy, onPicked, onCancel, onError, translate: t, useLanguage }) {
      const language = useLanguage(snapshot => snapshot.active);
      const id = React.useId();
      const modal = React.useRef(null), list = React.useRef(null), scan = React.useRef(null);
      const reported = React.useRef(false), composing = React.useRef(false), justEnded = React.useRef(false);
      // Some IMEs dispatch compositionend before the closing keydown. Guard one
      // such key, or release on keyup, as DSH does in keyboard-composition.ts.
      const imeKey = event => {
        const guarded = composing.current || justEnded.current || event.nativeEvent?.isComposing
          || event.nativeEvent?.keyCode === 229 || event.keyCode === 229;
        justEnded.current = false;
        return guarded;
      };
      const latestError = React.useRef(onError);
      latestError.current = onError;
      const [listing, setListing] = React.useState(null);
      const [path, setPath] = React.useState('');
      const [status, setStatus] = React.useState('loading');
      const [submitted, setSubmitted] = React.useState(false);
      const locked = busy || submitted;
      const canSelect = !locked && status === 'ready' && listing !== null && path === listing.current;
      const cancelScan = React.useCallback(() => { scan.current?.abort(); scan.current = null; }, []);
      const browse = React.useCallback(async target => {
        if (reported.current) return;
        cancelScan();
        const request = new AbortController();
        scan.current = request;
        setStatus('loading');
        setPath(target ?? '');
        try {
          const query = target === undefined ? '' : '?' + new URLSearchParams({ path: target });
          const response = await fetch('/__remote-directories' + query, { signal: request.signal, cache: 'no-store' });
          if (request.signal.aborted) return;
          if (response.status === 401) { setStatus('signedOut'); return; }
          if (!response.ok) throw new Error();
          const next = await response.json();
          if (request.signal.aborted) return;
          if (typeof next?.current !== 'string' || !next.current || !Array.isArray(next.directories)) throw new Error();
          setListing(next);
          setPath(next.current);
          setStatus('ready');
        } catch {
          if (!request.signal.aborted) setStatus('failure');
        } finally {
          if (scan.current === request) scan.current = null;
        }
      }, [cancelScan]);
      // Close before React removes the dialog so the browser can return focus
      // to the workspace control that launched it, including from a parent modal.
      React.useLayoutEffect(() => {
        const dialog = modal.current;
        if (dialog) {
          try { dialog.showModal(); }
          catch {
            if (!reported.current) {
              reported.current = true;
              latestError.current(t('pickerUnsupported'));
            }
            return;
          }
        }
        void browse();
        return () => { cancelScan(); dialog?.close(); };
      }, [browse, cancelScan, t]);
      const cancel = () => {
        if (locked || reported.current) return;
        reported.current = true;
        cancelScan();
        onCancel();
      };
      const select = () => {
        if (!canSelect || reported.current || scan.current) return;
        reported.current = true;
        setSubmitted(true);
        onPicked(listing.current);
      };
      const note = locked ? t('pickerAdding') : status === 'loading' ? t('pickerLoading')
        : status === 'ready' && listing.truncated ? t('pickerTruncated')
          : status === 'ready' && listing.directories.length === 0 ? t('pickerEmpty') : null;
      return h('dialog', { ref: modal, className: 'rwc-picker', role: 'dialog', 'aria-modal': true,
        'aria-labelledby': id, 'aria-describedby': `${id}-help`, lang: language,
        // A parent workspace modal must not trap Tab outside this native dialog.
        onKeyDown: event => {
          if (imeKey(event) && event.key === 'Escape') event.preventDefault();
          if (event.key === 'Escape' || event.key === 'Tab') event.stopPropagation();
        },
        onKeyUp: () => { justEnded.current = false; },
        onCancel: event => { event.preventDefault(); cancel(); } },
      h('style', null, pickerStyles),
      h('div', { className: 'rwc-picker-content' },
        h('header', null, h('h2', { id }, t('pickerTitle')),
          h('button', { type: 'button', className: 'rwc-btn rwc-sm rwc-ghost rwc-close', 'aria-label': t('close'), disabled: locked, onClick: cancel },
            icon('M3 3l10 10M13 3 3 13', 14))),
        h('p', { id: `${id}-help` }, t('pickerHelp')),
        h('div', null,
          h('label', { htmlFor: `${id}-path` }, t('pickerPath')),
          h('div', { className: 'rwc-actions' },
            h('input', { className: 'rwc-input', id: `${id}-path`, type: 'text', value: path, disabled: locked, autoComplete: 'off', spellCheck: false,
              'aria-invalid': status === 'failure', 'aria-describedby': status === 'failure' ? `${id}-error` : undefined,
              onCompositionStart: () => { composing.current = true; },
              onCompositionEnd: () => { composing.current = false; justEnded.current = true; },
              onBlur: () => { composing.current = false; justEnded.current = false; },
              onKeyDown: event => {
                if (event.key !== 'Enter') return;
                event.stopPropagation();
                if (imeKey(event)) return;
                event.preventDefault();
                if (!locked && path.trim()) return browse(path);
              },
              onChange: event => {
                cancelScan();
                setPath(event.target.value);
                setStatus(previous => previous === 'signedOut' ? previous : listing ? 'ready' : 'idle');
              } }),
            h('button', { type: 'button', className: 'rwc-btn', disabled: locked || !path.trim(), onClick: () => browse(path) }, t('pickerBrowse')))),
        status === 'failure' && h('p', { id: `${id}-error`, className: 'rwc-error', role: 'alert' }, t('pickerFailure')),
        status === 'signedOut' && h('p', { className: 'rwc-error', role: 'alert' }, t('signedOut'), ' ', h('a', { href: '/__login' }, t('signInAgain'))),
        h('div', { className: 'rwc-actions' },
          h('button', { type: 'button', className: 'rwc-btn rwc-sm rwc-ghost', disabled: locked, onClick: () => browse() },
            icon('M1.5 7 8 1.5 14.5 7M3 6v8h3.5V9.5h3V14H13V6', 16), t('pickerHome')),
          h('button', { type: 'button', className: 'rwc-btn rwc-sm rwc-ghost', disabled: locked || !listing?.parent, onClick: () => {
            list.current?.focus({ preventScroll: true });
            return browse(listing.parent);
          } }, icon('M8 14V2M3 7l5-5 5 5', 16), t('pickerUp'))),
        listing && path !== listing.current && h('p', null, t('pickerCurrent'), ' ', h('bdi', null, listing.current)),
        (locked || status === 'loading') && progress(note),
        h('ul', { className: 'rwc-picker-list', ref: list, tabIndex: -1, 'aria-label': t('pickerFolders'), 'aria-busy': status === 'loading' },
          listing?.directories.map(entry => h('li', { key: entry.path },
            h('button', { type: 'button', className: 'rwc-btn rwc-ghost', disabled: locked, title: entry.path, onClick: () => {
              list.current?.focus({ preventScroll: true });
              return browse(entry.path);
            } }, icon('M1.5 4a1.5 1.5 0 0 1 1.5-1.5h3L8 5h5A1.5 1.5 0 0 1 14.5 6.5v5a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2Z', 16), entry.name)))),
        note && h('p', { role: 'status' }, note),
        h('footer', { className: 'rwc-actions' },
          h('button', { type: 'button', className: 'rwc-btn', disabled: locked, onClick: cancel }, t('pickerCancel')),
          h('button', { type: 'button', className: 'rwc-btn rwc-primary', disabled: !canSelect, onClick: select }, t('pickerSelect')))));
    }
    function CertificateDownload({ certificate: { derBase64, filename }, t }) {
      const [href, setHref] = React.useState();
      React.useEffect(() => {
        try {
          const der = Uint8Array.from(atob(derBase64), byte => byte.charCodeAt(0));
          const url = URL.createObjectURL(new Blob([der], { type: 'application/pkix-cert' }));
          setHref(url);
          return () => URL.revokeObjectURL(url);
        } catch { setHref(null); }
      }, [derBase64]);
      if (href === null) return h('p', { role: 'alert', className: 'rwc-error' }, t('caFailed'));
      return h('div', { className: 'rwc-actions' },
        href && h('a', { className: 'rwc-btn', href, download: filename }, t('caDownload')),
        h('code', null, filename));
    }
    function CertificatePanel({ certificate, t, remote, unavailable, address, stable }) {
      return h('div', { className: 'rwc-group' },
        h('h3', null, t(remote ? 'caRemoteTitle' : 'caTitle')),
        h('div', { className: 'rwc-box' },
          !certificate ? h('p', { className: 'rwc-row' }, t(unavailable)) : h(React.Fragment, null,
            h('div', { className: 'rwc-row' },
              h(CertificateDownload, { key: certificate.fingerprint256, certificate, t }),
              h('strong', null, t('caFingerprint')), h('code', { dir: 'ltr' }, certificate.fingerprint256)),
            h('div', { className: 'rwc-row' }, h('ol', null,
              h('li', null, t('caTransfer')),
              h('li', null, t('caImport')),
              h('li', null, t('caAddress'), ' ', h('code', { dir: 'ltr' }, address)),
              h('li', null, t('caVerify')),
              h('li', null, t('caConnect'), stable && ` ${t('caFallback')}`))))));
    }
    const signedOut = Symbol('remote-web-control.signed-out');
    function Page(props) {
      const language = props.useLanguage(snapshot => snapshot.active);
      const t = key => props.translate(key);
      const id = React.useId();
      const hostInput = React.useRef(null);
      const [snapshot, setSnapshot] = React.useState(null);
      const [statusStale, setStatusStale] = React.useState(false);
      const [operation, setOperation] = React.useState('');
      const busy = operation !== '';
      const [message, setMessage] = React.useState(null);
      const [saved, setSaved] = React.useState(false);
      const [host, setHost] = React.useState('::');
      const [publicUrl, setPublicUrl] = React.useState('');
      const [password, setPassword] = React.useState('');
      const [customPassword, setCustomPassword] = React.useState('');
      const [autoStart, setAutoStart] = React.useState(false);
      const [turnOffDisplay, setTurnOffDisplay] = React.useState(true);
      const [clearPassword, setClearPassword] = React.useState(false);
      const mounted = React.useRef(true);
      const pending = React.useRef(false);
      const dirty = React.useRef(false);
      const change = update => value => {
        dirty.current = true;
        setSaved(false); setMessage(null);
        update(value);
      };
      const call = async request => {
        if (pending.current) return;
        pending.current = true;
        setOperation(request.action); setMessage(null); setSaved(false);
        try {
          const next = await props.invoke(request);
          if (mounted.current) {
            const { password: receivedPassword, ...status } = next;
            setSnapshot(status);
            setStatusStale(false);
            if (next.state === 'disabled' || request.action === 'stop') setPassword('');
            else if (request.action === 'start') setPassword(receivedPassword || '');
            if (request.action !== 'status' || !dirty.current) {
              const settings = next.settings ?? next;
              dirty.current = false;
              setAutoStart(next.autoStart === true);
              setCustomPassword(''); setClearPassword(false);
              if (typeof settings.host === 'string') setHost(settings.host);
              if (typeof settings.publicUrl === 'string') setPublicUrl(settings.publicUrl);
              if (typeof settings.turnOffDisplay === 'boolean') setTurnOffDisplay(settings.turnOffDisplay);
            }
            setSaved(request.action === 'save');
          }
        } catch (error) {
          if (mounted.current) {
            if (request.action === 'status') setStatusStale(true);
            if (error === signedOut) { dirty.current = false; setSnapshot(null); setCustomPassword(''); }
            setMessage({ action: request.action, error: error === signedOut ? signedOut : String(error?.message ?? error) });
          }
        } finally {
          pending.current = false;
          if (mounted.current) setOperation('');
        }
      };
      React.useEffect(() => {
        mounted.current = true;
        void call({ action: 'status' });
        return () => { mounted.current = false; };
      }, []);
      // While the local settings page is open, update only the live status.
      // Never overwrite edits, dismiss a save result, or block the Stop button.
      const watching = !props.remote && snapshot?.wifiFollowing === true;
      React.useEffect(() => {
        if (!watching || busy) return;
        let cancelled = false, timer;
        const refresh = async () => {
          try {
            const { password: ignored, ...next } = await props.invoke({ action: 'status' });
            if (cancelled || pending.current) return;
            setSnapshot(next);
            setStatusStale(false);
            if (next.state === 'disabled') setPassword('');
            setMessage(prev => prev?.action === 'status' ? null : prev);
          } catch (error) {
            if (!cancelled && !pending.current) {
              setStatusStale(true);
              setMessage({ action: 'status', error: String(error?.message ?? error) });
            }
          } finally {
            if (!cancelled) timer = setTimeout(refresh, 4000);
          }
        };
        timer = setTimeout(refresh, 4000);
        return () => { cancelled = true; clearTimeout(timer); };
      }, [watching, busy, props.invoke]);
      const submit = action => {
        if (!snapshot?.wifiAuto && !host.trim()) {
          setSaved(false); setMessage({ action, field: 'host' });
          hostInput.current?.focus(); return;
        }
        return call({ action, ...(snapshot?.wifiAuto ? {} : { host: host.trim() }), port: LAN_PORT, publicUrl: publicUrl.trim(), turnOffDisplay,
          ...(action === 'save' ? { autoStart, clearPassword } : {}),
          ...(customPassword && !clearPassword ? { password: customPassword } : {}),
        });
      };
      const unconfirmed = snapshot?.wifiAuto && statusStale;
      const state = unconfirmed ? 'unknown' : snapshot?.state || 'unknown';
      const retrying = state === 'error' && snapshot?.wifiFollowing;
      const startable = state === 'disabled' || (state === 'error' && !retrying);
      const editable = !busy && (startable || retrying || state === 'active' || state === 'waiting');
      const loginRequired = message?.error === signedOut;
      const statusError = message?.action === 'status' ? message.error : snapshot?.error;
      const running = state === 'active' || state === 'waiting';
      const statusLabel = operation === 'status' ? 'loadingStatus' : operation === 'start' ? 'starting'
        : operation === 'stop' ? 'stopping' : retrying ? 'retrying' : state;
      const pendingStatus = ['starting', 'stopping', 'loadingStatus'].includes(statusLabel);
      const alert = error => error ? h('div', { role: 'alert', className: 'rwc-error' }, t('failure'), ': ', error) : null;
      const field = (key, value, update, attributes, help) => {
        const invalid = message?.field === key;
        return h('div', { className: 'rwc-row', key },
          h('label', { className: 'rwc-field' }, t(key), h('input', {
            ...attributes, className: 'rwc-input', value, disabled: !editable || Boolean(attributes.disabled),
            'aria-invalid': invalid, 'aria-describedby': invalid ? `${id}-validation` : help ? `${id}-${help}` : undefined,
            onChange: event => change(update)(event.target.value),
          })),
          invalid && h('p', { id: `${id}-validation`, role: 'alert', className: 'rwc-error' }, t('validation')),
          help && h('p', { id: `${id}-${help}` }, t(help)));
      };
      const toggle = (key, checked, update, help) => h('div', { className: 'rwc-row', key },
        h('label', { className: 'rwc-toggle' }, t(key), h('input', {
          type: 'checkbox', className: 'rwc-switch', role: 'switch', checked, 'aria-checked': checked,
          'aria-describedby': `${id}-${help}`, disabled: !editable || (key === 'autoStart' && clearPassword),
          onChange: event => change(update)(event.target.checked),
        })), h('p', { id: `${id}-${help}` }, t(help)));
      const urls = (unconfirmed ? [] : snapshot?.urls || []).filter(url => {
        try { return new URL(url).protocol === 'https:'; } catch { return false; }
      });
      const listeningAt = typeof snapshot?.host === 'string' && Number.isInteger(snapshot.port)
        ? `${snapshot.host.includes(':') ? `[${snapshot.host}]` : snapshot.host}:${snapshot.port}` : null;
      return h('section', { className: 'rwc', lang: language, 'aria-labelledby': id },
        h('style', null, styles),
        h('header', null, h('h2', { id }, t('title')), !props.remote && h('p', null, t('intro'))),
        h('div', { className: 'rwc-box rwc-warning', role: 'note' },
          icon('M6.7 2.3a1.5 1.5 0 0 1 2.6 0l5.3 9.4a1.5 1.5 0 0 1-1.3 2.2H2.7a1.5 1.5 0 0 1-1.3-2.2ZM8 6v3M8 11.5v.1', 18),
          h('div', null, h('strong', null, t('warning')), h('p', null, t('authority')))),
        h('div', { className: 'rwc-group' },
          h('div', { className: 'rwc-line' }, h('h3', null, t('status')),
            h('button', { type: 'button', className: 'rwc-btn rwc-sm rwc-ghost', disabled: busy, onClick: () => call({ action: 'status' }) },
              icon('M13.5 6A5.8 5.8 0 1 0 13 11M13.5 2v4h-4', 14), t('refresh'))),
          h('div', { className: 'rwc-box' },
            h('div', { className: 'rwc-row' },
              h('div', { className: 'rwc-line' },
                h('span', { className: 'rwc-state', role: 'status', 'aria-atomic': true,
                  'data-state': pendingStatus ? 'pending' : state }, t(statusLabel)),
                snapshot && !unconfirmed && h('p', null, t('clients'), ': ', snapshot.clients ?? 0)),
              pendingStatus && progress(t(statusLabel)),
              h('p', null, t(watching ? 'wifiRefresh' : 'manual')),
              loginRequired ? h('div', { role: 'alert', className: 'rwc-error' }, t(message.action === 'save' ? 'saveSignedOut' : 'signedOut'), ' ',
                h('a', { href: '/__login' }, t('signInAgain'))) : alert(statusError),
              props.remote ? !loginRequired && h('p', null, t('hostOnly')) : h(React.Fragment, null,
                h('div', { className: 'rwc-actions' },
                  h('button', { type: 'button', className: startable ? 'rwc-btn rwc-primary' : 'rwc-btn', disabled: busy || !startable || clearPassword, onClick: () => submit('start') }, t('start')),
                  h('button', { type: 'button', className: 'rwc-btn', disabled: busy || !snapshot || state === 'disabled' || state === 'stopping', onClick: () => call({ action: 'stop' }) }, t('stop'))),
                (message?.action === 'start' || message?.action === 'stop') && alert(message.error),
                h('p', null, t('stopHelp')))),
            state === 'active' && listeningAt && (!snapshot?.wifiAuto || props.remote) && h('div', { className: 'rwc-row' },
              h('div', { className: 'rwc-line' }, h('strong', null, t('listeningAt')), h('bdi', null, snapshot.wifiAuto ? `https://${listeningAt}` : listeningAt))),
            snapshot?.wifiAuto && h('div', { className: 'rwc-row' },
              h('strong', null, t('wifi'), !unconfirmed && snapshot.wifiPrefix ? ` · /${snapshot.wifiPrefix}` : ''),
              !props.remote && state === 'active' && urls.map(url => h('div', { key: url, className: 'rwc-line' },
                h('span', null, url === snapshot.wifiUrl ? t('wifiStable') : url === `https://${listeningAt}` ? t('wifiDirect') : t('publicUrl')),
                h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, url))),
              state === 'active' && snapshot.wifiNameUnavailable && h('p', { role: 'alert' }, t('wifiUnavailable')),
              props.remote && urls.includes(snapshot.wifiUrl) && h('div', { className: 'rwc-line' }, h('span', null, t('wifiStable')), h('bdi', null, snapshot.wifiUrl)),
              state === 'active' && snapshot.wifiUrl && h('p', null, t(props.remote ? 'wifiRemote' : 'wifiReconnect')),
              h('p', null, t('wifiHelp'))),
            !props.remote && !snapshot?.wifiAuto && urls.length > 0 && h('div', { className: 'rwc-row' }, h('strong', null, t('urls')),
              urls.map(url => h('a', { key: url, href: url, target: '_blank', rel: 'noopener noreferrer' }, url))),
            password && h('div', { className: 'rwc-row' }, h('label', { className: 'rwc-field' }, t('password'),
              h('textarea', { className: 'rwc-input', readOnly: true, rows: 2, value: password, 'aria-describedby': `${id}-passwordHelp`,
                autoComplete: 'off', spellCheck: false, onFocus: event => event.target.select() })),
              h('p', { id: `${id}-passwordHelp` }, t('passwordHelp'))))),
        snapshot && !loginRequired ? h(CertificatePanel, {
          t, remote: props.remote, certificate: !statusStale && state === 'active' ? snapshot.caCertificate : undefined,
          unavailable: statusStale ? 'caRetry' : retrying ? 'caRetrying' : state === 'waiting' ? 'caWait' : state === 'disabled' ? 'caStart' : 'caRetry',
          address: snapshot.wifiUrl || `https://${listeningAt}`, stable: Boolean(snapshot.wifiUrl),
        }) : null,
        !loginRequired && h('div', { className: 'rwc-group' },
          h('h3', null, t(running ? 'nextStart' : 'connection')),
          running && h('p', null, t(snapshot?.wifiAuto ? 'wifiNext' : 'nextStartHelp')),
          h('div', { className: 'rwc-box' },
            !snapshot?.wifiAuto && field('host', host, setHost, { ref: hostInput, autoComplete: 'off', spellCheck: false }, 'portHelp'),
            field('publicUrl', publicUrl, setPublicUrl, { type: 'url', placeholder: 'https://remote.example.com', autoComplete: 'off', spellCheck: false }, 'publicHelp'),
            field('customPassword', customPassword, setCustomPassword, { type: 'password', autoComplete: 'new-password', minLength: 12,
              placeholder: clearPassword ? t('clearPassword') : snapshot?.hasCustomPassword ? t('passwordSaved') : undefined, disabled: clearPassword }),
            snapshot?.hasCustomPassword && h('div', { className: 'rwc-row' },
              h('label', { className: 'rwc-toggle' }, t('clearPassword'),
                h('span', { className: 'rwc-check' }, h('input', { type: 'checkbox', checked: clearPassword, disabled: !editable,
                  onChange: event => change(checked => { setClearPassword(checked); if (checked) { setAutoStart(false); setCustomPassword(''); } })(event.target.checked) }),
                icon('M3 8.5 6.5 12 13 4.5', 12, 2)))),
            toggle('autoStart', autoStart, setAutoStart, 'saveHelp'),
            !snapshot?.wifiAuto && toggle('displayOff', turnOffDisplay, setTurnOffDisplay, 'displayOffHelp')),
          h('div', { className: 'rwc-actions' },
            h('button', { type: 'button', className: 'rwc-btn rwc-primary', disabled: !editable, onClick: () => submit('save') }, t('save')),
            h('span', { role: 'status' }, operation === 'save' ? t('saving') : saved ? t('saved') : null)),
          operation === 'save' && progress(t('saving')),
          message?.action === 'save' && alert(message.error)));
    }
    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        for (const [id, dict] of Object.entries(dictionaries)) ctx.effect(() => ctx.locale.register('remote-web-control', id, dict));
        const translate = ctx.locale.bind('remote-web-control');
        const language = { getSnapshot: () => ctx.locale.getSnapshot(), subscribe: fn => ctx.locale.subscribe(fn) };
        const remote = window.__DSH_REMOTE_WEB__ === true;
        const invoke = async request => {
          const response = await fetch(remote ? '/remote-web-control/control' : 'remote-web-control/control', {
            method: 'POST', headers: { 'content-type': 'application/json', 'x-dsh-remote-control': '1' }, body: JSON.stringify(request),
          });
          if (remote && response.status === 401) throw signedOut;
          const result = await response.json();
          if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
          return result;
        };
        const injected = { hooks: { language }, translate, invoke, remote };
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section', id: 'local-remote-web-control', order: 30, label: () => translate('title'),
          inject: () => injected,
        }, Page));
        ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon', id: 'local-remote-web-control',
        }, SettingsIcon));
        if (remote) {
          const picker = { hooks: { language }, translate };
          for (const name of directorySlots) {
            // Use the same triggers and workspace adoption as the Desktop UI;
            // just replace the native picker (priority 0) on the remote page.
            ctx.slots.inject(name, () => ctx.slots.register({ name, priority: -1, inject: () => picker }, DirectoryFlow));
          }
        }
      },
    };
  },
});
