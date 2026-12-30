export const $ = id => document.getElementById(id);
export const esc = value => String(value ?? '').replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

export const options = (items, selected) => items.map(([value, label]) =>
  '<option value="' + esc(value) + '"' + (selected === value ? ' selected' : '') + '>' + esc(label) + '</option>'
).join('');

export function field(name, label, value = '', props = {}) {
  const id = 'modal-' + name;
  let input = '<input id="' + id + '" name="' + name + '" value="' + esc(value) + '"' +
    (props.type ? ' type="' + props.type + '"' : '') + (props.required ? ' required' : '') + '>';
  if (props.multiline) {
    input = '<textarea id="' + id + '" name="' + name + '" rows="' + (props.rows ?? 2) + '"' +
      (props.required ? ' required' : '') + '>' + esc(value) + '</textarea>';
  }
  if (props.options) {
    input = '<select id="' + id + '" name="' + name + '">' + options(Object.entries(props.options), value) + '</select>';
  }
  return '<div class="field"><label for="' + id + '">' + label + '</label>' + input +
    (props.hint ? '<small>' + esc(props.hint) + '</small>' : '') + '</div>';
}

export function dialog(title, content, actions) {
  const modal = $('modal'), form = $('modal-form'), error = $('dialog-error');
  $('dialog-title').textContent = title;
  $('dialog-body').innerHTML = content;
  error.hidden = true;
  $('dialog-buttons').innerHTML = '<button type="button" id="cancel-dialog">取消</button>' +
    actions.map(({ label, tone }, index) =>
      '<button type="submit" value="' + index + '" class="' + (tone ?? 'primary') + '">' + esc(label) + '</button>'
    ).join('');
  $('cancel-dialog').onclick = () => modal.close();
  form.onsubmit = event => {
    event.preventDefault();
    try {
      actions[Number(event.submitter?.value ?? 0)].run(Object.fromEntries(new FormData(form)));
      modal.close();
    } catch (reason) {
      error.textContent = reason.message;
      error.hidden = false;
    }
  };
  modal.showModal();
  ($('dialog-body').querySelector('input, textarea, select') ?? $('cancel-dialog')).focus();
}

// Keep enough space below the last row when deleting at the bottom of the page.
function releaseScrollSpace() {
  if (window.scrollY === 0) {
    document.body.style.minHeight = '';
    window.removeEventListener('scroll', releaseScrollSpace);
  } else {
    document.body.style.minHeight = (window.scrollY + window.innerHeight) + 'px';
  }
}

export function keepScroll(update) {
  const { scrollX, scrollY } = window;
  const root = document.documentElement;
  const previousAnchor = root.style.overflowAnchor;
  root.style.overflowAnchor = 'none';
  try {
    update();
  } finally {
    if (scrollY && root.scrollHeight < scrollY + window.innerHeight) {
      document.body.style.minHeight = (scrollY + window.innerHeight) + 'px';
      window.addEventListener('scroll', releaseScrollSpace);
    }
    window.scrollTo({ left: scrollX, top: scrollY, behavior: 'instant' });
    root.style.overflowAnchor = previousAnchor;
  }
}

let toastTimer;
export function notify(message) {
  const toast = $('toast');
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4300);
}

export function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export async function copy(text) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    notify('已复制到剪贴板。');
  } catch {
    dialog('手动复制', '<p>浏览器未允许自动复制，已选中文本。</p>' +
      '<textarea id="manual-copy" rows="7" readonly aria-label="要复制的文本">' + esc(text) + '</textarea>',
    [{ label: '完成', run() {} }]);
    $('manual-copy').select();
  }
}
