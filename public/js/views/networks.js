// Redes: VLAN en uso, direcciones por subred y calculadora de subredes
import { api } from '../api.js';
import { pppoeTab } from './pppoe.js';
import { parseCidr, split, intToIp, ipToInt } from '../net.js';
import { h, btn, clear, can, guard, toast, confirmBox, formModal, openPanel, closePanel, emptyState, props, projectChip } from '../ui.js';

export async function networksView(root, query = {}) {
  clear(root);
  const nodes = await api.get('/api/nodes');
  const nodeName = new Map(nodes.map((n) => [n.id, n.name]));
  let tab = ['calc', 'pppoe'].includes(query.tab) ? query.tab : 'list';
  const content = h('div');
  const tabs = h('div', { class: 'chips', style: { marginBottom: '14px' } });
  const drawTabs = () => {
    clear(tabs).append(...[['list', 'VLAN y subredes'], ['calc', 'Calculadora de subredes'], ['pppoe', 'PPPoE (MikroTik)']].map(([k, label]) =>
      h('button', { class: `chip-tab ${tab === k ? 'active' : ''}`, type: 'button', onclick: () => { tab = k; closePanel(true); drawTabs(); draw(); } }, label)));
  };

  async function form(net = null, preset = {}) {
    const v = await formModal({
      title: net ? 'Editar red' : 'Nueva VLAN o subred', values: net || preset,
      fields: [
        { name: 'name', label: 'Nombre', required: true, placeholder: 'Gestión, Clientes, Voz…' },
        { name: 'vid', label: 'VLAN (1–4094)', type: 'number', min: 1, max: 4094 },
        { name: 'cidr', label: 'Subred', placeholder: '192.168.10.0/24' },
        { name: 'gateway', label: 'Puerta de enlace', placeholder: '192.168.10.1' },
        { name: 'node_id', label: 'Nodo', type: 'select', options: [['', 'Todos (global)'], ...nodes.map((n) => [n.id, n.name])] },
        { name: 'notes', label: 'Observaciones', type: 'textarea' },
      ],
    });
    if (!v) return false;
    const ok = await guard(() => (net ? api.patch(`/api/networks/${net.id}`, v) : api.post('/api/networks', v)));
    if (ok) toast('Red guardada');
    return !!ok;
  }

  async function open(id) {
    const n = await guard(() => api.get(`/api/networks/${id}`));
    if (!n) return;
    const net = n.cidr ? parseCidr(n.cidr) : null;
    const again = () => { open(id); draw(); };
    const reserve = async (ip) => {
      const v = await formModal({ title: 'Reservar dirección', values: { ip }, fields: [{ name: 'ip', label: 'Dirección IP', required: true }, { name: 'label', label: 'Para qué es', required: true }] });
      if (v && await guard(() => api.post(`/api/networks/${id}/reservations`, v))) again();
    };
    const body = h('div', { class: 'card-stack' }, props([
      ['VLAN', n.vid], ['Subred', n.cidr], ['Máscara', net?.mask], ['Rango utilizable', net && `${intToIp(net.first)} – ${intToIp(net.last)}`],
      ['Puerta de enlace', n.gateway], ['Nodo', n.node_id ? nodeName.get(n.node_id) : 'Todos'], ['Observaciones', n.notes],
      net ? ['Direcciones en uso', `${n.used} de ${n.usable}`] : null, net ? ['Siguiente libre', n.next_free || 'No quedan'] : null,
    ]));
    if (net && net.prefix >= 24) {
      const taken = new Map(n.addresses.map((a) => [a.ip, a]));
      body.append(h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: '3px' } },
        Array.from({ length: net.usable }, (_, i) => {
          const ip = intToIp(net.first + i), a = taken.get(ip);
          return h('button', {
            type: 'button', class: 'btn', title: a ? `${ip} · ${a.who.map((w) => w.name).join(', ')}` : `${ip} · libre`,
            style: { padding: '3px 0', fontSize: '11px', justifyContent: 'center', background: a ? (a.duplicate ? '#b91c1c' : '#15803d') : 'transparent' },
            onclick: () => { if (a) toast(`${ip}: ${a.who.map((w) => w.name).join(', ')}`); else if (can('update')) reserve(ip); },
          }, `.${(net.first + i) % 256}`);
        })));
    }
    if (net) {
      body.append(h('h4', null, 'Direcciones ocupadas'), n.addresses.length
        ? h('table', { class: 't' }, h('tbody', null, n.addresses.map((a) => h('tr', null,
          h('td', null, h('code', null, a.ip), a.duplicate ? h('div', { style: { color: '#f87171' } }, '⚠ IP repetida') : null),
          h('td', null, a.who.map((w) => h('div', { class: 'row gap' }, `${w.name} (${w.type})`,
            w.reservation_id && can('update') ? btn('Liberar', { onClick: async () => { if (await guard(() => api.del(`/api/networks/${id}/reservations/${w.reservation_id}`))) again(); } }) : null)))))))
        : h('p', { class: 'muted small' }, 'Ninguna.'));
    }
    body.append(h('div', { class: 'row gap wrap' },
      net && can('update') ? btn('Reservar IP', { ic: 'plus', onClick: () => reserve(n.next_free || '') }) : null,
      can('update') ? btn('Editar', { ic: 'edit', onClick: async () => { if (await form(n)) again(); } }) : null,
      can('write') ? btn('Eliminar', { ic: 'trash', kind: 'danger', onClick: async () => {
        if (!(await confirmBox(`¿Eliminar «${n.name}» y sus reservas? Los equipos no se modifican.`))) return;
        if (await guard(() => api.del(`/api/networks/${id}`))) { closePanel(true); draw(); }
      } }) : null));
    openPanel(n.name, body, { subtitle: [n.vid && `VLAN ${n.vid}`, n.cidr].filter(Boolean).join(' · ') });
  }

  async function drawList() {
    const data = await guard(() => api.get('/api/networks'));
    if (!data || tab !== 'list') return;
    const q = h('input', { type: 'search', placeholder: 'Buscar por VLAN, nombre o subred…', style: { minWidth: '280px' } });
    const tbody = h('tbody');
    const render = () => {
      const t = q.value.trim().toLowerCase();
      const rows = data.networks.filter((n) => !t || [n.vid, n.name, n.cidr, nodeName.get(n.node_id)].join(' ').toLowerCase().includes(t));
      clear(tbody).append(...rows.map((n) => h('tr', { onclick: () => open(n.id) },
        h('td', null, n.vid ?? '—'), h('td', null, h('strong', null, n.name), ' ', projectChip(n.project_id)), h('td', null, h('code', null, n.cidr || '—')),
        h('td', null, n.node_id ? nodeName.get(n.node_id) : 'Todos'), h('td', null, n.usable == null ? '—' : `${n.used} / ${n.usable}`), h('td', null, n.links || '—'))));
      if (!rows.length) tbody.append(h('tr', null, h('td', { colspan: 6 }, emptyState(data.networks.length ? 'Sin resultados.' : 'Aún no hay VLAN ni subredes registradas.'))));
    };
    q.addEventListener('input', render);
    // Primer número de VLAN sin usar a partir de 2 (la 1 es la nativa)
    const taken = new Set([...data.networks.map((n) => n.vid), ...data.detected.map((d) => d.vid)]);
    let free = 2; while (taken.has(free)) free++;
    content.replaceChildren(
      h('div', { class: 'toolbar' }, q, h('span', { class: 'muted' }, `Siguiente VLAN libre: ${free}`), h('span', { style: { marginLeft: 'auto' } }),
        can('write') ? btn('Nueva VLAN o subred', { ic: 'plus', kind: 'primary', onClick: async () => { if (await form()) draw(); } }) : null),
      ...data.warnings.map((w) => h('p', { style: { color: '#fbbf24' } }, `⚠ ${w}`)),
      data.detected.length ? h('div', { style: { marginBottom: '12px' } }, h('p', { class: 'muted small' }, 'VLAN usadas en conexiones y sin registrar:'),
        h('div', { class: 'chips' }, data.detected.map((d) => h('button', { class: 'chip-tab', type: 'button', disabled: !can('write'), onclick: async () => { if (await form(null, { vid: d.vid, name: `VLAN ${d.vid}` })) draw(); } }, `VLAN ${d.vid} · ${d.links} conexión(es)`)))) : null,
      h('div', { class: 'table-wrap' }, h('table', { class: 't' }, h('thead', null, h('tr', null, ['VLAN', 'Nombre', 'Subred', 'Nodo', 'IP en uso', 'Conexiones'].map((c) => h('th', null, c)))), tbody)));
    render();
  }

  let calcText = query.cidr || '192.168.10.0/24';
  function drawCalc() {
    const input = h('input', { type: 'text', value: calcText, placeholder: '192.168.10.0/24', 'aria-label': 'Dirección y prefijo', style: { minWidth: '240px' } });
    const out = h('div');
    let target = null;
    const calc = () => {
      calcText = input.value;
      const net = parseCidr(calcText);
      if (!net) { out.replaceChildren(h('p', { class: 'muted' }, 'Escriba una dirección con prefijo, por ejemplo 10.10.0.0/22.')); return; }
      const ip = ipToInt(calcText.split('/')[0]);
      if (target === null || target < net.prefix) target = Math.min(32, net.prefix + 2);
      const select = h('select', { 'aria-label': 'Dividir en', style: { width: 'auto' }, onchange: () => { target = +select.value; calc(); } },
        Array.from({ length: 33 - net.prefix }, (_, i) => net.prefix + i).map((p) => h('option', { value: p, selected: p === target }, `/${p} · ${2 ** (p - net.prefix)} subred(es) de ${parseCidr(`0.0.0.0/${p}`).usable} IP`)));
      const parts = split(net, target);
      out.replaceChildren(
        props([['Red', net.cidr], ['Dirección escrita', intToIp(ip)], ['Máscara', net.mask], ['Wildcard', net.wildcard],
          ['Primera utilizable', intToIp(net.first)], ['Última utilizable', intToIp(net.last)], ['Broadcast', net.prefix >= 31 ? 'No aplica' : intToIp(net.broadcast)], ['IP utilizables', net.usable.toLocaleString('es')]]),
        h('div', { class: 'toolbar', style: { marginTop: '16px' } }, h('strong', null, 'Dividir en'), select,
          parts.total > parts.list.length ? h('span', { class: 'muted small' }, `Se muestran ${parts.list.length} de ${parts.total.toLocaleString('es')}`) : null),
        h('div', { class: 'table-wrap' }, h('table', { class: 't' },
          h('thead', null, h('tr', null, ['Subred', 'Rango utilizable', 'Broadcast', ''].map((c) => h('th', null, c)))),
          h('tbody', null, parts.list.map((p) => h('tr', null, h('td', null, h('code', null, p.cidr)), h('td', null, `${intToIp(p.first)} – ${intToIp(p.last)}`), h('td', null, p.prefix >= 31 ? '—' : intToIp(p.broadcast)),
            h('td', null, can('write') ? btn('Registrar', { onClick: async () => { if (await form(null, { cidr: p.cidr })) { tab = 'list'; drawTabs(); draw(); } } }) : null)))))));
    };
    input.addEventListener('input', calc);
    content.replaceChildren(h('div', { class: 'toolbar' }, input), out);
    calc();
  }

  const draw = () => (tab === 'calc' ? drawCalc() : tab === 'pppoe' ? pppoeTab(content, { nodes }) : drawList());
  root.append(h('div', { class: 'page' }, h('div', { class: 'page-head' }, h('h2', null, 'Redes: VLAN y direcciones IP')), tabs, content));
  drawTabs();
  await draw();
}
