// The smallest MP4 file that every browser plays: one H.264 track, constant frame rate, index before the pictures so
// playback starts before the file has arrived. Boxes per ISO/IEC 14496-12 and 14496-15.
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16 = (n) => [(n >>> 8) & 255, n & 255];
const text = (s) => [...s].map((c) => c.charCodeAt(0));
const join = (parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const box = (type, ...parts) => {
  const body = join(parts);
  return join([u32(body.length + 8), text(type), body]);
};
const UNIT = [u32(0x10000), u32(0), u32(0), u32(0), u32(0x10000), u32(0), u32(0), u32(0), u32(0x40000000)].flat();
const PRIMARIES = {bt709: 1, bt470bg: 5, smpte170m: 6};
const TRANSFER = {bt709: 1, smpte170m: 6, 'iec61966-2-1': 13};
const MATRIX = {rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6};

export function mp4({chunks, w, h, fps, avcC, color}) {
  const scale = fps * 512;
  const dur = chunks.length * 512;
  const colr = box('colr', text('nclx'), u16(PRIMARIES[color?.primaries] ?? 1), u16(TRANSFER[color?.transfer] ?? 1), u16(MATRIX[color?.matrix] ?? 1), [color?.fullRange ? 128 : 0]);
  const avc1 = box('avc1', [0, 0, 0, 0, 0, 0], u16(1), new Uint8Array(16), u16(w), u16(h), u32(0x480000), u32(0x480000), u32(0), u16(1), new Uint8Array(32), u16(24), u16(0xffff), box('avcC', avcC), colr);
  const keys = chunks.flatMap((c, i) => (c.key ? u32(i + 1) : []));
  const ftyp = box('ftyp', text('isom'), u32(512), text('isomiso2avc1mp41'));
  const moov = (at) => box('moov',
    box('mvhd', u32(0), u32(0), u32(0), u32(scale), u32(dur), u32(0x10000), u16(0x100), new Uint8Array(10), UNIT, new Uint8Array(24), u32(2)),
    box('trak',
      box('tkhd', u32(3), u32(0), u32(0), u32(1), u32(0), u32(dur), new Uint8Array(8), u16(0), u16(0), u16(0), u16(0), UNIT, u32(w << 16), u32(h << 16)),
      box('mdia',
        box('mdhd', u32(0), u32(0), u32(0), u32(scale), u32(dur), u16(0x55c4), u16(0)),
        box('hdlr', u32(0), u32(0), text('vide'), new Uint8Array(12), text('video'), [0]),
        box('minf',
          box('vmhd', u32(1), new Uint8Array(8)),
          box('dinf', box('dref', u32(0), u32(1), box('url ', u32(1)))),
          box('stbl',
            box('stsd', u32(0), u32(1), avc1),
            box('stts', u32(0), u32(1), u32(chunks.length), u32(512)),
            box('stss', u32(0), u32(keys.length / 4), keys),
            box('stsc', u32(0), u32(1), u32(1), u32(chunks.length), u32(1)),
            box('stsz', u32(0), u32(0), u32(chunks.length), chunks.flatMap((c) => u32(c.data.length))),
            box('stco', u32(0), u32(1), u32(at)))))));
  const head = ftyp.length + moov(0).length + 8;
  return join([ftyp, moov(head), box('mdat', ...chunks.map((c) => c.data))]);
}
