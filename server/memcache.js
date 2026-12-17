// Bounded in-memory caches.
//
// Render's free instance has 512 MB (≈ 256 MB of JavaScript heap). Plain
// Maps used as caches grew without limit while the instance stayed awake
// all day and the server ran out of memory (crashes from 2026-12-16).
//
// BoundedCache is a drop-in Map: same get/set/has/delete/size/entries, plus
//   - maxEntries and maxBytes (rough size of each value, see sizeOf);
//   - least recently used entries go first when either is exceeded;
//   - a value bigger than maxItemBytes isn't stored at all;
//   - entries whose value has an expiry time (expiresAt / exp, ms) are
//     removed by a sweep every 5 minutes, not only when read again.
// Every cache registers itself, so memoryReport() can log what holds memory.

const REGISTRY = new Set();

// Rough heap size: strings count 2 bytes/char (V8 may store them as UTF-16),
// Buffers their length, anything else its JSON length.
export function sizeOf(v) {
  if (v == null) return 16;
  if (typeof v === "string") return 2 * v.length + 16;
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return v.byteLength + 64;
  if (typeof v !== "object") return 16;
  let n = 64;
  for (const k of ["body", "value", "val", "result"]) {
    const x = v[k];
    if (typeof x === "string" || Buffer.isBuffer(x) || x instanceof Uint8Array) n += sizeOf(x) - 16;
  }
  if (n > 64) return n;
  try { return 2 * JSON.stringify(v).length + 64; } catch { return 1024; }
}

export class BoundedCache extends Map {
  constructor({ name, maxEntries = 1000, maxBytes = 16 * 1024 * 1024, maxItemBytes } = {}) {
    super();
    this.name = name || "cache";
    this.maxEntries = maxEntries;
    this.maxBytes = maxBytes;
    this.maxItemBytes = maxItemBytes || Math.floor(maxBytes / 8);
    this.bytes = 0;
    this._sizes = new Map();
    REGISTRY.add(this);
  }

  get(key) {
    if (!super.has(key)) return undefined;
    const v = super.get(key);
    // Mark as recently used: Maps keep insertion order, oldest first.
    super.delete(key);
    super.set(key, v);
    return v;
  }

  set(key, value) {
    if (this._sizes === undefined) return super.set(key, value); // during super() construction
    this.delete(key);
    const size = sizeOf(value);
    if (size > this.maxItemBytes) return this; // too big to be worth keeping
    super.set(key, value);
    this._sizes.set(key, size);
    this.bytes += size;
    while (super.size > this.maxEntries || this.bytes > this.maxBytes) {
      const oldest = super.keys().next().value;
      if (oldest === undefined) break;
      this.delete(oldest);
    }
    return this;
  }

  delete(key) {
    if (this._sizes && this._sizes.has(key)) {
      this.bytes -= this._sizes.get(key);
      this._sizes.delete(key);
    }
    return super.delete(key);
  }

  clear() {
    super.clear();
    if (this._sizes) this._sizes.clear();
    this.bytes = 0;
  }

  sweep(now = Date.now()) {
    for (const [k, v] of super.entries()) {
      const exp = v && typeof v === "object" ? (v.expiresAt ?? v.exp) : undefined;
      if (typeof exp === "number" && exp <= now) this.delete(k);
    }
  }
}

setInterval(() => {
  const now = Date.now();
  for (const c of REGISTRY) c.sweep(now);
}, 5 * 60 * 1000).unref();

export function memoryReport() {
  const m = process.memoryUsage();
  const mb = (n) => (n / 1048576).toFixed(0);
  const caches = [...REGISTRY]
    .filter((c) => c.size)
    .map((c) => `${c.name}=${c.size}/${mb(c.bytes)}MB`)
    .join(" ");
  return `memory rss=${mb(m.rss)}MB heap=${mb(m.heapUsed)}/${mb(m.heapTotal)}MB ext=${mb(m.external)}MB ${caches}`;
}
