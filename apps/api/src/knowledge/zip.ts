import { promisify } from 'node:util';
import { crc32, deflateRaw, inflateRaw } from 'node:zlib';

// A zip of text files needs little: this reads and writes just that, and never touches the disk.
const inflate = promisify(inflateRaw) as (
  data: Buffer,
  options: { maxOutputLength: number },
) => Promise<Buffer>;
const deflate = promisify(deflateRaw) as (data: Buffer) => Promise<Buffer>;

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const UTF8 = 0x0800;

export class ZipError extends Error {}
export interface ZipFile {
  name: string;
  data: Buffer;
}

/**
 * Reads the files that `wanted` accepts. Sizes written in the archive are not trusted: `maxBytes` limits what
 * really comes out, all files together, so a small archive cannot fill the memory.
 */
export async function readZip(
  zip: Buffer,
  limits: { maxBytes: number; maxFiles: number },
  wanted: (name: string) => boolean = () => true,
): Promise<ZipFile[]> {
  // The end record is followed by a comment of at most 65,535 bytes.
  let end = zip.length - 22;
  const first = Math.max(0, end - 0xffff);
  while (end >= first && zip.readUInt32LE(end) !== END) end--;
  if (end < first) throw new ZipError('This is not a zip file');
  const count = zip.readUInt16LE(end + 10);
  if (count > limits.maxFiles) throw new ZipError(`More than ${limits.maxFiles} files in this zip`);

  const files: ZipFile[] = [];
  let left = limits.maxBytes;
  let at = zip.readUInt32LE(end + 16);
  try {
    for (let i = 0; i < count; i++) {
      if (zip.readUInt32LE(at) !== CENTRAL) throw new ZipError('This zip is damaged');
      const flags = zip.readUInt16LE(at + 8);
      const method = zip.readUInt16LE(at + 10);
      const crc = zip.readUInt32LE(at + 16);
      const size = zip.readUInt32LE(at + 20);
      const nameLength = zip.readUInt16LE(at + 28);
      const local = zip.readUInt32LE(at + 42);
      const name = decodeName(zip.subarray(at + 46, at + 46 + nameLength), !!(flags & UTF8));
      at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
      if (name.endsWith('/') || !wanted(name)) continue;
      if (flags & 1) throw new ZipError('This zip has a password');
      if (zip.readUInt32LE(local) !== LOCAL) throw new ZipError('This zip is damaged');
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const packed = zip.subarray(start, start + size);
      let data: Buffer;
      if (method === 0) data = packed;
      else if (method === 8) data = await inflate(packed, { maxOutputLength: Math.max(1, left) });
      else throw new ZipError('This zip uses a compression we cannot read');
      left -= data.length;
      if (left < 0) throw tooLarge();
      if (crc32(data) !== crc) throw new ZipError('This zip is damaged');
      files.push({ name, data });
    }
  } catch (error) {
    if (error instanceof ZipError) throw error;
    if ((error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE') throw tooLarge();
    throw new ZipError('This zip is damaged');
  }
  return files;
}
const tooLarge = () => new ZipError('This zip holds too much text');

/** Old Windows tools write names in the alphabet of the machine, without saying which one. */
function decodeName(bytes: Buffer, utf8: boolean): string {
  try {
    return new TextDecoder('utf-8', { fatal: !utf8 }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

export async function writeZip(files: { name: string; text: string | Buffer; at: Date }[]): Promise<Buffer> {
  const body: Buffer[] = [];
  const index: Buffer[] = [];
  let offset = 0;
  for (const { name, text, at } of files) {
    const path = Buffer.from(name);
    const raw = Buffer.from(text);
    const packed = await deflate(raw);
    // What both headers say about the file, from "version needed" to "length of the extra field".
    const about = Buffer.alloc(26);
    about.writeUInt16LE(20, 0);
    about.writeUInt16LE(UTF8, 2);
    about.writeUInt16LE(8, 4);
    about.writeUInt16LE((at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | (at.getUTCSeconds() >> 1), 6);
    about.writeUInt16LE(
      ((at.getUTCFullYear() - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate(),
      8,
    );
    about.writeUInt32LE(crc32(raw), 10);
    about.writeUInt32LE(packed.length, 14);
    about.writeUInt32LE(raw.length, 18);
    about.writeUInt16LE(path.length, 22);
    const local = Buffer.concat([uint32(LOCAL), about, path, packed]);
    const made = Buffer.from([20, 0]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    index.push(Buffer.concat([uint32(CENTRAL), made, about, tail, path]));
    body.push(local);
    offset += local.length;
  }
  const central = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(END, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...body, central, end]);
}
const uint32 = (value: number) => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(value);
  return bytes;
};
