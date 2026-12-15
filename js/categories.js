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

export function chooseTemplate(data, id) {
  data.settings.template = id;
  const item = data.categories.find(entry => entry.id === data.settings.category);
  if (item && item.templateId !== id) {
    item.templateId = id;
    item.updatedAt = new Date().toISOString();
  }
}

export function planImport(categories, targetId, records) {
  const target = categories.find(category => category.id === targetId);
  const seen = new Set(target.records.map(record => record.rid));
  const owners = new Map();
  for (const category of categories) {
    if (category.id === targetId) continue;
    for (const { rid } of category.records) {
      if (!owners.has(rid)) owners.set(rid, []);
      owners.get(rid).push(category.name);
    }
  }
  const entries = [];
  let duplicates = 0;
  for (const record of records) {
    if (seen.has(record.rid)) {
      duplicates++;
      continue;
    }
    seen.add(record.rid);
    entries.push({ record, conflicts: owners.get(record.rid) ?? [] });
  }
  return { entries, duplicates };
}

export function moveRecord(records, rid, offset) {
  const index = records.findIndex(record => record.rid === rid);
  const next = index + offset;
  if (index >= 0 && next >= 0 && next < records.length) {
    [records[index], records[next]] = [records[next], records[index]];
  }
}
