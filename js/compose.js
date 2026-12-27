import { directLink, parseLink } from './links.js';

export const originalPost = url => parseLink(url) ? '' : url.trim();

// Map preserves first appearance. Each post without a URL keeps its own block.
export function groupedComments(categories) {
  const groups = new Map();
  for (const {url,records} of categories) {
    if (!records.length) continue;
    const post = originalPost(url);
    const key = post || Symbol();
    if (!groups.has(key)) groups.set(key,{post,links:[]});
    const {links} = groups.get(key);
    for (const record of records) links.push(directLink(record.rid));
  }
  return [...groups.values()].map(({post,links})=>linkText(post,links)).join('\n\n');
}

function number(n) {
  return n===10?'🔟':String(n).split('').map(d=>d+'️⃣').join('');
}

export function linkText(post, links, space=true) {
  const list=links.map((url,i)=>number(i+1)+' '+url).join(space?'\n\n':'\n');
  return [post?'原博：'+post:'',list].filter(Boolean).join('\n\n');
}
