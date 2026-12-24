/* Trang "Nhận file" trên máy tính. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id), C = window.QVChuyen, B = window.QVBatTay;
  let pc = null, kenh = null, phien = null, tat = null, luot = 0, dong = 0;
  const buoc = b => ['bBatDau', 'bQR', 'bMa', 'bNhan', 'bXong', 'bLoi'].forEach(x => { $(x).hidden = x !== b; });
  function don() { luot++; clearInterval(dong); if (tat) tat(); tat = null; if (pc) pc.close(); pc = kenh = null; if (phien) phien.daDung = true; phien = null; }
  function hong(t) { don(); $('loiChu').textContent = t; buoc('bLoi'); }
  async function batDau() {
    don(); const l = luot;
    if (!window.RTCPeerConnection) return hong('Trình duyệt này không hỗ trợ nối thẳng hai máy. Hãy dùng Chrome, Edge hoặc Safari bản mới.');
    $('camLoi').textContent = ''; $('tBatDau').disabled = true;
    try {
      // mở webcam trước: vừa để đọc mã trả lời, vừa để trình duyệt cho dùng địa chỉ Wi-Fi thật
      const t = await B.quetQR($('webcam'), true, async chu => {
        if (l !== luot || !phien) return true;
        try {
          const sdp = await B.docTraLoi(chu, phien.biMat); C.dungPhien(phien); clearInterval(dong); if (tat) tat(); tat = null;
          $('maSo').textContent = '······'; $('maNhac').textContent = 'Đang nối với điện thoại…'; $('maDung').disabled = true; buoc('bMa');
          await pc.setRemoteDescription({ type: 'answer', sdp }); const ma = await C.maSo(pc.localDescription.sdp, sdp, phien.biMat); await C.moKenh(kenh); if (l !== luot) return true;
          $('maSo').textContent = ma.slice(0, 3) + ' ' + ma.slice(3); $('maNhac').textContent = 'So với mã trên điện thoại. Chỉ bấm khi giống hệt.'; $('maDung').disabled = false; nhan(l); return true;
        } catch (e) { if (l !== luot) return true; if (phien && phien.daDung) { hong(e.message); return true; } $('camLoi').textContent = e.message; return false; }
      });
      if (l !== luot) return t(); tat = t;
      phien = C.phienMoi(); pc = new RTCPeerConnection({ iceServers: [] }); kenh = pc.createDataChannel('f', { ordered: true });
      await pc.setLocalDescription(await pc.createOffer()); await C.gomXong(pc); if (l !== luot) return;
      B.veQR($('qr'), B.qrMay(pc.localDescription.sdp, phien)); buoc('bQR');
      const dem = () => { const s = Math.max(0, Math.round((phien.het - Date.now()) / 1000)); $('con').textContent = 'Mã dùng một lần, còn ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); if (!s) hong('Mã QR đã hết hạn sau 5 phút.'); }; dem(); dong = setInterval(dem, 1000);
    } catch (e) {
      if (l !== luot) return;
      hong(e.name === 'NotAllowedError' ? 'Chưa cho phép dùng webcam. Trang cần webcam để đọc mã trên điện thoại.' : /NotFound|NotReadable|Overconstrained/.test(e.name) ? 'Không thấy webcam trên máy này, hoặc ứng dụng khác đang dùng.' : e.message);
    } finally { $('tBatDau').disabled = false; }
  }
  let choMa = null;
  async function nhan(l) {
    try {
      const f = await C.nhan(kenh, tin => new Promise(ok => { const xong = () => { $('nhanTen').textContent = tin.ten + ' · ' + (tin.dai / 1e6).toFixed(1).replace('.', ',') + ' MB'; $('nhanThanh').value = 0; buoc('bNhan'); ok(true); }; choMa ? xong() : (choMa = { ok: xong, tuChoi: () => ok(false) }); }), v => { $('nhanThanh').value = v; });
      if (l !== luot) return; const u = URL.createObjectURL(f), a = $('luuLai'); a.href = u; a.download = f.name; a.textContent = 'Lưu lại: ' + f.name; a.click(); buoc('bXong');
      setTimeout(() => { if (l === luot) don(); }, 1500);
    } catch (e) { if (l === luot) hong(e.message); } finally { if (l === luot) choMa = null; }
  }
  $('maDung').onclick = () => { $('maDung').disabled = true; $('maNhac').textContent = 'Đã xác nhận. Chờ điện thoại gửi…'; if (choMa && choMa.ok) choMa.ok(); else choMa = { daBam: true }; };
  $('maSai').onclick = () => { if (choMa && choMa.tuChoi) choMa.tuChoi(); hong('Hai mã không giống nhau nên đã dừng. Không có file nào được nhận.'); };
  $('tBatDau').onclick = $('taoMoi').onclick = $('nhanNua').onclick = $('thuLai').onclick = () => { const u = $('luuLai').href; if (u) { URL.revokeObjectURL(u); $('luuLai').removeAttribute('href'); } choMa = null; batDau(); };
  addEventListener('pagehide', don);
  document.documentElement.dataset.san = '1';
  if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
