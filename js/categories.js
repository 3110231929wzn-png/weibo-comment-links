export const uid = () => crypto.randomUUID();
export function localMinute(date = new Date()) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function newCategory(name, url = '', note = '') {
  const now = new Date();
  return {
    id: uid(), name, url, note, records: [], archived: false, ended: false, pinned: false,
    publishedAt: localMinute(now), createdAt: now.toISOString(), updatedAt: now.toISOString(), templateId: null
  };
}

export const statusOf = item => item.archived ? '已归档' : item.ended ? '已结束' : '进行中';
export const displayTime = iso => iso ? localMinute(new Date(iso)).replace('T', ' ') : '未知';
export const categoryDate = item => item.publishedAt.replace('T', ' ') ||
  (item.createdAt ? displayTime(item.createdAt) : '');

export function listCategories(items, query = '', status = '') {
  const term = query.trim().toLowerCase();
  const dateTerm = term.replace(/[年/月.]/g, '-').replace('日', '').replace('t', ' ');
  return items.filter(item => {
    if (status && statusOf(item) !== status) return false;
    return !term || item.name.toLowerCase().includes(term) || item.note.toLowerCase().includes(term) ||
      categoryDate(item).includes(dateTerm);
  }).sort((a, b) => Number(b.pinned) - Number(a.pinned) ||
    categoryDate(b).localeCompare(categoryDate(a)) ||
    (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

export const workCategories = items => listCategories(items.filter(item => !item.archived));

export function switchCategory(data, id) {
  data.settings.category = id;
  const item = data.categories.find(entry => entry.id === id);
  data.settings.template = item ? item.templateId : data.settings.defaultTemplate;
}

export function planImport(target, incoming) {
  const seen = new Set(target.records.map(record => record.rid));
  const records = incoming.filter(({ rid }) => {
    if (seen.has(rid)) return false;
    seen.add(rid);
    return true;
  });
  return { records, duplicates: incoming.length - records.length };
}
