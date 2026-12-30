export const PREFIX = 'https://weibo.cn/sinaurl?goto=sinaweibo%3A%2F%2Fdetailbulletincomment%3Fis_show_bulletin%3D3%26comment_id%3D';
export const isRid = value => typeof value === 'string' && /^\d+$/.test(value);
export const directLink = rid => PREFIX + rid;

export function parseLink(value) {
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) return null;
    if (url.hostname === 'service.account.weibo.com' && url.pathname === '/reportspamobile') {
      const [rid, extra] = url.searchParams.getAll('rid');
      return isRid(rid) && extra === undefined ? rid : null;
    }
    if (url.hostname === 'weibo.cn' && url.pathname === '/sinaurl') {
      const [target, extra] = url.searchParams.getAll('goto');
      if (!target || extra !== undefined) return null;
      const inner = new URL(target);
      if (inner.protocol !== 'sinaweibo:' || inner.hostname !== 'detailbulletincomment' ||
          !['', '/'].includes(inner.pathname) || inner.username || inner.password || inner.port) return null;
      const [rid, duplicate] = inner.searchParams.getAll('comment_id');
      return isRid(rid) && duplicate === undefined ? rid : null;
    }
  } catch {
    return null;
  }
  return null;
}

// A new scheme starts a URL even without whitespace. Keep literal URL query values.
export const urlPattern = /https?:\/\/(?:(?!(?<![=])https?:\/\/)[^\s<>"'，。！？；：、（）【】《》「」“”‘’\p{Script=Han}\p{Extended_Pictographic}\p{Regional_Indicator}\uFE0F\u200B-\u200D])+/giu;

export function extractUrls(text) {
  const clean=text.replace(/[0-9#*]\uFE0F?\u20E3/gu,' ');
  return (clean.match(urlPattern) || []).map(url =>
    url.replace(/[),.;!\]}]+$/g,'').replace(/&amp;/gi,'&'));
}

export function scanLinks(text) {
  const found = [], invalid = [];
  text.split(/\r\n?|\n/).forEach((line, index) => {
    const candidates = extractUrls(line);
    if (!candidates.length && line.trim()) invalid.push({ line: index + 1, value: line.trim() });
    for (const source of candidates) {
      const rid = parseLink(source);
      if (rid) found.push({ rid, source, note: '' });
      else invalid.push({ line: index + 1, value: source });
    }
  });
  return { found, invalid };
}

export function setupPaste(area) {
  area.addEventListener('paste', event => {
    if (!event.clipboardData) return;
    event.preventDefault();
    const urls=extractUrls(event.clipboardData.getData('text/plain')).filter(value => {
      try { return !!new URL(value).hostname; } catch { return false; }
    });
    const links=uniqueLinks(urls.map(url=>({url}))).map(link=>link.url);
    if (!links.length) return;
    const before = area.value.slice(0,area.selectionStart).trimEnd();
    const after = area.value.slice(area.selectionEnd).trimStart();
    const prefix = (before ? before+'\n' : '') + links.join('\n')+'\n';
    area.value = prefix + after;
    area.setSelectionRange(prefix.length,prefix.length);
    area.dispatchEvent(new Event('input',{bubbles:true}));
  });
}

export function uniqueLinks(links) {
  const seen = new Set();
  return links.filter(({url}) => {
    const key = parseLink(url) ?? url.trim();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Display positions belong only to the open editor. Output uses the surviving links.
export function rowPositions() {
  let positions = new Map();
  let next = 0;
  return keys => {
    if (!keys.length) next = 0;
    positions = new Map(keys.map(key => [key, positions.get(key) ?? next++]));
    return positions;
  };
}

export function linkRow(i) {
  const row=document.createElement('div');
  row.className='link-fields';
  const n=i+1;
  const number=n===10?'🔟':String(n).split('').map(d=>d+'️⃣').join('');
  row.innerHTML=`<span aria-hidden="true">${number}</span><input inputmode="url" autocapitalize="off" spellcheck="false" aria-label="网址 ${n}"><button type="button" aria-label="删除链接 ${n}">❌</button>`;
  return row;
}
