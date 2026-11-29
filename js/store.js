// Storage. Every device keeps a full copy in IndexedDB (fast, offline).
// The published collection lives in the repo at collection/collection.json
// plus collection/photos/*. On load we merge in anything newer from there,
// and owner devices with a GitHub token push their changes back.
const DB_NAME = 'beer-atlas', DB_VER = 1;
const COLLECTION = 'collection/collection.json';
let dbp;

function db() {
  return dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, DB_VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('coasters')) d.createObjectStore('coasters', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode), s = t.objectStore(store);
    let out; const r = fn(s); if (r) r.onsuccess = () => { out = r.result; };
    t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
  });
}
export const all = () => tx('coasters', 'readonly', s => s.getAll());
export const put = c => tx('coasters', 'readwrite', s => s.put(c));
export const remove = id => tx('coasters', 'readwrite', s => s.delete(id));
export const kvGet = k => tx('kv', 'readonly', s => s.get(k));
export const kvSet = (k, v) => tx('kv', 'readwrite', s => s.put(v, k));
try { navigator.storage?.persist?.(); } catch {}

export function newId() { return crypto.randomUUID ? crypto.randomUUID() : 'c-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12); }
export function slug(s) { return String(s || 'coaster').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'coaster'; }
export function photoPath(c, side) { return `photos/${slug(c.venue)}-${c.id.slice(0, 8)}-${side}.jpg`; }

const urlCache = new WeakMap();
export function urlFor(blob) {
  if (!blob) return null;
  let u = urlCache.get(blob); if (!u) { u = URL.createObjectURL(blob); urlCache.set(blob, u); }
  return u;
}
export function withUrls(c) { return { ...c, frontUrl: urlFor(c.front), backUrl: urlFor(c.back) }; }

const clean = c => ({
  id: c.id, venue: String(c.venue || '').slice(0, 100), location: String(c.location || '').slice(0, 200),
  coords: c.coords && isFinite(c.coords.lat) && isFinite(c.coords.lon) ? { lat: +c.coords.lat, lon: +c.coords.lon } : null,
  shape: c.shape === 'square' ? 'square' : 'round', kind: String(c.kind || 'Pub').slice(0, 40),
  memory: String(c.memory || '').slice(0, 500), date: /^\d{4}-\d{2}-\d{2}$/.test(c.date || '') ? c.date : '',
  createdAt: c.createdAt || c.updatedAt || new Date().toISOString(), updatedAt: c.updatedAt || new Date().toISOString(),
});

/* ---------- published collection ---------- */
async function fetchBlob(url) { const r = await fetch(url, { cache: 'no-cache' }); if (!r.ok) throw Error('missing ' + url); return r.blob(); }

// Pull anything new from the published collection into this device.
export async function syncFromPublished(onProgress) {
  let remote;
  try {
    const r = await fetch(COLLECTION, { cache: 'no-cache' });
    if (!r.ok) return { added: 0, updated: 0, removed: 0 };
    remote = await r.json();
  } catch { return { added: 0, updated: 0, removed: 0, offline: true }; }
  if (!remote || !Array.isArray(remote.coasters)) return { added: 0, updated: 0, removed: 0 };
  const local = new Map((await all()).map(c => [c.id, c]));
  const deletedHere = new Set((await kvGet('tombstones')) || []);
  let added = 0, updated = 0, removed = 0, i = 0;
  const todo = remote.coasters.filter(rc => {
    if (deletedHere.has(rc.id)) return false;
    const lc = local.get(rc.id);
    return !lc || (!lc.dirty && rc.updatedAt > lc.updatedAt);
  });
  // fetch six coasters at a time so a first visit is quick
  const queue = [...todo];
  const worker = async () => {
    for (let rc; (rc = queue.shift());) {
      try {
        const [front, back] = await Promise.all([fetchBlob('collection/' + rc.front), rc.back ? fetchBlob('collection/' + rc.back).catch(() => null) : null]);
        const lc = local.get(rc.id);
        await put({ ...clean(rc), front, back, published: { front: rc.front, back: rc.back || null }, dirty: false });
        lc ? updated++ : added++;
      } catch (e) { console.warn('could not fetch', rc.venue, e); }
      onProgress?.(++i, todo.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, todo.length) }, worker));
  for (const id of remote.deleted || []) {
    const lc = local.get(id);
    if (lc && !lc.dirty) { await remove(id); removed++; }
  }
  return { added, updated, removed };
}

/* ---------- import ---------- */
function dataUrlToBlob(s) {
  const m = /^data:([^;]+);base64,(.*)$/s.exec(s || ''); if (!m) return null;
  const bin = atob(m[2]), a = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
  return new Blob([a], { type: m[1] });
}

function readZip(buf) {
  const bytes = new Uint8Array(buf), v = new DataView(buf), files = new Map();
  let at = 0;
  while (at + 30 <= bytes.length && v.getUint32(at, true) === 0x04034b50) {
    const flags = v.getUint16(at + 6, true), method = v.getUint16(at + 8, true), size = v.getUint32(at + 18, true);
    const nl = v.getUint16(at + 26, true), xl = v.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + nl));
    const start = at + 30 + nl + xl;
    if (method !== 0 || (flags & 8)) throw Error('This ZIP was re-compressed. Use the original backup file.');
    files.set(name, bytes.slice(start, start + size));
    at = start + size;
  }
  return files;
}

export async function importFile(file) {
  const isZip = /\.zip$/i.test(file.name) || file.type.includes('zip');
  let records = [];
  if (isZip) {
    const files = readZip(await file.arrayBuffer());
    const meta = files.get('collection.json'); if (!meta) throw Error('No collection.json in that ZIP.');
    const data = JSON.parse(new TextDecoder().decode(meta));
    const type = p => /\.png$/i.test(p) ? 'image/png' : /\.webp$/i.test(p) ? 'image/webp' : 'image/jpeg';
    for (const c of data.coasters || []) {
      const f = files.get(c.front), b = c.back ? files.get(c.back) : null;
      if (!f) continue;
      records.push({ ...c, front: new Blob([f], { type: type(c.front) }), back: b ? new Blob([b], { type: type(c.back) }) : null });
    }
  } else {
    const data = JSON.parse(await file.text());
    for (const c of data.coasters || []) {
      const front = dataUrlToBlob(c.front); if (!front) continue;
      records.push({ ...c, front, back: dataUrlToBlob(c.back) });
    }
  }
  if (!records.length) throw Error('No coasters found in that file.');
  const local = new Map((await all()).map(c => [c.id, c]));
  let added = 0, updated = 0;
  for (const r of records) {
    if (!r.venue) continue;
    r.id ||= newId();
    const lc = local.get(r.id);
    if (lc && lc.updatedAt >= (r.updatedAt || '')) continue;
    await put({ ...clean(r), front: r.front, back: r.back, dirty: true, published: lc?.published });
    lc ? updated++ : added++;
  }
  return { added, updated };
}

/* ---------- export (stored ZIP) ---------- */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function zip(entries) {
  const enc = new TextEncoder(), parts = [], central = []; let offset = 0;
  for (const { name, bytes } of entries) {
    const nb = enc.encode(name), crc = crc32(bytes);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint32(14, crc, true); h.setUint32(18, bytes.length, true); h.setUint32(22, bytes.length, true); h.setUint16(26, nb.length, true);
    parts.push(h, nb, bytes);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint32(16, crc, true); c.setUint32(20, bytes.length, true); c.setUint32(24, bytes.length, true); c.setUint16(28, nb.length, true); c.setUint32(42, offset, true);
    central.push(c, nb);
    offset += 30 + nb.length + bytes.length;
  }
  const size = central.reduce((s, p) => s + p.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, size, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}

export function manifest(list) {
  return list.map(c => ({ ...clean(c), front: photoPath(c, 'front'), back: c.back ? photoPath(c, 'back') : null }));
}

export async function exportZip() {
  const list = await all();
  const entries = [];
  for (const c of list) {
    entries.push({ name: photoPath(c, 'front'), bytes: new Uint8Array(await c.front.arrayBuffer()) });
    if (c.back) entries.push({ name: photoPath(c, 'back'), bytes: new Uint8Array(await c.back.arrayBuffer()) });
  }
  const meta = { format: 'beer-atlas-v2', exportedAt: new Date().toISOString(), coasters: manifest(list) };
  entries.push({ name: 'collection.json', bytes: new TextEncoder().encode(JSON.stringify(meta, null, 2)) });
  return zip(entries);
}

/* ---------- GitHub publishing ---------- */
export async function getPublishConfig() { return (await kvGet('github')) || null; }
export async function setPublishConfig(cfg) { await kvSet('github', cfg); }

function b64(bytes) {
  let s = ''; const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(s);
}
async function gh(cfg, path, opts = {}) {
  const r = await fetch(`https://api.github.com/repos/${cfg.repo}/contents/${path}${opts.method ? '' : `?ref=${encodeURIComponent(cfg.branch || 'main')}`}`, {
    ...opts,
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${cfg.token}`, 'X-GitHub-Api-Version': '2022-11-28', ...(opts.headers || {}) },
  });
  return r;
}
async function ghPut(cfg, path, bytes, message) {
  let sha;
  const head = await gh(cfg, path);
  if (head.ok) sha = (await head.json()).sha; else if (head.status !== 404) throw Error(await ghError(head));
  const r = await gh(cfg, path, { method: 'PUT', body: JSON.stringify({ message, content: b64(bytes), branch: cfg.branch || 'main', ...(sha ? { sha } : {}) }) });
  if (!r.ok) throw Error(await ghError(r));
}
async function ghError(r) {
  if (r.status === 401) return 'GitHub rejected the token. Check it hasn’t expired.';
  if (r.status === 403) return 'That token can’t write to the repo. It needs Contents: read & write.';
  if (r.status === 404) return 'Repository not found. Check the name and that the token covers it.';
  try { return (await r.json()).message || 'GitHub error ' + r.status; } catch { return 'GitHub error ' + r.status; }
}

export async function testPublish(cfg) {
  const r = await fetch(`https://api.github.com/repos/${cfg.repo}`, { headers: { Authorization: `Bearer ${cfg.token}`, Accept: 'application/vnd.github+json' } });
  if (!r.ok) throw Error(await ghError(r));
  const j = await r.json();
  if (!j.permissions?.push) throw Error('That token can read the repo but not write to it.');
  return j;
}

let publishing = null;
export function publish(onStatus) {
  return publishing ||= (async () => {
    try {
      const cfg = await getPublishConfig(); if (!cfg?.token) return { skipped: true };
      const list = await all();
      const tomb = (await kvGet('tombstones')) || [];
      const dirty = list.filter(c => c.dirty);
      if (!dirty.length && !(await kvGet('tombstonesDirty'))) return { nothing: true };
      // read the current published manifest so we never drop coasters added elsewhere
      let remote = { format: 'beer-atlas-v2', coasters: [], deleted: [] };
      const cur = await gh(cfg, 'collection/collection.json');
      if (cur.ok) { const j = await cur.json(); remote = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(j.content.replace(/\n/g, '')), ch => ch.charCodeAt(0)))); }
      else if (cur.status !== 404) throw Error(await ghError(cur));
      const byId = new Map((remote.coasters || []).map(c => [c.id, c]));
      let n = 0;
      for (const c of dirty) {
        onStatus?.(`Publishing ${++n} of ${dirty.length}…`);
        const m = manifest([c])[0];
        const prev = byId.get(c.id);
        if (!c.published || c.published.front !== m.front || c.photoChanged) await ghPut(cfg, 'collection/' + m.front, new Uint8Array(await c.front.arrayBuffer()), `Add photo: ${c.venue}`);
        if (c.back && (!c.published || c.published.back !== m.back || c.photoChanged)) await ghPut(cfg, 'collection/' + m.back, new Uint8Array(await c.back.arrayBuffer()), `Add photo: ${c.venue} (back)`);
        byId.set(c.id, { ...(prev || {}), ...m });
      }
      const deleted = new Set(remote.deleted || []);
      for (const id of tomb) { byId.delete(id); deleted.add(id); }
      const next = { format: 'beer-atlas-v2', updatedAt: new Date().toISOString(), coasters: [...byId.values()].sort((a, b) => (a.date || '').localeCompare(b.date || '')), deleted: [...deleted] };
      onStatus?.('Saving the collection…');
      await ghPut(cfg, 'collection/collection.json', new TextEncoder().encode(JSON.stringify(next, null, 2)), dirty.length === 1 ? `Coaster: ${dirty[0].venue}` : `Update ${dirty.length} coasters`);
      for (const c of dirty) {
        const m = manifest([c])[0];
        const fresh = (await all()).find(x => x.id === c.id);
        if (fresh && fresh.updatedAt === c.updatedAt) await put({ ...fresh, dirty: false, photoChanged: false, published: { front: m.front, back: m.back } });
      }
      await kvSet('tombstonesDirty', false);
      await kvSet('lastPublish', new Date().toISOString());
      return { published: dirty.length };
    } finally { publishing = null; }
  })();
}
