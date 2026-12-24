/* Bắt tay bằng hai mã QR (phương án 2A): chỉ đi từ màn hình sang camera, không qua máy chủ nào.
 * Gói QR chỉ mang thứ cần để dựng lại mô tả kết nối. Dữ liệu quét được là dữ liệu lạ: kiểm từng trường trước khi ghép. */
(function (goc) {
  'use strict';
  const C = goc.QVChuyen, sang64 = h => btoa(String.fromCharCode(...h.match(/../g).map(x => parseInt(x, 16)))).replace(/=+$/, ''), tu64 = s => [...atob(s)].map(c => c.charCodeAt(0).toString(16).padStart(2, '0').toUpperCase());
  const DIA_CHI = /^((\d{1,3}\.){3}\d{1,3}|[0-9a-f:]{2,39}|[0-9a-f-]{36}\.local)$/i;

  function dongGoi(sdp) {
    const lay = r => { const m = sdp.match(r); if (!m) throw new Error('Trình duyệt không tạo được thông tin kết nối'); return m[1]; };
    const c = [...sdp.matchAll(/^a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ host/gim)].map(m => [m[1], +m[2]]).filter(x => DIA_CHI.test(x[0]));
    c.sort((a, b) => (a[0].includes(':') ? 1 : 0) - (b[0].includes(':') ? 1 : 0));    // ưu tiên IPv4
    if (!c.length) throw new Error('Máy này chưa vào mạng nào. Hãy bật Wi-Fi.');
    return { u: lay(/^a=ice-ufrag:(\S+)/m), p: lay(/^a=ice-pwd:(\S+)/m), f: sang64(C.vanTay(sdp).replace(/:/g, '')), c: c.slice(0, 4) };
  }
  function moGoi(o, laMay) {
    const la = new Error('Mã QR không đúng định dạng');
    if (!o || !/^[A-Za-z0-9+\/]{4,64}$/.test(o.u) || !/^[A-Za-z0-9+\/]{22,128}$/.test(o.p) || !/^[A-Za-z0-9+\/]{43}$/.test(o.f) || !Array.isArray(o.c) || !o.c.length || o.c.length > 4) throw la;
    o.c.forEach(x => { if (!Array.isArray(x) || typeof x[0] !== 'string' || !DIA_CHI.test(x[0]) || !Number.isInteger(x[1]) || x[1] < 1 || x[1] > 65535) throw la; });
    return ['v=0', 'o=- 1 2 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0', 'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0']
      .concat(o.c.map((x, i) => 'a=candidate:' + (i + 1) + ' 1 udp ' + (2113937151 - i) + ' ' + x[0] + ' ' + x[1] + ' typ host'))
      .concat(['a=ice-ufrag:' + o.u, 'a=ice-pwd:' + o.p, 'a=fingerprint:sha-256 ' + tu64(o.f).join(':'), 'a=setup:' + (laMay ? 'actpass' : 'active'), 'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:262144', '']).join('\r\n');
  }
  const docJson = s => { try { return JSON.parse(s); } catch (e) { return null; } };

  /* máy tính → điện thoại */
  const qrMay = (sdp, p) => 'QVB1M' + JSON.stringify(Object.assign(dongGoi(sdp), { b: p.biMat, h: Math.floor(p.het / 1000) }));
  function docMay(t) {
    if (!t.startsWith('QVB1M') || t.length > 1500) throw new Error('Đây không phải mã QR của trang “Nhận file”');
    const o = docJson(t.slice(5)); if (!o || !/^[0-9a-f]{32}$/.test(o.b) || !Number.isInteger(o.h)) throw new Error('Mã QR không đúng định dạng');
    if (Date.now() / 1000 > o.h + 60) throw new Error('Mã QR đã hết hạn. Trên máy tính, bấm “Tạo mã mới”.');   // máy tính mới là nơi chặn chính xác; chừa 1 phút lệch đồng hồ
    return { sdp: moGoi(o, true), biMat: o.b };
  }
  /* điện thoại → máy tính, có chữ ký bằng bí mật trong QR thứ nhất */
  async function qrTraLoi(sdp, biMat) { const n = JSON.stringify(dongGoi(sdp)); return 'QVB1T' + await C.ky(biMat, n) + n; }
  async function docTraLoi(t, biMat) {
    if (!t.startsWith('QVB1T') || t.length > 1500) throw new Error('Đây không phải mã trả lời của điện thoại');
    const n = t.slice(69); await C.kiemKy(biMat, n, t.slice(5, 69)); return moGoi(docJson(n), false);
  }

  function veQR(canvas, chu) {
    const q = goc.qrcode(0, 'L'); q.addData(chu, 'Byte'); q.make();
    const n = q.getModuleCount(), o = Math.max(4, Math.floor(720 / (n + 8))), x = canvas.getContext('2d'); canvas.width = canvas.height = (n + 8) * o;
    x.fillStyle = '#fff'; x.fillRect(0, 0, canvas.width, canvas.height); x.fillStyle = '#000';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) x.fillRect((c + 4) * o, (r + 4) * o, o, o);
  }
  /** Mở camera và đọc QR. thu(chuỗi) trả true khi đã nhận đúng mã. Trả hàm tắt. */
  async function quetQR(video, truoc, thu) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw Object.assign(new Error('Trình duyệt này không mở được camera'), { name: 'NotFoundError' });
    const l = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: truoc ? 'user' : 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
    let song = true, h = 0, cuoi = ''; const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
    const tat = () => { song = false; clearTimeout(h); l.getTracks().forEach(t => t.stop()); video.srcObject = null; };
    video.srcObject = l; try { await video.play(); } catch (e) { tat(); throw e; }
    const vong = async () => {
      if (!song) return;
      if (video.videoWidth && !document.hidden) {
        const t = Math.min(1, 900 / Math.max(video.videoWidth, video.videoHeight)); c.width = video.videoWidth * t; c.height = video.videoHeight * t; x.drawImage(video, 0, 0, c.width, c.height);
        const r = goc.jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'dontInvert' });
        if (r && r.data && r.data !== cuoi) { cuoi = r.data; if (await thu(r.data)) return; }
      }
      if (song) h = setTimeout(vong, 120);
    };
    vong(); return tat;
  }
  goc.QVBatTay = { qrMay, docMay, qrTraLoi, docTraLoi, veQR, quetQR, dongGoi, moGoi };
})(self);
