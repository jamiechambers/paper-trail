// Map ("The atlas") and journal ("A little paper trail") views.
const $ = id => document.getElementById(id);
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

/* ---------- map (MapLibre vector tiles from OpenFreeMap: crisp, readable, free) ---------- */
const STYLE = 'https://tiles.openfreemap.org/styles/liberty';
let libPromise;
export function loadMapLib() {
  if (window.maplibregl) return Promise.resolve(window.maplibregl);
  return libPromise ||= new Promise((res, rej) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css';
    document.head.append(css);
    const s = document.createElement('script'); s.src = 'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js';
    s.onload = () => res(window.maplibregl); s.onerror = () => { libPromise = null; rej(Error('map unavailable')); };
    document.head.append(s);
  });
}
const lngLat = c => [c.coords.lon, c.coords.lat];

export class MapView {
  constructor({ onPick }) { this.onPick = onPick; this.items = []; this.markers = []; }

  async ensure() {
    if (this.map) return true;
    const ml = await loadMapLib();
    this.map = new ml.Map({ container: 'world-map', style: STYLE, center: [151.21, -33.87], zoom: 10, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, maxPitch: 0 });
    this.map.touchZoomRotate.disableRotation();
    this.map.on('moveend', () => this.render());
    this.map.on('click', () => this.hideCard());
    $('map-fit').onclick = () => this.fit(true);
    await new Promise(r => this.map.loaded() ? r() : this.map.once('load', r));
    return true;
  }

  async open(items, focusId) {
    this.items = items.filter(c => c.coords);
    const cities = new Set(items.map(cityOf).filter(Boolean));
    $('map-title').textContent = this.items.length ? `${this.items.length} pins · ${cities.size} ${cities.size === 1 ? 'city' : 'cities'}` : 'The atlas';
    try { await this.ensure(); } catch { return false; }
    this.map.resize();
    const f = focusId && this.items.find(c => c.id === focusId);
    if (f) { this.map.jumpTo({ center: lngLat(f), zoom: 16 }); this.showCard([f], 0); }
    else { this.fit(false); this.hideCard(); }
    this.render();
    return true;
  }

  fit(animate) {
    if (!this.items.length) { this.map.jumpTo({ center: [151.21, -33.87], zoom: 11 }); return; }
    const ml = window.maplibregl, b = new ml.LngLatBounds();
    for (const c of this.items) b.extend(lngLat(c));
    const small = innerWidth < 600;
    this.map.fitBounds(b, { padding: { top: 140, bottom: small ? 210 : 140, left: 60, right: 60 }, maxZoom: 15, duration: animate ? 900 : 0 });
  }

  render() {
    const map = this.map, ml = window.maplibregl; if (!map) return;
    for (const m of this.markers) m.remove();
    this.markers = [];
    // screen-space clustering: coasters closer than ~46px stack into a pile
    const R = 58, groups = [];
    for (const c of this.items) {
      const p = map.project(lngLat(c));
      const g = groups.find(g => Math.hypot(g.p.x - p.x, g.p.y - p.y) < R);
      if (g) { g.items.push(c); const n = g.items.length; g.p.x = (g.p.x * (n - 1) + p.x) / n; g.p.y = (g.p.y * (n - 1) + p.y) / n; }
      else groups.push({ p: { x: p.x, y: p.y }, items: [c] });
    }
    for (const g of groups) {
      const items = g.items.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      const el = document.createElement('div');
      if (items.length === 1) {
        const c = items[0];
        el.className = `pin ${c.shape === 'square' ? 'square' : ''} ${this.active === c.id ? 'active' : ''}`;
        el.innerHTML = `<img src="${c.frontUrl}" alt="">`;
      } else {
        el.className = 'cluster';
        el.innerHTML = `${items.slice(0, 3).reverse().map(c => `<img src="${c.frontUrl}" alt="">`).join('')}<b>${items.length}</b>`;
      }
      el.title = items.map(c => c.venue).join(', ');
      el.addEventListener('click', e => {
        e.stopPropagation();
        const first = items[0].coords;
        const sameSpot = items.every(c => Math.abs(c.coords.lat - first.lat) < 0.0004 && Math.abs(c.coords.lon - first.lon) < 0.0004);
        if (items.length > 1 && map.getZoom() < 17 && !sameSpot) {
          const b = new ml.LngLatBounds(); for (const c of items) b.extend(lngLat(c));
          map.fitBounds(b, { padding: 90, maxZoom: 18, duration: 800 });
        } else this.showCard(items, 0);
      });
      this.markers.push(new ml.Marker({ element: el }).setLngLat(map.unproject([g.p.x, g.p.y])).addTo(map));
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
  async show(c) {
    const box = $('i-map');
    if (!c.coords) { box.hidden = true; return; }
    box.hidden = false;
    let ml; try { ml = await loadMapLib(); } catch { box.hidden = true; return; }
    if (!this.map) {
      this.map = new ml.Map({ container: 'i-map-inner', style: STYLE, center: lngLat(c), zoom: 15.5, interactive: false, attributionControl: false });
      const dot = document.createElement('div'); dot.className = 'mini-dot';
      this.marker = new ml.Marker({ element: dot }).setLngLat(lngLat(c)).addTo(this.map);
    }
    requestAnimationFrame(() => { this.map.resize(); this.map.jumpTo({ center: lngLat(c), zoom: 15.5 }); this.marker.setLngLat(lngLat(c)); });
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
