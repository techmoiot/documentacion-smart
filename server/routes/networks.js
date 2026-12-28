// VLAN, subredes IPv4 y direcciones en uso
import express from 'express';
import { all, get, run } from '../db.js';
import { require_ } from '../auth.js';
import { audit } from '../audit.js';
import { wrap, bad, notFound, conflict, intParam } from '../http.js';
import { selectedFilter, visible, pickProject } from '../scope.js';
import { parseCidr, parseVlans, overlaps, ipToInt, intToIp } from '../../public/js/net.js';

export const router = express.Router();

const load = (id) => {
  const n = get('SELECT * FROM networks WHERE id = ?', id);
  if (!n || !visible(n.project_id)) throw notFound('Red');
  return n;
};
const str = (v, max) => String(v ?? '').trim().slice(0, max);

/** Valida y normaliza los datos de una red. */
function clean(body, current) {
  const m = { ...current, ...body };
  const name = str(m.name, 120), notes = str(m.notes, 1000);
  if (!name) throw bad('El nombre es obligatorio');
  const vid = m.vid === '' || m.vid == null ? null : Number(m.vid);
  if (vid !== null && !(Number.isInteger(vid) && vid >= 1 && vid <= 4094)) throw bad('La VLAN debe estar entre 1 y 4094');
  let cidr = str(m.cidr, 32), net = null;
  if (cidr) {
    net = parseCidr(cidr);
    if (!net) throw bad('Subred inválida: use el formato 192.168.10.0/24');
    cidr = net.cidr;
  }
  if (vid === null && !net) throw bad('Indique el número de VLAN, la subred o ambos');
  const gateway = str(m.gateway, 15);
  if (gateway) {
    const g = ipToInt(gateway);
    if (!net || g === null || g < net.first || g > net.last) throw bad('La puerta de enlace debe ser una dirección utilizable de la subred');
  }
  const node_id = m.node_id === '' || m.node_id == null ? null : Number(m.node_id);
  let project_id = current?.project_id;
  if (node_id !== null) {
    const node = get('SELECT project_id FROM nodes WHERE id = ?', node_id);
    if (!node || !visible(node.project_id)) throw bad('El nodo no existe');
    project_id = node.project_id;
  }
  project_id ??= pickProject(body.project_id);
  if (vid !== null) {
    // Una VLAN de todo el proyecto choca con cualquiera del mismo número; las de nodos distintos pueden repetirse
    const dup = get('SELECT name FROM networks WHERE project_id = ? AND vid = ? AND id <> ? AND (node_id IS NULL OR ? IS NULL OR node_id = ?)',
      project_id, vid, current?.id ?? -1, node_id, node_id);
    if (dup) throw conflict(`La VLAN ${vid} ya está registrada como «${dup.name}»`);
  }
  return { project_id, node_id, vid, name, cidr, gateway, notes };
}

/** Direcciones ocupadas dentro de una subred: equipos, antenas, puerta de enlace y reservas. */
function usage(n) {
  const net = n.cidr ? parseCidr(n.cidr) : null;
  const used = new Map();
  if (!net) return { net, used };
  const add = (ip, who) => {
    const v = ipToInt(String(ip).split('/')[0]);
    if (v === null || v < net.network || v > net.broadcast) return;
    if (!used.has(v)) used.set(v, []);
    used.get(v).push(who);
  };
  const where = `project_id = ? AND ip <> ''${n.node_id ? ' AND node_id = ?' : ''}`;
  const params = n.node_id ? [n.project_id, n.node_id] : [n.project_id];
  for (const d of all(`SELECT id, name, ip, node_id FROM devices WHERE ${where}`, ...params)) add(d.ip, { type: 'equipo', name: d.name, node_id: d.node_id });
  // Una antena enlazada a un equipo con la misma IP es el mismo aparato: no cuenta dos veces
  for (const a of all(`SELECT a.name, a.ip, a.node_id FROM antennas a LEFT JOIN devices d ON d.id = a.device_id
      WHERE a.project_id = ? AND a.ip <> ''${n.node_id ? ' AND a.node_id = ?' : ''} AND (d.ip IS NULL OR d.ip <> a.ip)`, ...params)) add(a.ip, { type: 'antena', name: a.name, node_id: a.node_id });
  if (n.gateway) {
    const g = ipToInt(n.gateway);
    if (!used.has(g)) used.set(g, [{ type: 'puerta de enlace', name: 'Puerta de enlace' }]);
  }
  for (const r of all('SELECT * FROM ip_reservations WHERE network_id = ?', n.id)) add(r.ip, { type: 'reserva', name: r.label, reservation_id: r.id });
  return { net, used };
}

function summary(n) {
  const { net, used } = usage(n);
  const taken = net ? [...used.keys()].filter((v) => v >= net.first && v <= net.last).length : 0;
  return { ...n, usable: net?.usable ?? null, used: net ? taken : null };
}

router.get('/networks', wrap((_req, res) => {
  const pf = selectedFilter('project_id');
  const rows = all(`SELECT * FROM networks WHERE ${pf.sql} ORDER BY vid IS NULL, vid, name`, ...pf.params);
  // VLAN escritas en conexiones lógicas que aún no están registradas
  const found = new Map();
  for (const c of all(`SELECT vlan FROM connections WHERE ${pf.sql} AND vlan <> ''`, ...pf.params)) {
    for (const v of new Set(parseVlans(c.vlan))) if (/^\d+$/.test(v) && +v >= 1 && +v <= 4094) found.set(+v, (found.get(+v) || 0) + 1);
  }
  const registered = new Set(rows.map((r) => r.vid));
  const nets = rows.filter((r) => r.cidr).map((r) => ({ r, net: parseCidr(r.cidr) }));
  const warnings = [];
  nets.forEach((a, i) => {
    for (const b of nets.slice(i + 1)) {
      const apart = a.r.project_id !== b.r.project_id || (a.r.node_id && b.r.node_id && a.r.node_id !== b.r.node_id);
      if (!apart && overlaps(a.net, b.net)) warnings.push(`«${a.r.name}» (${a.r.cidr}) se traslapa con «${b.r.name}» (${b.r.cidr})`);
    }
  });
  res.json({
    networks: rows.map((r) => ({ ...summary(r), links: found.get(r.vid) || 0 })),
    detected: [...found].filter(([v]) => !registered.has(v)).sort((a, b) => a[0] - b[0]).map(([vid, links]) => ({ vid, links })),
    warnings,
  });
}));

router.get('/networks/:id', wrap((req, res) => {
  const n = load(intParam(req.params.id));
  const { net, used } = usage(n);
  let nextFree = null;
  if (net) for (let v = net.first; v <= net.last; v++) if (!used.has(v)) { nextFree = intToIp(v); break; }
  res.json({
    ...summary(n), next_free: nextFree,
    addresses: [...used].sort((a, b) => a[0] - b[0]).map(([v, who]) => ({ ip: intToIp(v), who, duplicate: who.filter((w) => w.type === 'equipo' || w.type === 'antena').length > 1 })),
  });
}));

router.post('/networks', require_('write'), wrap((req, res) => {
  const d = clean(req.body || {}, null);
  const cols = Object.keys(d);
  const id = Number(run(`INSERT INTO networks (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, ...cols.map((c) => d[c])).lastInsertRowid);
  audit(req.user, 'crear', 'networks', id, `Creó la red «${d.name}»`, null, d, d.project_id);
  res.status(201).json(load(id));
}));

router.patch('/networks/:id', require_('update'), wrap((req, res) => {
  const current = load(intParam(req.params.id));
  const d = clean(req.body || {}, current);
  const cols = Object.keys(d);
  run(`UPDATE networks SET ${cols.map((c) => `${c} = ?`).join(',')}, updated_at = datetime('now') WHERE id = ?`, ...cols.map((c) => d[c]), current.id);
  audit(req.user, 'modificar', 'networks', current.id, `Modificó la red «${d.name}»`, null, null, d.project_id);
  res.json(load(current.id));
}));

router.delete('/networks/:id', require_('write'), wrap((req, res) => {
  const n = load(intParam(req.params.id));
  run('DELETE FROM networks WHERE id = ?', n.id);
  audit(req.user, 'eliminar', 'networks', n.id, `Eliminó la red «${n.name}»`, n, null, n.project_id);
  res.json({ ok: true });
}));

router.post('/networks/:id/reservations', require_('update'), wrap((req, res) => {
  const n = load(intParam(req.params.id));
  const { net, used } = usage(n);
  const ip = str(req.body?.ip, 15), label = str(req.body?.label, 120);
  const v = ipToInt(ip);
  if (!net || v === null || v < net.first || v > net.last) throw bad('La dirección no pertenece a las utilizables de esta subred');
  if (!label) throw bad('Indique para qué es la dirección');
  if (used.has(v)) throw conflict(`La dirección ${ip} ya está en uso por «${used.get(v)[0].name}»`);
  run('INSERT INTO ip_reservations (network_id, ip, label) VALUES (?,?,?)', n.id, intToIp(v), label);
  audit(req.user, 'modificar', 'networks', n.id, `Reservó ${ip} en «${n.name}»`, null, null, n.project_id);
  res.status(201).json({ ok: true });
}));

router.delete('/networks/:id/reservations/:rid', require_('update'), wrap((req, res) => {
  const n = load(intParam(req.params.id));
  const r = get('SELECT * FROM ip_reservations WHERE id = ? AND network_id = ?', intParam(req.params.rid), n.id);
  if (!r) throw notFound('Reserva');
  run('DELETE FROM ip_reservations WHERE id = ?', r.id);
  audit(req.user, 'modificar', 'networks', n.id, `Liberó ${r.ip} en «${n.name}»`, null, null, n.project_id);
  res.json({ ok: true });
}));
