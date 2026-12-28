// Generador de configuración PPPoE para MikroTik (antes: script de consola mikrotik_gen.py)
const fail = (msg) => { throw new Error(msg); };
const whole = (v, label, min, max) => {
  const n = Number(v);
  if (String(v).trim() === '' || !Number.isInteger(n) || n < min || n > max) fail(`${label}: use un número entre ${min} y ${max}`);
  return n;
};

/**
 * cfg: { olt, vlan, iface, ports, dns, cards: [[{ ip, count }]] }
 * Devuelve { script, items: [{vlan, tag, net}], warnings, filename }.
 */
export function buildPppoe(cfg) {
  const olt = String(cfg.olt || '').trim().toUpperCase().replace(/\s+/g, '_');
  if (!/^[A-Z0-9_.-]{1,40}$/.test(olt)) fail('Nombre de la OLT: use letras, números, guion o punto');
  const iface = String(cfg.iface || '').trim();
  if (!/^[A-Za-z0-9_.+-]{1,40}$/.test(iface)) fail('Interface MikroTik: sin espacios ni comillas (ej. sfp1, sfp-sfpplus1)');
  const ipOk = (ip) => /^(\d{1,3}\.){3}\d{1,3}$/.test(ip) && ip.split('.').every((o) => +o <= 255);
  const dns = String(cfg.dns || '').trim();
  if (dns && !ipOk(dns)) fail('DNS secundario inválido');
  let vlan = whole(cfg.vlan, 'VLAN inicial', 1, 4094);
  const ports = whole(cfg.ports, 'Puertos por tarjeta', 1, 128);

  const vlans = [`/log info ">>> TECHMO: Configurando OLT ${olt} <<<"\n`];
  const services = [], items = [], warnings = [], seen = new Set();

  cfg.cards.forEach((blocks, ti) => {
    const t = ti + 1;
    let port = 1;
    blocks.forEach((block, bi) => {
      const where = `Tarjeta ${t}, bloque ${bi + 1}`;
      const ip = String(block.ip || '').trim();
      if (!ipOk(ip)) fail(`${where}: IP inicial inválida (ej. 10.10.15.1)`);
      const count = whole(block.count, `${where}, redes consecutivas`, 1, 256);
      const [o1, o2, o3] = ip.split('.').map(Number);
      for (let i = 0; i < count; i++) {
        if (port > ports) { warnings.push(`${where}: límite de ${ports} puertos alcanzado; se omiten las redes restantes`); break; }
        if (o3 + i > 255) fail(`${where}: el tercer octeto pasa de 255`);
        if (vlan > 4094) fail(`${where}: la VLAN pasa de 4094`);
        const red = `${o1}.${o2}.${o3 + i}`;
        if (seen.has(red)) fail(`${where}: la red ${red}.0/24 está repetida`);
        seen.add(red);
        const name = `vlan${vlan}`;
        const tag = `${olt}_T${t}_P${port}_V${vlan}`;
        // El DNS de cada perfil es su propio gateway (local-address) y el secundario
        const dnsFor = (gw) => `dns-server=${[gw, dns].filter(Boolean).join(',')}`;
        vlans.push(`/interface vlan add name=${name} vlan-id=${vlan} interface=${iface} comment="${tag}"\n`);
        services.push(
          `/ip pool add name=${tag} ranges=${red}.2-${red}.126\n`,
          `/ip pool add name=${tag}_TV ranges=${red}.130-${red}.254\n`,
          `/ppp profile add name=${tag} local-address=${red}.1 remote-address=${tag} ${dnsFor(`${red}.1`)}\n`,
          `/ppp profile add name=${tag}_TV local-address=${red}.129 remote-address=${tag}_TV ${dnsFor(`${red}.129`)}\n`,
          `/interface pppoe-server server add interface=${name} service-name=${name} default-profile=${tag} one-session-per-host=yes disabled=no\n`);
        items.push({ vlan, tag, net: red });
        vlan++; port++;
      }
    });
  });
  if (!items.length) fail('Agregue al menos un bloque de IP');
  services.push('\n/log warning "Gracias por usar script by TECHMO - By Engineers for Engineers"\n');
  return { script: `${vlans.join('')}\n${services.join('')}`, items, warnings, filename: `TECHMO_${olt}.txt` };
}
