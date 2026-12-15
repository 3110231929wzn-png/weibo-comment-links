import { directLink } from './links.js';

function label(index, template) {
  switch (template.numbering) {
    case 'dot': return index + '. ';
    case 'comma': return index + '、';
    case 'circle': return index <= 20 ? String.fromCodePoint(0x2460 + index - 1) + ' ' : '(' + index + ') ';
    case 'custom': return template.prefix + index + template.suffix;
    default: return '';
  }
}

export function compose(category, template, records) {
  const expand = (text, row = {}) => text.replace(/\{(序号|链接|RID|所属微博|数量)\}/g, (_, key) => ({
    所属微博: category.name, 数量: String(records.length), ...row
  })[key] ?? '');
  const delimiter = template.separator === 'custom'
    ? template.delimiter.replace(/\\n/g, '\n')
    : template.separator === 'blank' ? '\n\n' : '\n';
  const rows = records.map(({ rid }, index) => expand(template.row, {
    序号: label(index + 1, template), 链接: directLink(rid), RID: rid
  })).join(delimiter);
  return [expand(template.title), expand(template.opening), rows, expand(template.closing)]
    .filter(value => value !== '').join('\n');
}
