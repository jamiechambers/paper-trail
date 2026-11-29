// Map ("The atlas") and journal ("A little paper trail") views.
const $ = id => document.getElementById(id);
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function dateLabel(v, opts = { day: 'numeric', month: 'long', year: 'numeric' }) {
  if (!v) return 'Date not recorded';
  const d = new Date(v + 'T12:00:00'); return isNaN(d) ? 'Date not recorded' : new Intl.DateTimeFormat('en-AU', opts).format(d);
}
export function ago(v) {
  if (!v) return '';
  const d = new Date(v + 'T12:00:00'), days = Math.round((Date.now() - d) / 864e5);
  if (days < 0) return ''; if (days === 0) return 'today'; if (days === 1) return 'yesterday';
  if (days < 14) return `${days} days ago`; if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  if (days < 365) return `${Math.round(days / 30.4)} months ago`;
  const y = Math.round(days / 365 * 10) / 10; return `${y} year${y === 1 ? '' : 's'} ago`;
}
export function cityOf(c) {
  const parts = (c.location || '').split(',').map(s => s.trim()).filter(Boolean);
  // "street, City, State, Country" → City
  if (parts.length >= 3) return parts[parts.length - 3];
  return parts[0] || '';
}

/* ---------- map ---------- */
export class MapView {
  constructor({ onPick }) { this.onPick = onPick; this.items = []; }

  ensure() {
    if (this.map || !window.L) return !!this.map;
    const L = window.L;
    this.map = L.map('world-map', { zoomControl: false, worldCopyJump: true, minZoom: 2, zoomSnap: 0.5 });
    L.tileLayer(TILES, { attribution: ATTR, maxZoom: 19 }).addTo(this.map);
    this.layer = L.layerGroup().addTo(this.map);
    this.map.on('zoomend', () => this.render());
    this.map.on('click', () => this.hideCard());
    $('map-fit').onclick = () => this.fit(true);
    return true;
  }

  open(items, focusId) {
    this.items = items.filter(c => c.coords);
    if (!this.ensure()) return false;
    setTimeout(() => {
      this.map.invalidateSize();
      const f = focusId && this.items.find(c => c.id === focusId);
      if (f) { this.map.setView([f.coords.lat, f.coords.lon], 16, { animate: false }); this.render(); this.showCard([f], 0); }
      else { this.fit(false); this.hideCard(); }
    }, 30);
    const cities = new Set(items.map(cityOf).filter(Boolean));
    $('map-title').textContent = this.items.length ? `${this.items.length} pins · ${cities.size} ${cities.size === 1 ? 'city' : 'cities'}` : 'The atlas';
    return true;
  }

  fit(animate) {
    if (!this.items.length) { this.map.setView([-33.87, 151.21], 11); return; }
    const b = window.L.latLngBounds(this.items.map(c => [c.coords.lat, c.coords.lon]));
    this.map.fitBounds(b.pad(0.25), { animate, maxZoom: 15, paddingTopLeft: [20, 90], paddingBottomRight: [20, 160] });
    this.render();
  }

  render() {
    const L = window.L, map = this.map; if (!map) return;
    this.layer.clearLayers();
    // simple screen-space clustering
    const R = 46, groups = [];
    for (const c of this.items) {
      const p = map.latLngToLayerPoint([c.coords.lat, c.coords.lon]);
      const g = groups.find(g => Math.hypot(g.p.x - p.x, g.p.y - p.y) < R);
      if (g) { g.items.push(c); g.p.x = (g.p.x * (g.items.length - 1) + p.x) / g.items.length; g.p.y = (g.p.y * (g.items.length - 1) + p.y) / g.items.length; }
      else groups.push({ p: { x: p.x, y: p.y }, items: [c] });
    }
    for (const g of groups) {
      const ll = map.layerPointToLatLng(g.p);
      const items = g.items.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      let html, size;
      if (items.length === 1) {
        const c = items[0];
        html = `<div class="pin ${c.shape === 'square' ? 'square' : ''} ${this.active === c.id ? 'active' : ''}"><img src="${c.frontUrl}" alt=""></div>`; size = [52, 52];
      } else {
        html = `<div class="cluster">${items.slice(0, 3).reverse().map(c => `<img src="${c.frontUrl}" alt="">`).join('')}<b>${items.length}</b></div>`; size = [64, 64];
      }
      const m = L.marker(ll, { icon: L.divIcon({ html, className: '', iconSize: size, iconAnchor: [size[0] / 2, size[1] / 2] }), riseOnHover: true });
      m.on('click', e => {
        L.DomEvent.stopPropagation(e);
        const sameSpot = items.every(c => Math.abs(c.coords.lat - items[0].coords.lat) < 0.0004 && Math.abs(c.coords.lon - items[0].coords.lon) < 0.0004);
        if (items.length > 1 && map.getZoom() < 17 && !sameSpot) {
          map.flyToBounds(L.latLngBounds(items.map(c => [c.coords.lat, c.coords.lon])).pad(0.6), { duration: 0.7, maxZoom: 18 });
        } else this.showCard(items, 0);
      });
      this.layer.addLayer(m);
    }
  }

  showCard(items, i) {
    const c = items[i], el = $('map-card');
    this.active = c.id; this.render();
    el.hidden = false;
    el.innerHTML = `
      <img class="${c.shape === 'square' ? 'square' : ''}" src="${c.frontUrl}" alt="">
      <div>
        <h3>${esc(c.venue)}</h3>
        <p>${esc(dateLabel(c.date))}</p>
        ${c.memory ? `<div class="mc-mem">${esc(c.memory)}</div>` : ''}
        ${items.length > 1 ? `<div class="mc-pager">${i + 1} of ${items.length} here · tap to see the next</div>` : ''}
      </div>
      <div class="mc-actions">
        <button class="pill-btn" data-act="pick">Pick it up</button>
        <a class="pill-btn ghost" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.venue + ' ' + (c.location || ''))}">Directions ↗</a>
      </div>`;
    el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
    el.querySelector('[data-act=pick]').onclick = () => this.onPick(c.id);
    if (items.length > 1) el.querySelector('.mc-pager').parentElement.onclick = () => this.showCard(items, (i + 1) % items.length);
  }
  hideCard() { $('map-card').hidden = true; if (this.active) { this.active = null; this.render(); } }
}

/* ---------- mini map inside the inspector ---------- */
export class MiniMap {
  show(c) {
    const box = $('i-map');
    if (!c.coords || !window.L) { box.hidden = true; return; }
    box.hidden = false;
    const L = window.L;
    if (!this.map) {
      this.map = L.map('i-map-inner', { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false, tap: false });
      L.tileLayer(TILES, { maxZoom: 19 }).addTo(this.map);
      this.marker = L.marker([0, 0], { icon: L.divIcon({ html: '<div style="width:14px;height:14px;border-radius:50%;background:#f2a541;box-shadow:0 0 0 4px rgba(242,165,65,.25),0 0 18px #f2a541"></div>', className: '', iconSize: [14, 14], iconAnchor: [7, 7] }) }).addTo(this.map);
    }
    setTimeout(() => { this.map.invalidateSize(); this.map.setView([c.coords.lat, c.coords.lon], 15, { animate: false }); this.marker.setLatLng([c.coords.lat, c.coords.lon]); }, 20);
  }
}

/* ---------- journal ---------- */
export function renderJournal(items, onPick) {
  const sorted = [...items].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const venues = new Set(items.map(c => c.venue.toLowerCase().trim()));
  const cities = new Set(items.map(cityOf).filter(Boolean));
  const dated = items.filter(c => c.date).sort((a, b) => a.date.localeCompare(b.date));
  const first = dated[0];
  const stats = [
    [items.length, items.length === 1 ? 'coaster' : 'coasters'],
    [venues.size, venues.size === 1 ? 'venue' : 'venues'],
    [cities.size, cities.size === 1 ? 'city' : 'cities'],
    [first ? Math.max(1, Math.round((Date.now() - new Date(first.date + 'T12:00')) / 864e5)) : 0, 'days collecting'],
  ];
  $('stats').innerHTML = stats.map(([n, l]) => `<div class="stat"><b>${n}</b><span>${l}</span></div>`).join('');

  // highlights
  const hl = [];
  const byDay = {}; for (const c of dated) (byDay[c.date] ||= []).push(c);
  const big = Object.entries(byDay).sort((a, b) => b[1].length - a[1].length)[0];
  if (big && big[1].length > 1) hl.push(['Biggest night', `${big[1].length} coasters on ${dateLabel(big[0], { day: 'numeric', month: 'long' })}`, big[1].map(c => c.venue).join(' → ')]);
  const kinds = {}; for (const c of items) kinds[c.kind] = (kinds[c.kind] || 0) + 1;
  const topKind = Object.entries(kinds).sort((a, b) => b[1] - a[1])[0];
  if (topKind) hl.push(['Usual haunt', `${topKind[0] === 'Other' ? 'Somewhere else' : topKind[0] + 's'} · ${topKind[1]} of ${items.length}`, '']);
  const cityCount = {}; for (const c of items) { const k = cityOf(c); if (k) cityCount[k] = (cityCount[k] || 0) + 1; }
  const home = Object.entries(cityCount).sort((a, b) => b[1] - a[1])[0]?.[0];
  const homePins = items.filter(c => c.coords && cityOf(c) === home);
  if (homePins.length) {
    const hlat = homePins.reduce((s, c) => s + c.coords.lat, 0) / homePins.length, hlon = homePins.reduce((s, c) => s + c.coords.lon, 0) / homePins.length;
    const km = c => { const R = 6371, r = Math.PI / 180, dLa = (c.coords.lat - hlat) * r, dLo = (c.coords.lon - hlon) * r; const a = Math.sin(dLa / 2) ** 2 + Math.cos(hlat * r) * Math.cos(c.coords.lat * r) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(a)); };
    const far = items.filter(c => c.coords).map(c => [c, km(c)]).sort((a, b) => b[1] - a[1])[0];
    if (far && far[1] > 30) hl.push(['Furthest afield', far[0].venue, `${cityOf(far[0])} · ${Math.round(far[1]).toLocaleString('en-AU')} km from ${home}`]);
  }
  if (first) hl.push(['Where it started', first.venue, dateLabel(first.date)]);
  $('highlights').innerHTML = hl.map(([s, d, e]) => `<div class="hl"><small>${esc(s)}</small><div>${esc(d)}${e ? `<br><em>${esc(e)}</em>` : ''}</div></div>`).join('');

  // months
  const months = new Map();
  for (const c of sorted) { const k = c.date ? c.date.slice(0, 7) : 'undated'; if (!months.has(k)) months.set(k, []); months.get(k).push(c); }
  const trail = $('trail'); trail.innerHTML = '';
  if (!items.length) { trail.innerHTML = '<p class="empty">No coasters yet. The next good night starts the trail.</p>'; return; }
  for (const [k, list] of months) {
    const sec = document.createElement('section'); sec.className = 'month';
    const title = k === 'undated' ? 'Undated' : dateLabel(k + '-15', { month: 'long', year: 'numeric' });
    sec.innerHTML = `<div class="month-head"><h3>${esc(title)}</h3><span>${list.length} coaster${list.length === 1 ? '' : 's'}</span></div><div class="entries"></div>`;
    const box = sec.querySelector('.entries');
    for (const c of list) {
      const b = document.createElement('button'); b.className = 'entry';
      b.innerHTML = `<div class="entry-photo ${c.shape === 'square' ? 'square' : ''}"><img class="front" src="${c.frontUrl}" alt="" loading="lazy">${c.backUrl ? `<img class="back" src="${c.backUrl}" alt="" loading="lazy">` : ''}</div>
        <div><h4>${esc(c.venue)}</h4><p>${esc(dateLabel(c.date, { day: 'numeric', month: 'short' }))} · ${esc(cityOf(c) || c.kind)}</p>${c.memory ? `<div class="e-mem">${esc(c.memory)}</div>` : ''}</div>`;
      b.onclick = () => onPick(c.id);
      box.append(b);
    }
    trail.append(sec);
  }
}
