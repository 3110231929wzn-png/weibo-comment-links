export const uid = () => crypto.randomUUID();
export const newCategory = (name, url = '', note = '') => ({
  id: uid(), name, url, note, archived: false, records: []
});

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
