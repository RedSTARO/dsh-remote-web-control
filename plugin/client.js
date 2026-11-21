window.__ModuleLoader__.load({
  id: '@local/dsh-remote-web-control',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const dictionaries = {
      en: {
        title: 'Remote web control',
        intro: 'Open the Web UI of this same running Desktop Host in a browser. Remote access is off by default.',
        warning: 'Full owner access — not a safe or read-only mode',
        authority: 'Anyone holding the password can use this Host with full owner permissions, including tools, files, terminals, plugins, settings and approvals. Remote access does not automatically make these operations safe or read-only. Share the password only with people you fully trust.',
        remote: 'This is a remote page. Manage the entry point in the original Desktop settings.',
        host: 'Bind address (IPv4 or IPv6)', port: 'Port', publicUrl: 'Public URL (optional HTTP(S) origin)',
        publicHelp: 'Use a dedicated origin without a path, query or fragment. For public access, an HTTPS reverse proxy is recommended; no identity provider is required. Route that origin to the bind address and port. Plain HTTP does not encrypt the password or session. Use :: for dual-stack IPv4 and IPv6, or a literal such as 0.0.0.0 or ::1.',
        status: 'Status', refresh: 'Refresh status', unknown: 'Unknown', disabled: 'Disabled', starting: 'Starting', active: 'Active', stopping: 'Stopping', error: 'Error',
        start: 'Start remote Web UI', stop: 'Stop remote Web UI',
        stopHelp: 'Stop closes network access and disconnects remote clients. It does not cancel tasks already submitted or undo completed actions.',
        urls: 'Open Web UI', clients: 'Connected clients', password: 'Access password — manually select and copy',
        passwordHelp: 'Shown only after starting, and kept only in this page’s memory. Refreshing status does not retrieve it again; reloading this page loses it. Stop and start again to get a new password.',
        customPassword: 'Custom password (at least 12 characters)', passwordSaved: 'Password saved — leave blank to keep it', clearPassword: 'Remove saved password', autoStart: 'Start automatically when DSH starts', save: 'Save settings',
        displayOff: 'Turn off the host display when remote access starts (Windows only)', displayOffHelp: 'Checked by default: starting remote access turns off the host display to save power; host input turns it back on and it does not turn off again. Unchecked: the host display stays on (overriding the Windows display timeout). Either way this Host is kept awake so remote access is not interrupted; this option is locked while remote access is active, so stop it to change. Manual sleep, hibernation, shutdown and lid actions can still interrupt it.',
        saveHelp: 'Save to keep these settings across restarts. Auto-start requires a saved custom password. Without a custom password, manual start generates one.',
        manual: 'Status refreshes when this section opens and after actions, not continuously.',
        failure: 'Operation failed', validation: 'Enter a bind address and a whole-number port from 1 to 65535.',
      },
      zh: {
        title: '远程网页控制',
        intro: '在浏览器中打开同一个运行中的 Desktop Host 的 WebUI。默认关闭。',
        warning: '完整 owner 权限——不是安全或只读模式',
        authority: '口令持有者拥有此 Host 的完整 owner 权限，可使用工具、文件、终端、插件、设置与审批等能力。远程访问不会自动变成安全或只读模式。请仅将口令交给完全信任的人。',
        remote: '这是远程页面，请在原 Desktop 设置管理入口。',
        host: '监听地址（IPv4 或 IPv6）', port: '端口', publicUrl: '公网 URL（可选，仅 HTTP(S) 独占 origin）',
        publicHelp: '使用独占的 origin，不含路径、查询或片段。公网建议使用 HTTPS 反向代理，无需 IdP；将该 origin 转发到监听地址与端口。明文 HTTP 不会加密口令或会话。填 :: 可同时监听 IPv4 与 IPv6，也可填 0.0.0.0、::1 等地址。',
        status: '当前状态', refresh: '刷新状态', unknown: '未知', disabled: '已关闭', starting: '正在启动', active: '已开启', stopping: '正在停止', error: '错误',
        start: '开启远程 WebUI', stop: '停止远程 WebUI',
        stopHelp: '停止仅关闭网络入口并断开远程客户端，不取消已经提交的任务，也不会回滚已完成的操作。',
        urls: '打开 WebUI', clients: '已连接客户端', password: '访问口令——请手动选择并复制',
        passwordHelp: '仅在开启后显示，仅保留在当前页面内存中。刷新状态不会回读口令；重新加载页面后会丢失。停止后再次开启可生成新口令。',
        customPassword: '自定义口令（至少 12 个字符）', passwordSaved: '已保存口令，留空则保留', clearPassword: '移除已保存的口令', autoStart: 'DSH 启动时自动开启', save: '保存设置',
        displayOff: '开启远程访问时关闭主机显示器（熄屏，仅 Windows）', displayOffHelp: '默认勾选：启动远程访问后约 3 秒自动关闭主机显示器以省电，主机端有输入会点亮显示器且不会再次自动熄屏。取消勾选：主机显示器保持常亮（覆盖系统显示器超时）。两种选择都会阻止系统自动休眠，避免中断远程访问；远程访问开启期间此项不可修改，请先停止。手动睡眠、休眠、关机或合盖仍可能中断。',
        saveHelp: '保存后设置在重启后仍然有效。自动开启需要保存自定义口令；未设置口令时，手动开启会生成随机口令。',
        manual: '打开此设置和操作后获取状态，不持续轮询。',
        failure: '操作失败', validation: '请填写监听地址及 1–65535 范围内的整数端口。',
      },
    };
    const styles = '.rwc{color:var(--dsw-alias-label-primary);max-width:760px;padding:20px;display:grid;gap:14px}.rwc h2,.rwc h3,.rwc p{margin:0}.rwc p{line-height:1.6;color:var(--dsw-alias-label-secondary)}.rwc-box{border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);padding:16px;display:grid;gap:12px}.rwc .rwc-warning{border:2px solid var(--dsw-alias-state-warning-primary)}.rwc-warning strong{color:var(--dsw-alias-state-warning-primary)}.rwc-field{display:grid;gap:6px}.rwc input,.rwc textarea,.rwc button{font:inherit;color:inherit;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:8px 10px;background:var(--dsw-alias-bg-base)}.rwc button{cursor:pointer;width:fit-content}.rwc button:disabled,.rwc input:disabled{opacity:.5;cursor:not-allowed}.rwc input:focus-visible,.rwc textarea:focus-visible,.rwc button:focus-visible,.rwc a:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}.rwc-actions{display:flex;gap:10px;flex-wrap:wrap}.rwc .rwc-error{color:var(--dsw-alias-state-error-primary);white-space:pre-wrap;overflow-wrap:anywhere}.rwc a{color:var(--dsw-alias-brand-primary);overflow-wrap:anywhere}.rwc textarea{width:100%;box-sizing:border-box;resize:vertical}';
    function Page(props) {
      const language = props.useLanguage(snapshot => snapshot.active);
      const t = key => props.translate(key);
      const [snapshot, setSnapshot] = React.useState(null);
      const [busy, setBusy] = React.useState(false);
      const [message, setMessage] = React.useState('');
      const [host, setHost] = React.useState('::');
      const [port, setPort] = React.useState('3081');
      const [publicUrl, setPublicUrl] = React.useState('');
      const [password, setPassword] = React.useState('');
      const [customPassword, setCustomPassword] = React.useState('');
      const [autoStart, setAutoStart] = React.useState(false);
      const [turnOffDisplay, setTurnOffDisplay] = React.useState(true);
      const [clearPassword, setClearPassword] = React.useState(false);
      const mounted = React.useRef(true);
      const pending = React.useRef(false);
      const call = async request => {
        if (pending.current || props.remote) return;
        pending.current = true;
        setBusy(true); setMessage('');
        try {
          const next = await props.invoke(request);
          if (mounted.current) {
            const { password: receivedPassword, ...status } = next;
            setSnapshot(status);
            setAutoStart(next.autoStart === true);
            setCustomPassword(''); setClearPassword(false);
            if (next.state === 'disabled' || request.action === 'stop') setPassword('');
            else if (request.action === 'start') setPassword(receivedPassword || '');
            if (typeof next.host === 'string') setHost(next.host);
            if (Number.isInteger(next.port)) setPort(String(next.port));
            if (typeof next.publicUrl === 'string') setPublicUrl(next.publicUrl);
            if (typeof next.turnOffDisplay === 'boolean') setTurnOffDisplay(next.turnOffDisplay);
          }
        } catch (error) {
          if (mounted.current) setMessage(error instanceof Error ? error.message : String(error?.message ?? error));
        } finally {
          pending.current = false;
          if (mounted.current) setBusy(false);
        }
      };
      React.useEffect(() => {
        mounted.current = true;
        if (!props.remote) void call({ action: 'status' });
        return () => { mounted.current = false; };
      }, []);
      const submit = action => {
        const number = Number(port);
        if (!host.trim() || !/^\d+$/u.test(port) || !Number.isInteger(number) || number < 1 || number > 65535) {
          setMessage(t('validation')); return;
        }
        return call({ action, host: host.trim(), port: number, publicUrl: publicUrl.trim(), turnOffDisplay,
          ...(action === 'save' ? { autoStart, clearPassword } : {}),
          ...(customPassword && !clearPassword ? { password: customPassword } : {}),
        });
      };
      const shell = [h('style', { key: 'style' }, styles), h('h2', { key: 'title' }, t('title'))];
      if (props.remote) return h('section', { className: 'rwc', lang: language }, ...shell, h('p', { role: 'status' }, t('remote')));
      const state = snapshot?.state || 'unknown';
      const editable = !busy && (state === 'disabled' || state === 'error');
      const error = message || snapshot?.error;
      const field = (key, value, update, attributes = {}) => h('label', { className: 'rwc-field', key }, t(key), h('input', {
        ...attributes, value, disabled: !editable || Boolean(attributes.disabled), onChange: event => update(event.target.value),
      }));
      const urls = (snapshot?.urls || []).filter(url => {
        try { return ['http:', 'https:'].includes(new URL(url).protocol); } catch { return false; }
      });
      return h('section', { className: 'rwc', lang: language }, ...shell,
        h('p', null, t('intro')),
        h('div', { className: 'rwc-box rwc-warning' }, h('strong', null, t('warning')), h('p', null, t('authority'))),
        h('div', { className: 'rwc-box' }, h('h3', null, t('status')),
          h('span', { role: 'status' }, t(state)), h('span', null, t('clients'), ': ', snapshot?.clients ?? 0),
          h('button', { disabled: busy, onClick: () => call({ action: 'status' }) }, t('refresh')), h('p', null, t('manual'))),
        h('div', { className: 'rwc-box' },
          field('host', host, setHost, { autoComplete: 'off', spellCheck: false }),
          field('port', port, setPort, { type: 'number', min: 1, max: 65535, step: 1 }),
          field('publicUrl', publicUrl, setPublicUrl, { type: 'url', placeholder: 'https://remote.example.com', autoComplete: 'off', spellCheck: false }),
          h('p', null, t('publicHelp')),
          field('customPassword', customPassword, setCustomPassword, { type: 'password', autoComplete: 'new-password', minLength: 12, ...(clearPassword ? { placeholder: t('clearPassword') } : { placeholder: snapshot?.hasCustomPassword ? t('passwordSaved') : undefined }), disabled: clearPassword }),
          snapshot?.hasCustomPassword ? h('label', null, h('input', { type: 'checkbox', checked: clearPassword, disabled: !editable, onChange: event => { setClearPassword(event.target.checked); if (event.target.checked) setAutoStart(false); } }), t('clearPassword')) : null,
          h('label', null, h('input', { type: 'checkbox', checked: autoStart, disabled: !editable || clearPassword, onChange: event => setAutoStart(event.target.checked) }), t('autoStart')),
          h('label', null, h('input', { type: 'checkbox', checked: turnOffDisplay, disabled: !editable, onChange: event => setTurnOffDisplay(event.target.checked) }), t('displayOff')),
          h('p', null, t('displayOffHelp')),
          h('p', null, t('saveHelp')),
          h('div', { className: 'rwc-actions' },
            h('button', { disabled: !editable, onClick: () => submit('save') }, t('save')),
            h('button', { disabled: !editable || clearPassword, onClick: () => submit('start') }, t('start')),
            h('button', { disabled: busy || !snapshot || state === 'disabled' || state === 'stopping', onClick: () => call({ action: 'stop' }) }, t('stop'))),
          h('p', null, t('stopHelp'))),
        urls.length ? h('div', { className: 'rwc-box' }, h('h3', null, t('urls')),
          ...urls.map(url => h('a', { key: url, href: url, target: '_blank', rel: 'noopener noreferrer' }, url))) : null,
        password ? h('div', { className: 'rwc-box' }, h('label', { className: 'rwc-field' }, t('password'),
          h('textarea', { readOnly: true, rows: 2, value: password, 'aria-label': t('password'), autoComplete: 'off', spellCheck: false, onFocus: event => event.target.select() })),
          h('p', null, t('passwordHelp'))) : null,
        error ? h('div', { role: 'alert', className: 'rwc-error' }, t('failure'), ': ', error) : null);
    }
    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        for (const [id, dict] of Object.entries(dictionaries)) ctx.effect(() => ctx.locale.register('remote-web-control', id, dict));
        const translate = ctx.locale.bind('remote-web-control');
        const language = { getSnapshot: () => ctx.locale.getSnapshot(), subscribe: fn => ctx.locale.subscribe(fn) };
        const remote = window.__DSH_REMOTE_WEB__ === true;
        const invoke = async request => {
          if (remote) throw new Error('Manage remote access in the original Desktop settings.');
          const response = await fetch('remote-web-control/control', {
            method: 'POST', headers: { 'content-type': 'application/json', 'x-dsh-remote-control': '1' }, body: JSON.stringify(request),
          });
          const result = await response.json();
          if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
          return result;
        };
        const injected = { hooks: { language }, translate, invoke, remote };
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section', id: 'local-remote-web-control', order: 30, label: () => translate('title'),
          inject: () => injected,
        }, Page));
      },
    };
  },
});
