// Exporta un diagrama SVG como imagen PNG, con opción de ocultar datos sensibles
import { h, btn, modal, toast } from './ui.js';

const PROPS = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray', 'stroke-linecap', 'opacity', 'font-family', 'font-size', 'font-weight', 'text-anchor'];

const SENSITIVE = [
  /\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/gi,                          // MAC
  /\b(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?\b/g,                       // IPv4 y redes
  /(?:\b[0-9a-f]{1,4})?(?::[0-9a-f]{0,4}){2,7}:[0-9a-f]{1,4}(?:\/\d{1,3})?/gi, // IPv6
];

/** Reemplaza IP, MAC y los valores exactos indicados (seriales, etc.). */
export function redact(text, extra = []) {
  let t = text;
  for (const v of extra) if (v && String(v).length > 2) t = t.split(String(v)).join('•••');
  for (const re of SENSITIVE) t = t.replace(re, '•••');
  return t;
}

async function toPng(svg, scene, { hide, secrets, filename }) {
  const box = scene.getBBox();
  const pad = 24, W = box.width + pad * 2, H = box.height + pad * 2;
  const clone = svg.cloneNode(true);
  // Copia el estilo calculado: las clases CSS no existen en la imagen suelta
  const src = svg.querySelectorAll('*'), dst = clone.querySelectorAll('*');
  src.forEach((el, i) => {
    const cs = getComputedStyle(el);
    for (const p of PROPS) dst[i].style.setProperty(p, cs.getPropertyValue(p));
  });
  clone.querySelectorAll('title, .hit, .edge-hit, .slot, .ghost').forEach((n) => n.remove());
  if (hide) {
    const walker = document.createTreeWalker(clone, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) n.nodeValue = redact(n.nodeValue, secrets);
  }
  // Quita el zoom y el desplazamiento de la vista actual
  clone.querySelector('[data-export-root]')?.parentNode.removeAttribute('transform');
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('viewBox', `${box.x - pad} ${box.y - pad} ${W} ${H}`);
  const scale = Math.min(2, 8000 / Math.max(W, H));
  clone.setAttribute('width', W * scale);
  clone.setAttribute('height', H * scale);
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(clone))}`;
  await img.decode();
  const canvas = h('canvas', { width: Math.ceil(W * scale), height: Math.ceil(H * scale) });
  const g = canvas.getContext('2d');
  g.fillStyle = '#0a1222';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(img, 0, 0);
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportDialog({ svg, scene, filename, secrets = [] }) {
  scene.setAttribute('data-export-root', '');
  const check = h('input', { type: 'checkbox', checked: true });
  const m = modal({
    title: 'Exportar imagen',
    body: h('div', null,
      h('label', { class: 'row gap' }, check, h('span', null, 'Ocultar datos sensibles (IP, MAC y números de serie)')),
      h('p', null, 'Los nombres de equipos y puertos sí aparecen. Revise la imagen antes de compartirla.')),
    actions: [btn('Cancelar', { onClick: () => m.close() }), btn('Descargar PNG', { kind: 'primary', ic: 'download', onClick: async () => {
      try { await toPng(svg, scene, { hide: check.checked, secrets, filename }); m.close(); } catch { toast('No se pudo generar la imagen', 'err'); }
    } })],
  });
}

export const secretsOf = (devices) => devices.flatMap((d) => [d.ip, d.mac, d.serial]).filter(Boolean);
