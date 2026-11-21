(() => {
  let pending;
  function pick() {
    if (pending) return pending;
    pending = new Promise(resolve => {
      const dialog = document.createElement('dialog');
      dialog.style.cssText = 'width:min(35rem,90vw);max-height:85vh;padding:1rem;background:Canvas;color:CanvasText;border:1px solid GrayText;border-radius:8px';
      dialog.innerHTML = `<h2 id="dsh-remote-picker-title">选择主机工作区</h2>
        <form><label>主机目录 <input name="path" autocomplete="off" style="width:65%"></label> <button>浏览</button></form>
        <p role="status"></p><ul style="max-height:40vh;overflow:auto;padding:0;list-style:none"></ul>
        <button type="button" data-cancel>取消</button> <button type="button" data-select disabled>选择此目录</button>`;
      dialog.setAttribute('aria-labelledby', 'dsh-remote-picker-title');
      const form = dialog.querySelector('form'), input = form.elements.path;
      const status = dialog.querySelector('[role=status]'), list = dialog.querySelector('ul');
      const select = dialog.querySelector('[data-select]');
      let current, result = null, controller;
      async function browse(path) {
        controller?.abort();
        const request = controller = new AbortController();
        current = null;
        select.disabled = true;
        status.textContent = '正在读取主机目录…';
        list.replaceChildren();
        try {
          const query = path ? '?' + new URLSearchParams({ path }) : '';
          const response = await fetch('/__remote-directories' + query, { signal: request.signal });
          if (!response.ok) throw new Error();
          const data = await response.json();
          if (request.signal.aborted) return;
          input.value = current = data.current;
          select.disabled = false;
          status.textContent = data.truncated ? '仅显示部分子目录，可直接输入完整路径。' : '';
          for (const { name, path } of [...(data.parent ? [{ name: '↑ 上一级', path: data.parent }] : []), ...data.directories]) {
            const item = document.createElement('li'), button = document.createElement('button');
            button.type = 'button'; button.textContent = name;
            button.onclick = () => browse(path);
            item.append(button); list.append(item);
          }
        } catch {
          if (!request.signal.aborted) status.textContent = '无法读取目录，请检查路径、权限或远程登录状态。';
        }
      }
      form.onsubmit = event => { event.preventDefault(); browse(input.value.trim()); };
      input.oninput = () => { select.disabled = input.value !== current; };
      select.onclick = () => { if (current && input.value === current) { result = current; dialog.close(); } };
      dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
      dialog.addEventListener('close', () => { controller?.abort(); dialog.remove(); resolve(result); }, { once: true });
      document.body.append(dialog);
      dialog.showModal();
      browse();
    }).finally(() => { pending = undefined; });
    return pending;
  }
  globalThis.__DSH_DIRECTORY_PICKER__ = { pick };
})();
