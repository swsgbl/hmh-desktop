// jpeg-lite.mjs — 零依赖 Baseline JPEG 解码 / 编码(只给 parity-dump --shot 裁图用; 1280x800 设备截图足够)。
// 解码: Baseline SOF0, 8bit, 1/3 分量(YCbCr 420/422/444 或灰度), 无算术编码, 无 restart 也可有。
// 编码: 固定 Baseline 4:4:4 + 标准 Annex K Huffman 表 + 缩放的 Annex K 量化表(质量 92)。
// 为什么不用 sharp: 仓库没有原生图像依赖, 也不为裁一张图新增 npm 包。

// ---------- 解码 ----------
const ZIGZAG = (() => {
  const zz = new Uint8Array(64);
  let idx = 0;
  for (let s = 0; s < 15; s++) {
    for (let i = 0; i <= s; i++) {
      const r = s - i, c = i;
      if (s % 2 === 0) { if (r < 8 && c < 8) zz[idx++] = r * 8 + c; } else { if (c < 8 && r < 8) zz[idx++] = c * 8 + r; }
    }
  }
  return zz;
})();

function buildHuff(counts, symbols) {
  // 返回 { lookup: Map<code,len> → symbol, maxbits } 按码长直接线性比较(简单且够快)
  const table = [];
  let code = 0, k = 0;
  for (let len = 1; len <= 16; len++) {
    for (let n = 0; n < counts[len - 1]; n++) {
      table.push({ code, len, sym: symbols[k++] });
      code++;
    }
    code <<= 1;
  }
  return table;
}

function idct8x8(blk) {
  // 输入 64 个 dequantized 系数(zigzag 已还原到自然序), 输出 64 个采样(行优先)
  const out = new Float64Array(64);
  for (let x = 0; x < 8; x++) {
    for (let y = 0; y < 8; y++) {
      let s = 0;
      for (let u = 0; u < 8; u++) {
        for (let v = 0; v < 8; v++) {
          const cu = u === 0 ? Math.SQRT1_2 : 1, cv = v === 0 ? Math.SQRT1_2 : 1;
          s += cu * cv * blk[v * 8 + u] * Math.cos((2 * x + 1) * u * Math.PI / 16) * Math.cos((2 * y + 1) * v * Math.PI / 16);
        }
      }
      out[y * 8 + x] = s / 4;
    }
  }
  return out;
}
// 预计算 cos 表(解码慢一点无所谓, 但 1280x800 = 20000 块, 查表比 Math.cos 快数倍)
const COS = new Float64Array(64);
for (let x = 0; x < 8; x++) for (let u = 0; u < 8; u++) COS[x * 8 + u] = Math.cos((2 * x + 1) * u * Math.PI / 16) * (u === 0 ? Math.SQRT1_2 : 1);
function idctFast(blk, out) {
  const tmp = new Float64Array(64);
  // 行变换
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      let s = 0;
      for (let u = 0; u < 8; u++) s += COS[x * 8 + u] * blk[y * 8 + u];
      tmp[y * 8 + x] = s;
    }
  }
  // 列变换
  for (let x = 0; x < 8; x++) {
    for (let y = 0; y < 8; y++) {
      let s = 0;
      for (let v = 0; v < 8; v++) s += COS[y * 8 + v] * tmp[v * 8 + x];
      out[y * 8 + x] = s / 4 + 128;
    }
  }
}

export function decodeJpeg(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (b[0] !== 0xFF || b[1] !== 0xD8) throw new Error('jpeg-lite: not a JPEG (no SOI)');
  let i = 2;
  const qt = [];
  const hts = []; // [class][id]
  hts[0] = []; hts[1] = [];
  let frame = null, scan = null;
  while (i < b.length) {
    if (b[i] !== 0xFF) throw new Error('jpeg-lite: marker sync lost at 0x' + i.toString(16));
    const m = b[i + 1];
    if (m === 0xD8 || m === 0x01 || (m >= 0xD0 && m <= 0xD7)) { i += 2; continue; }
    if (m === 0xD9) break;
    const L = (b[i + 2] << 8) | b[i + 3];
    const seg = b.subarray(i + 4, i + 2 + L);
    if (m === 0xDB) {
      let p = 0;
      while (p < seg.length) {
        const pq = seg[p] >> 4, tq = seg[p] & 15;
        const tbl = new Uint16Array(64);
        for (let k = 0; k < 64; k++) tbl[k] = pq ? ((seg[p + 1 + k * 2] << 8) | seg[p + 2 + k * 2]) : seg[p + 1 + k];
        qt[tq] = tbl;
        p += 1 + 64 * (pq ? 2 : 1);
      }
    } else if (m === 0xC4) {
      let p = 0;
      while (p < seg.length) {
        const tc = seg[p] >> 4, th = seg[p] & 15;
        const counts = seg.subarray(p + 1, p + 17);
        let sum = 0; for (let k = 0; k < 16; k++) sum += counts[k];
        const symbols = seg.subarray(p + 17, p + 17 + sum);
        hts[tc][th] = buildHuff(counts, symbols);
        p += 17 + sum;
      }
    } else if ((m >= 0xC0 && m <= 0xCF) && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
      if (m !== 0xC0 && m !== 0xC1) throw new Error('jpeg-lite: only Baseline SOF0/1 supported, got 0x' + m.toString(16));
      const prec = seg[0];
      if (prec !== 8) throw new Error('jpeg-lite: only 8-bit precision');
      const h = (seg[1] << 8) | seg[2], w = (seg[3] << 8) | seg[4], nc = seg[5];
      const comps = [];
      for (let c = 0; c < nc; c++) {
        const o = 6 + c * 3;
        comps.push({ id: seg[o], h: seg[o + 1] >> 4, v: seg[o + 1] & 15, tq: seg[o + 2] });
      }
      frame = { w, h, comps };
    } else if (m === 0xDD) {
      throw new Error('jpeg-lite: restart interval not supported');
    } else if (m === 0xDA) {
      const ns = seg[0];
      const comps = [];
      for (let c = 0; c < ns; c++) { const o = 1 + c * 2; comps.push({ id: seg[o], td: seg[o + 1] >> 4, ta: seg[o + 1] & 15 }); }
      scan = { comps, ss: seg[1 + ns * 2], se: seg[2 + ns * 2], ah: seg[3 + ns * 2] >> 4, al: seg[3 + ns * 2] & 15 };
      i += 2 + L;
      break;
    }
    i += 2 + L;
  }
  if (!frame || !scan) throw new Error('jpeg-lite: missing SOF/SOS');
  const { w, h, comps } = frame;
  if (scan.ss !== 0 || scan.se !== 63) throw new Error('jpeg-lite: only sequential DCT (Ss=0 Se=63)');
  const hmax = Math.max(...comps.map((c) => c.h)), vmax = Math.max(...comps.map((c) => c.v));
  const mcuW = 8 * hmax, mcuH = 8 * vmax;
  const mcusX = Math.ceil(w / mcuW), mcusY = Math.ceil(h / mcuH);
  const planes = comps.map((c) => {
    const pw = mcusX * c.h * 8, ph = mcusY * c.v * 8;
    return { ...c, pw, ph, data: new Uint8Array(pw * ph) };
  });
  // 位读取器(0xFF00 填充; restart marker 跳过)
  let pos = i, bitBuf = 0, bitCnt = 0;
  const readBit = () => {
    if (bitCnt === 0) {
      if (pos >= b.length) throw new Error('jpeg-lite: truncated scan');
      let byte = b[pos++];
      if (byte === 0xFF) {
        const nxt = b[pos];
        if (nxt === 0x00) pos++;
        else if (nxt >= 0xD0 && nxt <= 0xD7) { pos++; byte = b[pos++]; if (byte === 0xFF && b[pos] === 0) pos++; }
        else throw new Error('jpeg-lite: unexpected marker in scan');
      }
      bitBuf = byte; bitCnt = 8;
    }
    bitCnt--;
    return (bitBuf >>> bitCnt) & 1;
  };
  const readBits = (n) => { let v = 0; for (let k = 0; k < n; k++) v = (v << 1) | readBit(); return v; };
  const decodeHuff = (table) => {
    let code = 0, len = 0;
    for (;;) {
      code = (code << 1) | readBit(); len++;
      for (let k = 0; k < table.length; k++) if (table[k].len === len && table[k].code === code) return table[k].sym;
      if (len > 16) throw new Error('jpeg-lite: bad huffman code');
    }
  };
  const extend = (v, t) => v < (1 << (t - 1)) ? v - (1 << t) + 1 : v;
  const blk = new Float64Array(64), px = new Float64Array(64);
  const dcPred = new Array(comps.length).fill(0);
  const decodeBlock = (plane, td, ta, qtbl) => {
    blk.fill(0);
    const t = decodeHuff(hts[0][td]);
    dcPred[plane] += t === 0 ? 0 : extend(readBits(t), t);
    blk[0] = dcPred[plane] * qtbl[0];
    let k = 1;
    while (k < 64) {
      const rs = decodeHuff(hts[1][ta]);
      const r = rs >> 4, s = rs & 15;
      if (s === 0) { if (r === 15) { k += 16; continue; } break; }
      k += r;
      if (k > 63) break;
      blk[ZIGZAG[k]] = extend(readBits(s), s) * qtbl[k];
      k++;
    }
    idctFast(blk, px);
    return px;
  };
  let blockIdx = 0;
  for (let my = 0; my < mcusY; my++) {
    for (let mx = 0; mx < mcusX; mx++) {
      for (let ci = 0; ci < comps.length; ci++) {
        const p = planes[ci];
        for (let by = 0; by < p.v; by++) {
          for (let bx = 0; bx < p.h; bx++) {
            const sc = comps[ci];
            const px = decodeBlock(ci, scan.comps[ci].td, scan.comps[ci].ta, qt[sc.tq]);
            const ox = (mx * p.h + bx) * 8, oy = (my * p.v + by) * 8;
            for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
              const v = px[y * 8 + x];
              p.data[(oy + y) * p.pw + ox + x] = v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
            }
            blockIdx++;
          }
        }
      }
    }
  }
  // 上采样到全尺寸 + YCbCr → RGB
  const rgb = new Uint8Array(w * h * 3);
  const sample = (p, x, y) => p.data[Math.min(p.ph - 1, (y * p.v / vmax) | 0) * p.pw + Math.min(p.pw - 1, (x * p.h / hmax) | 0)];
  if (comps.length === 1) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = sample(planes[0], x, y); const o = (y * w + x) * 3; rgb[o] = rgb[o + 1] = rgb[o + 2] = v; }
  } else if (comps.length === 3) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const Y = sample(planes[0], x, y), Cb = sample(planes[1], x, y) - 128, Cr = sample(planes[2], x, y) - 128;
      const o = (y * w + x) * 3;
      let r = Y + 1.402 * Cr, g = Y - 0.344136 * Cb - 0.714136 * Cr, bb = Y + 1.772 * Cb;
      rgb[o] = r < 0 ? 0 : r > 255 ? 255 : Math.round(r);
      rgb[o + 1] = g < 0 ? 0 : g > 255 ? 255 : Math.round(g);
      rgb[o + 2] = bb < 0 ? 0 : bb > 255 ? 255 : Math.round(bb);
    }
  } else throw new Error('jpeg-lite: ' + comps.length + ' components not supported');
  return { width: w, height: h, data: rgb };
}

// ---------- 编码(Baseline 4:4:4, 质量 ~92) ----------
const STD_LUM_Q = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
const STD_CHROM_Q = [17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99];
// Annex K Huffman 表
const DC_LUM_COUNTS = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], DC_LUM_SYM = Array.from({ length: 12 }, (_, k) => k);
const DC_CHROM_COUNTS = [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0], DC_CHROM_SYM = Array.from({ length: 12 }, (_, k) => k);
const AC_LUM_COUNTS = [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7D];
const AC_LUM_SYM = [0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07, 0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08, 0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0, 0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa];
const AC_CHROM_COUNTS = [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77];
const AC_CHROM_SYM = [0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21, 0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71, 0x13, 0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91, 0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0, 0x15, 0x62, 0x72, 0xd1, 0x0a, 0x16, 0x24, 0x34, 0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa];

function codeFromCounts(counts, syms) {
  const map = new Map();
  let code = 0, k = 0;
  for (let len = 1; len <= 16; len++) {
    for (let n = 0; n < counts[len - 1]; n++) { map.set(syms[k++], { code, len }); code++; }
    code <<= 1;
  }
  return map;
}
const DC_LUM = codeFromCounts(DC_LUM_COUNTS, DC_LUM_SYM), DC_CHROM = codeFromCounts(DC_CHROM_COUNTS, DC_CHROM_SYM);
const AC_LUM = codeFromCounts(AC_LUM_COUNTS, AC_LUM_SYM), AC_CHROM = codeFromCounts(AC_CHROM_COUNTS, AC_CHROM_SYM);

function scaleQ(tbl, quality) {
  const s = quality < 50 ? 5000 / quality : 200 - quality * 2;
  return Uint16Array.from(tbl, (v) => Math.max(1, Math.min(255, Math.floor((v * s + 50) / 100))));
}
// 前向 DCT(浮点, 与 idctFast 对偶)
function fdct8x8(src /* 64 采样, 已减 128 */, out) {
  const tmp = new Float64Array(64);
  for (let y = 0; y < 8; y++) {
    for (let u = 0; u < 8; u++) {
      let s = 0;
      for (let x = 0; x < 8; x++) s += src[y * 8 + x] * COS[x * 8 + u];
      tmp[y * 8 + u] = s / 2;
    }
  }
  for (let u = 0; u < 8; u++) {
    for (let v = 0; v < 8; v++) {
      let s = 0;
      for (let y = 0; y < 8; y++) s += tmp[y * 8 + u] * COS[y * 8 + v];
      out[v * 8 + u] = s / 2;
    }
  }
}

export function encodeJpeg({ width: w, height: h, data: rgb }, quality = 92) {
  const out = [];
  const push = (...bs) => { for (const x of bs) out.push(x & 0xFF); };
  const pushU16 = (v) => push(v >> 8, v);
  push(0xFF, 0xD8); // SOI
  push(0xFF, 0xE0, 0, 16); for (const ch of 'JFIF\0') push(ch.charCodeAt(0)); push(1, 1, 0, 0, 1, 0, 1, 0, 0); // APP0 JFIF
  const ql = scaleQ(STD_LUM_Q, quality), qc = scaleQ(STD_CHROM_Q, quality);
  push(0xFF, 0xDB, 0, 67, 0); for (let k = 0; k < 64; k++) push(ql[ZIGZAG[k]]);
  push(0xFF, 0xDB, 0, 67, 1); for (let k = 0; k < 64; k++) push(qc[ZIGZAG[k]]);
  // DHT
  const dht = (cls, id, counts, syms) => { push(0xFF, 0xC4, 0, 3 + 16 + syms.length, (cls << 4) | id); push(...counts); push(...syms); };
  dht(0, 0, DC_LUM_COUNTS, DC_LUM_SYM); dht(1, 0, AC_LUM_COUNTS, AC_LUM_SYM);
  dht(0, 1, DC_CHROM_COUNTS, DC_CHROM_SYM); dht(1, 1, AC_CHROM_COUNTS, AC_CHROM_SYM);
  // SOF0: 4:4:4
  push(0xFF, 0xC0, 0, 17, 8); pushU16(h); pushU16(w); push(3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1);
  // SOS
  push(0xFF, 0xDA, 0, 12, 3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0);
  // 扫描数据: 3 分量交织(每个 MCU = Y1 块 + Cb1 块 + Cr1 块, 与上面 SOS 头一致; 4:4:4 采样)
  const buf = { acc: 0, n: 0 };
  // 位写入: JS 位运算只有 32 位, 只保留未满 8 位的尾部就不会溢出。
  const putBits = (code, len) => {
    if (len === 0) return;
    buf.acc = ((buf.acc << len) | (code & ((1 << len) - 1))) & ((1 << (buf.n + len)) - 1); buf.n += len;
    while (buf.n >= 8) { const byte = (buf.acc >>> (buf.n - 8)) & 0xFF; push(byte); if (byte === 0xFF) push(0); buf.n -= 8; }
    buf.acc &= (1 << buf.n) - 1;
  };
  const putSym = (map, sym) => { const c = map.get(sym); if (!c) throw new Error('jpeg-lite enc: no huffman code for symbol ' + sym); putBits(c.code, c.len); };
  const mag = (v) => { const a = Math.abs(v); let t = 0; while (a >> t) t++; return t; };
  const blk = new Float64Array(64), coef = new Float64Array(64), zz = new Int16Array(64);
  // RGB → YCbCr(BT.601 全范围); 四舍五入后可能到 256 / -1, 必须夹到 0..255(Uint8Array 会回绕)。
  const clip255 = (v) => v < 0 ? 0 : v > 255 ? 255 : v;
  const planes = [new Uint8Array(w * h), new Uint8Array(w * h), new Uint8Array(w * h)];
  for (let p = 0; p < w * h; p++) {
    const r = rgb[p * 3], g = rgb[p * 3 + 1], bb = rgb[p * 3 + 2];
    planes[0][p] = clip255(Math.round(0.299 * r + 0.587 * g + 0.114 * bb));
    planes[1][p] = clip255(Math.round(-0.168736 * r - 0.331264 * g + 0.5 * bb + 128));
    planes[2][p] = clip255(Math.round(0.5 * r - 0.418688 * g - 0.081312 * bb + 128));
  }
  const comps = [
    { plane: planes[0], q: ql, dc: DC_LUM, ac: AC_LUM, pred: 0 },
    { plane: planes[1], q: qc, dc: DC_CHROM, ac: AC_CHROM, pred: 0 },
    { plane: planes[2], q: qc, dc: DC_CHROM, ac: AC_CHROM, pred: 0 },
  ];
  const bw = Math.ceil(w / 8), bh = Math.ceil(h / 8);
  const encBlock = (c, bx, by) => {
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const sx = Math.min(w - 1, bx * 8 + x), sy = Math.min(h - 1, by * 8 + y);
      blk[y * 8 + x] = c.plane[sy * w + sx] - 128;
    }
    fdct8x8(blk, coef);
    for (let k = 0; k < 64; k++) zz[k] = Math.round(coef[ZIGZAG[k]] / c.q[ZIGZAG[k]]);
    const diff = zz[0] - c.pred; c.pred = zz[0];
    if (Math.abs(diff) > 2047 || Math.abs(zz[0]) > 2047) throw new Error('jpeg-lite enc: DC out of Baseline range diff=' + diff + ' dc=' + zz[0] + ' blk=(' + bx + ',' + by + ')');
    const td = mag(diff);
    putSym(c.dc, td); if (td) putBits(diff < 0 ? diff - 1 + (1 << td) : diff, td);
    let end = 63; while (end > 0 && zz[end] === 0) end--;
    for (let k = 1; k <= end;) {
      let run = 0;
      while (k < 64 && zz[k] === 0) { run++; k++; }
      while (run > 15) { putSym(c.ac, 0xF0); run -= 16; } // ZRL
      if (k >= 64) break;
      const v = zz[k]; k++;
      if (Math.abs(v) > 1023) throw new Error('jpeg-lite enc: AC out of Baseline range v=' + v + ' k=' + k + ' blk=(' + bx + ',' + by + ')');
      const t = mag(v);
      putSym(c.ac, (run << 4) | t);
      if (t) putBits(v < 0 ? v - 1 + (1 << t) : v, t);
    }
    if (end < 63) putSym(c.ac, 0x00);
  };
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) for (const c of comps) encBlock(c, bx, by);
  if (buf.n > 0) putBits((1 << (8 - buf.n)) - 1, 8 - buf.n); // pad 1
  push(0xFF, 0xD9); // EOI
  return Uint8Array.from(out);
}

// ---------- 裁剪 ----------
export function cropRgb(img, x, y, w, h) {
  x = Math.max(0, Math.round(x)); y = Math.max(0, Math.round(y));
  w = Math.min(Math.round(w), img.width - x); h = Math.min(Math.round(h), img.height - y);
  if (w <= 0 || h <= 0) throw new Error(`jpeg-lite: empty crop ${w}x${h} at ${x},${y}`);
  const out = new Uint8Array(w * h * 3);
  for (let r = 0; r < h; r++) out.set(img.data.subarray(((y + r) * img.width + x) * 3, ((y + r) * img.width + x + w) * 3), r * w * 3);
  return { width: w, height: h, data: out };
}
