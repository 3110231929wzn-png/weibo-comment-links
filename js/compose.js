import { directLink, parseLink } from './links.js';

// Map preserves first appearance. Each post without a URL keeps its own block.
export function groupedComments(categories) {
  const groups = new Map();
  for (const {url,records} of categories) {
    if (!records.length) continue;
    const post = parseLink(url) ? '' : url.trim();
    const key = post || Symbol();
    if (!groups.has(key)) groups.set(key,{post,links:[]});
    const {links} = groups.get(key);
    for (const record of records) links.push(directLink(record.rid));
  }
  return [...groups.values()].map(({post,links}) =>
    (post ? '原微博：'+post+'\n' : '') + links.map((link,i)=>`${i+1}. ${link}`).join('\n')
  ).join('\n\n');
}
