import { scanLinks, directLink } from './links.js';
import { newCategory, moveRecord, planImport, uid, localMinute, displayTime, statusOf,
  categoryDate, listCategories, workCategories, switchCategory, chooseTemplate } from './categories.js';
import { compose } from './compose.js';
import { blankTemplate, numbering, separators } from './templates.js';
import { KEY, legacyBackup, removeLegacyBackup, freshState, loadState, saveState, validate, mergeBackup, safeWebUrl } from './storage.js';
import { $, esc, options, field, dialog, notify, copy, download } from './ui.js';
import { initPwa, applyUpdate, checkUpdate, installApp } from './pwa.js';

const basic = { ...blankTemplate('基础格式', 'basic'), numbering: 'none' };
let state, raw, storageError, report, selectedOnly = false, viewedCategory = null;
try {
  const loaded = loadState();
  ({ state, raw } = loaded);
  if (loaded.backupFailed) notify('本地空间不足，无法自动留存旧版副本，请先导出 JSON 备份。');
} catch (error) {
  state = freshState();
  storageError = '无法读取本地数据。原数据已保留。请检查浏览器存储，或使用有效备份覆盖恢复。' +
    '（' + error.message + '）';
  try { raw = localStorage.getItem(KEY); } catch { raw = undefined; }
}

const selected = new Set();
const findCategory = id => state.categories.find(item => item.id === id);
const active = () => findCategory(state.settings.category);
const managed = () => findCategory(viewedCategory) ?? active();
const findTemplate = id => state.templates.find(item => item.id === id);
const template = () => findTemplate(state.settings.template) ?? basic;
const selectedFor = category => category?.records.filter(item => selected.has(category.id + ':' + item.rid)) ?? [];
const outputRecords = () => selectedOnly ? selectedFor(active()) : active()?.records ?? [];
const asText = records => records.map(record => directLink(record.rid)).join('\n');
const draft = () => active() ? compose(active(), template(), outputRecords()) : '';
const fileDate = () => new Date().toISOString().slice(0, 10);

function commit(change, replace = false) {
  if (storageError && !replace) throw new Error(storageError);
  const next = structuredClone(state);
  change(next);
  raw = saveState(next, raw);
  state = next;
  storageError = null;
  render();
}

function editCategory(id, change) {
  commit(data => {
    const category = data.categories.find(item => item.id === id);
    if (!category) throw new Error('分类已不存在。');
    change(category, data);
    category.updatedAt = new Date().toISOString();
  });
}

const actionButton = (name, label, id = '', extra = '') =>
  '<button type="button" data-action="' + name + '" data-id="' + esc(id) + '" ' + extra + '>' + label + '</button>';
const empty = message => '<p class="empty-message">' + message + '</p>';

function navigate() {
  const name = location.hash.slice(1);
  const screen = ['work', 'categories', 'templates', 'settings'].includes(name) ? name : 'work';
  document.querySelectorAll('.screen').forEach(section => { section.hidden = section.id !== screen; });
  document.querySelectorAll('[data-screen]').forEach(link => {
    if (link.dataset.screen === screen) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
}

function renderReport() {
  const node = $('import-report');
  $('undo').hidden = state.undo === null;
  if (!report) { node.replaceChildren(); return; }
  const { id, scan, added, duplicates, skipped, kept } = report;
  node.innerHTML = '<p>本次识别 <strong>' + scan.found.length + '</strong> · 新增 <strong>' + added +
    '</strong> · 重复 ' + duplicates + ' · 无效 ' + scan.invalid.length +
    ((skipped || kept) ? ' · 冲突跳过 ' + skipped + ' / 保留 ' + kept : '') +
    '<br>导入分类累计 <strong>' + (findCategory(id)?.records.length ?? 0) + '</strong> 条有效链接</p>' +
    (scan.invalid.length ? '<details open><summary>查看无效内容</summary><ul>' +
      scan.invalid.map(item => '<li>第 ' + item.line + ' 行：' + esc(item.value) + '</li>').join('') +
      '</ul></details>' : '');
}

function renderWork() {
  const current = active();
  $('current-category').innerHTML = options([
    ['', '请选择微博分类'], ...workCategories(state.categories).map(item =>
      [item.id, (item.pinned ? '置顶 · ' : '') + item.name + (item.ended ? '（已结束）' : '')])
  ], current?.id ?? '');
  $('current-count').textContent = (current?.records.length ?? 0) + ' 条有效链接';
  $('active-template').innerHTML = options([
    ['', '基础格式'], ...state.templates.map(item => [item.id, item.name +
      (item.id === state.settings.defaultTemplate ? '（默认）' : '')])
  ], template() === basic ? '' : template().id);
  $('selected-only').checked = selectedOnly;
  const records = outputRecords();
  const text = records.length ? draft() : '';
  $('preview').textContent = text || (selectedOnly ? '请先在「分类」中选中链接。' : '导入链接后，文案会显示在这里。');
  $('preview').classList.toggle('empty', !text);
  $('copy-draft').disabled = $('export-txt').disabled = !text;
  $('copy-preview-links').disabled = !records.length;
  renderReport();
}

function renderCategoryList() {
  const items = listCategories(state.categories, $('category-search').value, $('category-status').value);
  $('category-list').innerHTML = items.map(item => {
    const link = safeWebUrl(item.url);
    const date = categoryDate(item);
    const when = date ? (item.publishedAt ? '发布 ' : '创建 ') + date : '时间未知';
    return '<article class="item' + (item.id === managed()?.id ? ' active' : '') + '">' +
      '<div class="heading"><strong class="category-name">' + esc(item.name) + '</strong>' +
      '<span class="pill">' + statusOf(item) + '</span></div>' +
      '<div class="category-meta">' + (item.pinned ? '<span class="pin">置顶</span>' : '') +
      '<span>' + esc(when) + '</span><span>' + item.records.length + ' 条链接</span></div>' +
      (item.note ? '<p>' + esc(item.note) + '</p>' : '') +
      '<div class="category-actions">' +
      actionButton('category-view', item.archived ? '查看链接' : '切换分类', item.id) +
      (link ? '<a href="' + esc(link) + '" target="_blank" rel="noopener noreferrer">打开原博</a>' : '') +
      '<details><summary>更多</summary>' +
      '<small>创建时间 ' + displayTime(item.createdAt) + '</small>' +
      '<small>最后修改 ' + displayTime(item.updatedAt) + '</small><div class="row">' +
      actionButton('category-edit', '编辑', item.id) +
      (link ? actionButton('copy-original', '复制原博链接', item.id) : '') +
      actionButton('pin', item.pinned ? '取消置顶' : '置顶', item.id) +
      (!item.archived ? actionButton('toggle-ended', item.ended ? '重新开始' : '标记结束', item.id) : '') +
      actionButton('archive', item.archived ? '恢复' : '归档', item.id) +
      actionButton('category-delete', '删除', item.id, 'class="danger"') + '</div></details></div></article>';
  }).join('') || empty(state.categories.length ? '没有符合条件的分类。' : '还没有微博分类。创建分类后即可导入链接。');
}

function matchingRecords(category = managed()) {
  const query = $('record-search').value.trim().toLowerCase();
  return category?.records.filter(record =>
    [record.rid, record.note, record.source].some(value => value.toLowerCase().includes(query))) ?? [];
}

function renderRecords() {
  const category = managed();
  $('records-title').textContent = category ? category.name + ' · 评论链接' : '评论链接';
  $('records-tools').hidden = !category;
  const matches = matchingRecords(category);
  const chosen = selectedFor(category);
  const visibleCount = matches.filter(record => selected.has(category.id + ':' + record.rid)).length;
  $('select-visible').checked = matches.length > 0 && visibleCount === matches.length;
  $('select-visible').indeterminate = visibleCount > 0 && visibleCount < matches.length;
  $('select-visible').disabled = matches.length === 0;
  $('selection-count').textContent = '已选 ' + chosen.length + ' 条';
  $('copy-all').disabled = !category?.records.length;
  $('copy-selected').disabled = $('delete-selected').disabled = !chosen.length;
  const order = new Map(category?.records.map(({ rid }, index) => [rid, index]));
  $('records').innerHTML = matches.map(record => {
    const { rid, source, note } = record;
    const checked = selected.has(category.id + ':' + rid) ? ' checked' : '';
    return '<article class="item"><div class="record-head"><label class="check"><input type="checkbox" data-rid="' +
      rid + '" aria-label="选择 RID ' + rid + '"' + checked + '></label><strong class="record-id">RID ' +
      rid + '</strong></div>' + (note ? '<p>' + esc(note) + '</p>' : '') +
      '<details><summary>查看原始链接</summary><a class="source" href="' + esc(source) +
      '" target="_blank" rel="noopener noreferrer">' + esc(source) + '</a></details><div class="row">' +
      actionButton('copy-one', '复制', rid) +
      '<a class="button" href="' + directLink(rid) + '" target="_blank" rel="noopener noreferrer">打开</a>' +
      actionButton('note', note ? '编辑备注' : '加备注', rid) +
      actionButton('up', '上移', rid, order.get(rid) === 0 ? 'disabled' : '') +
      actionButton('down', '下移', rid, order.get(rid) === order.size - 1 ? 'disabled' : '') +
      actionButton('delete-one', '删除', rid, 'class="danger"') + '</div></article>';
  }).join('') || empty(category?.records.length ? '没有匹配的链接。' : '此处还没有链接。');
}

function renderTemplates() {
  $('template-list').innerHTML = state.templates.map(item =>
    '<article class="item"><strong>' + esc(item.name) + '</strong> ' +
    (state.settings.defaultTemplate === item.id ? '<span class="pill">默认</span>' : '') +
    '<p>' + esc(item.row) + '</p><div class="row">' +
    actionButton('template-edit', '编辑', item.id) + actionButton('template-copy', '复制模板', item.id) +
    actionButton('template-default', '设为默认', item.id, state.settings.defaultTemplate === item.id ? 'disabled' : '') +
    actionButton('template-delete', '删除', item.id, 'class="danger"') + '</div></article>'
  ).join('') || empty('还没有自定义模板。工作台可直接使用「基础格式」输出链接。');
}

function render() {
  document.documentElement.dataset.theme = state.settings.theme;
  $('theme').value = state.settings.theme;
  $('backup-date').textContent = '最近备份：' + (state.settings.lastBackup
    ? new Date(state.settings.lastBackup).toLocaleString('zh-CN') : '尚未备份');
  renderWork();
  renderCategoryList();
  renderRecords();
  renderTemplates();
}

function selectCategory(id) {
  commit(data => switchCategory(data, id || null));
  viewedCategory = null;
  $('record-search').value = '';
  renderCategoryList();
  renderRecords();
}

function categoryForm(id) {
  const category = findCategory(id);
  dialog(category ? '编辑微博分类' : '新建微博分类',
    field('name', '分类名称', category?.name, { required: true }) +
    field('publishedAt', '原微博发布时间（选填）', category?.publishedAt ?? localMinute(), {
      type: 'datetime-local', hint: '留空时按分类创建时间排序。'
    }) +
    field('url', '原博链接（选填）', category?.url, { type: 'url' }) +
    field('note', '分类备注', category?.note, { multiline: true }),
    [{ label: '保存分类', run(values) {
      const name = values.name.trim(), url = values.url.trim(), note = values.note;
      if (!name) throw new Error('请输入分类名称。');
      if (url && !safeWebUrl(url)) throw new Error('请输入 HTTP 或 HTTPS 原博链接。');
      const publishedAt = values.publishedAt;
      if (publishedAt && !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(publishedAt)) throw new Error('请填写年月日、小时和分钟。');
      if (category) editCategory(id, item => Object.assign(item, { name, url, note, publishedAt }));
      else {
        const item = newCategory(name, url, note);
        item.publishedAt = publishedAt;
        item.templateId = state.settings.defaultTemplate ?? state.settings.template;
        commit(data => {
          data.categories.push(item);
          switchCategory(data, item.id);
        });
        $('category-search').value = '';
        $('category-status').value = '';
        viewedCategory = null;
        $('record-search').value = '';
        renderCategoryList();
        renderRecords();
      }
      notify('分类已保存。');
    } }]);
}

function confirmAction(title, message, label, run, destructive = true) {
  dialog(title, '<p>' + esc(message) + '</p>', [{ label, tone: destructive ? 'danger' : 'primary', run }]);
}

function importLinks(event) {
  event.preventDefault();
  const category = active();
  if (!category || category.archived) return notify('请先选择或新建当前微博分类。');
  const scan = scanLinks($('import-text').value);
  if (!scan.found.length && !scan.invalid.length) return notify('请先粘贴要导入的内容。');
  const { entries, duplicates } = planImport(state.categories, category.id, scan.found);
  const conflicts = entries.filter(entry => entry.conflicts.length);
  function finish(keep) {
    const records = entries.filter(entry => keep || !entry.conflicts.length).map(entry => entry.record);
    if (records.length) editCategory(category.id, (item, data) => {
      item.records.push(...records);
      data.undo = { category: item.id, rids: records.map(record => record.rid) };
    });
    report = { id: category.id, scan, added: records.length, duplicates,
      skipped: keep ? 0 : conflicts.length, kept: keep ? conflicts.length : 0 };
    if (scan.found.length) $('import-text').value = '';
    renderReport();
    notify(records.length ? '已导入 ' + records.length + ' 条链接。' : '本次没有新增链接，请查看导入结果。');
  }
  if (!conflicts.length) return finish(false);
  dialog('发现跨分类重复', '<p>这些 RID 已存在于其他分类。选择跳过，或同时保留在当前分类。</p>' +
    '<ul class="conflict-list">' + conflicts.map(({ record, conflicts: names }) =>
      '<li>' + record.rid + ' · ' + esc(names.join('、')) + '</li>').join('') + '</ul>', [
    { label: '跳过冲突项', run: () => finish(false) },
    { label: '也保存到当前分类', tone: 'quiet', run: () => finish(true) }
  ]);
}

function removeRecords(id, rids) {
  editCategory(id, (category, data) => {
    category.records = category.records.filter(record => !rids.has(record.rid));
    if (data.undo?.category === id) {
      data.undo.rids = data.undo.rids.filter(rid => !rids.has(rid));
      if (!data.undo.rids.length) data.undo = null;
    }
  });
  for (const rid of rids) selected.delete(id + ':' + rid);
  notify('已删除 ' + rids.size + ' 条链接。');
}

function templateForm(id, duplicate = false) {
  const existing = findTemplate(id);
  const item = duplicate ? { ...existing, id: uid(), name: existing.name + '（副本）' } : existing ?? blankTemplate();
  dialog(existing && !duplicate ? '编辑文案模板' : '新建文案模板',
    field('name', '模板名称', item.name, { required: true }) +
    field('title', '固定标题', item.title) +
    field('opening', '固定开头', item.opening, { multiline: true }) +
    field('row', '单条链接排版格式', item.row, {
      multiline: true, required: true, hint: '{序号} {链接} {RID} {所属微博} {数量}'
    }) +
    field('closing', '固定结尾', item.closing, { multiline: true }) +
    field('numbering', '编号样式', item.numbering, { options: numbering }) +
    '<div class="two-fields">' + field('prefix', '自定义编号前缀', item.prefix) +
    field('suffix', '自定义编号后缀', item.suffix) + '</div>' +
    field('separator', '链接间换行方式', item.separator, { options: separators }) +
    field('delimiter', '自定义链接分隔符', item.delimiter, { multiline: true, hint: '可输入实际换行，或用 \\n 表示换行。' }),
    [{ label: '保存模板', run(values) {
      if (!values.name.trim() || !values.row.trim()) throw new Error('请输入模板名称和单条排版格式。');
      const saved = { id: item.id, ...values, name: values.name.trim() };
      commit(data => {
        const index = data.templates.findIndex(current => current.id === item.id);
        if (index === -1) data.templates.push(saved);
        else data.templates[index] = saved;
        chooseTemplate(data, item.id);
      });
      notify('模板已保存。');
    } }]);
}

function restoreBackup(backup) {
  const initial = mergeBackup(state, backup);
  const actions = [];
  if (!storageError) actions.push({
    label: initial.conflicts ? '合并并跳过冲突' : '合并导入',
    run() { applyMerge(initial); }
  });
  if (!storageError && initial.conflicts) actions.push({
    label: '合并并保留冲突', tone: 'quiet', run() { applyMerge(mergeBackup(state, backup, true)); }
  });
  actions.push({
    label: '覆盖恢复', tone: 'danger', run() {
      // Let the first dialog close before opening the destructive confirmation.
      queueMicrotask(() => confirmAction('确认覆盖全部数据',
        '当前浏览器的所有分类、链接、模板和设置将被备份文件替换。', '确认覆盖', () => replaceState(backup)));
    }
  });
  const total = backup.categories.reduce((count, item) => count + item.records.length, 0);
  dialog('选择恢复方式', '<p>文件已验证：' + backup.categories.length + ' 个分类、' + total + ' 条链接、' +
    backup.templates.length + ' 个模板。</p>' +
    (initial.conflicts ? '<p>合并检测到 ' + initial.conflicts + ' 条跨分类冲突。请选择跳过或同时保留。</p>' : '') +
    '<p>合并保留已有分类设置、模板与同分类内最早的链接。覆盖将替换当前全部数据。</p>', actions);
}

function applyMerge(result) {
  commit(data => Object.assign(data, result.next));
  notify('合并完成：新增 ' + result.added + ' 条链接，重复 ' + result.duplicates + ' 条。');
}

function replaceState(next) {
  commit(data => Object.assign(data, next), true);
  selected.clear();
  viewedCategory = null;
  report = null;
  $('category-search').value = '';
  $('category-status').value = '';
  selectedOnly = false;
  $('record-search').value = '';
  render();
  notify('本地数据已更新。');
}

const actions = {
  'category-new': () => categoryForm(),
  'copy-original': id => copy(findCategory(id).url),
  pin: id => editCategory(id, item => { item.pinned = !item.pinned; }),
  'toggle-ended': id => editCategory(id, item => { item.ended = !item.ended; }),
  'category-edit': id => categoryForm(id),
  'category-view': id => {
    if (!findCategory(id).archived) selectCategory(id);
    else {
      viewedCategory = id;
      $('record-search').value = '';
      renderCategoryList();
      renderRecords();
    }
    $('records-title').scrollIntoView({ block: 'nearest' });
  },
  archive: id => {
    const archived = !findCategory(id).archived;
    const wasViewed = managed()?.id === id;
    editCategory(id, (item, data) => {
      item.archived = archived;
      if (archived && data.settings.category === id) {
        switchCategory(data, workCategories(data.categories)[0]?.id ?? null);
      }
    });
    if (archived && wasViewed) viewedCategory = id;
    renderCategoryList();
    renderRecords();
    notify(archived ? '分类已归档。' : '分类已恢复。');
  },
  'category-delete': id => confirmAction('确认删除分类',
    '将删除「' + findCategory(id).name + '」及其中的 ' + findCategory(id).records.length + ' 条链接。', '确认删除', () => {
      commit(data => {
        data.categories = data.categories.filter(item => item.id !== id);
        if (data.settings.category === id) switchCategory(data, workCategories(data.categories)[0]?.id ?? null);
        if (data.undo?.category === id) data.undo = null;
      });
      if (viewedCategory === id) viewedCategory = null;
      if (report?.id === id) { report = null; renderReport(); }
      notify('分类已删除。');
    }),
  'copy-one': rid => copy(directLink(rid)),
  'copy-all': () => copy(asText(managed().records)),
  'copy-selected': () => copy(asText(selectedFor(managed()))),
  'copy-preview-links': () => copy(asText(outputRecords())),
  'copy-draft': () => copy(draft()),
  txt: () => {
    download('weibo-draft-' + fileDate() + '.txt', draft(), 'text/plain;charset=utf-8');
    notify('已请求下载 TXT。');
  },
  note: rid => {
    const category = managed();
    const record = category.records.find(item => item.rid === rid);
    dialog('编辑链接备注', field('note', '备注', record.note, { multiline: true }),
      [{ label: '保存备注', run(values) {
        editCategory(category.id, item => { item.records.find(entry => entry.rid === rid).note = values.note; });
        notify('备注已保存。');
      } }]);
  },
  up: rid => editCategory(managed().id, item => moveRecord(item.records, rid, -1)),
  down: rid => editCategory(managed().id, item => moveRecord(item.records, rid, 1)),
  'delete-one': rid => {
    const id = managed().id;
    confirmAction('确认删除链接', '将删除 RID ' + rid + '。', '确认删除', () => removeRecords(id, new Set([rid])));
  },
  'delete-selected': () => {
    const category = managed(), rids = new Set(selectedFor(category).map(record => record.rid));
    confirmAction('确认批量删除', '将删除选中的 ' + rids.size + ' 条链接。', '确认删除', () => removeRecords(category.id, rids));
  },
  undo: () => {
    const { category, rids } = state.undo;
    confirmAction('撤销最近一次导入', '将移除「' + findCategory(category).name +
      '」在最近一次成功导入中新增的 ' + rids.length + ' 条链接。', '确认撤销', () => {
      removeRecords(category, new Set(rids));
      report = null;
      renderReport();
      notify('已撤销最近一次导入。');
    });
  },
  'template-new': () => templateForm(),
  'template-edit': id => templateForm(id),
  'template-copy': id => templateForm(id, true),
  'template-default': id => {
    commit(data => {
      data.settings.defaultTemplate = id;
      chooseTemplate(data, id);
    });
    notify('默认模板已设置。');
  },
  'template-delete': id => confirmAction('确认删除模板',
    '将删除模板「' + findTemplate(id).name + '」。', '确认删除', () => {
      commit(data => {
        data.templates = data.templates.filter(item => item.id !== id);
        if (data.settings.defaultTemplate === id) data.settings.defaultTemplate = null;
        if (data.settings.template === id) data.settings.template = data.settings.defaultTemplate;
        for (const category of data.categories) {
          if (category.templateId === id) {
            category.templateId = data.settings.defaultTemplate;
            category.updatedAt = new Date().toISOString();
          }
        }
      });
      notify('模板已删除。');
    }),
  'legacy-backup': () => {
    const original = legacyBackup();
    if (!original) throw new Error('没有可下载的旧版备份。');
    download('weibo-backup-v1.0.json', original, 'application/json;charset=utf-8');
    notify('已请求下载升级前的备份。');
  },
  backup: () => {
    if (storageError) throw new Error(storageError);
    const lastBackup = new Date().toISOString();
    download('weibo-backup-' + fileDate() + '.json',
      JSON.stringify({ ...state, settings: { ...state.settings, lastBackup }, undo: null }, null, 2), 'application/json;charset=utf-8');
    try {
      commit(data => { data.settings.lastBackup = lastBackup; });
      notify('已请求下载 JSON 备份。');
    } catch (error) {
      notify('已请求下载，备份时间未保存。' + error.message);
    }
  },
  restore: () => $('backup-file').click(),
  clear: () => confirmAction('确认清除全部本地数据',
    '此操作会清除分类、链接、模板与设置。请确认你已保存所需的 JSON 备份。', '清除全部数据',
    () => { replaceState(freshState()); removeLegacyBackup(); $('legacy-backup').hidden = true; }),
  install: installApp,
  'check-update': checkUpdate,
  'apply-update': applyUpdate
};

function safely(run) {
  try {
    Promise.resolve(run()).catch(error => notify(error.message));
  } catch (error) {
    notify(error.message);
    render();
  }
}

document.addEventListener('click', event => {
  const button = event.target.closest('[data-action]');
  if (button) safely(() => actions[button.dataset.action](button.dataset.id));
});
$('import-form').addEventListener('submit', event => safely(() => importLinks(event)));
$('current-category').addEventListener('change', event => safely(() => selectCategory(event.target.value)));
$('active-template').addEventListener('change', event => safely(() => {
  commit(data => chooseTemplate(data, event.target.value || null));
}));
$('theme').addEventListener('change', event => safely(() => {
  commit(data => { data.settings.theme = event.target.value; });
}));
$('selected-only').addEventListener('change', event => {
  selectedOnly = event.target.checked;
  renderWork();
});
$('category-search').addEventListener('input', renderCategoryList);
$('category-status').addEventListener('change', renderCategoryList);
$('record-search').addEventListener('input', renderRecords);
$('select-visible').addEventListener('change', event => {
  const id = managed()?.id;
  for (const { rid } of matchingRecords()) {
    const key = id + ':' + rid;
    if (event.target.checked) selected.add(key);
    else selected.delete(key);
  }
  renderRecords();
  renderWork();
});
$('records').addEventListener('change', event => {
  const rid = event.target.dataset.rid;
  if (!rid) return;
  const key = managed().id + ':' + rid;
  if (event.target.checked) selected.add(key);
  else selected.delete(key);
  const count = selectedFor(managed()).length;
  $('selection-count').textContent = '已选 ' + count + ' 条';
  $('copy-selected').disabled = $('delete-selected').disabled = count === 0;
  const matches = matchingRecords();
  const n = matches.filter(record => selected.has(managed().id + ':' + record.rid)).length;
  $('select-visible').checked = matches.length > 0 && n === matches.length;
  $('select-visible').indeterminate = n > 0 && n < matches.length;
  renderWork();
});
$('backup-file').addEventListener('change', event => safely(async () => {
  const [file] = event.target.files;
  event.target.value = '';
  if (!file) return;
  let parsed;
  try { parsed = JSON.parse((await file.text()).replace(/^\uFEFF/, '')); }
  catch { throw new Error('无法读取 JSON 备份文件。'); }
  restoreBackup(validate(parsed));
}));
window.addEventListener('hashchange', navigate);
window.addEventListener('storage', event => {
  if (event.key === KEY || event.key === null) notify('其他页面已修改本地数据，请刷新此页面。');
});

render();
navigate();
if (storageError) notify(storageError);
else $('legacy-backup').hidden = legacyBackup() === null;
initPwa();
