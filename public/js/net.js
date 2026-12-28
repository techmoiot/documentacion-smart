// Cálculo de subredes IPv4 y lectura de VLAN (lo usan el navegador y el servidor)
export function ipToInt(ip) {
  const p = String(ip ?? '').trim().split('.');
  if (p.length !== 4 || p.some((o) => !/^\d{1,3}$/.test(o) || +o > 255)) return null;
  return p.reduce((a, o) => a * 256 + +o, 0);
}
export const intToIp = (n) => [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join('.');

/** "192.168.1.10/24" → datos de la subred, o null si no es válido. /31 y /32 usan todas sus direcciones. */
export function parseCidr(text) {
  const m = String(text ?? '').trim().match(/^([\d.]+)\/(\d{1,2})$/);
  const ip = m && ipToInt(m[1]);
  const prefix = m ? +m[2] : NaN;
  if (ip == null || !(prefix >= 0 && prefix <= 32)) return null;
  const size = 2 ** (32 - prefix);
  const network = Math.floor(ip / size) * size;
  const broadcast = network + size - 1;
  const first = prefix >= 31 ? network : network + 1;
  const last = prefix >= 31 ? broadcast : broadcast - 1;
  return {
    prefix, size, network, broadcast, first, last, usable: last - first + 1,
    cidr: `${intToIp(network)}/${prefix}`, mask: intToIp(2 ** 32 - size), wildcard: intToIp(size - 1),
  };
}

export const overlaps = (a, b) => a.network <= b.broadcast && b.network <= a.broadcast;

/** Divide una subred en bloques de prefijo mayor. Devuelve como máximo `max` bloques. */
export function split(net, prefix, max = 256) {
  if (!(prefix >= net.prefix && prefix <= 32)) return { total: 0, list: [] };
  const size = 2 ** (32 - prefix), total = net.size / size;
  const list = [];
  for (let i = 0; i < Math.min(total, max); i++) list.push(parseCidr(`${intToIp(net.network + i * size)}/${prefix}`));
  return { total, list };
}

/** "100,200-202" → ['100','200','201','202'] */
export function parseVlans(text) {
  const out = [];
  for (const part of String(text || '').split(/[,; ]+/).filter(Boolean)) {
    const m = part.match(/^(\d+)-(\d+)$/);
    if (m && +m[2] >= +m[1] && m[2] - m[1] < 100) for (let v = +m[1]; v <= +m[2]; v++) out.push(String(v));
    else out.push(part);
  }
  return out;
}
