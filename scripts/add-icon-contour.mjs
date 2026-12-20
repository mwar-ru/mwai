import fs from 'node:fs';
import zlib from 'node:zlib';

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePngToRgba(buf) {
  if (!buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('Not a PNG file');
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idatParts = [];

  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const data = buf.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;

    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'IDAT') {
      idatParts.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }

  if (bitDepth !== 8 || interlace !== 0 || ![0, 2, 4, 6].includes(colorType)) {
    return null; // Unsupported PNG layout (e.g. indexed/interlaced/16-bit) — leave untouched
  }

  const bppMap = { 0: 1, 2: 3, 4: 2, 6: 4 };
  const bpp = bppMap[colorType];
  const stride = width * bpp;
  const inflated = zlib.inflateSync(Buffer.concat(idatParts));
  const raw = Buffer.alloc(height * stride);

  for (let y = 0; y < height; y++) {
    const filter = inflated[y * (stride + 1)];
    const srcOff = y * (stride + 1) + 1;
    const dstOff = y * stride;
    const prevOff = (y - 1) * stride;

    for (let x = 0; x < stride; x++) {
      const val = inflated[srcOff + x];
      const left = x >= bpp ? raw[dstOff + x - bpp] : 0;
      const up = y > 0 ? raw[prevOff + x] : 0;
      const upLeft = y > 0 && x >= bpp ? raw[prevOff + x - bpp] : 0;

      let outVal = val;
      if (filter === 1) outVal = (val + left) & 0xff;
      else if (filter === 2) outVal = (val + up) & 0xff;
      else if (filter === 3) outVal = (val + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) outVal = (val + paethPredictor(left, up, upLeft)) & 0xff;

      raw[dstOff + x] = outVal;
    }
  }

  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const s = i * bpp;
    const d = i * 4;
    if (colorType === 6) {
      rgba[d] = raw[s];
      rgba[d + 1] = raw[s + 1];
      rgba[d + 2] = raw[s + 2];
      rgba[d + 3] = raw[s + 3];
    } else if (colorType === 2) {
      rgba[d] = raw[s];
      rgba[d + 1] = raw[s + 1];
      rgba[d + 2] = raw[s + 2];
      rgba[d + 3] = 255;
    } else if (colorType === 4) {
      rgba[d] = rgba[d + 1] = rgba[d + 2] = raw[s];
      rgba[d + 3] = raw[s + 1];
    } else if (colorType === 0) {
      rgba[d] = rgba[d + 1] = rgba[d + 2] = raw[s];
      rgba[d + 3] = 255;
    }
  }

  return { width, height, rgba };
}

function encodeRgbaToPng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // Filter type 0 (None)
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    PNG_SIGNATURE,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Adds a thin bright magenta contour strictly OUTSIDE/BEHIND the real alpha silhouette
 * of an icon PNG without redrawing, cropping, or modifying a single opaque pixel.
 * Fades rapidly outward to full transparency.
 */
export function addMagentaAlphaContour(rgba, width, height) {
  let transparentCount = 0;
  let opaqueCount = 0;
  const total = width * height;
  for (let i = 0; i < total; i++) {
    const a = rgba[i * 4 + 3];
    if (a < 24) transparentCount++;
    else if (a > 120) opaqueCount++;
  }

  // If the icon has no real transparent silhouette, leave every pixel untouched
  if (transparentCount < total * 0.01 || opaqueCount < total * 0.01) {
    return { applied: false, rgba: Buffer.from(rgba) };
  }

  // Two-pass Chamfer distance transform (3-4-3 approximation scaled by 1/3 -> crisp Euclidean contour)
  const INF = 1e9;
  const dist = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    dist[i] = rgba[i * 4 + 3] >= 64 ? 0 : INF;
  }

  const DIAG = Math.SQRT2;
  // Forward pass
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const idx = row + x;
      let d = dist[idx];
      if (d === 0) continue;
      if (x > 0 && dist[idx - 1] + 1 < d) d = dist[idx - 1] + 1;
      if (y > 0) {
        const up = idx - width;
        if (dist[up] + 1 < d) d = dist[up] + 1;
        if (x > 0 && dist[up - 1] + DIAG < d) d = dist[up - 1] + DIAG;
        if (x < width - 1 && dist[up + 1] + DIAG < d) d = dist[up + 1] + DIAG;
      }
      dist[idx] = d;
    }
  }
  // Backward pass
  for (let y = height - 1; y >= 0; y--) {
    const row = y * width;
    for (let x = width - 1; x >= 0; x--) {
      const idx = row + x;
      let d = dist[idx];
      if (d === 0) continue;
      if (x < width - 1 && dist[idx + 1] + 1 < d) d = dist[idx + 1] + 1;
      if (y < height - 1) {
        const dn = idx + width;
        if (dist[dn] + 1 < d) d = dist[dn] + 1;
        if (x < width - 1 && dist[dn + 1] + DIAG < d) d = dist[dn + 1] + DIAG;
        if (x > 0 && dist[dn - 1] + DIAG < d) d = dist[dn - 1] + DIAG;
      }
      dist[idx] = d;
    }
  }

  // Scale rim width proportionally to icon dimensions (tuned so even 16x16 tray stays visibly outlined)
  const scale = Math.max(width, height) / 1024;
  const crispEnd = 16 * scale;
  const fadeSigma = 16 * scale;
  const maxDist = 78 * scale;

  const out = Buffer.from(rgba);
  for (let i = 0; i < total; i++) {
    const d = dist[i];
    if (d <= 0 || d > maxDist) continue;

    let rimA = 0;
    if (d <= crispEnd) {
      rimA = 0.96 - (d / crispEnd) * 0.14;
    } else {
      rimA = 0.82 * Math.exp(-(d - crispEnd) / fadeSigma);
    }
    if (rimA < 0.004) continue;

    // Vivid neon magenta (#FF14E6) with tiny hot highlight right on the boundary
    const hot = d <= 5 * scale ? (1 - d / (5 * scale)) * 0.25 : 0;
    const rr = 255;
    const rg = Math.round(20 + hot * 120);
    const rb = Math.round(230 + hot * 25);

    const p = i * 4;
    const sa = out[p + 3] / 255; // original icon pixel alpha (0..1)
    const da = rimA; // magenta contour placed STRICTLY BEHIND original pixel (Porter-Duff dst-over)

    const outA = sa + da * (1 - sa);
    if (outA <= 0) continue;

    const r = (out[p] * sa + rr * da * (1 - sa)) / outA;
    const g = (out[p + 1] * sa + rg * da * (1 - sa)) / outA;
    const b = (out[p + 2] * sa + rb * da * (1 - sa)) / outA;

    out[p] = Math.round(r);
    out[p + 1] = Math.round(g);
    out[p + 2] = Math.round(b);
    out[p + 3] = Math.round(Math.min(1, outA) * 255);
  }

  return { applied: true, rgba: out };
}

function main() {
  const inputPath = process.argv[2];
  const outputPath = process.argv[3];
  if (!inputPath || !outputPath) {
    console.error('Usage: node scripts/add-icon-contour.mjs <input.png> <output.png>');
    process.exit(1);
  }
  const inputBuf = fs.readFileSync(inputPath);
  const decoded = decodePngToRgba(inputBuf);
  if (!decoded) {
    fs.copyFileSync(inputPath, outputPath);
    console.log(`add-icon-contour: unsupported PNG format, copied ${inputPath} untouched.`);
    return;
  }
  const { applied, rgba } = addMagentaAlphaContour(decoded.rgba, decoded.width, decoded.height);
  if (!applied) {
    fs.copyFileSync(inputPath, outputPath);
    console.log(`add-icon-contour: opaque icon (${decoded.width}x${decoded.height}), copied untouched.`);
    return;
  }
  fs.writeFileSync(outputPath, encodeRgbaToPng(decoded.width, decoded.height, rgba));
  console.log(`add-icon-contour: applied magenta alpha contour to ${outputPath} (${decoded.width}x${decoded.height}).`);
}

if (process.argv[1] && process.argv[1].endsWith('add-icon-contour.mjs')) {
  main();
}
