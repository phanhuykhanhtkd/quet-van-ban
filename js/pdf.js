/* Ghi PDF từ ảnh JPEG (hoặc ảnh 1 bit), không dùng thư viện ngoài. Đơn vị vào: mm. */
(function (goc) {
  'use strict';
  const PT = 72 / 25.4, so = v => (Math.round(v * 100) / 100).toString();
  const chu = s => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; };
  const hex16 = s => { let r = 'FEFF'; for (let i = 0; i < s.length; i++) r += s.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase(); return '<' + r + '>'; };

  /** Nhận từng trang một, chỉ giữ dữ liệu đã nén. */
  function taoPdf(tieuDe) {
    const phan = [], vt = [0]; let dai = 0, soDt = 2;
    const them = x => { const u = typeof x === 'string' ? chu(x) : x; phan.push(u); dai += u.byteLength; };
    const mo = n => { vt[n] = dai; them(n + ' 0 obj\n'); };
    const trang = [];
    them('%PDF-1.5\n%\xE2\xE3\xCF\xD3\n');
    return {
      them(t) {
        const anh = ++soDt, nd = ++soDt, tr = ++soDt, u = new Uint8Array(t.buf);
        // JPEG do canvas tạo luôn có 3 kênh màu
        mo(anh); them('<</Type/XObject/Subtype/Image/Width ' + t.w + '/Height ' + t.h + (t.kieu === 'bit'
          ? '/ColorSpace/DeviceGray/BitsPerComponent 1/Filter/FlateDecode/DecodeParms<</Predictor 15/Colors 1/BitsPerComponent 1/Columns ' + t.w + '>>'
          : '/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode') + '/Length ' + u.length + '>>\nstream\n');
        them(u); them('\nendstream\nendobj\n');
        const [x, y, w, h] = t.dat, lenh = 'q ' + so(w * PT) + ' 0 0 ' + so(h * PT) + ' ' + so(x * PT) + ' ' + so((t.trang[1] - y - h) * PT) + ' cm /A Do Q';
        mo(nd); them('<</Length ' + lenh.length + '>>\nstream\n' + lenh + '\nendstream\nendobj\n');
        mo(tr); them('<</Type/Page/Parent 2 0 R/MediaBox[0 0 ' + so(t.trang[0] * PT) + ' ' + so(t.trang[1] * PT) + ']/Resources<</XObject<</A ' + anh + ' 0 R>>>>/Contents ' + nd + ' 0 R>>\nendobj\n');
        trang.push(tr);
      },
      get dai() { return dai; },
      xong() {
        mo(1); them('<</Type/Catalog/Pages 2 0 R>>\nendobj\n');
        mo(2); them('<</Type/Pages/Count ' + trang.length + '/Kids[' + trang.map(n => n + ' 0 R').join(' ') + ']>>\nendobj\n');
        const tt = ++soDt; mo(tt); them('<</Title' + hex16(tieuDe || '') + '>>\nendobj\n');
        const x = dai; let b = 'xref\n0 ' + (soDt + 1) + '\n0000000000 65535 f \n';
        for (let i = 1; i <= soDt; i++) b += String(vt[i]).padStart(10, '0') + ' 00000 n \n';
        them(b + 'trailer\n<</Size ' + (soDt + 1) + '/Root 1 0 R/Info ' + tt + ' 0 R>>\nstartxref\n' + x + '\n%%EOF\n');
        return phan;
      }
    };
  }

  /** Tên tệp: ngày_loại_số hiệu_trích yếu. Bỏ ký tự Windows và iOS không nhận. */
  function tenTep(m, duoi) {
    const sach = s => {
      s = String(s || '').normalize('NFC');
      if (!m.giuDau) s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
      return s.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[\\\/:*?"<>|_#%&{}$!'@`=+]+/g, '-').replace(/\s+/g, '-').replace(/-{2,}/g, '-').replace(/^[-.]+|[-.]+$/g, '');
    };
    const ph = [sach(m.ngay), sach(m.loai), sach(m.so), Array.from(sach(m.trichYeu)).slice(0, 80).join('').replace(/[-.]+$/, '')].filter(Boolean);
    return (ph.join('_') || 'tai-lieu') + '.' + (duoi || 'pdf');
  }
  const API = { taoPdf, tenTep };
  goc.QVPdf = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof self !== 'undefined' ? self : globalThis);
