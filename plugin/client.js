window.__ModuleLoader__.load({
  id: '@local/dsh-remote-web-control',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const LAN_PORT = 3081;
    const dictionaries = {
      en: {
        title: 'Remote web control',
        intro: 'Open the Web UI of this same running Desktop Host in a browser. Remote access is off by default.',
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
        intro: '在浏览器中打开同一个运行中的 Desktop Host 的 WebUI。默认关闭。',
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
    const styles = '.rwc{color:var(--dsw-alias-label-primary);min-width:0;max-width:760px;overflow-wrap:anywhere;padding:20px;display:grid;gap:14px}.rwc h2,.rwc h3,.rwc p{margin:0}.rwc p{line-height:1.6;color:var(--dsw-alias-label-secondary)}.rwc-box{border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);padding:16px;display:grid;gap:12px}.rwc .rwc-warning{border:2px solid var(--dsw-alias-state-warn-primary)}.rwc-warning strong{color:var(--dsw-alias-state-warn-primary)}.rwc-field{display:grid;gap:6px}.rwc input,.rwc textarea,.rwc button{font:inherit;color:inherit;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:8px 10px;background:var(--dsw-alias-bg-base)}.rwc button{cursor:pointer;width:fit-content}.rwc button:disabled,.rwc input:disabled{opacity:.5;cursor:not-allowed}.rwc input:focus-visible,.rwc textarea:focus-visible,.rwc button:focus-visible,.rwc a:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}.rwc-actions{display:flex;gap:10px;flex-wrap:wrap}.rwc .rwc-error{color:var(--dsw-alias-state-error-primary);white-space:pre-wrap;overflow-wrap:anywhere}.rwc a{color:var(--dsw-alias-link,var(--dsw-alias-brand-primary));overflow-wrap:anywhere}.rwc textarea,.rwc-field input{min-width:0;width:100%;box-sizing:border-box}.rwc textarea{resize:vertical}@media(max-width:600px){.rwc{padding-inline:0}}@media(pointer:coarse){.rwc button,.rwc-field input{min-height:44px}.rwc-field input{font-size:16px}}';
    // DSH owns requests and path adoption. Only mounted hosts receive a picker;
    // older workspace surfaces do not declare the edit-dialog slot.
    const directorySlots = [
      'sidebar.workspaces.directoryFlow', 'conversation.hero.workspace.directoryFlow',
      'workspace.picker.directoryFlow', 'workspace.dialogs.directoryFlow',
    ];
    const pickerStyles = `
      .rwc-picker{box-sizing:border-box;width:min(34rem,calc(100% - 24px));max-height:calc(100dvh - 24px);overflow:auto;
        padding:20px;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;
        background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:inherit}
      .rwc-picker::backdrop{background:color-mix(in srgb,var(--dsw-alias-bg-base) 65%,transparent)}
      .rwc-picker h2,.rwc-picker p{margin:0;overflow-wrap:anywhere}
      .rwc-picker h2{font-size:16px;font-weight:600}
      .rwc-picker p{color:var(--dsw-alias-label-secondary);line-height:1.5}
      .rwc-picker-content{display:grid;gap:12px}
      .rwc-picker-nav,.rwc-picker-form-row,.rwc-picker-actions{display:flex;gap:8px;flex-wrap:wrap}
      .rwc-picker-actions{justify-content:flex-end}
      .rwc-picker label{display:block;margin-bottom:4px}
      .rwc-picker input,.rwc-picker button{box-sizing:border-box;min-height:36px;padding:6px 10px;font:inherit;color:inherit;
        border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1)}
      .rwc-picker input{flex:1 1 11rem;min-width:0}
      .rwc-picker button{cursor:pointer}
      .rwc-picker button:disabled{opacity:.55;cursor:default}
      .rwc-picker :is(input,button,a,ul):focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
      .rwc-picker-list{margin:0;padding:4px;list-style:none;max-height:min(32dvh,17rem);overflow:auto;
        border:1px solid var(--dsw-alias-border-l1);border-radius:8px}
      .rwc-picker-list button{width:100%;text-align:start;overflow-wrap:anywhere;background:transparent;border:0}
      .rwc-picker-list button:enabled:hover{background:var(--dsw-alias-bg-layer-1)}
      .rwc-picker button.rwc-picker-select{border-color:var(--dsw-alias-brand-primary);font-weight:600}
      .rwc-picker p[role=alert]{color:var(--dsw-alias-state-error-primary)}
      @media (pointer:coarse){.rwc-picker button,.rwc-picker input{min-height:44px}.rwc-picker input{font-size:16px}}
    `;
    function DirectoryFlow(props) {
      return props.open ? h(DirectoryDialog, props) : null;
    }
    function DirectoryDialog({ busy, onPicked, onCancel, onError, translate: t, useLanguage }) {
      const language = useLanguage(snapshot => snapshot.active);
      const id = React.useId();
      const modal = React.useRef(null), list = React.useRef(null), scan = React.useRef(null);
      const reported = React.useRef(false), composing = React.useRef(false);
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
      React.useEffect(() => {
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
        onKeyDown: event => { if (event.key === 'Escape' || event.key === 'Tab') event.stopPropagation(); },
        onCancel: event => { event.preventDefault(); cancel(); } },
      h('style', null, pickerStyles),
      h('div', { className: 'rwc-picker-content' },
        h('h2', { id }, t('pickerTitle')),
        h('p', { id: `${id}-help` }, t('pickerHelp')),
        h('div', { className: 'rwc-picker-nav' },
          h('button', { type: 'button', disabled: locked, onClick: () => browse() }, t('pickerHome')),
          h('button', { type: 'button', disabled: locked || !listing?.parent, onClick: () => {
            list.current?.focus({ preventScroll: true });
            return browse(listing.parent);
          } }, t('pickerUp'))),
        h('div', null,
          h('label', { htmlFor: `${id}-path` }, t('pickerPath')),
          h('div', { className: 'rwc-picker-form-row' },
            h('input', { id: `${id}-path`, type: 'text', value: path, disabled: locked, autoComplete: 'off', spellCheck: false,
              onCompositionStart: () => { composing.current = true; }, onCompositionEnd: () => { composing.current = false; },
              onKeyDown: event => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing || composing.current) return;
                event.preventDefault(); event.stopPropagation();
                if (!locked && path.trim()) return browse(path);
              },
              onChange: event => {
                cancelScan();
                setPath(event.target.value);
                setStatus(previous => previous === 'signedOut' ? previous : listing ? 'ready' : 'idle');
              } }),
            h('button', { type: 'button', disabled: locked || !path.trim(), onClick: () => browse(path) }, t('pickerBrowse')))),
        listing && path !== listing.current && h('p', null, t('pickerCurrent'), ' ', h('bdi', null, listing.current)),
        h('ul', { className: 'rwc-picker-list', ref: list, tabIndex: -1, 'aria-label': t('pickerFolders'), 'aria-busy': status === 'loading' },
          listing?.directories.map(entry => h('li', { key: entry.path },
            h('button', { type: 'button', disabled: locked, title: entry.path, onClick: () => {
              list.current?.focus({ preventScroll: true });
              return browse(entry.path);
            } }, entry.name)))),
        note && h('p', { role: 'status' }, note),
        status === 'failure' && h('p', { role: 'alert' }, t('pickerFailure')),
        status === 'signedOut' && h('p', { role: 'alert' }, t('signedOut'), ' ', h('a', { href: '/__login' }, t('signInAgain'))),
        h('div', { className: 'rwc-picker-actions' },
          h('button', { type: 'button', disabled: locked, onClick: cancel }, t('pickerCancel')),
          h('button', { type: 'button', className: 'rwc-picker-select', disabled: !canSelect, onClick: select }, t('pickerSelect')))));
    }
    const certificateStyles = `
      .rwc-ca{min-width:0;grid-template-columns:minmax(0,1fr)}
      .rwc-ca .rwc-actions{align-items:center}
      .rwc-ca a[download]{display:inline-flex;align-items:center;justify-content:center;min-height:36px;
        padding-inline:12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;
        background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-weight:600}
      .rwc-ca a[download]:is(:hover,:active){border-color:var(--dsw-alias-brand-primary)}
      .rwc-ca code{min-width:0;overflow-wrap:anywhere;white-space:normal;line-height:1.6;
        color:var(--dsw-alias-label-primary);-webkit-user-select:text;user-select:text}
      .rwc-ca ol{margin:0;padding-inline-start:1.5em;line-height:1.6}
      .rwc-ca li+li{margin-top:6px}
      @media(pointer:coarse){.rwc-ca a[download]{min-height:48px}}
    `;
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
        href && h('a', { href, download: filename }, t('caDownload')),
        h('code', null, filename));
    }
    function CertificatePanel({ certificate, t, remote, unavailable, address, stable }) {
      return h('div', { className: 'rwc-box rwc-ca' },
        h('style', null, certificateStyles),
        h('h3', null, t(remote ? 'caRemoteTitle' : 'caTitle')),
        !certificate ? h('p', null, t(unavailable)) : h(React.Fragment, null,
          h(CertificateDownload, { key: certificate.fingerprint256, certificate, t }),
          h('div', { className: 'rwc-field' }, h('strong', null, t('caFingerprint')), h('code', { dir: 'ltr' }, certificate.fingerprint256)),
          h('ol', null,
            h('li', null, t('caTransfer')),
            h('li', null, t('caImport')),
            h('li', null, t('caAddress'), ' ', h('code', { dir: 'ltr' }, address)),
            h('li', null, t('caVerify')),
            h('li', null, t('caConnect'), stable && ` ${t('caFallback')}`))));
    }
    const signedOut = Symbol('remote-web-control.signed-out');
    function Page(props) {
      const language = props.useLanguage(snapshot => snapshot.active);
      const t = key => props.translate(key);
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
          setSaved(false); setMessage({ action, error: t('validation') }); return;
        }
        return call({ action, ...(snapshot?.wifiAuto ? {} : { host: host.trim() }), port: LAN_PORT, publicUrl: publicUrl.trim(), turnOffDisplay,
          ...(action === 'save' ? { autoStart, clearPassword } : {}),
          ...(customPassword && !clearPassword ? { password: customPassword } : {}),
        });
      };
      const shell = [h('style', { key: 'style' }, styles), h('h2', { key: 'title' }, t('title'))];
      const unconfirmed = snapshot?.wifiAuto && statusStale;
      const state = unconfirmed ? 'unknown' : snapshot?.state || 'unknown';
      const retrying = state === 'error' && snapshot?.wifiFollowing;
      const startable = state === 'disabled' || (state === 'error' && !retrying);
      const editable = !busy && (startable || retrying || state === 'active' || state === 'waiting');
      const loginRequired = message?.error === signedOut;
      const statusError = message?.action === 'status' ? message.error : snapshot?.error;
      const actionError = message?.action === 'status' ? null : message?.error;
      const alert = error => error ? h('div', { role: 'alert', className: 'rwc-error' }, t('failure'), ': ', error) : null;
      const field = (key, value, update, attributes = {}) => h('label', { className: 'rwc-field', key }, t(key), h('input', {
        ...attributes, value, disabled: !editable || Boolean(attributes.disabled), onChange: event => change(update)(event.target.value),
      }));
      const urls = (unconfirmed ? [] : snapshot?.urls || []).filter(url => {
        try { return new URL(url).protocol === 'https:'; } catch { return false; }
      });
      const listeningAt = typeof snapshot?.host === 'string' && Number.isInteger(snapshot.port)
        ? `${snapshot.host.includes(':') ? `[${snapshot.host}]` : snapshot.host}:${snapshot.port}` : null;
      return h('section', { className: 'rwc', lang: language }, ...shell,
        props.remote ? null : h('p', null, t('intro')),
        h('div', { className: 'rwc-box rwc-warning' }, h('strong', null, t('warning')), h('p', null, t('authority'))),
        h('div', { className: 'rwc-box' }, h('h3', null, t('status')),
          h('span', { role: 'status', 'aria-atomic': true }, t(operation === 'status' ? 'loadingStatus' : retrying ? 'retrying' : state)),
          snapshot?.wifiAuto ? h('strong', null, t('wifi'), !unconfirmed && snapshot.wifiPrefix ? ` · /${snapshot.wifiPrefix}` : '') : null,
          snapshot && !unconfirmed ? h('span', null, t('clients'), ': ', snapshot.clients ?? 0) : null,
          state === 'active' && listeningAt && (!snapshot?.wifiAuto || props.remote) ? h('span', null, t('listeningAt'), ': ', h('bdi', null, snapshot.wifiAuto ? `https://${listeningAt}` : listeningAt)) : null,
          snapshot?.wifiAuto && !props.remote && state === 'active' ? urls.map(url => h('div', { key: url },
            h('strong', null, url === snapshot.wifiUrl ? t('wifiStable') : url === `https://${listeningAt}` ? t('wifiDirect') : t('publicUrl')), ' ',
            h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, url))) : null,
          snapshot?.wifiAuto && state === 'active' && snapshot.wifiNameUnavailable ? h('p', { role: 'alert' }, t('wifiUnavailable')) : null,
          snapshot?.wifiAuto && props.remote && urls.includes(snapshot.wifiUrl) ? h('div', null, h('strong', null, t('wifiStable')), ' ', h('bdi', null, snapshot.wifiUrl)) : null,
          snapshot?.wifiAuto && state === 'active' && snapshot.wifiUrl ? h('p', null, t(props.remote ? 'wifiRemote' : 'wifiReconnect')) : null,
          snapshot?.wifiAuto ? h('p', null, t('wifiHelp')) : null,
          loginRequired ? h('div', { role: 'alert', className: 'rwc-error' }, t(message.action === 'save' ? 'saveSignedOut' : 'signedOut'), ' ', h('a', { href: '/__login' }, t('signInAgain'))) : alert(statusError),
          h('button', { disabled: busy, onClick: () => call({ action: 'status' }) }, t('refresh')), h('p', null, t(watching ? 'wifiRefresh' : 'manual'))),
        snapshot && !loginRequired ? h(CertificatePanel, {
          t, remote: props.remote, certificate: !statusStale && state === 'active' ? snapshot.caCertificate : undefined,
          unavailable: statusStale ? 'caRetry' : retrying ? 'caRetrying' : state === 'waiting' ? 'caWait' : state === 'disabled' ? 'caStart' : 'caRetry',
          address: snapshot.wifiUrl || `https://${listeningAt}`, stable: Boolean(snapshot.wifiUrl),
        }) : null,
        loginRequired ? null : h('div', { className: 'rwc-box' },
          state === 'active' || state === 'waiting' ? h('h3', null, t('nextStart')) : null,
          state === 'active' || state === 'waiting' ? h('p', null, t(snapshot?.wifiAuto ? 'wifiNext' : 'nextStartHelp')) : null,
          props.remote ? h('p', null, t('hostOnly')) : null,
          snapshot?.wifiAuto ? null : field('host', host, setHost, { autoComplete: 'off', spellCheck: false }),
          snapshot?.wifiAuto ? null : h('p', null, t('portHelp')),
          field('publicUrl', publicUrl, setPublicUrl, { type: 'url', placeholder: 'https://remote.example.com', autoComplete: 'off', spellCheck: false }),
          h('p', null, t('publicHelp')),
          field('customPassword', customPassword, setCustomPassword, { type: 'password', autoComplete: 'new-password', minLength: 12, ...(clearPassword ? { placeholder: t('clearPassword') } : { placeholder: snapshot?.hasCustomPassword ? t('passwordSaved') : undefined }), disabled: clearPassword }),
          snapshot?.hasCustomPassword ? h('label', null, h('input', { type: 'checkbox', checked: clearPassword, disabled: !editable, onChange: event => change(checked => { setClearPassword(checked); if (checked) { setAutoStart(false); setCustomPassword(''); } })(event.target.checked) }), t('clearPassword')) : null,
          h('label', null, h('input', { type: 'checkbox', checked: autoStart, disabled: !editable || clearPassword, onChange: event => change(setAutoStart)(event.target.checked) }), t('autoStart')),
          snapshot?.wifiAuto ? null : h('label', null, h('input', { type: 'checkbox', checked: turnOffDisplay, disabled: !editable, onChange: event => change(setTurnOffDisplay)(event.target.checked) }), t('displayOff')),
          snapshot?.wifiAuto ? null : h('p', null, t('displayOffHelp')),
          h('p', null, t('saveHelp')),
          h('div', { className: 'rwc-actions' },
            h('button', { disabled: !editable, onClick: () => submit('save') }, t('save')),
            props.remote ? null : h('button', { disabled: busy || !startable || clearPassword, onClick: () => submit('start') }, t('start')),
            props.remote ? null : h('button', { disabled: busy || !snapshot || state === 'disabled' || state === 'stopping', onClick: () => call({ action: 'stop' }) }, t('stop'))),
          h('span', { role: 'status' }, operation === 'save' ? t('saving') : saved ? t('saved') : null),
          alert(actionError),
          props.remote ? null : h('p', null, t('stopHelp'))),
        !props.remote && !snapshot?.wifiAuto && urls.length ? h('div', { className: 'rwc-box' }, h('h3', null, t('urls')),
          ...urls.map(url => h('a', { key: url, href: url, target: '_blank', rel: 'noopener noreferrer' }, url))) : null,
        password ? h('div', { className: 'rwc-box' }, h('label', { className: 'rwc-field' }, t('password'),
          h('textarea', { readOnly: true, rows: 2, value: password, 'aria-label': t('password'), autoComplete: 'off', spellCheck: false, onFocus: event => event.target.select() })),
          h('p', null, t('passwordHelp'))) : null);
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
