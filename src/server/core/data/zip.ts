import { once } from "node:events";
import type { Writable } from "node:stream";
import { finished } from "node:stream/promises";
import { crc32, createDeflateRaw } from "node:zlib";

/**
 * A small streaming ZIP writer (deflate, UTF-8 names, sizes in a data descriptor after each
 * entry), so a school's export never has to sit in memory. No ZIP64: an archive over 4 GB or
 * 65,535 entries is refused rather than written broken.
 */
const MAX32 = 0xffffffff;

type Entry = { name: Buffer; crc: number; csize: number; usize: number; offset: number; time: number; date: number };
type Source = AsyncIterable<Buffer | string | Uint8Array> | Buffer | string;

function dosTime(d: Date) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((Math.max(d.getFullYear(), 1980) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

async function* chunks(src: Source) {
  if (typeof src === "string" || Buffer.isBuffer(src)) {
    yield Buffer.from(src);
    return;
  }
  for await (const c of src) yield typeof c === "string" ? Buffer.from(c) : Buffer.from(c.buffer, c.byteOffset, c.byteLength);
}

export class ZipWriter {
  private entries: Entry[] = [];
  private offset = 0;

  constructor(private out: Writable) {}

  /** Bytes written so far. */
  get size() {
    return this.offset;
  }

  private async put(buf: Buffer) {
    this.offset += buf.length;
    if (this.offset > MAX32) throw new Error("The export is larger than 4 GB");
    if (!this.out.write(buf)) await once(this.out, "drain");
  }

  async add(name: string, src: Source, when = new Date()) {
    if (this.entries.length >= 0xffff) throw new Error("The export has too many files");
    const nameBuf = Buffer.from(name, "utf8");
    const { time, date } = dosTime(when);
    const offset = this.offset;
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4); // version needed
    head.writeUInt16LE(0x0808, 6); // sizes follow the data; UTF-8 name
    head.writeUInt16LE(8, 8); // deflate
    head.writeUInt16LE(time, 10);
    head.writeUInt16LE(date, 12);
    head.writeUInt16LE(nameBuf.length, 26);
    await this.put(head);
    await this.put(nameBuf);

    let crc = 0;
    let usize = 0;
    let csize = 0;
    const deflate = createDeflateRaw({ level: 6 });
    const drain = (async () => {
      for await (const c of deflate) {
        csize += (c as Buffer).length;
        await this.put(c as Buffer);
      }
    })();
    try {
      for await (const c of chunks(src)) {
        crc = crc32(c, crc);
        usize += c.length;
        if (usize > MAX32) throw new Error("A file in the export is larger than 4 GB");
        if (!deflate.write(c)) await once(deflate, "drain");
      }
    } catch (e) {
      deflate.destroy();
      await drain.catch(() => undefined);
      throw e;
    }
    deflate.end();
    await drain;

    const desc = Buffer.alloc(16);
    desc.writeUInt32LE(0x08074b50, 0);
    desc.writeUInt32LE(crc >>> 0, 4);
    desc.writeUInt32LE(csize, 8);
    desc.writeUInt32LE(usize, 12);
    await this.put(desc);
    this.entries.push({ name: nameBuf, crc: crc >>> 0, csize, usize, offset, time, date });
  }

  /** Writes the central directory and closes the output. */
  async finish() {
    const start = this.offset;
    for (const e of this.entries) {
      const h = Buffer.alloc(46);
      h.writeUInt32LE(0x02014b50, 0);
      h.writeUInt16LE(0x031e, 4); // made by: Unix, 3.0
      h.writeUInt16LE(20, 6);
      h.writeUInt16LE(0x0808, 8);
      h.writeUInt16LE(8, 10);
      h.writeUInt16LE(e.time, 12);
      h.writeUInt16LE(e.date, 14);
      h.writeUInt32LE(e.crc, 16);
      h.writeUInt32LE(e.csize, 20);
      h.writeUInt32LE(e.usize, 24);
      h.writeUInt16LE(e.name.length, 28);
      h.writeUInt32LE((0o100644 << 16) >>> 0, 38); // -rw-r--r--
      h.writeUInt32LE(e.offset, 42);
      await this.put(h);
      await this.put(e.name);
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(this.entries.length, 8);
    end.writeUInt16LE(this.entries.length, 10);
    end.writeUInt32LE(this.offset - start, 12);
    end.writeUInt32LE(start, 16);
    await this.put(end);
    this.out.end();
    await finished(this.out);
  }
}
