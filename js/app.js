/* Giao diện Quét văn bản: chụp, sửa trang, sắp xếp, xuất PDF. Mọi xử lý nằm trong trình duyệt. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id), K = window.QVKho, P = window.QVPdf;
  const TEN_LOC = { goc: 'Gốc', mau: 'Giữ màu mực', xam: 'Xám', den: 'Trắng đen' };
  const TEN_CANH = { mep: 'Chưa chắc mép giấy', goc: 'Thiếu góc', mo: 'Ảnh mờ', toi: 'Ảnh tối' };
  const MUC = { nhe: { dpi: 120, q: 0.5 }, chuan: { dpi: 170, q: 0.68 }, net: { dpi: 240, q: 0.82 } };
  const S = { trang: [], meta: { ngay: '', loai: '', so: '', trichYeu: '', giuDau: false }, muc: 'chuan', gioiHan: 0, daXuat: false, loc: 'mau' };
  const chon = new Set(), url = {};
  let pdf = null, dangNhap = 0, theHe = 0;                          // theHe tăng mỗi lần xóa sạch: việc dở của lượt cũ phải bỏ

  /* ---------- tiện ích ---------- */
  let hToast; const toast = (t, lau) => { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(hToast); hToast = setTimeout(() => { $('toast').hidden = true; }, lau || 3500); };
  const hoi = (t, co) => new Promise(ok => {
    const d = $('hoi'); $('hoiChu').textContent = t; $('hoiCo').textContent = co || 'Có';
    const xong = v => { $('hoiCo').onclick = $('hoiKhong').onclick = d.oncancel = null; if (d.open) d.close(); ok(v); };
    $('hoiCo').onclick = () => xong(true); $('hoiKhong').onclick = () => xong(false); d.oncancel = () => xong(false); d.showModal();
  });
  const ma = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const coMB = b => b < 1e6 ? Math.max(1, Math.round(b / 1e3)) + ' KB' : (b / 1e6).toFixed(1).replace('.', ',') + ' MB';
  const homNay = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
  function datUrl(k, buf) { if (url[k]) URL.revokeObjectURL(url[k]); if (buf) return (url[k] = URL.createObjectURL(new Blob([buf], { type: 'image/jpeg' }))); delete url[k]; return ''; }

  /* ---------- worker ---------- */
  let W = null, soViec = 0; const doi = new Map();
  async function giupWorker(m) {                                    // trình duyệt không có OffscreenCanvas trong worker
    const c = document.createElement('canvas');
    try {
      if (m.viec === 'giaiMa') {
        const u = URL.createObjectURL(m.dl.blob), i = new Image();
        try {
          i.src = u; await i.decode();
          const tl = Math.min(1, m.dl.canh / Math.max(i.naturalWidth, i.naturalHeight)), w = Math.round(i.naturalWidth * tl), h = Math.round(i.naturalHeight * tl);
          c.width = w; c.height = h; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(i, 0, 0, w, h);
          const px = x.getImageData(0, 0, w, h).data; W.postMessage({ traNho: m.nho, kq: { px, w, h } }, [px.buffer]);
        } finally { URL.revokeObjectURL(u); }
      } else {
        c.width = m.dl.w; c.height = m.dl.h; c.getContext('2d').putImageData(new ImageData(m.dl.px, m.dl.w, m.dl.h), 0, 0);
        const b = await new Promise(ok => c.toBlob(ok, 'image/jpeg', m.dl.q)); if (!b) throw new Error('Không mã hóa được ảnh');
        const buf = await b.arrayBuffer(); W.postMessage({ traNho: m.nho, kq: buf }, [buf]);
      }
    } catch (e) { W.postMessage({ traNho: m.nho, loi: m.viec === 'giaiMa' ? 'Không đọc được ảnh này' : String(e.message || e) }); }
    c.width = c.height = 0;
  }
  function moWorker() {
    W = new Worker('js/xu-ly.js');
    W.onmessage = e => { const m = e.data; if (m.nho) return void giupWorker(m); const d = doi.get(m.id); doi.delete(m.id); if (d) m.loi ? d.loi(new Error(m.loi)) : d.ok(m.kq); };
    W.onerror = e => { doi.forEach(d => d.loi(new Error(e.message || 'Lỗi xử lý ảnh'))); doi.clear(); W.terminate(); W = null; };
  }
  let hang = Promise.resolve();
  function goi(viec, dl, chuyen) {                                  // làm lần lượt từng trang để không đầy bộ nhớ
    const chay = () => new Promise((ok, loi) => { if (!W) moWorker(); const id = ++soViec; doi.set(id, { ok, loi }); W.postMessage({ id, viec, dl }, chuyen || []); });
    const r = hang.then(chay, chay); hang = r.catch(() => {}); return r;
  }
  /** Gói đủ dữ liệu một trang cho worker (đọc ảnh gốc từ bộ nhớ tạm, không giữ lại) */
  async function goiTrang(t) {
    const phan = [];
    for (const p of t.phan) { const buf = await K.doc('anh', p.anh); if (!buf) throw new Error('Bộ nhớ tạm đã mất ảnh gốc của trang này'); phan.push({ buf, w: p.w, h: p.h, goc: p.goc, xoay: p.xoay }); }
    return { phan, loc: t.loc, xoay: t.xoay || 0, phongTo: !!t.phongTo };
  }

  /* ---------- lưu tạm ---------- */
  let hLuu = Promise.resolve();
  function luu() {
    const b = JSON.parse(JSON.stringify({ trang: S.trang, meta: S.meta, muc: S.muc, gioiHan: S.gioiHan, daXuat: S.daXuat, loc: S.loc, luc: Date.now() }));
    hLuu = hLuu.then(() => K.ghi('phien', 'dang', b)).catch(e => toast('Không lưu tạm được (' + (e && e.name || 'lỗi') + '). Hãy xuất PDF ngay để không mất.', 8000));
    return hLuu;
  }
  function doiND() { S.daXuat = false; pdf = null; $('ketQua').hidden = true; veTrangThai(); return luu(); }
  function veTrangThai() {
    const n = S.trang.length, b = $('thongBaoLuu');
    $('trong').hidden = n > 0; $('them').hidden = !n; $('nutXoaHet').hidden = !n; $('nutXuat').disabled = !n || dangNhap > 0;
    $('soTrang').textContent = dangNhap ? 'đang xử lý ' + dangNhap + '…' : n + ' trang';
    b.hidden = !n; b.classList.toggle('canh', !S.daXuat);
    b.textContent = S.daXuat ? 'Đã xuất PDF. Bản ở đây chỉ là lưu tạm trên máy này; bấm “Xóa sạch” khi xong.'
      : 'CHƯA XUẤT · ' + n + ' trang chỉ đang lưu tạm trên máy này. Trình duyệt có thể tự xóa, hãy xuất PDF sớm.';
  }

  /* ---------- lưới trang ---------- */
  function veLuoi() {
    const l = $('luoi'); l.textContent = '';
    S.trang.forEach((t, i) => {
      const li = document.createElement('li'); li.dataset.id = t.id; if (chon.has(t.id)) li.className = 'chon';
      const mo = document.createElement('button'); mo.className = 'mo'; mo.setAttribute('aria-label', 'Sửa trang ' + (i + 1));
      const im = document.createElement('img'); im.alt = 'Trang ' + (i + 1); im.draggable = false; if (url[t.id]) im.src = url[t.id];
      mo.append(im); mo.onclick = () => moSua(t.id); li.append(mo);
      const cb = canhBao(t); if (cb) { const s = document.createElement('span'); s.className = 'nhan'; s.textContent = cb; li.append(s); }
      const bar = document.createElement('div'); bar.className = 'bar';
      const nut = (chu, ten, fn, lop) => { const b = document.createElement('button'); b.textContent = chu; b.setAttribute('aria-label', ten + ' trang ' + (i + 1)); if (lop) b.className = lop; if (fn) b.onclick = fn; bar.append(b); return b; };
      nut('‹', 'Đưa lên trước', () => doiCho(i, i - 1)).disabled = !i;
      const tay = nut('⠿ ' + (i + 1), 'Giữ và kéo để đổi chỗ', null, 'tay'); tay.onpointerdown = e => batKeo(e, t.id);
      nut('›', 'Đưa ra sau', () => doiCho(i, i + 1)).disabled = i === S.trang.length - 1;
      const c = nut(chon.has(t.id) ? '☑' : '☐', 'Chọn', () => { chon.has(t.id) ? chon.delete(t.id) : chon.add(t.id); veLuoi(); }); c.setAttribute('aria-pressed', chon.has(t.id));
      li.append(bar); l.append(li);
    });
    $('chonBar').hidden = !chon.size; document.body.classList.toggle('cochon', chon.size > 0); $('chonSo').textContent = 'Đã chọn ' + chon.size + ' trang';
    const c2 = S.trang.filter(t => chon.has(t.id)); $('nutGhep').disabled = c2.length !== 2 || c2.some(t => t.phan.length !== 1);
    veTrangThai();
  }
  const canhBao = t => [...new Set(t.phan.flatMap(p => p.canhBao || []))].map(k => TEN_CANH[k]).join(' · ');
  function doiCho(i, j) { if (j < 0 || j >= S.trang.length) return; const [t] = S.trang.splice(i, 1); S.trang.splice(j, 0, t); veLuoi(); doiND(); }
  function batKeo(e, id) {
    e.preventDefault(); const tay = e.currentTarget; let toi = null, cuon = 0, x = e.clientX, y = e.clientY;
    const bong = document.createElement('img'); bong.className = 'bong'; bong.alt = ''; bong.src = url[id] || ''; document.body.append(bong);
    const li = tay.closest('li'); li.classList.add('keo'); tay.setPointerCapture(e.pointerId);
    const ve = () => { bong.style.left = x - 55 + 'px'; bong.style.top = y - 150 + 'px'; const o = document.elementFromPoint(x, y), m = o && o.closest('.luoi li'); document.querySelectorAll('.luoi li.chon').forEach(k => k.classList.remove('chon')); toi = m ? m.dataset.id : toi; if (m) m.classList.add('chon'); };
    const h = setInterval(() => { cuon = y < 90 ? -9 : y > innerHeight - 130 ? 9 : 0; if (cuon) { scrollBy(0, cuon); ve(); } }, 16);
    tay.onpointermove = v => { x = v.clientX; y = v.clientY; ve(); };
    const het = ok => { clearInterval(h); bong.remove(); tay.onpointermove = tay.onpointerup = tay.onpointercancel = null; const a = S.trang.findIndex(t => t.id === id), b = S.trang.findIndex(t => t.id === toi); if (ok && b >= 0 && a !== b) doiCho(a, b); else veLuoi(); };
    tay.onpointerup = () => het(true); tay.onpointercancel = () => het(false); ve();
  }

  /* ---------- thêm trang ---------- */
  let thayCho = null;                                                // {id, phan}: đang chụp lại trang nào
  async function themAnh(blob) {
    const he = theHe; dangNhap++; veTrangThai();
    try {
      const don = !thayCho, kq = await goi('nhap', { blob, loc: don ? S.loc : '' }), k = ma();
      if (he !== theHe) return null;
      await K.ghi('anh', k, kq.buf);
      if (he !== theHe) { await K.xoa('anh', k); return null; }
      const p = { anh: k, w: kq.w, h: kq.h, goc: kq.goc, xoay: 0, canhBao: kq.canhBao };
      let t = thayCho && S.trang.find(x => x.id === thayCho.id);
      if (t) { const cu = t.phan[thayCho.phan].anh; t.phan[thayCho.phan] = p; delete t.chu; thayCho = null; await doiND(); await K.xoa('anh', cu); }
      else { t = { id: ma(), phan: [p], loc: S.loc, xoay: 0 }; S.trang.push(t); await doiND(); }
      if (don && kq.thu) await giuThu(t, kq.thu); else await veThu(t);
      return kq;
    } catch (e) { toast('Không thêm được ảnh: ' + (e.name === 'QuotaExceededError' ? 'bộ nhớ trên máy đã đầy. Hãy xuất PDF rồi xóa bớt.' : e.message), 7000); return null; }
    finally { dangNhap--; veLuoi(); }
  }
  async function giuThu(t, buf) { if (!S.trang.includes(t)) return; await K.ghi('thu', t.id, buf); if (S.trang.includes(t)) datUrl(t.id, buf); else await K.xoa('thu', t.id); }
  async function veThu(t) { const r = await goi('xem', { trang: await goiTrang(t), canh: 420, q: 0.72 }); await giuThu(t, r.buf); const i = document.querySelector('.luoi li[data-id="' + t.id + '"] img'); if (i && url[t.id]) i.src = url[t.id]; }
  async function nhanTep(inp) { const ds = [...inp.files]; inp.value = ''; if (!ds.length) return; const he = theHe; for (const f of ds) { if (he !== theHe) break; await themAnh(f); } if (dangSua) veSua(); }
  $('tepAnh').onchange = e => nhanTep(e.target); $('tepChup').onchange = e => nhanTep(e.target);
  $('nutAnh').onclick = () => { thayCho = null; $('tepAnh').click(); };
  $('nutChup').onclick = () => { thayCho = null; moCam(); };

  /* ---------- camera ---------- */
  const cam = { luong: null, tuDong: true, h: 0, on: 0, truoc: null, chupRoi: null, ban: false, so: 0 };
  async function moCam() {
    const md = navigator.mediaDevices;
    if (!md || !md.getUserMedia) return dungNutMay('Trình duyệt này không mở được camera trực tiếp. Dùng nút chụp của máy.');
    $('cam').hidden = false; cam.so = 0; $('camSo').textContent = ''; $('camNhac').textContent = 'Đang mở camera…';
    try {
      const luong = await md.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
      if ($('cam').hidden) { luong.getTracks().forEach(t => t.stop()); return; }
      cam.luong = luong; const v = $('video'); v.srcObject = luong;
      await Promise.race([v.play().then(() => v.videoWidth ? 0 : new Promise(ok => { v.onloadeddata = ok; })), new Promise((_, x) => setTimeout(() => x(new Error('cham')), 7000))]);
      const tr = luong.getVideoTracks()[0], kn = tr.getCapabilities ? tr.getCapabilities() : {};
      $('camDen').hidden = !kn.torch; $('camDen').setAttribute('aria-pressed', 'false');
      tr.onended = () => { if (cam.luong === luong) dongCam(); };
      cam.on = 0; cam.truoc = cam.chupRoi = null; cam.dong = false; clearTimeout(cam.h); vong();
    } catch (e) {
      const tuChoi = e && e.name === 'NotAllowedError'; dongCam();
      dungNutMay(tuChoi ? 'Chưa cho phép dùng camera. Bấm “Chụp bằng máy” để dùng camera của iPhone.' : 'Camera trực tiếp không chạy. Bấm “Chụp bằng máy” để tiếp tục.');
    }
  }
  /** iPhone chỉ cho mở bảng chụp khi vừa có cú chạm, nên phải hỏi một lần */
  async function dungNutMay(t) { if (await hoi(t, 'Chụp bằng máy')) $('tepChup').click(); }
  function dongCam() { clearTimeout(cam.h); if (cam.luong) cam.luong.getTracks().forEach(t => t.stop()); cam.luong = null; $('video').srcObject = null; $('cam').hidden = true; if (dangSua) veSua(); }
  const cNho = document.createElement('canvas');
  function khungNho() { const v = $('video'), tl = 320 / Math.max(v.videoWidth, v.videoHeight), w = Math.round(v.videoWidth * tl), h = Math.round(v.videoHeight * tl); if (cNho.width !== w || cNho.height !== h) { cNho.width = w; cNho.height = h; } const x = cNho.getContext('2d', { willReadFrequently: true }); x.drawImage(v, 0, 0, w, h); return { px: x.getImageData(0, 0, w, h).data, w, h }; }
  const lechAnh = (a, b) => { if (!b || a.length !== b.length) return 99; let s = 0, n = 0; for (let i = 1; i < a.length; i += 64) { s += Math.abs(a[i] - b[i]); n++; } return s / n; };
  function datVien() { const v = $('video'), r = v.getBoundingClientRect(), k = v.parentElement.getBoundingClientRect(), tl = Math.min(r.width / v.videoWidth, r.height / v.videoHeight), s = $('vien').style; s.width = v.videoWidth * tl + 'px'; s.height = v.videoHeight * tl + 'px'; s.left = r.left - k.left + (r.width - v.videoWidth * tl) / 2 + 'px'; s.top = r.top - k.top + (r.height - v.videoHeight * tl) / 2 + 'px'; }
  async function vong() {
    if (!cam.luong) return; const t0 = performance.now();
    try {
      if (!cam.ban && !document.hidden && $('video').videoWidth) {
        const k = khungNho(), luuPx = k.px.slice(), m = await goi('do', { px: k.px, w: k.w, h: k.h }, [k.px.buffer]);
        if (!cam.luong) return;
        datVien(); const du = m.tin && !m.thieuGoc;
        $('vien').firstElementChild.setAttribute('points', m.tin ? m.goc.map(p => p.join(',')).join(' ') : '');
        const yen = du && cam.truoc && m.goc.every((p, i) => Math.hypot(p[0] - cam.truoc.goc[i][0], p[1] - cam.truoc.goc[i][1]) < 0.012) && lechAnh(luuPx, cam.truoc.px) < 5;
        cam.on = yen ? cam.on + 1 : 0; cam.truoc = { goc: m.goc, px: luuPx };
        if (cam.chupRoi && lechAnh(luuPx, cam.chupRoi) > 14) cam.dong = true;   // tờ vừa chụp đã được nhấc đi
        const cho = cam.chupRoi && !cam.dong;
        $('vien').classList.toggle('san', !!yen && !cho);
        $('camNhac').textContent = cho ? 'Đã chụp. Đặt tờ tiếp theo' : !m.tin ? 'Đưa cả tờ giấy vào khung' : m.thieuGoc ? 'Lùi ra một chút cho đủ 4 góc' : !cam.tuDong ? 'Đủ 4 góc. Bấm nút để chụp' : 'Giữ yên…';
        if (cam.tuDong && !cho && cam.on >= 5) await chup();
      }
    } catch (e) { /* bỏ qua khung hình lỗi, thử khung sau */ }
    if (cam.luong) cam.h = setTimeout(vong, Math.max(40, 140 - (performance.now() - t0)));
  }
  async function chup() {
    const v = $('video'); if (cam.ban || !v.videoWidth) return; cam.ban = true;
    try {
      const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0);
      cam.chupRoi = khungNho().px; cam.dong = false; cam.on = 0;
      $('chop').classList.remove('b'); void $('chop').offsetWidth; $('chop').classList.add('b');
      const b = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.93)); c.width = c.height = 0; if (!b) throw new Error('camera chưa có hình');
      const lai = !!thayCho, kq = await themAnh(b);
      if (kq) { cam.so++; $('camSo').textContent = '(' + cam.so + ')'; const cb = kq.canhBao.map(k => TEN_CANH[k]).join(', '); if (cb) toast('Trang vừa chụp: ' + cb + '. Nên xem lại.', 4500); }
      if (lai) dongCam();
    } catch (e) { toast('Chưa chụp được: ' + e.message); }
    cam.ban = false;
  }
  $('camBam').onclick = chup; $('camDong').onclick = dongCam;
  $('camTuDong').onclick = e => { cam.tuDong = !cam.tuDong; cam.on = 0; e.target.textContent = 'Tự bấm: ' + (cam.tuDong ? 'Bật' : 'Tắt'); e.target.setAttribute('aria-pressed', cam.tuDong); };
  $('camDen').onclick = async e => { const b = e.target.getAttribute('aria-pressed') !== 'true'; try { await cam.luong.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: b }] }); e.target.setAttribute('aria-pressed', b); } catch (x) { toast('Máy không cho bật đèn từ trang này'); } };
  document.addEventListener('visibilitychange', () => { if (document.hidden && cam.luong) dongCam(); });

  /* ---------- sửa trang ---------- */
  let dangSua = null, phan = 0, cheDo = 'kq', gocTam = null, luotVe = 0;
  const T = () => S.trang.find(t => t.id === dangSua);
  function moSua(id) { dangSua = id; phan = 0; cheDo = 'kq'; $('sua').hidden = false; veSua(); }
  function dongSua() { dangSua = null; $('sua').hidden = true; datUrl('sua'); datUrl('cat'); $('suaAnh').removeAttribute('src'); $('catAnh').removeAttribute('src'); veLuoi(); }
  async function veSua() {
    const t = T(); if (!t) return dongSua(); const luot = ++luotVe, i = S.trang.indexOf(t), p = t.phan[phan] || t.phan[phan = 0];
    $('suaTen').textContent = 'Trang ' + (i + 1) + '/' + S.trang.length;
    const cb = canhBao(t); $('suaCanh').hidden = !cb; $('suaCanh').textContent = cb ? cb + (/(mờ|tối|Thiếu)/.test(cb) ? '. Nên chụp lại.' : '. Hãy kiểm tra 4 góc.') : '';
    $('tabKq').setAttribute('aria-selected', cheDo === 'kq'); $('tabCat').setAttribute('aria-selected', cheDo === 'cat');
    $('suaAnh').hidden = cheDo !== 'kq'; $('cat').hidden = $('catBar').hidden = cheDo !== 'cat'; $('locBar').hidden = $('nutTatCa').hidden = cheDo === 'cat';
    const ghep = t.phan.length > 1; $('phanBar').hidden = !ghep; $('nutTo').classList.toggle('dang', !!t.phongTo);
    document.querySelectorAll('[data-phan]').forEach(b => b.classList.toggle('dang', +b.dataset.phan === phan));
    document.querySelectorAll('[data-loc]').forEach(b => { b.classList.toggle('dang', b.dataset.loc === t.loc); b.setAttribute('aria-pressed', b.dataset.loc === t.loc); });
    try {
      if (cheDo === 'kq') { const r = await goi('xem', { trang: await goiTrang(t), canh: 1500 }); if (luot === luotVe) $('suaAnh').src = datUrl('sua', r.buf); }
      else { const buf = await K.doc('anh', p.anh); if (luot !== luotVe) return; const im = $('catAnh'); im.src = datUrl('cat', buf); await im.decode(); if (luot !== luotVe) return; gocTam = p.goc.map(x => x.slice()); coCat(); }
    } catch (e) { if (luot === luotVe) toast('Không hiện được trang: ' + e.message, 6000); }
  }
  function coCat() { const im = $('catAnh'), k = $('suaKhung'); if (!im.naturalWidth) return; const tl = Math.min((k.clientWidth - 48) / im.naturalWidth, (k.clientHeight - 24) / im.naturalHeight); im.style.width = im.naturalWidth * tl + 'px'; im.style.height = im.naturalHeight * tl + 'px'; veGoc(); }
  function veGoc() { $('catSvg').firstElementChild.setAttribute('points', gocTam.map(p => p.join(',')).join(' ')); document.querySelectorAll('.goc').forEach((b, i) => { b.style.left = gocTam[i][0] * 100 + '%'; b.style.top = gocTam[i][1] * 100 + '%'; }); }
  document.querySelectorAll('.goc').forEach(b => {
    const g = +b.dataset.g;
    const kinh = () => { const c = $('kinh'), im = $('catAnh'), x = c.getContext('2d'), [u, v] = gocTam[g], r = im.naturalWidth / im.clientWidth * 33; c.hidden = false; c.style.left = u < 0.5 ? 'auto' : '0'; c.style.right = u < 0.5 ? '0' : 'auto'; x.fillStyle = '#222'; x.fillRect(0, 0, 132, 132); x.drawImage(im, u * im.naturalWidth - r, v * im.naturalHeight - r, 2 * r, 2 * r, 0, 0, 132, 132); x.strokeStyle = '#e0531f'; x.lineWidth = 2; x.beginPath(); x.moveTo(66, 46); x.lineTo(66, 86); x.moveTo(46, 66); x.lineTo(86, 66); x.stroke(); };
    b.onpointerdown = e => {
      e.preventDefault(); b.setPointerCapture(e.pointerId); const r = $('catAnh').getBoundingClientRect(), dx = e.clientX - r.left - gocTam[g][0] * r.width, dy = e.clientY - r.top - gocTam[g][1] * r.height; kinh();
      b.onpointermove = v => { gocTam[g] = [Math.min(1, Math.max(0, (v.clientX - dx - r.left) / r.width)), Math.min(1, Math.max(0, (v.clientY - dy - r.top) / r.height))]; veGoc(); kinh(); };
      b.onpointerup = b.onpointercancel = () => { b.onpointermove = b.onpointerup = b.onpointercancel = null; $('kinh').hidden = true; };
    };
    b.onkeydown = e => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return; e.preventDefault(); gocTam[g] = gocTam[g].map((v, i) => Math.min(1, Math.max(0, v + d[i] * 0.004))); veGoc(); };
  });
  addEventListener('resize', () => { if (dangSua && cheDo === 'cat' && gocTam) coCat(); });
  const hopLe = q => q.every((a, i) => { const b = q[(i + 1) % 4], c = q[(i + 2) % 4]; return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) > 0.002; });
  async function capNhat() { await doiND(); await veSua(); const t = T(); if (t) await veThu(t); }
  $('suaXong').onclick = async () => { if (cheDo === 'cat' && gocTam && JSON.stringify(gocTam) !== JSON.stringify(T().phan[phan].goc) && await hoi('Áp dụng 4 góc vừa kéo?', 'Áp dụng')) { if (!await apDung()) return; } dongSua(); };
  $('tabKq').onclick = () => { cheDo = 'kq'; veSua(); }; $('tabCat').onclick = () => { cheDo = 'cat'; veSua(); };
  document.querySelectorAll('[data-phan]').forEach(b => { b.onclick = () => { phan = +b.dataset.phan; veSua(); }; });
  document.querySelectorAll('[data-loc]').forEach(b => { b.onclick = () => { const t = T(); t.loc = S.loc = b.dataset.loc; capNhat(); }; });
  $('nutXoay').onclick = () => { const t = T(); if (t.phan.length > 1) t.phan[phan].xoay = (t.phan[phan].xoay + 1) % 4; else t.xoay = (t.xoay + 1) % 4; cheDo = 'kq'; capNhat(); };
  $('nutTo').onclick = () => { const t = T(); t.phongTo = !t.phongTo; capNhat(); };
  $('nutTach').onclick = async () => { const t = T(), i = S.trang.indexOf(t), moi = t.phan.map(p => ({ id: ma(), phan: [p], loc: t.loc, xoay: 0 })); S.trang.splice(i, 1, ...moi); await doiND(); await K.xoa('thu', t.id); datUrl(t.id); dongSua(); for (const m of moi) await veThu(m); };
  async function apDung() {
    if (!hopLe(gocTam)) { toast('Bốn góc đang bắt chéo nhau. Hãy kéo lại.'); return false; }
    const p = T().phan[phan]; p.goc = gocTam.map(x => x.slice()); p.canhBao = (p.canhBao || []).filter(k => k !== 'mep' && k !== 'goc'); cheDo = 'kq'; await capNhat(); return true;
  }
  $('catApDung').onclick = apDung;
  $('catHet').onclick = () => { gocTam = [[0, 0], [1, 0], [1, 1], [0, 1]]; veGoc(); };
  $('catTuDong').onclick = async () => { const im = $('catAnh'), tl = Math.min(1, 1100 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas'); c.width = im.naturalWidth * tl; c.height = im.naturalHeight * tl; const x = c.getContext('2d'); x.drawImage(im, 0, 0, c.width, c.height); const px = x.getImageData(0, 0, c.width, c.height).data, m = await goi('do', { px, w: c.width, h: c.height, ky: true }, [px.buffer]); c.width = c.height = 0; if (!m.tin) toast('Không dò chắc được mép. Hãy kéo tay.'); gocTam = m.goc; veGoc(); };
  $('nutTatCa').onclick = async () => { const l = T().loc; S.loc = l; S.trang.forEach(t => { t.loc = l; }); await doiND(); toast('Đã dùng “' + TEN_LOC[l] + '” cho ' + S.trang.length + ' trang'); for (const t of S.trang.slice()) if (S.trang.includes(t)) await veThu(t).catch(() => {}); };
  $('nutChupLai').onclick = () => { thayCho = { id: dangSua, phan }; moCam(); };
  $('suaXoa').onclick = async () => { const t = T(); if (!await hoi('Xóa trang này?', 'Xóa')) return; S.trang.splice(S.trang.indexOf(t), 1); chon.delete(t.id); await doiND(); await K.xoa('anh', t.phan.map(p => p.anh)); await K.xoa('thu', t.id); datUrl(t.id); dongSua(); };
  $('nutBoChon').onclick = () => { chon.clear(); veLuoi(); };
  $('nutGhep').onclick = async () => { const [a, b] = S.trang.filter(t => chon.has(t.id)); [a, b].forEach(t => { t.phan[0].xoay = (t.phan[0].xoay + t.xoay) % 4; }); const g = { id: ma(), phan: [a.phan[0], b.phan[0]], loc: 'goc', xoay: 0 }; S.trang.splice(S.trang.indexOf(a), 1, g); S.trang.splice(S.trang.indexOf(b), 1); chon.clear(); await doiND(); await K.xoa('thu', [a.id, b.id]); datUrl(a.id); datUrl(b.id); veLuoi(); await veThu(g); toast('Đã ghép 2 mặt lên một trang A4, để bộ lọc Gốc cho rõ ảnh chân dung'); };
  $('nutXoaHet').onclick = async () => {
    if (!await hoi((S.daXuat ? '' : 'Tài liệu này CHƯA xuất PDF.\n') + 'Xóa sạch ' + S.trang.length + ' trang và mọi ảnh gốc khỏi máy này? Không lấy lại được.', 'Xóa sạch')) return; await xoaSach(); toast('Đã xóa sạch khỏi máy này');
  };
  async function xoaSach() { theHe++; luotXuat++; thayCho = null; S.trang = []; await hLuu; await K.xoaSach(); S.daXuat = false; pdf = null; S.meta = { ngay: homNay(), loai: '', so: '', trichYeu: '', giuDau: S.meta.giuDau }; chon.clear(); Object.keys(url).forEach(k => datUrl(k)); veLuoi(); }

  /* ---------- xuất PDF ---------- */
  let luotXuat = 0, uoc = {};
  function veMuc() {
    document.querySelectorAll('[data-muc]').forEach(b => { const m = b.dataset.muc; b.setAttribute('aria-checked', m === S.muc); b.lastElementChild.textContent = uoc[m] ? '≈ ' + coMB(uoc[m]) : 'đang tính…'; });
    const g = S.gioiHan * 1e6; $('nutTao').textContent = 'Tạo PDF' + (g && uoc[S.muc] > g ? ' (sẽ giảm nét để dưới ' + S.gioiHan + ' MB)' : ''); $('tenTep').textContent = P.tenTep(S.meta);
  }
  $('nutXuat').onclick = async () => {
    $('xuat').hidden = false; if (!S.meta.ngay) S.meta.ngay = homNay();
    $('tNgay').value = S.meta.ngay; $('tLoai').value = S.meta.loai; $('tSo').value = S.meta.so; $('tTrich').value = S.meta.trichYeu; $('tDau').checked = S.meta.giuDau; $('tGioiHan').value = S.gioiHan;
    $('ketQua').hidden = !pdf; uoc = {}; veMuc();
    // ước lượng: nén thật tối đa 2 trang mẫu ở từng mức rồi nhân theo số trang cùng bộ lọc
    const luot = ++luotXuat, n = S.trang.length, mau = n > 2 ? [S.trang[0], S.trang[n >> 1]] : S.trang.slice();
    try { for (const m of ['chuan', 'nhe', 'net']) { let s = 0; for (const t of mau) { if (luot !== luotXuat) return; s += (await goi('pdf', Object.assign({ trang: await goiTrang(t) }, MUC[m]))).buf.byteLength; } uoc[m] = s / mau.length * n + 900 * n; if (luot === luotXuat) veMuc(); } } catch (e) { if (luot === luotXuat) toast('Không ước lượng được dung lượng: ' + e.message, 6000); }
  };
  const boPdf = () => { pdf = null; $('ketQua').hidden = true; };
  [['tNgay', 'ngay'], ['tLoai', 'loai'], ['tSo', 'so'], ['tTrich', 'trichYeu']].forEach(([i, k]) => { $(i).oninput = e => { S.meta[k] = e.target.value; boPdf(); veMuc(); luu(); }; });
  $('tDau').onchange = e => { S.meta.giuDau = e.target.checked; boPdf(); veMuc(); luu(); };
  $('tGioiHan').onchange = e => { S.gioiHan = +e.target.value; boPdf(); veMuc(); luu(); };
  document.querySelectorAll('[data-muc]').forEach(b => { b.onclick = () => { S.muc = b.dataset.muc; boPdf(); veMuc(); luu(); }; });
  $('xuatDong').onclick = () => { luotXuat++; $('xuat').hidden = true; $('tienDo').hidden = true; $('nutTao').disabled = false; veTrangThai(); };
  $('nutHuy').onclick = () => { luotXuat++; $('tienDo').hidden = true; $('nutTao').disabled = false; toast('Đã hủy'); };
  $('nutTao').onclick = async () => {
    const luot = ++luotXuat, n = S.trang.length, tran = S.gioiHan * 1e6, muc = MUC[S.muc], ten = P.tenTep(S.meta), t0 = performance.now();
    boPdf(); $('nutTao').disabled = true; $('tienDo').hidden = false; $('thanhTd').value = 0;
    try {
      const f = P.taoPdf(ten.replace(/\.pdf$/, '')); let giam = false;
      for (let i = 0; i < n; i++) {
        $('chuTd').textContent = 'Đang làm trang ' + (i + 1) + '/' + n + '…';
        // chia phần dung lượng còn lại cho các trang chưa làm; chừa phần khung PDF
        const nganSach = tran ? Math.max(9000, (tran * 0.985 - f.dai - 700 * (n - i) - 1500) / (n - i)) : 0;
        const r = await goi('pdf', { trang: await goiTrang(S.trang[i]), dpi: muc.dpi, q: muc.q, tran: nganSach });
        if (luot !== luotXuat) return; if (r.dpi < muc.dpi || r.q < muc.q) giam = true;
        f.them(r); $('thanhTd').value = (i + 1) / n;
      }
      const b = new Blob(f.xong(), { type: 'application/pdf' });
      pdf = { file: new File([b], ten, { type: 'application/pdf' }), giay: (performance.now() - t0) / 1000 };
      $('kqChu').textContent = 'Xong: ' + n + ' trang, ' + coMB(b.size) + (tran && b.size > tran ? '. Không thể xuống dưới ' + S.gioiHan + ' MB mà còn đọc được; hãy tách bớt trang.' : giam ? ', đã giảm nét để vừa giới hạn.' : '.');
      $('ketQua').hidden = false; $('ketQua').scrollIntoView({ block: 'end' });
    } catch (e) { if (luot === luotXuat) toast('Không tạo được PDF: ' + e.message, 7000); }
    finally { if (luot === luotXuat) { $('tienDo').hidden = true; $('nutTao').disabled = false; } }
  };
  const daXuat = () => { S.daXuat = true; luu(); veTrangThai(); };
  function taiVe(f) { const u = URL.createObjectURL(f), a = document.createElement('a'); a.href = u; a.download = f.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); }
  $('nutChiaSe').onclick = async () => {
    const dl = { files: [pdf.file] };
    if (navigator.canShare && navigator.canShare(dl)) { try { await navigator.share(dl); daXuat(); } catch (e) { if (e.name !== 'AbortError') { toast('Không mở được bảng chia sẻ. Dùng “Tải về máy”.'); } } }
    else { taiVe(pdf.file); daXuat(); toast('Trình duyệt này không có bảng chia sẻ, file đã được tải về.'); }
  };
  $('nutTai').onclick = () => { taiVe(pdf.file); daXuat(); };
  $('nutMoi').onclick = async () => { if (!await hoi((S.daXuat ? '' : 'PDF này CHƯA được lưu hay chia sẻ.\n') + 'Xóa bản lưu tạm và bắt đầu tài liệu mới?', 'Bắt đầu mới')) return; await xoaSach(); $('xuatDong').click(); };

  /* ---------- lấy chữ (thử nghiệm): chỉ tải mã khi bấm ---------- */
  const daNap = {};
  const napTep = u => daNap[u] || (daNap[u] = new Promise((ok, loi) => { const s = document.createElement('script'); s.src = u; s.onload = ok; s.onerror = () => { delete daNap[u]; s.remove(); loi(new Error('Không tải được ' + u.split('/').pop())); }; document.head.append(s); }));
  async function gui(f) { if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') return; } } taiVe(f); toast('Đã tải về: ' + f.name); }
  window.QVApp = { S, goi, goiTrang, luu, hoi, toast, napTep, gui };
  $('nutOcr').onclick = async () => { try { await napTep('js/docx.js'); await napTep('js/ocr.js'); window.QVOcr.mo(); } catch (e) { toast(e.message + '. Lần đầu cần có mạng.', 6000); } };

  $('nutGui').onclick = async () => {
    const f = pdf && pdf.file; if (!f) return;
    try { for (const u of ['thu-vien/qr/qrcode.js', 'thu-vien/qr/jsQR.js', 'js/chuyen.js', 'js/bat-tay.js', 'js/gui.js']) await napTep(u); $('gLink').textContent = new URL('nhan.html', location.href).href.replace(/^https?:\/\//, ''); window.QVGui.mo(f, daXuat); } catch (e) { toast(e.message + '. Lần đầu cần có mạng.', 6000); }
  };

  /* ---------- khởi động ---------- */
  async function khoiDong() {
    S.meta.ngay = homNay(); veTrangThai();
    let motMinh = false;
    if (navigator.locks) await new Promise(ok => { navigator.locks.request('quet-van-ban', { ifAvailable: true }, k => { motMinh = !!k; ok(); if (!k) { $('haiTab').hidden = false; return; } return new Promise(() => {}); }).catch(ok); });
    try {
      const p = await K.doc('phien', 'dang');
      if (motMinh) {                                                 // dọn ảnh không còn trang nào dùng (sót lại khi trang bị đóng giữa chừng)
        const t = p && p.trang || [], dung = new Set(t.flatMap(x => [x.id, ...x.phan.map(f => f.anh)]));
        for (const b of ['anh', 'thu']) { const thua = (await K.khoa(b)).filter(k => !dung.has(k)); if (thua.length) await K.xoa(b, thua); }
      }
      if (p && p.trang && p.trang.length) {
        Object.assign(S, { trang: p.trang, meta: Object.assign(S.meta, p.meta), muc: MUC[p.muc] ? p.muc : 'chuan', gioiHan: p.gioiHan || 0, daXuat: !!p.daXuat, loc: p.loc || 'mau' }); veLuoi();
        for (const t of S.trang) { const b = await K.doc('thu', t.id); if (b) { datUrl(t.id, b); const i = document.querySelector('.luoi li[data-id="' + t.id + '"] img'); if (i) i.src = url[t.id]; } else veThu(t).catch(() => {}); }
        if (!S.daXuat) toast('Đã mở lại ' + S.trang.length + ' trang đang làm dở, chưa xuất PDF.', 5000);
      }
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    } catch (e) { toast('Trình duyệt không cho lưu tạm (có thể đang duyệt riêng tư). Đóng trang là mất.', 8000); }
    document.documentElement.dataset.san = '1';
    if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  khoiDong();
})();
