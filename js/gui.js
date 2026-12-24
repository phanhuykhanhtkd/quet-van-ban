/* Điện thoại gửi file sang máy tính. Chỉ được tải khi bấm "Gửi sang máy tính". */
(function () {
  'use strict';
  const $ = id => document.getElementById(id), C = window.QVChuyen, B = window.QVBatTay;
  let pc = null, tat = null, luot = 0, file = null, xongGoi = null, huy = null, dangGui = false;
  const buoc = b => ['gQuet', 'gTraLoi', 'gGui', 'gHet'].forEach(x => { $(x).hidden = x !== b; });
  function don() { luot++; if (huy) huy.abort(); huy = null; if (tat) tat(); tat = null; if (pc) pc.close(); pc = null; dangGui = false; }
  function het(t, ok) { don(); $('gHetChu').textContent = t; $('gThuLai').hidden = !!ok; $('gGoiY').hidden = !!ok; buoc('gHet'); }
  async function batDau() {
    don(); const l = luot; $('gLoi').textContent = ''; buoc('gQuet');
    if (!window.RTCPeerConnection || !crypto.subtle) return het('Trình duyệt này không hỗ trợ nối thẳng hai máy.');
    try {
      const t = await B.quetQR($('gVideo'), false, async chu => {
        if (l !== luot) return true;
        let m; try { m = B.docMay(chu); } catch (e) { $('gLoi').textContent = e.message; return false; }
        try {
          $('gLoi').textContent = 'Đã đọc mã, đang chuẩn bị…'; pc = new RTCPeerConnection({ iceServers: [] }); const coKenh = new Promise(ok => { pc.ondatachannel = e => ok(e.channel); });
          await pc.setRemoteDescription({ type: 'offer', sdp: m.sdp }); await pc.setLocalDescription(await pc.createAnswer()); await C.gomXong(pc);   // giữ camera mở tới đây để có địa chỉ Wi-Fi thật
          const nay = pc.localDescription.sdp, tl = await B.qrTraLoi(nay, m.biMat), ma = await C.maSo(m.sdp, nay, m.biMat); if (l !== luot) return true;
          if (tat) tat(); tat = null; B.veQR($('gQR'), tl); buoc('gTraLoi');
          const k = await Promise.race([coKenh, new Promise((x, loi) => { const h = setTimeout(() => loi(new Error('Máy tính chưa nối được sau 2 phút.')), 120000); coKenh.then(() => clearTimeout(h)); pc.onconnectionstatechange = () => { if (pc && pc.connectionState === 'failed') { clearTimeout(h); loi(new Error('Hai máy không thấy nhau: mạng đang chặn, hoặc hai máy khác Wi-Fi.')); } }; })]);
          await C.moKenh(k); if (l !== luot) return true;
          k.addEventListener('close', () => { if (l === luot && !dangGui) het('Máy tính đã dừng kết nối. Không có gì được gửi.'); });
          $('gMa').textContent = ma.slice(0, 3) + ' ' + ma.slice(3); $('gTen').textContent = file.name; $('gThanh').value = 0; $('gTd').textContent = 'So với mã trên máy tính. Chỉ gửi khi giống hệt.'; $('gDung').hidden = false; $('gDung').disabled = false; buoc('gGui');
          $('gDung').onclick = async () => {
            $('gDung').disabled = true; $('gTd').textContent = 'Chờ máy tính xác nhận mã…'; huy = new AbortController(); dangGui = true;
            try { await C.gui(k, file, v => { $('gThanh').value = v; $('gTd').textContent = 'Đang gửi ' + Math.round(v * 100) + '%'; }, huy.signal); if (l !== luot) return; if (xongGoi) xongGoi(); await new Promise(r => setTimeout(r, 300)); het('Máy tính đã nhận đủ và đúng file.', true); }
            catch (e) { if (l === luot) het(e.message); }
          };
          return true;
        } catch (e) { if (l === luot) het(e.message); return true; }
      });
      if (l !== luot) t(); else if ($('gQuet').hidden) t(); else tat = t;
    } catch (e) { if (l === luot) het(e.name === 'NotAllowedError' ? 'Chưa cho phép dùng camera để quét mã.' : 'Không mở được camera: ' + e.message); }
  }
  $('gThuLai').onclick = batDau; $('gSai').onclick = () => het('Đã dừng. Không có gì được gửi.');
  $('gDong').onclick = () => { don(); $('chuyen').hidden = true; };
  window.QVGui = { mo(f, xong) { file = f; xongGoi = xong; $('chuyen').hidden = false; batDau(); }, get dangGui() { return dangGui; } };
})();
