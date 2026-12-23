const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';
const KNOWN = new Set([
  'leaf', 'home', 'feed', 'rankings', 'account', 'book', 'shield', 'chart', 'twin', 'logout',
  'plus', 'eye', 'eye-off', 'arrow', 'flame', 'clock', 'comment', 'heart', 'share', 'flag',
  'edit', 'trash', 'close', 'check', 'warning', 'retry', 'menu', 'chevron', 'copy', 'lock',
  'info', 'search'
]);

export function icon(name, className = '') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', `icon${className ? ` ${className}` : ''}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const use = document.createElementNS(SVG_NS, 'use');
  const safeName = KNOWN.has(name) ? name : 'info';
  use.setAttribute('href', `#i-${safeName}`);
  use.setAttributeNS(XLINK_NS, 'href', `#i-${safeName}`);
  svg.append(use);
  return svg;
}

export function navigationIcon(id) {
  return icon({ home: 'home', feed: 'feed', rankings: 'rankings', knowledge: 'book', moderation: 'shield', analytics: 'chart', twin: 'twin', account: 'account' }[id] || 'arrow');
}
