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

export function scanLinks(text) {
  const found = [], invalid = [];
  text.split(/\r\n?|\n/).forEach((line, index) => {
    const candidates = line.match(/https?:\/\/[^\s<>"'，。！？；、（）【】《》「」“”‘’\p{Script=Han}]+/giu) ?? [];
    if (!candidates.length && line.trim()) invalid.push({ line: index + 1, value: line.trim() });
    for (const candidate of candidates) {
      const source = candidate.replace(/[),.;!?\]}]+$/g, '').replace(/&amp;/gi, '&');
      const rid = parseLink(source);
      if (rid) found.push({ rid, source, note: '' });
      else invalid.push({ line: index + 1, value: candidate });
    }
  });
  return { found, invalid };
}
