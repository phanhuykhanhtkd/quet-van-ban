/* THỬ NGHIỆM: nhận dạng chữ tiếng Việt ngay trên máy (Tesseract, tệp kèm trong thu-vien/) và sửa trước khi xuất Word.
 * Tệp này và bộ nhận dạng chỉ được tải khi bấm "Lấy chữ" lần đầu. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id), D = window.QVDocx, U = window.QVApp, GOC = new URL('thu-vien/tesseract/', document.baseURI).href;
  let may = null, luot = 0, i = 0, bao = null, ban = false, url = '';
  const trang = () => U.S.trang[i];

  async function moMay(l) {
    if (may) return may;
    if (!window.Tesseract) await U.napTep('thu-vien/tesseract/tesseract.min.js');
    const m = await window.Tesseract.createWorker('vie', 1, { workerPath: GOC + 'worker.min.js', corePath: GOC + 'tesseract-core-simd-lstm.wasm.js', langPath: GOC, workerBlobURL: false, cacheMethod: 'none', gzip: true, logger: m => bao && bao(m), errorHandler: () => {} });
    await m.setParameters({ preserve_interword_spaces: '1' });
    if (l !== luot) { await m.terminate().catch(() => {}); return null; }   // đã hủy trong lúc đang mở
    return (may = m);
  }
  const tatMay = async () => { const m = may; may = null; if (m) await m.terminate().catch(() => {}); };

  /** Kết quả Tesseract → đoạn văn, đoán căn giữa theo vị trí, đánh dấu từ chưa chắc */
  function thanhDoan(data, w, h) {
    const ds = [];
    (data.blocks || []).forEach(b => {
      const ls = b.paragraphs.flatMap(p => p.lines).filter(l => l.words.some(x => x.text.trim())); if (!ls.length) return;
      const phai = Math.max(...ls.map(l => l.bbox.x1)), cao = ls.map(l => l.bbox.y1 - l.bbox.y0).sort((x, y) => x - y)[ls.length >> 1];
      let nay = null, truoc = null;
      ls.forEach(l => {
        const x = l.bbox, t = x.x0 / w, ph = 1 - x.x1 / w, giua = t > 0.2 && ph > 0.15 && Math.abs(t - ph) < 0.09, dau = l.words[0].text.trim();
        // sang đoạn mới: dòng trên kết thúc sớm, cách xa, đổi kiểu căn, hoặc mở đầu bằng số mục, gạch đầu dòng
        if (!nay || truoc.x1 < phai - 0.12 * w || x.y0 - truoc.y1 > 1.1 * cao || (nay.can === 'giua') !== giua || /^([-–+•*]|\(?\d{1,2}[.)]|[a-zđ]\)|[IVX]{1,5}\.)$/.test(dau)) { nay = { can: giua ? 'giua' : 'deu', manh: [] }; ds.push(nay); }
        l.words.forEach(v => { if (!v.text.trim()) return; const muc = !nay.manh.length && /^\d{1,2}[.)]$/.test(v.text); if (nay.manh.length) nay.manh.push([' ', 0]); nay.manh.push([v.text, !muc && D.canKiem(v.text) ? 2 : v.confidence < 80 ? 1 : 0, [v.bbox.x0 / w, v.bbox.y0 / h, v.bbox.x1 / w, v.bbox.y1 / h].map(z => +z.toFixed(4))]); });
        truoc = x;
      });
    });
    return ds;
  }

  function veChu() {
    const o = $('ocrChu'), t = trang(); o.textContent = ''; $('ocrDau').hidden = true;
    $('ocrTen').textContent = 'Trang ' + (i + 1) + '/' + U.S.trang.length; $('ocrTruoc').disabled = !i; $('ocrSau').disabled = i >= U.S.trang.length - 1;
    o.contentEditable = t.chu ? 'true' : 'false'; $('ocrNhac').hidden = !t.chu; $('ocrCan').hidden = !t.chu;
    if (!t.chu) { const p = document.createElement('p'); p.textContent = 'Trang này chưa lấy chữ.'; o.append(p); }
    else t.chu.forEach(d => { const p = document.createElement('p'); p.dataset.can = d.can; d.manh.forEach(([c, k, b]) => { if (!k) return p.append(c); const m = document.createElement('mark'); m.textContent = c; m.className = k === 2 ? 'so' : 'ngo'; if (b) m.dataset.b = b.join(','); p.append(m); }); if (!d.manh.length) p.append(document.createElement('br')); o.append(p); });
    dem();
  }
  function docChu() {                                                // đọc lại từ ô sửa, chỉ lấy chữ, không giữ định dạng dán vào
    const ds = []; let nay = null;
    const moi = can => { nay = { can: can || 'deu', manh: [] }; ds.push(nay); };
    (function di(n, khoi) { n.childNodes.forEach(c => {
      if (c.nodeType === 3) { if (!nay) moi(); if (c.data) { const m = n.nodeName === 'MARK' ? n : null; nay.manh.push(m ? [c.data, m.className === 'so' ? 2 : 1, m.dataset.b ? m.dataset.b.split(',').map(Number) : undefined] : [c.data, 0]); } }
      else if (c.nodeName === 'BR') { if (khoi && c !== n.lastChild) moi(n.dataset && n.dataset.can); }
      else if (/^(P|DIV|LI|H\d)$/.test(c.nodeName)) { moi(c.dataset.can); di(c, true); nay = null; }
      else di(c, khoi);
    }); })($('ocrChu'), false);
    return ds;
  }
  const dem = () => { const n = $('ocrChu').querySelectorAll('mark').length; $('ocrNhac').textContent = n ? 'Còn ' + n + ' chỗ cần so với ảnh: vàng = chưa chắc, cam = số hiệu, ngày, số tiền. Chạm để xem trên ảnh, chạm lần nữa nếu đã đúng.' : 'Đã xem hết các chỗ được đánh dấu. Vẫn nên đọc lại toàn bộ một lượt.'; };
  let hLuu; const giu = () => { const t = trang(); if (t && t.chu) { t.chu = docChu(); clearTimeout(hLuu); hLuu = setTimeout(U.luu, 500); } dem(); };

  async function veAnh() {
    const n = i, r = await U.goi('xem', { trang: await U.goiTrang(trang()), canh: 1500 }); if (n !== i || $('ocr').hidden) return;
    if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(new Blob([r.buf], { type: 'image/jpeg' })); $('ocrAnh').src = url;
  }
  const chuyen = n => { giu(); i = Math.max(0, Math.min(U.S.trang.length - 1, n)); veChu(); veAnh().catch(e => U.toast(e.message)); };

  async function lamMot(n, l) {
    const t = U.S.trang[n], ten = 'Trang ' + (n + 1) + '/' + U.S.trang.length;
    bao = m => { if (l !== luot) return; const v = m.progress || 0; $('ocrThanh').value = v; $('ocrTd').textContent = m.status === 'recognizing text' ? ten + ': đang đọc chữ ' + Math.round(v * 100) + '%' : 'Đang chuẩn bị bộ nhận dạng (lần đầu tải khoảng 6 MB)…'; };
    const m = await moMay(l); if (!m || l !== luot) return;
    const g = await U.goiTrang(t); g.loc = 'xam'; const r = await U.goi('xem', { trang: g, canh: 2500, q: 0.92 });
    if (l !== luot) return;
    const kq = await m.recognize(new Blob([r.buf], { type: 'image/jpeg' }), {}, { blocks: true, text: false }); if (l !== luot) return;
    t.chu = thanhDoan(kq.data, r.w, r.h); if (!t.chu.length) t.chu = [{ can: 'deu', manh: [] }]; await U.luu();
  }
  async function chay(ds) {
    if (ban) return; if (ds.some(n => U.S.trang[n].chu) && !await U.hoi('Lấy chữ lại sẽ thay phần đã sửa ở trang này. Tiếp tục?', 'Lấy lại')) return;
    ban = true; const l = ++luot; $('ocrTien').hidden = false; $('ocrNut').hidden = true; $('ocrThanh').value = 0; $('ocrTd').textContent = 'Đang mở bộ nhận dạng…';
    try { for (const n of ds) { await lamMot(n, l); if (l !== luot) break; if (n === i) veChu(); } }
    catch (e) { if (l === luot) U.toast('Chưa lấy được chữ: ' + (e && e.message || e || 'lỗi bộ nhận dạng') + (navigator.onLine ? '' : '. Lần đầu cần có mạng để tải bộ nhận dạng.'), 8000); }
    finally { if (l === luot) { await tatMay(); ban = false; $('ocrTien').hidden = true; $('ocrNut').hidden = false; } }
  }
  $('ocrHuy').onclick = async () => { luot++; await tatMay(); ban = false; $('ocrTien').hidden = true; $('ocrNut').hidden = false; U.toast('Đã hủy'); };
  $('ocrMot').onclick = () => { giu(); chay([i]); };
  $('ocrHet').onclick = () => { giu(); const ds = U.S.trang.map((t, n) => n).filter(n => !U.S.trang[n].chu); ds.length ? chay(ds) : U.toast('Mọi trang đã lấy chữ'); };
  $('ocrTruoc').onclick = () => chuyen(i - 1); $('ocrSau').onclick = () => chuyen(i + 1);
  $('ocrDong').onclick = () => { giu(); if (ban) $('ocrHuy').click(); $('ocr').hidden = true; if (url) URL.revokeObjectURL(url); url = ''; $('ocrAnh').removeAttribute('src'); };
  $('ocrChu').oninput = e => { document.querySelectorAll('#ocrChu mark').forEach(m => { if (!m.textContent) m.remove(); }); giu(); };
  $('ocrChu').onpaste = e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); };
  $('ocrChu').ondrop = e => e.preventDefault();
  let vuaXem = null;
  $('ocrChu').onclick = e => {
    const m = e.target.closest('mark'); $('ocrDau').hidden = true; if (!m) { vuaXem = null; return; }
    if (vuaXem === m) { m.replaceWith(m.textContent); vuaXem = null; giu(); return; }
    vuaXem = m; if (!m.dataset.b) return; const [a, b, c, d] = m.dataset.b.split(',').map(Number), s = $('ocrDau').style, k = $('ocrKhung');
    s.left = a * 100 - 0.6 + '%'; s.top = b * 100 - 0.4 + '%'; s.width = (c - a) * 100 + 1.2 + '%'; s.height = (d - b) * 100 + 0.8 + '%'; $('ocrDau').hidden = false; const im = $('ocrAnh'); k.scrollTo({ top: im.clientHeight * b - k.clientHeight / 2, left: im.clientWidth * a - k.clientWidth / 2 });
  };
  document.querySelectorAll('[data-dcan]').forEach(b => { b.onpointerdown = e => e.preventDefault(); b.onclick = () => { const s = getSelection(), n = s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement), p = n && n.closest('#ocrChu p,#ocrChu div'); if (!p) return U.toast('Chạm vào một đoạn trước'); p.dataset.can = b.dataset.dcan; giu(); }; });
  $('ocrWord').onclick = async () => {
    giu(); const co = U.S.trang.filter(t => t.chu), thieu = U.S.trang.length - co.length; if (!co.length) return U.toast('Chưa có trang nào lấy chữ');
    const con = co.reduce((s, t) => s + t.chu.reduce((a, d) => a + d.manh.filter(m => m[1]).length, 0), 0);
    if (!await U.hoi('Xuất Word (thử nghiệm)\n' + (thieu ? '• ' + thieu + ' trang chưa lấy chữ sẽ không có trong file.\n' : '') + (con ? '• Còn ' + con + ' chỗ chưa xem lại, sẽ tô vàng trong Word.\n' : '') + '• Số hiệu, ngày, số tiền: luôn so lại với bản giấy.\n• KHÔNG giữ được: bảng, hai cột (quốc hiệu và tên cơ quan), chữ đậm, nghiêng, cỡ chữ, con dấu, chữ ký, hình ảnh.', 'Xuất Word')) return;
    const loai = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', f = new File(D.taoDocx(co.map(t => ({ doan: t.chu }))), window.QVPdf.tenTep(U.S.meta, 'docx'), { type: loai });
    U.gui(f);
  };
  window.QVOcr = { mo() { i = 0; $('ocr').hidden = false; veChu(); veAnh().catch(e => U.toast(e.message)); } };
})();
