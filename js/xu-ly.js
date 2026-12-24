/* Web Worker xử lý ảnh: mỗi lần đúng một trang, xong là bỏ tham chiếu để giải phóng bộ nhớ.
 * Trình duyệt không có OffscreenCanvas thì nhờ trang chính giải mã / mã hóa JPEG. */
'use strict';
importScripts('anh.js');
const A = self.QVAnh;
const CO_OFF = typeof OffscreenCanvas !== 'undefined' && (() => { try { return !!new OffscreenCanvas(1, 1).getContext('2d'); } catch (e) { return false; } })() && !!OffscreenCanvas.prototype.convertToBlob;
const cho = new Map(); let soNho = 0;
const nho = (viec, dl, chuyen) => new Promise((ok, loi) => { const id = 'n' + (++soNho); cho.set(id, { ok, loi }); postMessage({ nho: id, viec, dl }, chuyen || []); });

async function giaiMa(blob, canh) {
  if (!CO_OFF) return nho('giaiMa', { blob, canh });
  const b = await createImageBitmap(blob);
  const tl = Math.min(1, canh / Math.max(b.width, b.height)), w = Math.round(b.width * tl), h = Math.round(b.height * tl);
  const c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high'; x.drawImage(b, 0, 0, w, h); b.close();
  const px = x.getImageData(0, 0, w, h).data;
  c.width = c.height = 1;
  return { px, w, h };
}
async function maHoa(px, w, h, q) {
  if (!CO_OFF) return nho('maHoa', { px, w, h, q }, [px.buffer]);
  const c = new OffscreenCanvas(w, h);
  c.getContext('2d').putImageData(new ImageData(px, w, h), 0, 0);
  const b = await c.convertToBlob({ type: 'image/jpeg', quality: q });
  const buf = await b.arrayBuffer(); c.width = c.height = 1;
  return buf;
}
async function nen(u8) {
  if (typeof CompressionStream === 'undefined') return null;
  return new Response(new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer();
}

const CANH_GOC = 3200;                                               // cạnh dài tối đa của ảnh gốc lưu tạm
const MM = 25.4, A4 = [210, 297], THE = [85.6, 54];

/** Nắn + lọc một ảnh thành đúng cỡ (mm) ở dpi cho trước, không phóng quá độ nét có thật. */
async function nanMot(p, loc, mm, dpi) {
  const q = A.xoayGoc(p.goc, p.xoay || 0);
  const co = A.coGiay(q, p.w, p.h);
  let ow = mm[0] / MM * dpi, oh = mm[1] / MM * dpi;
  const du = Math.min(1, Math.max(co.rong / ow, co.cao / oh) * 1.15);
  ow = Math.max(16, Math.round(ow * du)); oh = Math.max(16, Math.round(oh * du));
  const canh = Math.max(p.w, p.h) * Math.min(1, 1.5 * Math.max(ow / co.rong, oh / co.cao));   // chỉ giải mã đủ dùng
  let s = await giaiMa(new Blob([p.buf], { type: 'image/jpeg' }), Math.max(400, Math.round(canh)));
  const px = A.nanPhang(s.px, s.w, s.h, q, ow, oh); s = null;
  A.loc(px, ow, oh, loc);
  return { px, w: ow, h: oh };
}
/** Tờ giấy rộng × cao bao nhiêu mm: gần A4 thì ép đúng A4; khác thì giữ tỉ lệ, nằm giữa trang. */
function coTrang(p) {
  const ti = A.coGiay(A.xoayGoc(p.goc, p.xoay || 0), p.w, p.h).ti;
  if (Math.abs(ti / 1.4142 - 1) < 0.13) return { trang: A4, giay: A4 };
  if (Math.abs(ti * 1.4142 - 1) < 0.13) return { trang: [297, 210], giay: [297, 210] };
  const trang = ti >= 1 ? A4 : [297, 210], R = trang[0] - 20, C = trang[1] - 20;
  const r = Math.min(R, C / ti);
  return { trang, giay: [r, r * ti] };
}
/** Dựng một trang → điểm ảnh + khung đặt trên trang (mm) */
async function dungTrang(t, dpi) {
  if (t.phan.length === 1) {
    const p = Object.assign({}, t.phan[0], { xoay: (t.phan[0].xoay || 0) + (t.xoay || 0) });
    const c = coTrang(p), a = await nanMot(p, t.loc, c.giay, dpi);
    return Object.assign(a, { trang: c.trang, dat: [(c.trang[0] - c.giay[0]) / 2, (c.trang[1] - c.giay[1]) / 2, c.giay[0], c.giay[1]] });
  }
  // ghép 2 mặt giấy tờ lên một A4: thẻ đúng cỡ thật (hoặc phóng to), giấy tờ khác vừa nửa trang
  const W = Math.round(A4[0] / MM * dpi), H = Math.round(A4[1] / MM * dpi), nen = new Uint8ClampedArray(W * H * 4).fill(255);
  for (let k = 0; k < 2; k++) {
    const p = t.phan[k], ti = A.coGiay(A.xoayGoc(p.goc, p.xoay || 0), p.w, p.h).ti;
    let mm;
    if (ti > 0.55 && ti < 0.73) mm = THE.map(v => v * (t.phongTo ? 1.8 : 1));
    else { const r = Math.min(170, 125 / ti); mm = [r, r * ti]; }
    const a = await nanMot(p, t.loc, mm, dpi);
    const rw = Math.round(mm[0] / MM * dpi), rh = Math.round(mm[1] / MM * dpi);
    const b = a.w === rw && a.h === rh ? a.px : A.nanPhang(a.px, a.w, a.h, A.TOAN_KHUNG(), rw, rh);
    const x0 = (W - rw) >> 1, y0 = Math.round(H * (k ? 0.73 : 0.27) - rh / 2);
    for (let y = 0; y < rh; y++) if (y + y0 >= 0 && y + y0 < H) nen.set(b.subarray(y * rw * 4, (y + 1) * rw * 4), ((y + y0) * W + x0) * 4);
  }
  return { px: nen, w: W, h: H, trang: A4, dat: [0, 0, A4[0], A4[1]] };
}

const VIEC = {
  /** Khung hình camera thu nhỏ → 4 góc (nhanh; ky: dò kỹ) */
  do: d => A.doMep(d.px, d.w, d.h, !d.ky),
  /** Ảnh mới: thu nhỏ, mã hóa lại (bỏ luôn vị trí GPS và thông tin máy trong ảnh), dò mép, chấm chất lượng */
  async nhap(d) {
    const s = await giaiMa(d.blob, CANH_GOC), m = A.doMep(s.px, s.w, s.h);
    const c = A.coGiay(m.goc, s.w, s.h), tl = Math.min(1, 1100 / Math.max(c.rong, c.cao));
    const w = Math.max(16, Math.round(c.rong * tl)), h = Math.max(16, Math.round(c.cao * tl));
    const diem = A.chamDiem(A.nanPhang(s.px, s.w, s.h, m.goc, w, h), w, h);
    const canhBao = [m.tin ? '' : 'mep', m.thieuGoc ? 'goc' : '', diem.mo ? 'mo' : '', diem.toi ? 'toi' : ''].filter(Boolean);
    const W = s.w, H = s.h;
    let thu = null;
    if (d.loc) {                                                     // làm luôn ảnh thu nhỏ, khỏi giải mã lần hai
      const k = coTrang({ goc: m.goc, w: W, h: H }), t = 420 / 297, tw = Math.round(k.giay[0] * t), th = Math.round(k.giay[1] * t), W2 = Math.round(k.trang[0] * t), H2 = Math.round(k.trang[1] * t);
      // nắn ở cỡ gấp đôi rồi thu nhỏ cho chữ không răng cưa
      const a = A.loc(A.nanPhang(s.px, W, H, m.goc, tw * 2, th * 2), tw * 2, th * 2, d.loc), n = new Uint8ClampedArray(W2 * H2 * 4).fill(255), x0 = (W2 - tw) >> 1, y0 = (H2 - th) >> 1;
      for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) { const i = (y * 2 * tw * 2 + x * 2) * 4, j = i + tw * 8, o = ((y + y0) * W2 + x + x0) * 4; for (let e = 0; e < 3; e++) n[o + e] = (a[i + e] + a[i + 4 + e] + a[j + e] + a[j + 4 + e]) >> 2; }
      thu = await maHoa(n, W2, H2, 0.75);
    }
    const buf = await maHoa(s.px, W, H, 0.9);
    return { thu, buf, w: W, h: H, goc: m.goc, tin: m.tin, canhBao, diem };
  },
  /** Ảnh xem trước / thu nhỏ của trang */
  async xem(d) {
    const dai = d.canh / (297 / MM), a = await dungTrang(d.trang, dai);
    const w = a.w, h = a.h;
    return { buf: await maHoa(a.px, w, h, d.q || 0.8), w, h, trang: a.trang, dat: a.dat };
  },
  /** Trang cho PDF: thử hạ chất lượng rồi hạ dpi tới khi vừa ngân sách byte (nếu có) */
  async pdf(d) {
    let dpi = d.dpi, q = d.q, ra = null;
    for (let vong = 0; vong < 7; vong++) {
      const a = await dungTrang(d.trang, dpi), w = a.w, h = a.h, chung = { w, h, trang: a.trang, dat: a.dat, dpi, q };
      const den = d.trang.loc === 'den' ? await nen(A.motBit(a.px, w, h)) : null;
      if (den) ra = Object.assign(chung, { buf: den, kieu: 'bit' });
      else {
        const thu = CO_OFF ? null : a.px.slice();
        ra = Object.assign(chung, { buf: await maHoa(a.px, w, h, q), kieu: d.trang.loc === 'xam' ? 'xam' : 'mau' });
        for (let k = 0; d.tran && ra.buf.byteLength > d.tran && k < 3 && q > 0.36; k++) {
          q = Math.max(0.35, q - 0.14);
          ra = Object.assign(chung, { q, buf: await maHoa(CO_OFF ? a.px : thu.slice(), w, h, q), kieu: ra.kieu });
        }
      }
      if (!d.tran || ra.buf.byteLength <= d.tran || dpi <= 72) break;
      dpi = Math.max(72, Math.round(dpi * Math.max(0.6, Math.min(0.88, Math.sqrt(d.tran / ra.buf.byteLength)))));
    }
    return ra;
  }
};

onmessage = async e => {
  const m = e.data;
  if (m.traNho) { const c = cho.get(m.traNho); cho.delete(m.traNho); if (m.loi) c.loi(new Error(m.loi)); else c.ok(m.kq); return; }
  try {
    const t0 = performance.now(), kq = await VIEC[m.viec](m.dl);
    kq.ms = Math.round(performance.now() - t0);
    postMessage({ id: m.id, kq }, kq.buf ? [kq.buf] : []);
  } catch (err) { postMessage({ id: m.id, loi: String(err && err.message || err) }); }
};
