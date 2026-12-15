'use strict';
// Minimal binary property list (bplist00) reader and writer.

class Real {
  constructor(value) { this.value = value; }
}

function readSizedInt(buf, offset, size) {
  let v = 0;
  for (let i = 0; i < size; i++) v = v * 256 + buf[offset + i];
  return v;
}

function parse(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 40 || buf.toString('latin1', 0, 8) !== 'bplist00') {
    throw new Error('Not a binary plist');
  }
  const t = buf.length - 32;
  const offsetSize = buf[t + 6];
  const refSize = buf[t + 7];
  const numObjects = Number(buf.readBigUInt64BE(t + 8));
  const top = Number(buf.readBigUInt64BE(t + 16));
  const tableOffset = Number(buf.readBigUInt64BE(t + 24));
  const offsets = new Array(numObjects);
  for (let i = 0; i < numObjects; i++) offsets[i] = readSizedInt(buf, tableOffset + i * offsetSize, offsetSize);

  const depthGuard = new Set();
  function lengthAt(info, pos) {
    if (info !== 0x0f) return { length: info, start: pos + 1 };
    const marker = buf[pos + 1];
    const size = 1 << (marker & 0x0f);
    return { length: readSizedInt(buf, pos + 2, size), start: pos + 2 + size };
  }
  function readObject(index) {
    if (index >= numObjects) throw new Error('bplist reference out of range');
    if (depthGuard.has(index)) throw new Error('bplist cycle');
    const pos = offsets[index];
    const marker = buf[pos];
    const type = marker >> 4;
    const info = marker & 0x0f;
    switch (type) {
      case 0x0:
        if (info === 0x8) return false;
        if (info === 0x9) return true;
        return null;
      case 0x1: {
        const size = 1 << info;
        if (size === 8) {
          const v = buf.readBigInt64BE(pos + 1);
          return (v >= BigInt(Number.MIN_SAFE_INTEGER) && v <= BigInt(Number.MAX_SAFE_INTEGER)) ? Number(v) : v;
        }
        if (size === 16) return buf.readBigUInt64BE(pos + 9);
        return readSizedInt(buf, pos + 1, size);
      }
      case 0x2:
        return info === 2 ? buf.readFloatBE(pos + 1) : buf.readDoubleBE(pos + 1);
      case 0x3:
        return new Date((buf.readDoubleBE(pos + 1) + 978307200) * 1000);
      case 0x4: {
        const { length, start } = lengthAt(info, pos);
        return Buffer.from(buf.subarray(start, start + length));
      }
      case 0x5: {
        const { length, start } = lengthAt(info, pos);
        return buf.toString('latin1', start, start + length);
      }
      case 0x6: {
        const { length, start } = lengthAt(info, pos);
        const s = Buffer.from(buf.subarray(start, start + length * 2));
        s.swap16();
        return s.toString('utf16le');
      }
      case 0x8:
        return { UID: readSizedInt(buf, pos + 1, info + 1) };
      case 0xa: {
        const { length, start } = lengthAt(info, pos);
        depthGuard.add(index);
        const arr = [];
        for (let i = 0; i < length; i++) arr.push(readObject(readSizedInt(buf, start + i * refSize, refSize)));
        depthGuard.delete(index);
        return arr;
      }
      case 0xd: {
        const { length, start } = lengthAt(info, pos);
        depthGuard.add(index);
        const obj = {};
        for (let i = 0; i < length; i++) {
          const key = readObject(readSizedInt(buf, start + i * refSize, refSize));
          obj[String(key)] = readObject(readSizedInt(buf, start + (length + i) * refSize, refSize));
        }
        depthGuard.delete(index);
        return obj;
      }
      default:
        throw new Error('Unsupported bplist marker 0x' + marker.toString(16));
    }
  }
  return readObject(top);
}

function build(root) {
  const objects = [];
  function flatten(value) {
    const index = objects.length;
    const entry = { value, refs: null };
    objects.push(entry);
    if (Array.isArray(value)) {
      entry.refs = value.map(flatten);
    } else if (value && typeof value === 'object' && !Buffer.isBuffer(value) && !(value instanceof Real) && !(value instanceof Date)) {
      const keys = Object.keys(value).filter((k) => value[k] !== undefined);
      entry.keys = keys.map((k) => flatten(k));
      entry.refs = keys.map((k) => flatten(value[k]));
    }
    return index;
  }
  flatten(root);
  const refSize = objects.length < 256 ? 1 : objects.length < 65536 ? 2 : 4;

  function lengthHeader(type, length) {
    if (length < 15) return Buffer.from([(type << 4) | length]);
    return Buffer.concat([Buffer.from([(type << 4) | 0x0f]), encodeInt(length)]);
  }
  function encodeInt(v) {
    if (typeof v === 'bigint') {
      const b = Buffer.alloc(9); b[0] = 0x13; b.writeBigInt64BE(BigInt.asIntN(64, v), 1); return b;
    }
    if (v >= 0 && v < 0x100) return Buffer.from([0x10, v]);
    if (v >= 0 && v < 0x10000) { const b = Buffer.alloc(3); b[0] = 0x11; b.writeUInt16BE(v, 1); return b; }
    if (v >= 0 && v < 0x100000000) { const b = Buffer.alloc(5); b[0] = 0x12; b.writeUInt32BE(v, 1); return b; }
    const b = Buffer.alloc(9); b[0] = 0x13; b.writeBigInt64BE(BigInt(v), 1); return b;
  }
  function refs(list) {
    const b = Buffer.alloc(list.length * refSize);
    list.forEach((r, i) => b.writeUIntBE(r, i * refSize, refSize));
    return b;
  }
  function encode(entry) {
    const v = entry.value;
    if (v === null || v === undefined) return Buffer.from([0x00]);
    if (v === false) return Buffer.from([0x08]);
    if (v === true) return Buffer.from([0x09]);
    if (typeof v === 'bigint') return encodeInt(v);
    if (typeof v === 'number') {
      if (Number.isInteger(v)) return encodeInt(v);
      const b = Buffer.alloc(9); b[0] = 0x23; b.writeDoubleBE(v, 1); return b;
    }
    if (v instanceof Real) { const b = Buffer.alloc(9); b[0] = 0x23; b.writeDoubleBE(v.value, 1); return b; }
    if (v instanceof Date) { const b = Buffer.alloc(9); b[0] = 0x33; b.writeDoubleBE(v.getTime() / 1000 - 978307200, 1); return b; }
    if (Buffer.isBuffer(v)) return Buffer.concat([lengthHeader(0x4, v.length), v]);
    if (typeof v === 'string') {
      // eslint-disable-next-line no-control-regex
      if (/^[\x00-\x7f]*$/.test(v)) return Buffer.concat([lengthHeader(0x5, v.length), Buffer.from(v, 'latin1')]);
      const u = Buffer.from(v, 'utf16le'); u.swap16();
      return Buffer.concat([lengthHeader(0x6, u.length / 2), u]);
    }
    if (Array.isArray(v)) return Buffer.concat([lengthHeader(0xa, entry.refs.length), refs(entry.refs)]);
    return Buffer.concat([lengthHeader(0xd, entry.refs.length), refs(entry.keys), refs(entry.refs)]);
  }

  const chunks = [Buffer.from('bplist00', 'latin1')];
  const offsets = [];
  let pos = 8;
  for (const entry of objects) {
    const b = encode(entry);
    offsets.push(pos);
    chunks.push(b);
    pos += b.length;
  }
  const tableOffset = pos;
  const offsetSize = tableOffset < 256 ? 1 : tableOffset < 65536 ? 2 : 4;
  const table = Buffer.alloc(offsets.length * offsetSize);
  offsets.forEach((o, i) => table.writeUIntBE(o, i * offsetSize, offsetSize));
  chunks.push(table);
  const trailer = Buffer.alloc(32);
  trailer[6] = offsetSize;
  trailer[7] = refSize;
  trailer.writeBigUInt64BE(BigInt(objects.length), 8);
  trailer.writeBigUInt64BE(0n, 16);
  trailer.writeBigUInt64BE(BigInt(tableOffset), 24);
  chunks.push(trailer);
  return Buffer.concat(chunks);
}

module.exports = { parse, build, Real };
