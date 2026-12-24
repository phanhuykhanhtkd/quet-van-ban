/* Thuật toán ảnh thuần (không đụng DOM): dò mép giấy, nắn phẳng, bộ lọc, chấm chất lượng.
 * Chạy trong Web Worker; nạp được bằng Node để kiểm thử. Tọa độ 4 góc luôn là tỉ lệ 0..1,
 * theo thứ tự trên-trái, trên-phải, dưới-phải, dưới-trái. */
(function (goc) {
  'use strict';
  const kep = (v, a, b) => v < a ? a : v > b ? b : v;
  const TOAN_KHUNG = () => [[0, 0], [1, 0], [1, 1], [0, 1]];

  /** Ảnh xám thu nhỏ (trung bình ô). Kênh xanh dương nặng hơn để giấy trắng tách khỏi bàn gỗ, da tay. */
  function xamNho(px, w, h, canh, heSo, mau) {
    const [kr, kg, kb] = heSo || [0.25, 0.35, 0.4];
    const tl = Math.min(1, canh / Math.max(w, h));
    const nw = Math.max(1, Math.round(w * tl)), nh = Math.max(1, Math.round(h * tl));
    const g = new Float32Array(nw * nh);
    const bx = w / nw, by = h / nh;
    const n = Math.max(1, Math.min(mau || 4, Math.round(bx)));     // số mẫu mỗi chiều trong một ô
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      let s = 0;
      for (let j = 0; j < n; j++) {
        const sy = Math.min(h - 1, ((y + (j + 0.5) / n) * by) | 0) * w;
        for (let i = 0; i < n; i++) {
          const p = (sy + Math.min(w - 1, ((x + (i + 0.5) / n) * bx) | 0)) * 4;
          s += px[p] * kr + px[p + 1] * kg + px[p + 2] * kb;
        }
      }
      g[y * nw + x] = s / (n * n);
    }
    return { g, w: nw, h: nh };
  }

  /** Thu nhỏ tiếp từ ảnh xám đã có, khỏi đọc lại ảnh lớn */
  function thuXam(B, canh) {
    const tl = Math.min(1, canh / Math.max(B.w, B.h)), w = Math.max(1, Math.round(B.w * tl)), h = Math.max(1, Math.round(B.h * tl)), g = new Float32Array(w * h), n = new Uint16Array(w * h);
    for (let y = 0; y < B.h; y++) { const d = Math.min(h - 1, (y * h / B.h) | 0) * w; for (let x = 0; x < B.w; x++) { const i = d + Math.min(w - 1, (x * w / B.w) | 0); g[i] += B.g[y * B.w + x]; n[i]++; } }
    for (let i = 0; i < g.length; i++) g[i] /= n[i] || 1;
    return { g, w, h };
  }

  function lamMin(g, w, h, lan) {
    let a = g;
    for (let l = 0; l < lan; l++) {
      const t = new Float32Array(w * h), b = new Float32Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x;
        t[i] = (a[x ? i - 1 : i] + 2 * a[i] + a[x < w - 1 ? i + 1 : i]) / 4;
      }
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x;
        b[i] = (t[y ? i - w : i] + 2 * t[i] + t[y < h - 1 ? i + w : i]) / 4;
      }
      a = b;
    }
    return a;
  }

  const giao = (a, b) => {                                          // đường: [cos, sin, rho]
    const d = a[0] * b[1] - a[1] * b[0];
    if (Math.abs(d) < 0.3) return null;
    return [(a[2] * b[1] - b[2] * a[1]) / d, (a[0] * b[2] - b[0] * a[2]) / d];
  };
  const dienTich = q => Math.abs(q.reduce((s, p, i) => { const n = q[(i + 1) % 4]; return s + p[0] * n[1] - n[0] * p[1]; }, 0)) / 2;
  function loi(q) {
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
      const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
      const s = (ux * vy - uy * vx) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) + 1e-9);
      if (s < 0.6) return false;                                    // góc trong khoảng ~37..143 độ, cùng chiều
    }
    return true;
  }

  /** Dò 4 mép trên ảnh xám nhỏ. dau = 1: giấy sáng hơn nền; -1: giấy tối hơn nền. */
  function doTren(A, dau) {
    const { w, h } = A, g = A.min;
    const gx = new Float32Array(w * h), gy = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      gx[i] = dau * ((g[i + 1 - w] + 2 * g[i + 1] + g[i + 1 + w]) - (g[i - 1 - w] + 2 * g[i - 1] + g[i - 1 + w])) / 8;
      gy[i] = dau * ((g[i + w - 1] + 2 * g[i + w] + g[i + w + 1]) - (g[i - w - 1] + 2 * g[i - w] + g[i - w + 1])) / 8;
    }
    const NG = 1.6, SO = 180, cs = [], sn = [];
    for (let t = 0; t < SO; t++) { cs.push(Math.cos(t * Math.PI / 90)); sn.push(Math.sin(t * Math.PI / 90)); }
    const D = Math.ceil(Math.hypot(w, h)), R = 2 * D + 1;
    const bau = new Float32Array(SO * R);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x, m = Math.hypot(gx[i], gy[i]);
      if (m < NG) continue;
      const t0 = Math.round(Math.atan2(gy[i], gx[i]) * 90 / Math.PI), p = Math.min(m, 6);
      for (let d = -3; d <= 3; d++) {
        const t = (t0 + d + 2 * SO) % SO;
        bau[t * R + Math.round(x * cs[t] + y * sn[t]) + D] += p;
      }
    }
    // nhóm theo hướng gradient (chỉ vào trong tờ giấy): trái, trên, phải, dưới
    const bien = [[1, 0, 0], [0, 1, 0], [-1, 0, -(w - 1)], [0, -1, -(h - 1)]];
    const nhom = [];
    for (let k = 0; k < 4; k++) {
      const ds = [], tam = k * 45, lay = [];
      for (let dt = -21; dt <= 21; dt++) {
        const t = (tam + dt + SO) % SO;
        for (let r = 1; r < R - 1; r++) { const v = bau[t * R + r] + 0.5 * (bau[t * R + r - 1] + bau[t * R + r + 1]); if (v > 60) lay.push([v, t, r, dt]); }
      }
      lay.sort((a, b) => b[0] - a[0]);
      for (const c of lay) {
        if (ds.length >= 9) break;
        if (ds.some(o => Math.abs(o.dt - c[3]) <= 4 && Math.abs(o.r - c[2]) <= 6)) continue;
        ds.push({ d: [cs[c[1]], sn[c[1]], c[2] - D], dt: c[3], r: c[2] });
      }
      ds.push({ d: bien[k], vien: true });
      nhom.push(ds);
    }
    const doCanh = (a, b, n) => {
      let co = 0, tong = 0, khac = 0;
      const sang = (x, y) => g[kep(Math.round(y), 0, h - 1) * w + kep(Math.round(x), 0, w - 1)];
      for (let i = 1; i < 36; i++) {
        const t = i / 36, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
        tong++;
        if (dau * (sang(x + n[0] * 5, y + n[1] * 5) - sang(x - n[0] * 5, y - n[1] * 5)) > 3) khac++;
        for (let o = -2; o <= 2; o++) {
          const xx = Math.round(x + n[0] * o), yy = Math.round(y + n[1] * o);
          if (xx < 1 || yy < 1 || xx >= w - 1 || yy >= h - 1) continue;
          const j = yy * w + xx;
          if (gx[j] * n[0] + gy[j] * n[1] > NG) { co++; break; }
        }
      }
      const f = (co + khac) / 2 / tong; return f < 0.75 ? f * 0.65 : f;   // mép thật: liền mạch và hai bên khác độ sáng; hàng chữ thì không
    };
    let tot = null;
    const S = w * h, lech = 0.06 * Math.max(w, h);
    for (const T of nhom[0]) for (const P of nhom[2]) {
      for (const Tr of nhom[1]) {
        const tl = giao(T.d, Tr.d), tr = giao(P.d, Tr.d);
        if (!tl || !tr || tr[0] - tl[0] < 0.12 * w) continue;            // mép trái phải nằm bên trái mép phải
        for (const Du of nhom[3]) {
          const br = giao(P.d, Du.d), bl = giao(T.d, Du.d);
          if (!br || !bl || bl[1] - tl[1] < 0.12 * h || br[1] - tr[1] < 0.12 * h || br[0] - bl[0] < 0.12 * w) continue;
          const q = [tl, tr, br, bl];
          if (q.some(p => p[0] < -lech || p[1] < -lech || p[0] > w - 1 + lech || p[1] > h - 1 + lech)) continue;
          const s = dienTich(q) / S;
          if (s < 0.12 || !loi(q)) continue;
          const vien = [Tr, P, Du, T].map(o => !!o.vien);
          if (vien.filter(Boolean).length > 2) continue;
          // chấm từng cạnh, bỏ sớm khi dù các cạnh còn lại hoàn hảo cũng không vượt được tứ giác tốt nhất
          const ds = [Tr, P, Du, T], c = [1, 1, 1, 1], nen = 0.3 * Math.sqrt(Math.min(1, s)); let bo = false;
          for (let i = 0; i < 4; i++) if (ds[i].vien) c[i] = 0.42;
          for (let i = 0; i < 4 && !bo; i++) {
            if (tot && 0.15 * (c[0] + c[1] + c[2] + c[3]) + 0.25 * Math.min(c[0], c[1], c[2], c[3]) + nen <= tot.diem) bo = true;
            else if (!ds[i].vien) c[i] = doCanh(q[i], q[(i + 1) % 4], ds[i].d);
          }
          if (bo) continue;
          const tb = (c[0] + c[1] + c[2] + c[3]) / 4, it = Math.min(c[0], c[1], c[2], c[3]);
          const diem = 0.6 * tb + 0.25 * it + 0.3 * Math.sqrt(Math.min(1, s));
          if (!tot || diem > tot.diem) tot = { q, diem, tb, it, vien, s, canh: [Tr, P, Du, T].map(o => o.d) };
        }
      }
    }
    return tot;
  }

  /** Tinh chỉnh từng cạnh trên ảnh lớn hơn: tìm chỗ đổi sáng mạnh nhất quanh cạnh rồi khớp đường thẳng. */
  function tinhChinh(B, kq, tl, dau) {
    const { g, w, h } = B, duong = [];
    const lay = (x, y) => {
      x = kep(x, 0, w - 1.01); y = kep(y, 0, h - 1.01);
      const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * w + x0;
      return (g[i] * (1 - fx) + g[i + 1] * fx) * (1 - fy) + (g[i + w] * (1 - fx) + g[i + w + 1] * fx) * fy;
    };
    for (let k = 0; k < 4; k++) {
      const n = kq.canh[k], a = kq.q[k].map(v => v * tl), b = kq.q[(k + 1) % 4].map(v => v * tl);
      if (kq.vien[k]) { duong.push([n[0], n[1], n[2] * tl]); continue; }
      const D = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / D, dy = (b[1] - a[1]) / D;
      const nx = -dy, ny = dx, doi = (nx * n[0] + ny * n[1]) >= 0 ? 1 : -1;
      let ds = [];
      const tam = Math.ceil(2.6 * tl);
      for (let i = 2; i < 46; i++) {
        const t = D * i / 48, x = a[0] + dx * t, y = a[1] + dy * t;
        let m = 3, mo = null;
        for (let o = -tam; o <= tam; o += 0.5) {
          const xx = x + nx * o, yy = y + ny * o;
          if (xx < 2 || yy < 2 || xx > w - 3 || yy > h - 3) continue;
          const v = dau * doi * (lay(xx + nx * 1.5, yy + ny * 1.5) - lay(xx - nx * 1.5, yy - ny * 1.5));
          if (v > m) { m = v; mo = o; }
        }
        if (mo !== null) ds.push([t, mo]);
      }
      let A = 0, C = 0, ok = ds.length >= 12;
      for (let l = 0; l < 4 && ok; l++) {
        let s = 0, st = 0, so = 0, stt = 0, sto = 0;
        ds.forEach(p => { s++; st += p[0]; so += p[1]; stt += p[0] * p[0]; sto += p[0] * p[1]; });
        const den = s * stt - st * st;
        if (s < 8 || !den) { ok = false; break; }
        A = (s * sto - st * so) / den; C = (so - A * st) / s;
        const sai = ds.map(p => Math.abs(p[1] - A * p[0] - C)).sort((x, y) => x - y);
        const ng = Math.max(0.8, 2.2 * sai[sai.length >> 1]);
        ds = ds.filter(p => Math.abs(p[1] - A * p[0] - C) <= ng);
      }
      if (!ok) { A = 0; C = 0; }
      const p1 = [a[0] + nx * C, a[1] + ny * C], p2 = [b[0] + nx * (A * D + C), b[1] + ny * (A * D + C)];
      let ex = -(p2[1] - p1[1]), ey = p2[0] - p1[0]; const L = Math.hypot(ex, ey); ex /= L; ey /= L;
      duong.push([ex, ey, ex * p1[0] + ey * p1[1]]);
    }
    const q = [giao(duong[3], duong[0]), giao(duong[1], duong[0]), giao(duong[1], duong[2]), giao(duong[3], duong[2])];
    return q.every(Boolean) && loi(q) ? q : kq.q.map(p => p.map(v => v * tl));
  }

  /** Dò mép giấy. Trả { goc, tin (chắc chắn), thieuGoc, diem } */
  function doMep(px, w, h, nhanh) {
    const B = nhanh ? null : xamNho(px, w, h, 1100, null, 2), A = B ? thuXam(B, 300) : xamNho(px, w, h, 300);
    A.min = lamMin(A.g, A.w, A.h, 2);
    let dau = 1, kq = doTren(A, 1);
    if (!kq || kq.tb < 0.72) { const k2 = doTren(A, -1); if (k2 && k2.tb > 0.8 && (!kq || k2.diem > kq.diem + 0.08)) { kq = k2; dau = -1; } }
    if (!kq || kq.tb < 0.6) return { goc: TOAN_KHUNG(), tin: false, thieuGoc: false, diem: kq ? kq.diem : 0 };
    let q = kq.q, W = A.w, H = A.h;
    if (!nhanh) {
      B.g = lamMin(B.g, B.w, B.h, 1);
      q = tinhChinh(B, kq, B.w / A.w, dau); W = B.w; H = B.h;
    }
    const tho = q.map(p => [(p[0] + 0.5) / W, (p[1] + 0.5) / H]);
    const thieuGoc = kq.vien.some(Boolean) || tho.some(p => p[0] < 0.002 || p[1] < 0.002 || p[0] > 0.998 || p[1] > 0.998);
    if (!nhanh) {                                                    // lẹm vào 0,2% để không còn viền bàn ở mép
      const cx = (tho[0][0] + tho[1][0] + tho[2][0] + tho[3][0]) / 4, cy = (tho[0][1] + tho[1][1] + tho[2][1] + tho[3][1]) / 4;
      tho.forEach(p => { p[0] += (cx - p[0]) * 0.004; p[1] += (cy - p[1]) * 0.004; });
    }
    return { goc: tho.map(p => [kep(p[0], 0, 1), kep(p[1], 0, 1)]), tin: kq.tb >= 0.68 && kq.it >= 0.4, thieuGoc, diem: kq.diem };
  }

  /** Xoay kết quả theo chiều kim đồng hồ bằng cách đổi thứ tự góc. */
  const xoayGoc = (q, lan) => { const k = ((lan % 4) + 4) % 4; return [0, 1, 2, 3].map(i => q[(i - k + 4) % 4]); };

  /** Kích thước tờ giấy trong ảnh nguồn (điểm ảnh) và tỉ lệ cao/rộng. */
  function coGiay(q, w, h) {
    const d = (a, b) => Math.hypot((a[0] - b[0]) * w, (a[1] - b[1]) * h);
    const rong = (d(q[0], q[1]) + d(q[3], q[2])) / 2, cao = (d(q[0], q[3]) + d(q[1], q[2])) / 2;
    return { rong, cao, ti: cao / Math.max(1, rong) };
  }

  /** Nắn phẳng 4 góc thành hình chữ nhật ow × oh (nội suy song tuyến). */
  function nanPhang(px, w, h, q, ow, oh) {
    const P = q.map(p => [p[0] * w - 0.5, p[1] * h - 0.5]);
    const [a, b, c, d] = P;
    const sx = a[0] - b[0] + c[0] - d[0], sy = a[1] - b[1] + c[1] - d[1];
    const d1x = b[0] - c[0], d1y = b[1] - c[1], d2x = d[0] - c[0], d2y = d[1] - c[1];
    const den = d1x * d2y - d2x * d1y || 1e-9;
    const G = (sx * d2y - d2x * sy) / den, H = (d1x * sy - sx * d1y) / den;
    const A = b[0] - a[0] + G * b[0], B = d[0] - a[0] + H * d[0], D = b[1] - a[1] + G * b[1], E = d[1] - a[1] + H * d[1];
    const ra = new Uint8ClampedArray(ow * oh * 4), mx = w - 1.001, my = h - 1.001, hang = w * 4;
    let o = 0;
    for (let y = 0; y < oh; y++) {
      const v = (y + 0.5) / oh;
      for (let x = 0; x < ow; x++, o += 4) {
        const u = (x + 0.5) / ow, z = 1 / (G * u + H * v + 1);
        let X = (A * u + B * v + a[0]) * z, Y = (D * u + E * v + a[1]) * z;
        X = X < 0 ? 0 : X > mx ? mx : X; Y = Y < 0 ? 0 : Y > my ? my : Y;
        const x0 = X | 0, y0 = Y | 0, fx = ((X - x0) * 256) | 0, fy = ((Y - y0) * 256) | 0;
        const i = y0 * hang + x0 * 4, j = i + hang;
        const w00 = (256 - fx) * (256 - fy), w10 = fx * (256 - fy), w01 = (256 - fx) * fy, w11 = fx * fy;
        ra[o] = (px[i] * w00 + px[i + 4] * w10 + px[j] * w01 + px[j + 4] * w11) >> 16;
        ra[o + 1] = (px[i + 1] * w00 + px[i + 5] * w10 + px[j + 1] * w01 + px[j + 5] * w11) >> 16;
        ra[o + 2] = (px[i + 2] * w00 + px[i + 6] * w10 + px[j + 2] * w01 + px[j + 6] * w11) >> 16;
        ra[o + 3] = 255;
      }
    }
    return ra;
  }

  /** Bản đồ nền giấy theo ô: màu của phần sáng nhất trong ô, lấp chỗ mực đặc, làm mượt. */
  function nenGiay(px, w, h) {
    const o = Math.max(8, Math.round(Math.max(w, h) / 80)), nw = Math.ceil(w / o), nh = Math.ceil(h / o);
    let N = [new Float32Array(nw * nh), new Float32Array(nw * nh), new Float32Array(nw * nh)];
    const his = new Uint32Array(256), buoc = o > 14 ? 2 : 1;
    for (let by = 0; by < nh; by++) for (let bx = 0; bx < nw; bx++) {
      his.fill(0); let n = 0;
      const y1 = Math.min(h, by * o + o), x1 = Math.min(w, bx * o + o);
      for (let y = by * o; y < y1; y += buoc) for (let x = bx * o; x < x1; x += buoc) {
        const p = (y * w + x) * 4; his[(px[p] * 77 + px[p + 1] * 150 + px[p + 2] * 29) >> 8]++; n++;
      }
      let ng = 255, dem = 0; while (ng > 0 && (dem += his[ng]) < n * 0.3) ng--;
      let r = 0, g = 0, b = 0, k = 0;
      for (let y = by * o; y < y1; y += buoc) for (let x = bx * o; x < x1; x += buoc) {
        const p = (y * w + x) * 4;
        if (((px[p] * 77 + px[p + 1] * 150 + px[p + 2] * 29) >> 8) >= ng) { r += px[p]; g += px[p + 1]; b += px[p + 2]; k++; }
      }
      const i = by * nw + bx; N[0][i] = r / k; N[1][i] = g / k; N[2][i] = b / k;
    }
    const loc = (a, f, r) => {                                       // lọc theo hai chiều
      const t = new Float32Array(nw * nh), c = new Float32Array(nw * nh);
      for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) { let v = a[y * nw + x]; for (let k = -r; k <= r; k++) { const q = x + k; if (q >= 0 && q < nw) v = f(v, a[y * nw + q]); } t[y * nw + x] = v; }
      for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) { let v = t[y * nw + x]; for (let k = -r; k <= r; k++) { const q = y + k; if (q >= 0 && q < nh) v = f(v, t[q * nw + x]); } c[y * nw + x] = v; }
      return c;
    };
    N = N.map(a => lamMin(loc(loc(a, Math.max, 2), Math.min, 2), nw, nh, 1));
    return { N, nw, nh, o };
  }

  /** Bộ lọc tại chỗ. kieu: 'goc' | 'mau' | 'xam' | 'den' */
  function loc(px, w, h, kieu) {
    if (kieu === 'goc') return px;
    const { N, nw, nh, o } = nenGiay(px, w, h);
    // bảng tra: tỉ lệ so với nền giấy (×256) → 0..255; trên 0,86 nền coi là giấy trắng
    const T = new Uint8Array(1024);
    for (let i = 0; i < 1024; i++) { const v = kep((i / 256 - 0.2) / (0.86 - 0.2), 0, 1); T[i] = Math.round(255 * Math.pow(v, 1.12)); }
    const n0 = N[0], n1 = N[1], n2 = N[2], cot = new Int32Array(w), phan = new Float32Array(w);
    for (let x = 0; x < w; x++) { const f = kep((x + 0.5) / o - 0.5, 0, nw - 1); cot[x] = Math.min(nw - 2, f | 0); if (nw < 2) cot[x] = 0; phan[x] = f - cot[x]; }
    const buocX = nw > 1 ? 1 : 0;
    for (let y = 0; y < h; y++) {
      const fy0 = kep((y + 0.5) / o - 0.5, 0, nh - 1), r0 = nh > 1 ? Math.min(nh - 2, fy0 | 0) : 0, fy = fy0 - r0;
      const A = r0 * nw, B = nh > 1 ? A + nw : A;
      let p = y * w * 4;
      for (let x = 0; x < w; x++, p += 4) {
        const c = cot[x], f = phan[x], k00 = (1 - f) * (1 - fy), k10 = f * (1 - fy), k01 = (1 - f) * fy, k11 = f * fy;
        const a = A + c, b = B + c;
        const nr = n0[a] * k00 + n0[a + buocX] * k10 + n0[b] * k01 + n0[b + buocX] * k11;
        const ng = n1[a] * k00 + n1[a + buocX] * k10 + n1[b] * k01 + n1[b + buocX] * k11;
        const nb = n2[a] * k00 + n2[a + buocX] * k10 + n2[b] * k01 + n2[b + buocX] * k11;
        let r = Math.min(1023, px[p] * 256 / (nr > 24 ? nr : 24) | 0), g = Math.min(1023, px[p + 1] * 256 / (ng > 24 ? ng : 24) | 0), l = Math.min(1023, px[p + 2] * 256 / (nb > 24 ? nb : 24) | 0);
        if (kieu === 'mau') {
          const mx = r > g ? (r > l ? r : l) : (g > l ? g : l), mn = r < g ? (r < l ? r : l) : (g < l ? g : l);
          if (mx - mn < 34) { const v = T[(r * 77 + g * 150 + l * 29) >> 8]; px[p] = px[p + 1] = px[p + 2] = v; }   // gần xám → khử ám màu
          else { px[p] = T[r]; px[p + 1] = T[g]; px[p + 2] = T[l]; }
        } else {
          const t = (r * 77 + g * 150 + l * 29) >> 8;
          const v = kieu === 'den' ? (t < 182 ? 0 : 255) : T[t];
          px[p] = px[p + 1] = px[p + 2] = v;
        }
      }
    }
    return px;
  }

  /** Cảnh báo chất lượng trên phần giấy đã nắn (ảnh nhỏ): mờ, tối. */
  function chamDiem(px, w, h) {
    const { g, w: W, h: H } = xamNho(px, w, h, 1400, [0.299, 0.587, 0.114]);
    const his = new Uint32Array(256), hl = new Uint32Array(1024); let nl = 0;
    for (let i = 0; i < g.length; i++) his[g[i] | 0]++;
    const pt = f => { let s = 0, i = 0; while (i < 255 && (s += his[i]) < g.length * f) i++; return i; };
    const giay = pt(0.6), dam = pt(0.005), tuong = giay - dam;
    for (let y = 2; y < H - 2; y += 1) for (let x = 2; x < W - 2; x += 2) {
      const i = y * W + x; hl[Math.min(1023, Math.abs(4 * g[i] - g[i - 1] - g[i + 1] - g[i - W] - g[i + W])) | 0]++; nl++;
    }
    let l995 = 0; for (let s = 0; l995 < 1023 && (s += hl[l995]) < nl * 0.995;) l995++;
    const net = tuong > 25 ? l995 / tuong : 9;   // giấy gần trắng trơn: không kết luận mờ
    return { net, sang: giay, mo: net < 0.34, toi: giay < 85 };
  }

  /** Nén 1 bit/điểm (1 = trắng) kèm bộ dự đoán PNG "Up" cho PDF đen trắng. */
  function motBit(px, w, h) {
    const n = (w + 7) >> 3, ra = new Uint8Array((n + 1) * h);
    let truoc = new Uint8Array(n);
    for (let y = 0; y < h; y++) {
      const d = new Uint8Array(n);
      for (let x = 0; x < w; x++) if (px[(y * w + x) * 4] > 127) d[x >> 3] |= 128 >> (x & 7);
      const o = y * (n + 1); ra[o] = 2;
      for (let i = 0; i < n; i++) ra[o + 1 + i] = d[i] - truoc[i];
      truoc = d;
    }
    return ra;
  }

  const API = { doMep, xoayGoc, coGiay, nanPhang, loc, chamDiem, motBit, xamNho, TOAN_KHUNG };
  goc.QVAnh = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof self !== 'undefined' ? self : globalThis);
