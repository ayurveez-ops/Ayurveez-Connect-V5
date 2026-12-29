import React, { useMemo } from 'react';

/* Zero-dependency ISO/IEC 18004 QR Code SVG Generator (Byte mode, ECC M, V1-V10) */

const QR_VER_M: Array<[number, number, number, number, number, number, number, number[]]> = [
  [1, 26, 10, 1, 16, 0, 0, []],
  [2, 44, 16, 1, 28, 0, 0, [6, 18]],
  [3, 70, 26, 1, 44, 0, 0, [6, 22]],
  [4, 100, 18, 2, 32, 0, 0, [6, 26]],
  [5, 134, 24, 2, 43, 0, 0, [6, 30]],
  [6, 172, 16, 4, 27, 0, 0, [6, 34]],
  [7, 196, 18, 4, 31, 0, 0, [6, 22, 38]],
  [8, 242, 22, 2, 38, 2, 39, [6, 24, 42]],
  [9, 292, 22, 3, 36, 2, 37, [6, 26, 46]],
  [10, 346, 26, 4, 43, 1, 44, [6, 28, 50]],
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 256) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsEncode(data: Uint8Array, ecLen: number): Uint8Array {
  let gen = new Uint8Array([1]);
  for (let i = 0; i < ecLen; i++) {
    const next = new Uint8Array(gen.length + 1);
    for (let j = 0; j < gen.length; j++) {
      next[j] ^= gen[j];
      next[j + 1] ^= gfMul(gen[j], GF_EXP[i]);
    }
    gen = next;
  }
  const res = new Uint8Array(data.length + ecLen);
  res.set(data);
  for (let i = 0; i < data.length; i++) {
    const c = res[i];
    if (c) for (let j = 0; j < gen.length; j++) res[i + j] ^= gfMul(gen[j], c);
  }
  return res.slice(data.length);
}

function bchFormat(fmt: number): number {
  let d = fmt << 10;
  for (let i = 4; i >= 0; i--) if ((d >> (i + 10)) & 1) d ^= 0x537 << i;
  return ((fmt << 10) | d) ^ 0x5412;
}

function bchVersion(ver: number): number {
  let d = ver << 12;
  for (let i = 5; i >= 0; i--) if ((d >> (i + 12)) & 1) d ^= 0x1f25 << i;
  return (ver << 12) | d;
}

export function generateQrMatrix(text: string): { size: number; modules: Int8Array[] } | null {
  const bytes = new TextEncoder().encode(text);
  const cfg = QR_VER_M.find((v) => bytes.length + (v[0] <= 9 ? 2 : 3) <= v[3] * v[4] + v[5] * v[6]);
  if (!cfg) return null;
  const [ver, , ecLen, g1B, g1D, g2B, g2D, aligns] = cfg;
  const totalData = g1B * g1D + g2B * g2D;
  const bits: number[] = [];
  const push = (val: number, n: number) => {
    for (let i = n - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, ver <= 9 ? 8 : 16);
  for (const b of bytes) push(b, 8);
  const maxBits = totalData * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const cw: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
    cw.push(byte);
  }
  const pads = [0xec, 0x11];
  let pi = 0;
  while (cw.length < totalData) cw.push(pads[pi++ & 1]);

  const blocks: Uint8Array[] = [];
  const ecs: Uint8Array[] = [];
  let off = 0;
  for (let i = 0; i < g1B; i++) {
    const b = Uint8Array.from(cw.slice(off, off + g1D));
    off += g1D;
    blocks.push(b);
    ecs.push(rsEncode(b, ecLen));
  }
  for (let i = 0; i < g2B; i++) {
    const b = Uint8Array.from(cw.slice(off, off + g2D));
    off += g2D;
    blocks.push(b);
    ecs.push(rsEncode(b, ecLen));
  }
  const interleaved: number[] = [];
  const maxD = Math.max(g1D, g2D);
  for (let i = 0; i < maxD; i++) for (const b of blocks) if (i < b.length) interleaved.push(b[i]);
  for (let i = 0; i < ecLen; i++) for (const e of ecs) interleaved.push(e[i]);
  const fbits: number[] = [];
  for (const c of interleaved) for (let i = 7; i >= 0; i--) fbits.push((c >> i) & 1);

  const size = ver * 4 + 17;
  const mod = Array.from({ length: size }, () => new Int8Array(size).fill(-1));
  const resv = Array.from({ length: size }, () => new Uint8Array(size));
  const setM = (r: number, c: number, v: number) => {
    mod[r][c] = v;
    resv[r][c] = 1;
  };
  const finder = (r0: number, c0: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = r0 + r;
        const cc = c0 + c;
        if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
        const on =
          r >= 0 &&
          r <= 6 &&
          c >= 0 &&
          c <= 6 &&
          (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        setM(rr, cc, on ? 1 : 0);
      }
    }
  };
  finder(0, 0);
  finder(0, size - 7);
  finder(size - 7, 0);
  for (let i = 8; i < size - 8; i++) {
    setM(6, i, i % 2 === 0 ? 1 : 0);
    setM(i, 6, i % 2 === 0 ? 1 : 0);
  }
  setM(size - 8, 8, 1);
  if (aligns.length > 0) {
    const first = aligns[0];
    const last = aligns[aligns.length - 1];
    for (const ar of aligns) {
      for (const ac of aligns) {
        if ((ar === first && ac === first) || (ar === first && ac === last) || (ar === last && ac === first)) {
          continue;
        }
        for (let r = -2; r <= 2; r++) {
          for (let c = -2; c <= 2; c++) {
            setM(ar + r, ac + c, Math.max(Math.abs(r), Math.abs(c)) === 2 || (r === 0 && c === 0) ? 1 : 0);
          }
        }
      }
    }
  }
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      resv[8][i] = 1;
      resv[i][8] = 1;
    }
  }
  for (let i = 0; i < 8; i++) {
    resv[8][size - 1 - i] = 1;
    resv[size - 1 - i][8] = 1;
  }
  if (ver >= 7) {
    const vb = bchVersion(ver);
    for (let i = 0; i < 18; i++) {
      const bit = (vb >> i) & 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setM(b, a, bit);
      setM(a, b, bit);
    }
  }
  let bi = 0;
  let upward = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (!resv[r][c]) mod[r][c] = bi < fbits.length ? fbits[bi++] : 0;
      }
    }
    upward = !upward;
  }
  const maskFn = (m: number, r: number, c: number) =>
    [
      (r + c) % 2 === 0,
      r % 2 === 0,
      c % 3 === 0,
      (r + c) % 3 === 0,
      (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
      ((r * c) % 2) + ((r * c) % 3) === 0,
      (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
      (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
    ][m];
  const scoreGrid = (g: Int8Array[]) => {
    let p = 0;
    for (let r = 0; r < size; r++) {
      let run = 1;
      for (let c = 1; c < size; c++) {
        if (g[r][c] === g[r][c - 1]) run++;
        else {
          if (run >= 5) p += run - 2;
          run = 1;
        }
      }
      if (run >= 5) p += run - 2;
    }
    for (let c = 0; c < size; c++) {
      let run = 1;
      for (let r = 1; r < size; r++) {
        if (g[r][c] === g[r - 1][c]) run++;
        else {
          if (run >= 5) p += run - 2;
          run = 1;
        }
      }
      if (run >= 5) p += run - 2;
    }
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const s = g[r][c] + g[r][c + 1] + g[r + 1][c] + g[r + 1][c + 1];
        if (s === 0 || s === 4) p += 3;
      }
    }
    let dark = 0;
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) dark += g[r][c];
    return p + Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5) * 10;
  };
  let best = mod;
  let bestScore = Infinity;
  for (let m = 0; m < 8; m++) {
    const g = mod.map((row) => Int8Array.from(row));
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!resv[r][c] && maskFn(m, r, c)) g[r][c] ^= 1;
      }
    }
    const f = bchFormat((0b00 << 3) | m);
    for (let i = 0; i < 15; i++) {
      const bit = (f >> i) & 1;
      if (i < 6) g[i][8] = bit;
      else if (i < 8) g[i + 1][8] = bit;
      else g[size - 15 + i][8] = bit;
      if (i < 8) g[8][size - 1 - i] = bit;
      else if (i < 9) g[8][15 - i] = bit;
      else g[8][14 - i] = bit;
    }
    g[size - 8][8] = 1;
    const sc = scoreGrid(g);
    if (sc < bestScore) {
      bestScore = sc;
      best = g;
    }
  }
  return { size, modules: best };
}

export const QrSvg: React.FC<{ value: string; size?: number }> = ({ value, size = 196 }) => {
  const qr = useMemo(() => generateQrMatrix(value), [value]);
  if (!qr) {
    return (
      <div className="flex h-44 w-44 items-center justify-center rounded-xl border border-dashed border-[#D8CEB3] bg-[#FAF6EE] p-3 text-center text-xs text-[#5A736A]">
        UPI string too long for inline QR. Use the Open UPI App button or configure a static QR image in Settings.
      </div>
    );
  }
  const quiet = 3;
  const total = qr.size + quiet * 2;
  const rects: string[] = [];
  for (let r = 0; r < qr.size; r++) {
    for (let c = 0; c < qr.size; c++) {
      if (qr.modules[r][c] === 1) rects.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
    }
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${total} ${total}`}
      shapeRendering="crispEdges"
      className="rounded-xl border border-[#E4D9BE] bg-white p-1.5 shadow-xs"
      role="img"
      aria-label="UPI Payment QR Code"
    >
      <rect width={total} height={total} fill="#FFFFFF" />
      <path d={rects.join('')} fill="#0D3B2E" />
    </svg>
  );
};
