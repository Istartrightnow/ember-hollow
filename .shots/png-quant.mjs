// Re-encodes a Chrome PNG frame as a palette PNG small enough for the entry's screenshot cap.
// Keeps screenshots under 256 KiB for the dossier gate.
// Usage: node .shots/png-quant.mjs <in.png> <out.png> [maxColors]
//
// The frame is decoded (8-bit RGB or RGBA, non-interlaced), histogrammed on a 6-bit colour
// cube, reduced by median cut to at most `maxColors` boxes, and written back as an indexed
// PNG with no dithering: a dither bands the soft fog worse than flat quantising does.
// Six bits per channel (rather than five) keeps the dark gradients of the hollow smooth.
import { readFileSync, writeFileSync } from 'node:fs';
import { constants, deflateSync, inflateSync } from 'node:zlib';

const [, , inPath, outPath, colorsArg] = process.argv;
const MAX_COLORS = Number(colorsArg ?? 256);

/** Decode a Chrome PNG to width, height and packed RGB bytes. */
function decodePng(src) {
  if (src.readUInt32BE(0) !== 0x89504e47) throw new Error('not a png');

  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idat = [];

  while (pos < src.length) {
    const len = src.readUInt32BE(pos);
    const type = src.toString('ascii', pos + 4, pos + 8);
    const data = src.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    pos += 12 + len;
  }

  if (bitDepth !== 8 || interlace !== 0 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(`unsupported png: depth ${bitDepth} type ${colorType} interlace ${interlace}`);
  }

  const bpp = colorType === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  const px = Buffer.alloc(width * height * 3);

  // PNG filters work on the row already reconstructed to the left and the row above.
  const paeth = (a, b, c) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };

  let prevRow = null;
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const row = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    const prev = prevRow;

    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? row[i - bpp] : 0;
      const b = prev ? prev[i] : 0;
      const c = prev && i >= bpp ? prev[i - bpp] : 0;
      if (filter === 1) row[i] = (row[i] + a) & 255;
      else if (filter === 2) row[i] = (row[i] + b) & 255;
      else if (filter === 3) row[i] = (row[i] + ((a + b) >> 1)) & 255;
      else if (filter === 4) row[i] = (row[i] + paeth(a, b, c)) & 255;
      else if (filter !== 0) throw new Error(`bad filter ${filter}`);
    }

    for (let x = 0; x < width; x++) {
      const s = x * bpp;
      const d = (y * width + x) * 3;
      px[d] = row[s];
      px[d + 1] = row[s + 1];
      px[d + 2] = row[s + 2];
    }
    prevRow = row;
  }

  return { width, height, px };
}

/** Median-cut palette: reduce the populated 5-bit bins to at most MAX_COLORS boxes. */
function buildPalette(px, width, height) {
  const BINS = 1 << 18; // 6 bits each for red, green and blue
  const counts = new Uint32Array(BINS);
  const sumR = new Float64Array(BINS);
  const sumG = new Float64Array(BINS);
  const sumB = new Float64Array(BINS);

  for (let i = 0; i < width * height; i++) {
    const r = px[i * 3];
    const g = px[i * 3 + 1];
    const b = px[i * 3 + 2];
    const k = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    counts[k]++;
    sumR[k] += r;
    sumG[k] += g;
    sumB[k] += b;
  }

  const bins = [];
  for (let k = 0; k < BINS; k++) if (counts[k]) bins.push(k);

  let boxes = [bins];
  if (bins.length <= MAX_COLORS) {
    boxes = bins.map((b) => [b]);
  } else {
    while (boxes.length < MAX_COLORS) {
      // Split the box with the widest colour range on its widest axis.
      let best = null;
      for (const box of boxes) {
        if (box.length < 2) continue;
        let rmin = 63, rmax = 0, gmin = 63, gmax = 0, bmin = 63, bmax = 0;
        for (const k of box) {
          const r = k >> 12, g = (k >> 6) & 63, b = k & 63;
          if (r < rmin) rmin = r;
          if (r > rmax) rmax = r;
          if (g < gmin) gmin = g;
          if (g > gmax) gmax = g;
          if (b < bmin) bmin = b;
          if (b > bmax) bmax = b;
        }
        const range = Math.max(rmax - rmin, gmax - gmin, bmax - bmin);
        if (!best || range > best.range) {
          best = { box, range, rmax, rmin, gmax, gmin, bmax, bmin };
        }
      }
      if (!best) break;

      const { box, rmax: rr, rmin: rl, gmax: gr, gmin: gl, bmax: br, bmin: bl } = best;
      const axis =
        rr - rl >= gr - gl && rr - rl >= br - bl ? 0 : gr - gl >= br - bl ? 1 : 2;
      const channel = (k) => (axis === 0 ? k >> 12 : axis === 1 ? (k >> 6) & 63 : k & 63);
      box.sort((a, b) => channel(a) - channel(b));

      // Cut where half the box's pixels are behind us.
      let total = 0;
      for (const k of box) total += counts[k];
      let acc = 0;
      let cut = 1;
      for (let i = 0; i < box.length - 1; i++) {
        acc += counts[box[i]];
        if (acc * 2 >= total) {
          cut = i + 1;
          break;
        }
        cut = i + 2;
      }
      boxes.splice(boxes.indexOf(box), 1, box.slice(0, cut), box.slice(cut));
    }
  }

  // The palette entry for each box is the weighted mean of its bins.
  const palette = new Uint8Array(boxes.length * 3);
  boxes.forEach((box, idx) => {
    let n = 0, r = 0, g = 0, b = 0;
    for (const k of box) {
      n += counts[k];
      r += sumR[k];
      g += sumG[k];
      b += sumB[k];
    }
    palette[idx * 3] = Math.round(r / n);
    palette[idx * 3 + 1] = Math.round(g / n);
    palette[idx * 3 + 2] = Math.round(b / n);
  });

  return { palette, boxes };
}

const crcTable = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function pngChunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  let crc = -1;
  for (const byte of Buffer.concat([Buffer.from(type, 'ascii'), data])) {
    crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  }
  const tail = Buffer.alloc(4);
  tail.writeInt32BE((crc ^ -1) | 0, 0);
  return Buffer.concat([head, data, tail]);
}

const { width, height, px } = decodePng(readFileSync(inPath));
const { palette, boxes } = buildPalette(px, width, height);

// Map every pixel to its nearest palette entry. The cache is keyed on the same 6-bit cube.
const cache = new Int16Array(1 << 18).fill(-1);
const nearest = (r, g, b) => {
  const k = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
  if (cache[k] >= 0) return cache[k];
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < boxes.length; i++) {
    const dr = r - palette[i * 3];
    const dg = g - palette[i * 3 + 1];
    const db = b - palette[i * 3 + 2];
    const d = dr * dr * 2 + dg * dg * 4 + db * db;
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  cache[k] = bestIdx;
  return bestIdx;
};

const indexed = Buffer.alloc(width * height);
for (let i = 0; i < width * height; i++) {
  indexed[i] = nearest(px[i * 3], px[i * 3 + 1], px[i * 3 + 2]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(width, 0);
ihdr.writeUInt32BE(height, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 3; // colour type: indexed

// One filter byte (0: none) at the start of each scanline.
const scan = Buffer.alloc(height * (width + 1));
for (let y = 0; y < height; y++) {
  indexed.copy(scan, y * (width + 1) + 1, y * width, (y + 1) * width);
}

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  pngChunk('IHDR', ihdr),
  pngChunk('PLTE', Buffer.from(palette)),
  pngChunk('IDAT', deflateSync(scan, { level: 9, memLevel: 9, strategy: constants.Z_DEFAULT_STRATEGY })),
  pngChunk('IEND', Buffer.alloc(0)),
]);

writeFileSync(outPath, png);
console.log(`${outPath}: ${width}x${height}, ${boxes.length} colors, ${(png.length / 1024).toFixed(1)} KiB`);
