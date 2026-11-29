import * as store from './store.js';
import { Sound } from './sound.js';
import { AddFlow } from './add.js';
import { MapView, MiniMap, renderJournal, dateLabel, ago, cityOf } from './views.js';

const $ = id => document.getElementById(id);
const body = document.body;
const sound = new Sound();
let table = null;
let items = [];          // records with blobs + object URLs
let current = null;      // held coaster id

/* ---------- toast ---------- */
let toastTimer;
function toast(html, ms = 3200) {
  const t = $('toast'); t.innerHTML = html; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- data ---------- */
async function loadItems() {
  const raw = await store.all();
  items = raw.map(store.withUrls).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  return items;
}
const find = id => items.find(c => c.id === id);
const strip = c => { const { frontUrl, backUrl, ...rest } = c; return rest; };

function tally(bump) {
  const venues = new Set(items.map(c => c.venue.toLowerCase().trim())).size;
  const cities = new Set(items.map(cityOf).filter(Boolean)).size;
  $('tally-count').textContent = items.length;
  $('tally-places').textContent = `${venues} venue${venues === 1 ? '' : 's'}`;
  $('tally-cities').textContent = `${cities} cit${cities === 1 ? 'y' : 'ies'}`;
  if (bump) { const n = $('tally-count'); n.classList.remove('bump'); void n.offsetWidth; n.classList.add('bump'); }
}

/* ---------- inspector ---------- */
const mini = new MiniMap();
function showInspector(c) {
  current = c.id;
  const order = table ? table.ordered().map(b => b.id) : items.map(x => x.id);
  $('i-kind').textContent = c.kind || 'Pub';
  $('i-index').textContent = `${order.indexOf(c.id) + 1} of ${order.length}`;
  $('i-venue').textContent = c.venue;
  $('i-loc').textContent = c.location || '';
  $('i-date').textContent = dateLabel(c.date);
  $('i-ago').textContent = ago(c.date) ? '· ' + ago(c.date) : '';
  $('i-memory').textContent = c.memory || '';
  mini.show(c);
  $('inspect').classList.add('open'); $('inspect').setAttribute('aria-hidden', 'false');
  body.classList.add('held');
  $('inspect-card').scrollTop = 0;
  requestAnimationFrame(frameInspector); setTimeout(frameInspector, 650);
  updateSide();
}
function frameInspector() {
  if (!table) return;
  const r = $('inspect-card').getBoundingClientRect(), W = innerWidth, H = innerHeight;
  const top = $('put-down').getBoundingClientRect().bottom + 14;
  const f = W >= 900 ? { x0: 24, y0: top, x1: r.left - 24, y1: H - 60 } : { x0: 12, y0: top, x1: W - 12, y1: r.top - 34 };
  table.setFrame(f);
  const tip = $('turn-tip'); tip.style.top = (f.y1 + 8) + 'px'; tip.style.bottom = 'auto'; tip.style.left = ((f.x0 + f.x1) / 2) + 'px';
}
addEventListener('resize', () => { if (current) requestAnimationFrame(frameInspector); });
function hideInspector() {
  current = null;
  $('inspect').classList.remove('open'); $('inspect').setAttribute('aria-hidden', 'true');
  body.classList.remove('held');
}
let lastSide;
function updateSide() {
  if (!table || !current) return;
  const s = table.heldSide();
  if (s !== lastSide) { lastSide = s; $('side-tag').textContent = s === 'back' ? 'Back' : 'Front'; }
  requestAnimationFrame(updateSide);
}

/* ---------- views ---------- */
const mapView = new MapView({ onPick: id => { closeViews(); setTimeout(() => pick(id), 250); } });
function openView(id) {
  closeMenu();
  if (table?.held) table.putDown();
  for (const v of document.querySelectorAll('.view')) { v.classList.toggle('open', v.id === id); v.setAttribute('aria-hidden', v.id === id ? 'false' : 'true'); }
  body.classList.add('view-open');
}
function closeViews() {
  for (const v of document.querySelectorAll('.view')) { v.classList.remove('open'); v.setAttribute('aria-hidden', 'true'); }
  body.classList.remove('view-open');
}
function openMap(focusId) {
  openView('map-view');
  mapView.open(items, focusId).then(ok => { if (!ok) toast('The map needs a connection to load.'); });
}
function openJournal() {
  renderJournal(items, id => { closeViews(); setTimeout(() => pick(id), 250); });
  openView('journal-view');
  $('journal-scroll').scrollTop = 0;
}
function pick(id) {
  if (!table) { openJournal(); return; }
  table.pickUp(id);
}

/* ---------- menu ---------- */
function openMenu() { $('menu').classList.add('open'); $('menu-backdrop').classList.add('open'); $('menu').setAttribute('aria-hidden', 'false'); }
function closeMenu() { $('menu').classList.remove('open'); $('menu-backdrop').classList.remove('open'); $('menu').setAttribute('aria-hidden', 'true'); }

/* ---------- saving ---------- */
const MILESTONES = { 5: 'A proper start.', 10: 'Double figures.', 20: 'Twenty nights worth keeping.', 25: 'A quarter century of coasters.', 30: 'Thirty. The table’s filling up.', 40: 'Forty and counting.', 50: 'Fifty coasters. That’s a lot of good nights.', 75: 'Seventy-five. Legend.', 100: 'One hundred coasters. Frame this.', 150: '150. The bar should be paying you.', 200: 'Two hundred. Absolute institution.' };

async function saveRecord(rec, isNew) {
  rec.id ||= store.newId();
  const prev = find(rec.id);
  const newCity = isNew && cityOf(rec) && !items.some(c => cityOf(c) === cityOf(rec));
  const newVenue = isNew && !items.some(c => c.venue.toLowerCase().trim() === rec.venue.toLowerCase().trim());
  await store.put(strip(rec));
  const full = store.withUrls(rec);
  if (prev) items[items.indexOf(prev)] = full; else items.push(full);
  items.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  if (isNew) {
    if (table?.held) table.putDown();
    closeViews();
    setTimeout(() => {
      table?.addCoaster(full);
      setTimeout(() => {
        tally(true);
        sound.play('clink');
        const m = MILESTONES[items.length];
        if (m) toast(`<span class="t-medal">${items.length}</span><span><span class="t-big">${esc(m)}</span><span class="t-small">${esc(rec.venue)} is on the table.</span></span>`, 5200);
        else if (newCity) toast(`<span class="t-medal">★</span><span><span class="t-big">First coaster from ${esc(cityOf(rec))}</span><span class="t-small">${esc(rec.venue)} · coaster no. ${items.length}</span></span>`, 4600);
        else toast(`<span class="t-medal">${items.length}</span><span><span class="t-big">${esc(rec.venue)}</span><span class="t-small">${newVenue ? 'A new venue for the atlas.' : 'Back again. Good choice.'}</span></span>`, 3800);
      }, 900);
    }, 380);
  } else {
    table?.updateCoaster(full);
    if (current === rec.id) showInspector(full);
    tally();
  }
  autoPublish();
}

async function deleteRecord(rec) {
  await store.remove(rec.id);
  const tomb = (await store.kvGet('tombstones')) || [];
  if (rec.published) { tomb.push(rec.id); await store.kvSet('tombstones', tomb); await store.kvSet('tombstonesDirty', true); }
  items = items.filter(c => c.id !== rec.id);
  if (table) { table.putDown(); table.removeCoaster(rec.id); }
  hideInspector(); tally();
  toast(`<span><span class="t-big">${esc(rec.venue)} is off the table.</span><span class="t-small">Restore it from a backup if that was a mistake.</span></span>`);
  autoPublish();
}

/* ---------- publishing ---------- */
async function refreshSyncPill() {
  const cfg = await store.getPublishConfig();
  const pill = $('sync-pill');
  $('m-publish-sub').textContent = cfg?.token ? `Publishing to ${cfg.repo}` : 'Keep every device in step';
  if (!cfg?.token) { pill.hidden = true; return; }
  const waiting = (await store.all()).filter(c => c.dirty).length + ((await store.kvGet('tombstonesDirty')) ? 1 : 0);
  pill.hidden = !waiting && !pill.dataset.msg;
  pill.classList.toggle('warn', !!waiting);
  pill.textContent = pill.dataset.msg || (waiting ? `${waiting} change${waiting === 1 ? '' : 's'} to publish` : 'Published');
}
let pubTimer;
function autoPublish(delay = 1200) {
  clearTimeout(pubTimer);
  pubTimer = setTimeout(async () => {
    const cfg = await store.getPublishConfig(); if (!cfg?.token) return refreshSyncPill();
    const pill = $('sync-pill');
    try {
      const r = await store.publish(msg => { pill.dataset.msg = msg; refreshSyncPill(); });
      delete pill.dataset.msg;
      if (r?.published) { pill.dataset.msg = 'Published ✓'; setTimeout(() => { delete pill.dataset.msg; refreshSyncPill(); }, 2500); }
    } catch (e) {
      delete pill.dataset.msg;
      toast(`<span><span class="t-big">Not published yet</span><span class="t-small">${esc(e.message)} It’s saved on this device and will retry.</span></span>`, 6000);
    }
    refreshSyncPill();
  }, delay);
}

async function openPublish() {
  closeMenu();
  const cfg = (await store.getPublishConfig()) || {};
  const guess = location.hostname.endsWith('.github.io') ? `${location.hostname.split('.')[0]}/${location.pathname.split('/').filter(Boolean)[0] || ''}` : '';
  $('p-repo').value = cfg.repo || guess; $('p-branch').value = cfg.branch || 'main'; $('p-token').value = cfg.token || '';
  $('p-status').textContent = cfg.token ? `Connected. Last published ${(await store.kvGet('lastPublish'))?.slice(0, 16).replace('T', ' ') || 'never'}.` : '';
  $('p-status').className = 'pub-status';
  $('publish-dialog').showModal();
}

/* ---------- boot ---------- */
async function boot() {
  const curtainSub = $('curtain-sub');
  await loadItems();

  // first visit on this device: bring in the published collection
  if (!items.length) {
    curtainSub.textContent = 'Setting out the coasters…';
    await store.syncFromPublished((i, n) => { curtainSub.textContent = `Setting out coaster ${i} of ${n}…`; });
    await loadItems();
  }

  // table (WebGL) — fall back to the journal if it can't run
  try {
    const { Table } = await import('./table.js');
    table = new Table($('stage'), {
      onPick: c => { showInspector(find(c.id) || c); },
      onPutDown: () => hideInspector(),
      onInteract: () => { sound.unlock(); hideHint(); },
      onSettle: layout => saveLayout(layout),
      onFirstFrame: () => { setTimeout(() => $('curtain').classList.add('gone'), 150); },
      sound: (k, a) => sound.play(k, a),
      slide: s => sound.slide(s),
    });
    window.beerAtlas = { table };
    const layout = (await store.kvGet('layout')) || {};
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    table.setCoasters(items, layout, { intro: !reduce });
  } catch (e) {
    console.error(e);
    $('curtain').classList.add('gone');
    $('fallback').hidden = false;
    $('add-btn').hidden = true;
  }
  tally();

  // after showing what we have, quietly pull anything newer that was published
  if (items.length) store.syncFromPublished().then(async r => {
    if (!r.added && !r.updated && !r.removed) return;
    const before = new Set(items.map(c => c.id));
    await loadItems();
    for (const c of items) if (!before.has(c.id)) table?.addCoaster(c, { drop: true }); else table?.updateCoaster(c);
    for (const id of before) if (!find(id)) table?.removeCoaster(id);
    tally(true);
    if (r.added) toast(`<span><span class="t-big">${r.added} new coaster${r.added === 1 ? '' : 's'} arrived</span><span class="t-small">Synced from the published table.</span></span>`);
  });

  refreshSyncPill();
  autoPublish(4000);
  setTimeout(hideHint, 9000);
}

let layoutTimer;
function saveLayout(layout) { clearTimeout(layoutTimer); layoutTimer = setTimeout(() => store.kvSet('layout', layout), 300); }
function hideHint() { $('hint').classList.add('gone'); }

/* ---------- wiring ---------- */
const addFlow = new AddFlow({
  onSave: saveRecord, onDelete: deleteRecord, sound: k => sound.play(k),
  bias: () => { const last = [...items].reverse().find(c => c.coords); return last ? last.coords : { lat: -33.87, lon: 151.21 }; },
});
$('add-btn').onclick = () => { sound.unlock(); addFlow.open(); };
$('open-map').onclick = () => openMap();
$('open-journal').onclick = () => openJournal();
$('fallback-journal').onclick = () => openJournal();
$('open-menu').onclick = () => { sound.unlock(); openMenu(); };
$('menu-backdrop').onclick = closeMenu;
for (const b of document.querySelectorAll('[data-close]')) b.onclick = closeViews;
$('put-down').onclick = () => table?.putDown();
$('i-flip').onclick = () => table?.flipHeld();
$('i-prev').onclick = () => table?.step(-1);
$('i-next').onclick = () => table?.step(1);
$('i-edit').onclick = () => { const c = find(current); if (c) addFlow.open(strip(c)); };
$('i-map').onclick = () => { const id = current; openMap(id); };
for (const b of document.querySelectorAll('[data-arrange]')) b.onclick = () => { closeMenu(); table?.arrange(b.dataset.arrange); sound.play('flip'); };

// swipe the info sheet left/right to browse
(() => {
  let sx = null, sy = null;
  const card = $('inspect-card');
  card.addEventListener('touchstart', e => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  card.addEventListener('touchend', e => {
    if (sx == null) return;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy; sx = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) table?.step(dx < 0 ? 1 : -1);
  });
})();

// sound toggle
(async () => {
  const on = (await store.kvGet('sound')) !== false;
  sound.setEnabled(on);
  $('m-sound').classList.toggle('off', !on); $('m-sound-sub').textContent = on ? 'On' : 'Off';
})();
$('m-sound').onclick = async () => {
  const on = !sound.enabled; sound.setEnabled(on); await store.kvSet('sound', on);
  $('m-sound').classList.toggle('off', !on); $('m-sound-sub').textContent = on ? 'On' : 'Off';
  if (on) { sound.unlock(); sound.play('clink'); }
};

// backup
$('m-export').onclick = async () => {
  closeMenu();
  if (!items.length) return toast('Nothing to back up yet.');
  toast('Packing up every coaster…');
  const blob = await store.exportZip();
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `beer-atlas-${new Date().toISOString().slice(0, 10)}.zip` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  toast(`<span><span class="t-big">Backup downloaded</span><span class="t-small">${items.length} coasters, both sides, every detail.</span></span>`);
};
$('m-import').onclick = () => { closeMenu(); $('import-file').click(); };
$('import-file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const r = await store.importFile(f);
    const before = new Set(items.map(c => c.id));
    await loadItems();
    for (const c of items) if (!before.has(c.id)) table?.addCoaster(c, { drop: true }); else table?.updateCoaster(c);
    tally(true);
    toast(`<span><span class="t-big">${r.added} added, ${r.updated} updated</span><span class="t-small">From ${esc(f.name)}</span></span>`, 4500);
    autoPublish();
  } catch (err) { toast(`<span><span class="t-big">That import didn’t work</span><span class="t-small">${esc(err.message)}</span></span>`, 6000); }
};

// publishing dialog
$('m-publish').onclick = openPublish;
$('p-close').onclick = () => $('publish-dialog').close();
$('p-forget').onclick = async () => { await store.setPublishConfig(null); $('p-token').value = ''; $('p-status').textContent = 'Token removed from this device.'; $('p-status').className = 'pub-status'; refreshSyncPill(); };
$('p-save').onclick = async () => {
  const cfg = { repo: $('p-repo').value.trim().replace(/^https:\/\/github\.com\//, '').replace(/\/$/, ''), branch: $('p-branch').value.trim() || 'main', token: $('p-token').value.trim() };
  const st = $('p-status');
  if (!/^[\w.-]+\/[\w.-]+$/.test(cfg.repo) || !cfg.token) { st.textContent = 'Add the repository (owner/name) and a token.'; st.className = 'pub-status bad'; return; }
  st.textContent = 'Checking with GitHub…'; st.className = 'pub-status';
  try {
    await store.testPublish(cfg);
    await store.setPublishConfig(cfg);
    st.textContent = 'Connected. Publishing anything new…'; st.className = 'pub-status good';
    const r = await store.publish(m => { st.textContent = m; });
    st.textContent = r?.published ? `Published ${r.published} coaster${r.published === 1 ? '' : 's'}. The site updates in about a minute.` : 'Connected. Everything is already published.';
    st.className = 'pub-status good';
    refreshSyncPill();
  } catch (e) { st.textContent = e.message; st.className = 'pub-status bad'; }
};

// install prompt (Android / desktop Chrome)
let installEvt;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('m-install').hidden = false; });
$('m-install').onclick = async () => { closeMenu(); if (installEvt) { installEvt.prompt(); await installEvt.userChoice; installEvt = null; $('m-install').hidden = true; } };

// keyboard
window.addEventListener('keydown', e => {
  if (e.target.closest('input,textarea,dialog')) return;
  if (body.classList.contains('view-open')) { if (e.key === 'Escape') closeViews(); return; }
  if (table?.held) {
    if (e.key === 'Escape') table.putDown();
    else if (e.key === 'ArrowRight') table.step(1);
    else if (e.key === 'ArrowLeft') table.step(-1);
    else if (e.key === 'f' || e.key === ' ') { e.preventDefault(); table.flipHeld(); }
    else if (e.key === 'e') $('i-edit').click();
  } else {
    if (e.key === 'n' || e.key === 'a') $('add-btn').click();
    else if (e.key === 'm') openMap();
    else if (e.key === 'j') openJournal();
    else if (e.key === 'Escape') closeMenu();
  }
});

// tilt the held coaster with the phone
window.addEventListener('deviceorientation', e => {
  if (!table?.held || e.gamma == null) return;
  table.setDeviceTilt(Math.max(-1, Math.min(1, e.gamma / 35)), Math.max(-1, Math.min(1, (e.beta - 45) / 45)));
});

// handle Android back button inside views / held coaster
window.addEventListener('popstate', () => { if (body.classList.contains('view-open')) closeViews(); else if (table?.held) table.putDown(); });
const pushState = () => history.pushState({ layer: 1 }, '');
const obs = new MutationObserver(() => { const layered = body.classList.contains('view-open') || body.classList.contains('held'); if (layered && !history.state?.layer) pushState(); else if (!layered && history.state?.layer) history.back(); });
obs.observe(body, { attributes: true, attributeFilter: ['class'] });

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

boot().catch(e => { console.error(e); $('curtain-sub').textContent = 'Something went wrong loading the table.'; });
