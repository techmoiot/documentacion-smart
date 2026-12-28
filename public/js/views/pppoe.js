// Pestaña PPPoE: genera el script para el RouterBOARD y registra sus VLAN
import { api } from '../api.js';
import { buildPppoe } from '../pppoe.js';
import { h, btn, clear, can, guard, toast, confirmBox, download } from '../ui.js';

// Lo escrito se conserva al cambiar de pestaña
const state = { olt: '', vlan: '', iface: 'sfp1', ports: '16', dns: '9.9.9.9', cards: [[{ ip: '', count: '' }]] };

export function pppoeTab(root, { nodes }) {
  const out = h('div');
  const cardsBox = h('div');
  const field = (label, obj, key, attrs = {}) => {
    const input = h('input', { type: 'text', 'aria-label': label, ...attrs, value: obj[key], oninput: () => { obj[key] = input.value; clear(out); } });
    return h('div', { class: 'field' }, h('label', null, label), input);
  };

  function drawCards() {
    clear(cardsBox).append(...state.cards.map((blocks, t) => h('fieldset', { style: { border: '1px solid var(--line)', borderRadius: 'var(--radius)', padding: '10px', margin: '0 0 10px' } },
      h('legend', null, `Tarjeta ${t + 1}`),
      ...blocks.map((b, i) => h('div', { class: 'row gap wrap', style: { alignItems: 'flex-end', marginBottom: '8px' } },
        field(`IP inicial bloque ${i + 1}`, b, 'ip', { placeholder: '10.10.15.1' }),
        field('Redes consecutivas', b, 'count', { type: 'number', min: 1 }),
        blocks.length > 1 ? btn('', { ic: 'trash', title: 'Quitar bloque', onClick: () => { blocks.splice(i, 1); clear(out); drawCards(); } }) : null)),
      h('div', { class: 'row gap' },
        btn('Agregar bloque', { ic: 'plus', onClick: () => { blocks.push({ ip: '', count: '' }); drawCards(); } }),
        state.cards.length > 1 ? btn('Quitar tarjeta', { onClick: () => { state.cards.splice(t, 1); clear(out); drawCards(); } }) : null))));
  }

  async function register(items, nodeId) {
    if (!(await confirmBox(`Se registrarán ${items.length} VLAN con sus subredes /24 en «VLAN y subredes». ¿Continuar?`, { okLabel: 'Registrar', danger: false }))) return;
    let done = 0;
    const failed = [];
    let project; // en la vista conjunta se pregunta una sola vez y se reutiliza
    for (const it of items) {
      try {
        const net = await api.post('/api/networks', { name: it.tag, vid: it.vlan, cidr: `${it.net}.0/24`, gateway: `${it.net}.1`, node_id: nodeId, project_id: project, notes: 'PPPoE' });
        project = net.project_id;
        await api.post(`/api/networks/${net.id}/reservations`, { ip: `${it.net}.129`, label: 'Gateway TV' });
        done++;
      } catch (e) { failed.push(`VLAN ${it.vlan}: ${e.message}`); }
    }
    toast(`${done} VLAN registradas${failed.length ? `, ${failed.length} no` : ''}`, failed.length ? 'err' : 'ok');
    if (failed.length) out.prepend(h('div', { style: { color: '#fbbf24' } }, failed.map((f) => h('div', null, f))));
  }

  async function generate() {
    clear(out);
    let r;
    try { r = buildPppoe(state); } catch (e) { out.append(h('p', { class: 'form-error', role: 'alert' }, e.message)); return; }
    // Avisa de lo que ya está registrado
    const data = await guard(() => api.get('/api/networks'));
    const vids = new Set([...(data?.networks || []).map((n) => n.vid), ...(data?.detected || []).map((d) => d.vid)]);
    const cidrs = new Set((data?.networks || []).map((n) => n.cidr));
    const usedV = r.items.filter((i) => vids.has(i.vlan)).map((i) => i.vlan);
    const usedN = r.items.filter((i) => cidrs.has(`${i.net}.0/24`)).map((i) => `${i.net}.0/24`);
    if (usedV.length) r.warnings.push(`VLAN que ya están en uso: ${usedV.join(', ')}`);
    if (usedN.length) r.warnings.push(`Subredes ya registradas: ${usedN.join(', ')}`);

    const text = h('textarea', { rows: 18, readonly: true, 'aria-label': 'Script generado', style: { width: '100%', fontFamily: 'ui-monospace, monospace', fontSize: '12px', whiteSpace: 'pre' }, wrap: 'off' });
    text.value = r.script;
    const node = h('select', { 'aria-label': 'Nodo del RouterBOARD', style: { width: 'auto' } }, h('option', { value: '' }, 'Nodo: todos'), nodes.map((n) => h('option', { value: n.id }, n.name)));
    out.append(
      ...r.warnings.map((w) => h('p', { style: { color: '#fbbf24' } }, `⚠ ${w}`)),
      h('div', { class: 'toolbar' }, h('strong', null, `${r.items.length} VLAN · ${r.filename}`),
        btn('Copiar', { onClick: async () => {
          try { await navigator.clipboard.writeText(r.script); toast('Script copiado'); } catch { text.select(); if (document.execCommand('copy')) toast('Script copiado'); else toast('Seleccione el texto y cópielo', 'err'); }
        } }),
        btn('Descargar .txt', { ic: 'download', kind: 'primary', onClick: () => download(r.filename, r.script, 'text/plain;charset=utf-8', false) }),
        can('write') ? node : null,
        can('write') ? btn('Registrar estas VLAN', { ic: 'plus', onClick: () => register(r.items, node.value) }) : null),
      text);
  }

  root.replaceChildren(
    h('p', { class: 'muted' }, 'Genera VLAN, pools, perfiles y servidores PPPoE. Revise el script antes de pegarlo en el RouterBOARD: el sistema no se conecta al equipo.'),
    h('div', { class: 'form-grid' },
      field('Nombre de la OLT', state, 'olt'), field('VLAN inicial', state, 'vlan', { type: 'number', min: 1, max: 4094 }),
      field('Interface MikroTik', state, 'iface', { placeholder: 'sfp1' }), field('Puertos por tarjeta', state, 'ports', { type: 'number', min: 1 }),
      field('DNS secundario', state, 'dns')),
    cardsBox,
    h('div', { class: 'row gap', style: { margin: '10px 0' } },
      btn('Agregar tarjeta', { ic: 'plus', onClick: () => { state.cards.push([{ ip: '', count: '' }]); drawCards(); } }),
      btn('Generar script', { kind: 'primary', onClick: generate })),
    out);
  drawCards();
}
