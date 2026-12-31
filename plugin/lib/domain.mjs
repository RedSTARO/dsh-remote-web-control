import { domainToASCII } from 'node:url';

// Only a locally configured DNS name may enter a certificate extension. Do not
// use a URL parser to silently discard a path, port or second SAN here.
export function normalizeDomain(input = '') {
  const error = () => new Error('请输入有效的直连域名，例如 dsh.example.com，不含协议、端口和路径');
  if (typeof input !== 'string') throw error();
  const value = input.trim();
  if (!value) return '';
  if (value.length > 1024 || /[^\p{L}\p{M}\p{N}.\-。．｡]/u.test(value)) throw error();
  const name = domainToASCII(value).toLowerCase();
  const labels = name.split('.');
  if (name.length > 253 || labels.length < 2 || /^(?:[0-9]+|0x[0-9a-f]*)$/u.test(labels.at(-1))
      || /(?:\.localhost|\.invalid|^remotedsh-[^.]+\.local)$/u.test(name)
      || labels.some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label))) throw error();
  return name;
}

export function normalizePublicUrl(input) {
  const error = () => new Error('公网 URL 必须是域名、域名:端口或 HTTPS 根地址');
  if (typeof input !== 'string') throw error();
  const value = input.trim();
  if (!value) return '';
  if (!/^(?:https:\/\/)?(?:\[[\da-f:]+\]|[\p{L}\p{M}\p{N}.\-。．｡]+)(?::\d{1,5})?\/?$/iu.test(value)) throw error();
  let url;
  try { url = new URL(/^https:\/\//iu.test(value) ? value : `https://${value}`); }
  catch { throw error(); }
  if (url.port === '0' || (!url.hostname.startsWith('[') && url.hostname.split('.').some(label =>
    !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label)))) throw error();
  return url.origin;
}
