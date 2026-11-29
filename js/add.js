// Add / edit flow: front photo → back photo → the story.
import { urlFor } from './store.js';
const $ = id => document.getElementById(id);
const OUT = 1024;

/* ---------- crop editor ---------- */
class Cropper {
  constructor(canvas) {
    this.c = canvas; this.ctx = canvas.getContext('2d');
    this.img = null; this.shape = 'round';
    this.s = 1; this.rot = 0; this.tx = 0; this.ty = 0;
    this.ptrs = new Map();
    canvas.addEventListener('pointerdown', e => this.down(e));
    canvas.addEventListener('pointermove', e => this.move(e));
    canvas.addEventListener('pointerup', e => this.up(e));
    canvas.addEventListener('pointercancel', e => this.up(e));
    canvas.addEventListener('wheel', e => { e.preventDefault(); this.s *= Math.exp(-e.deltaY * 0.0015); this.clampScale(); this.draw(); }, { passive: false });
    new ResizeObserver(() => this.fit()).observe(canvas);
  }
  fit() {
    const r = this.c.getBoundingClientRect(); if (!r.width) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.c.width = r.width * dpr; this.c.height = r.height * dpr; this.size = r.width; this.dpr = dpr;
    this.draw();
  }
  async load(blob) {
    const url = URL.createObjectURL(blob);
    const img = new Image(); img.decoding = 'async'; img.src = url;
    await img.decode();
    // downscale huge camera photos so gestures stay smooth
    const max = 2200, k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = document.createElement('canvas'); cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    URL.revokeObjectURL(url);
    this.img = cv; this.rot = 0; this.tx = this.ty = 0;
    this.fit();
    this.s = this.coverScale() * 1.0;
    $('crop-angle').value = 0;
    this.draw();
  }
  mask() { return this.size * 0.42; } // half-size of the coaster window
  coverScale() { if (!this.img) return 1; return (this.mask() * 2) / Math.min(this.img.width, this.img.height); }
  clampScale() { const c = this.coverScale(); this.s = Math.min(Math.max(this.s, c * 0.35), c * 8); }
  path(ctx, cx, cy, h) {
    ctx.beginPath();
    if (this.shape === 'round') ctx.arc(cx, cy, h, 0, Math.PI * 2);
    else { const r = h * 0.11; ctx.roundRect ? ctx.roundRect(cx - h, cy - h, h * 2, h * 2, r) : ctx.rect(cx - h, cy - h, h * 2, h * 2); }
  }
  draw() {
    const { ctx, img } = this; if (!img || !this.size) return;
    const S = this.size, d = this.dpr;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, S, S);
    ctx.fillStyle = '#0a0705'; ctx.fillRect(0, 0, S, S);
    ctx.save(); ctx.translate(S / 2 + this.tx, S / 2 + this.ty); ctx.rotate(this.rot); ctx.scale(this.s, this.s);
    ctx.drawImage(img, -img.width / 2, -img.height / 2); ctx.restore();
    // shade outside the coaster window
    const h = this.mask();
    ctx.save(); ctx.fillStyle = 'rgba(8,5,3,.68)';
    ctx.beginPath(); ctx.rect(0, 0, S, S);
    if (this.shape === 'round') ctx.arc(S / 2, S / 2, h, 0, Math.PI * 2, true);
    else { const r = h * 0.11, x = S / 2 - h, y = S / 2 - h, w = h * 2; ctx.moveTo(x + r, y); ctx.arcTo(x, y, x, y + w, r); ctx.arcTo(x, y + w, x + w, y + w, r); ctx.arcTo(x + w, y + w, x + w, y, r); ctx.arcTo(x + w, y, x, y, r); ctx.closePath(); }
    ctx.fill('evenodd'); ctx.restore();
    ctx.save(); ctx.strokeStyle = 'rgba(255,201,119,.95)'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 6]);
    this.path(ctx, S / 2, S / 2, h); ctx.stroke(); ctx.restore();
    // corner ticks
    ctx.save(); ctx.strokeStyle = 'rgba(255,236,210,.35)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(S / 2, S / 2 - h - 10); ctx.lineTo(S / 2, S / 2 - h - 2); ctx.moveTo(S / 2, S / 2 + h + 2); ctx.lineTo(S / 2, S / 2 + h + 10);
    ctx.moveTo(S / 2 - h - 10, S / 2); ctx.lineTo(S / 2 - h - 2, S / 2); ctx.moveTo(S / 2 + h + 2, S / 2); ctx.lineTo(S / 2 + h + 10, S / 2); ctx.stroke(); ctx.restore();
  }
  down(e) { this.c.setPointerCapture(e.pointerId); this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); this.snap(); }
  snap() {
    const p = [...this.ptrs.values()];
    this.g = { s: this.s, rot: this.rot, tx: this.tx, ty: this.ty, p: p.map(q => ({ ...q })) };
  }
  move(e) {
    if (!this.ptrs.has(e.pointerId)) return;
    this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = [...this.ptrs.values()], g = this.g; if (!g || g.p.length !== p.length) return this.snap();
    if (p.length === 1) { this.tx = g.tx + p[0].x - g.p[0].x; this.ty = g.ty + p[0].y - g.p[0].y; }
    else if (p.length >= 2) {
      const d0 = Math.hypot(g.p[1].x - g.p[0].x, g.p[1].y - g.p[0].y), d1 = Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y);
      const a0 = Math.atan2(g.p[1].y - g.p[0].y, g.p[1].x - g.p[0].x), a1 = Math.atan2(p[1].y - p[0].y, p[1].x - p[0].x);
      this.s = g.s * d1 / Math.max(d0, 1); this.clampScale();
      this.rot = g.rot + (a1 - a0);
      const m0 = { x: (g.p[0].x + g.p[1].x) / 2, y: (g.p[0].y + g.p[1].y) / 2 }, m1 = { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 };
      this.tx = g.tx + m1.x - m0.x; this.ty = g.ty + m1.y - m0.y;
      $('crop-angle').value = ((this.rot * 180 / Math.PI + 540) % 360 - 180).toFixed(1);
    }
    this.draw();
  }
  up(e) { this.ptrs.delete(e.pointerId); this.snap(); }
  setAngle(deg) { this.rot = deg * Math.PI / 180; this.draw(); }
  rotate90() { this.rot -= Math.PI / 2; this.draw(); }
  setShape(s) { this.shape = s; this.draw(); }
  async output() {
    const cv = document.createElement('canvas'); cv.width = cv.height = OUT;
    const ctx = cv.getContext('2d');
    const k = OUT / (this.mask() * 2);
    ctx.fillStyle = '#e8dcc4'; ctx.fillRect(0, 0, OUT, OUT);
    ctx.translate(OUT / 2 + this.tx * k, OUT / 2 + this.ty * k); ctx.rotate(this.rot); ctx.scale(this.s * k, this.s * k);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.img, -this.img.width / 2, -this.img.height / 2);
    return new Promise(res => cv.toBlob(res, 'image/jpeg', 0.88));
  }
}

/* ---------- venue search (Photon / OpenStreetMap) ---------- */
function describe(f) {
  const p = f.properties || {};
  const street = [p.housenumber, p.street].filter(Boolean).join(' ');
  const place = p.city || p.district || p.locality || p.county;
  const parts = [street, place && place !== p.name ? place : null, p.state, p.country].filter(Boolean);
  return { name: p.name || street || place || 'Unnamed place', location: [...new Set(parts)].join(', '), coords: { lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] }, kind: p.osm_value };
}
function kindFor(v) {
  return { pub: 'Pub', bar: 'Bar', biergarten: 'Bar', brewery: 'Brewery', nightclub: 'Club', restaurant: 'Restaurant', cafe: 'Other', hotel: 'Pub' }[v] || null;
}
async function photon(q, bias, signal) {
  const u = new URL('https://photon.komoot.io/api/');
  u.searchParams.set('q', q); u.searchParams.set('limit', '6'); u.searchParams.set('lang', 'en');
  if (bias) { u.searchParams.set('lat', bias.lat); u.searchParams.set('lon', bias.lon); }
  const r = await fetch(u, { signal }); if (!r.ok) throw Error('search failed');
  return ((await r.json()).features || []).filter(f => f.geometry?.coordinates).map(describe);
}
async function nearby(lat, lon) {
  const tags = ['amenity:pub', 'amenity:bar', 'amenity:biergarten', 'craft:brewery', 'amenity:nightclub', 'amenity:restaurant'];
  const u = new URL('https://photon.komoot.io/reverse');
  u.searchParams.set('lat', lat); u.searchParams.set('lon', lon); u.searchParams.set('limit', '12'); u.searchParams.set('radius', '0.4'); u.searchParams.set('lang', 'en');
  const plain = new URL(u);
  for (const t of tags) u.searchParams.append('osm_tag', t);
  let r = await fetch(u);
  let feats = r.ok ? ((await r.json()).features || []) : [];
  if (!feats.length) { r = await fetch(plain); if (!r.ok) throw Error('search failed'); feats = (await r.json()).features || []; }
  const list = feats.filter(f => f.geometry?.coordinates).map(describe);
  const dist = c => Math.hypot(c.coords.lat - lat, (c.coords.lon - lon) * Math.cos(lat * Math.PI / 180));
  return list.sort((a, b) => dist(a) - dist(b));
}

/* ---------- the flow ---------- */
export class AddFlow {
  constructor({ onSave, onDelete, bias, sound }) {
    this.onSave = onSave; this.onDelete = onDelete; this.bias = bias; this.sound = sound;
    this.dlg = $('add-dialog');
    this.cropper = new Cropper($('crop-canvas'));
    this.bind();
  }

  bind() {
    const pick = e => { const f = e.target.files[0]; e.target.value = ''; if (f) this.usePhoto(f); };
    $('file-camera').onchange = pick; $('file-library').onchange = pick;
    $('crop-angle').oninput = e => this.cropper.setAngle(+e.target.value);
    $('crop-rot-left').onclick = () => this.cropper.rotate90();
    $('crop-retake').onclick = () => { $('cropper').hidden = true; $('capture').hidden = false; };
    $('crop-done').onclick = () => this.acceptCrop();
    $('skip-back').onclick = () => { this.state.back = null; this.state.backChanged = true; this.go('details'); };
    for (const b of document.querySelectorAll('.shape-toggle button')) b.onclick = () => this.setShape(b.dataset.shape);
    $('add-close').onclick = () => this.close();
    $('add-back').onclick = () => this.back();
    this.dlg.addEventListener('cancel', e => { e.preventDefault(); this.close(); });
    this.dlg.addEventListener('click', e => { if (e.target === this.dlg) this.close(); });
    for (const b of $('f-kind').children) b.onclick = () => this.setKind(b.dataset.kind);
    $('f-save').onclick = () => this.save();
    $('f-delete').onclick = () => this.remove();
    $('f-nearby').onclick = () => this.findNearby();
    let timer, ctrl;
    $('f-venue').addEventListener('input', () => {
      clearTimeout(timer); ctrl?.abort();
      const q = $('f-venue').value.trim();
      this.state.picked = null;
      if (q.length < 3) { $('f-results').innerHTML = ''; return; }
      timer = setTimeout(async () => {
        ctrl = new AbortController();
        try { this.renderResults(await photon(q, this.bias(), ctrl.signal)); }
        catch (e) { if (e.name !== 'AbortError') $('f-results').innerHTML = '<div class="note">Search is offline. Type the details in and add the pin later.</div>'; }
      }, 280);
    });
    $('f-location').addEventListener('input', () => { if (this.state.coords && !this.state.locationTouched) { this.state.locationTouched = true; } });
  }

  open(existing) {
    const today = new Date(); today.setMinutes(today.getMinutes() - today.getTimezoneOffset());
    this.state = existing ? {
      edit: existing, front: existing.front, back: existing.back, shape: existing.shape, venue: existing.venue, location: existing.location,
      coords: existing.coords, kind: existing.kind, date: existing.date, memory: existing.memory,
    } : { front: null, back: null, shape: 'round', kind: 'Pub', date: today.toISOString().slice(0, 10), coords: null };
    $('f-venue').value = this.state.venue || ''; $('f-location').value = this.state.location || '';
    $('f-date').value = this.state.date || ''; $('f-memory').value = this.state.memory || '';
    $('f-results').innerHTML = ''; $('f-error').textContent = '';
    $('f-delete').hidden = !existing;
    $('f-save').textContent = existing ? 'Save changes' : 'Put it on the table';
    this.setKind(this.state.kind); this.setShape(this.state.shape); this.pinState();
    this.dlg.showModal();
    this.go(existing ? 'details' : 'front');
  }

  close() { this.dlg.close(); }

  go(step) {
    this.step = step;
    const isPhoto = step === 'front' || step === 'back';
    for (const s of this.dlg.querySelectorAll('.step')) s.classList.toggle('on', s.dataset.step === (isPhoto ? 'photo' : 'details'));
    const idx = { front: 0, back: 1, details: 2 }[step];
    [...$('steps').children].forEach((i, n) => { i.className = n === idx ? 'on' : n < idx ? 'done' : ''; });
    $('add-back').style.visibility = (step === 'front' || (this.state.edit && step === 'details')) ? 'hidden' : 'visible';
    if (isPhoto) {
      const back = step === 'back';
      $('photo-eyebrow').textContent = back ? '02 · The back' : '01 · The front';
      $('photo-title').textContent = back ? 'Now flip it over.' : 'Snap the front.';
      $('photo-sub').textContent = back ? 'The back often has the best bits. Same again: flat, fill the frame.' : 'Lay it flat on something plain and fill the frame. You’ll line it up next.';
      $('skip-back').hidden = !back;
      $('cropper').hidden = true; $('capture').hidden = false;
      $('crop-done').textContent = back ? 'Looks good' : 'Looks good, now the back';
    } else this.renderPreview();
    this.dlg.querySelector('.add-shell').scrollTop = 0;
  }

  back() {
    if (this.step === 'details') this.go(this.state.edit ? 'details' : 'back');
    else if (this.step === 'back') this.go('front');
    else if (!$('cropper').hidden) { $('cropper').hidden = true; $('capture').hidden = false; }
  }

  async usePhoto(file) {
    try {
      await this.cropper.load(file);
      $('capture').hidden = true; $('cropper').hidden = false;
      requestAnimationFrame(() => this.cropper.fit());
    } catch { $('photo-sub').textContent = 'That photo couldn’t be opened. Try another.'; }
  }

  setShape(s) {
    this.state && (this.state.shape = s);
    this.cropper.setShape(s);
    for (const b of document.querySelectorAll('.shape-toggle button')) b.classList.toggle('on', b.dataset.shape === s);
  }

  setKind(k) {
    this.state.kind = k;
    for (const b of $('f-kind').children) b.classList.toggle('on', b.dataset.kind === k);
  }

  async acceptCrop() {
    const blob = await this.cropper.output();
    this.sound?.('tick');
    if (this.step === 'front') { this.state.front = blob; this.state.frontChanged = true; this.go(this.state.returnTo || 'back'); this.state.returnTo = null; }
    else { this.state.back = blob; this.state.backChanged = true; this.go('details'); }
  }

  renderPreview() {
    const el = $('detail-preview');
    el.className = 'detail-preview' + (this.state.shape === 'square' ? ' square' : '');
    el.innerHTML = '';
    const add = (blob, side) => {
      const n = blob ? Object.assign(document.createElement('img'), { src: urlFor(blob), alt: side }) : Object.assign(document.createElement('div'), { className: 'nob', textContent: '+ add the back' });
      n.title = 'Retake the ' + side;
      n.onclick = () => { this.state.returnTo = 'details'; this.go(side); };
      el.append(n);
    };
    add(this.state.front, 'front'); add(this.state.back, 'back');
  }

  renderResults(list, note) {
    const box = $('f-results'); box.innerHTML = '';
    if (note) box.insertAdjacentHTML('beforeend', `<div class="note">${note}</div>`);
    if (!list.length) { box.insertAdjacentHTML('beforeend', '<div class="note">Nothing found. Keep typing, or just enter it yourself.</div>'); return; }
    for (const r of list) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'result';
      b.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0C18.5 15.4 12 21 12 21Z"/><circle cx="12" cy="10" r="2.3"/></svg><span><b></b><small></small></span>';
      b.querySelector('b').textContent = r.name; b.querySelector('small').textContent = r.location;
      b.onclick = () => {
        $('f-venue').value = r.name; $('f-location').value = r.location;
        this.state.coords = r.coords; this.state.locationTouched = false;
        const k = kindFor(r.kind); if (k) this.setKind(k);
        box.innerHTML = ''; this.pinState(); this.sound?.('tick');
      };
      box.append(b);
    }
  }

  pinState() { $('f-pin-state').textContent = this.state.coords ? '● pinned on the map' : 'pick a search result to pin it'; }

  findNearby() {
    const btn = $('f-nearby');
    if (!navigator.geolocation) return this.renderResults([], 'Location isn’t available in this browser.');
    btn.classList.add('busy');
    navigator.geolocation.getCurrentPosition(async pos => {
      try { const list = await nearby(pos.coords.latitude, pos.coords.longitude); this.renderResults(list, list.length ? 'Places near you' : null); }
      catch { this.renderResults([], 'Couldn’t search nearby right now.'); }
      btn.classList.remove('busy');
    }, () => { btn.classList.remove('busy'); this.renderResults([], 'Location permission was declined. Search by name instead.'); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  }

  async save() {
    const venue = $('f-venue').value.trim();
    if (!this.state.front) { $('f-error').textContent = 'Add a photo of the front first.'; return; }
    if (!venue) { $('f-error').textContent = 'Give the venue a name.'; $('f-venue').focus(); return; }
    const s = this.state;
    const now = new Date().toISOString();
    const record = {
      ...(s.edit || {}),
      venue, location: $('f-location').value.trim(), coords: s.coords || null, shape: s.shape, kind: s.kind,
      date: $('f-date').value, memory: $('f-memory').value.trim(), front: s.front, back: s.back,
      updatedAt: now, dirty: true, photoChanged: !!(s.edit && (s.frontChanged || s.backChanged)) || s.edit?.photoChanged || false,
    };
    if (!s.edit) record.createdAt = now;
    $('f-save').disabled = true;
    try { await this.onSave(record, !s.edit); this.close(); }
    catch (e) { $('f-error').textContent = e.message || 'That didn’t save. Try again.'; }
    finally { $('f-save').disabled = false; }
  }

  async remove() {
    if (!this.state.edit) return;
    if (!confirm(`Remove ${this.state.edit.venue} from the table? You can bring it back from a backup.`)) return;
    await this.onDelete(this.state.edit); this.close();
  }
}
