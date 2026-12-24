/* Lõi chuyển file thẳng giữa hai máy bằng WebRTC. Phần bắt tay bằng hai mã QR nằm ở bat-tay.js.
 * Lõi này không tự gọi mạng nào để bắt tay và không khai báo máy chủ STUN/TURN: hai máy phải thấy nhau trong cùng mạng.
 * WebRTC tự mã hóa DTLS. Ba lớp chống kẻ đứng giữa, dù kênh bắt tay bị đọc và sửa:
 *  1. QR mang vân tay chứng chỉ của máy tính (ghimMay) → điện thoại chỉ nối đúng máy đã hiện QR (kiemMay).
 *  2. Câu trả lời của điện thoại được ký bằng bí mật trong QR (ky, kiemKy) → máy tính bỏ câu trả lời giả.
 *  3. Mã 6 số tính từ vân tay cả hai máy và bí mật, người dùng so bằng mắt. Riêng 6 số có thể bị dò, nên không được bỏ lớp 1 và 2. */
(function (goc) {
  'use strict';
  const KHUC = 16384, DEM = 1048576, HAN = 5 * 60000, TOI_DA = 200e6, mh = new TextEncoder();
  const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  const bam = async b => hex(await crypto.subtle.digest('SHA-256', b));
  const vanTay = sdp => { const m = [...sdp.matchAll(/^a=fingerprint:sha-256 ([0-9A-F:]+)/gim)].map(x => x[1].toUpperCase()); if (!m.length || m.some(x => x !== m[0])) throw new Error('Thiếu vân tay chứng chỉ'); return m[0]; };

  /** Phiên dùng một lần: bí mật 128 bit, hết hạn sau 5 phút */
  function phienMoi() { return { biMat: hex(crypto.getRandomValues(new Uint8Array(16))), het: Date.now() + HAN, daDung: false }; }
  function dungPhien(p) { if (p.daDung) throw new Error('Mã QR này đã dùng rồi'); if (Date.now() > p.het) throw new Error('Mã QR đã hết hạn sau 5 phút'); p.daDung = true; }
  /** Mã số hai máy phải giống nhau. Thứ tự cố định: máy nhận trước, máy gửi sau. */
  async function maSo(sdpNhan, sdpGui, biMat) {
    const h = new DataView(await crypto.subtle.digest('SHA-256', mh.encode('qvb1|' + vanTay(sdpNhan) + '|' + vanTay(sdpGui) + '|' + biMat)));
    return String(h.getUint32(0) % 1000000).padStart(6, '0');
  }
  const ghimMay = async sdp => (await bam(mh.encode(vanTay(sdp)))).slice(0, 32);
  async function kiemMay(sdp, ghim) { if (await ghimMay(sdp) !== ghim) throw new Error('Đây không phải máy tính đã hiện mã QR. Đã dừng.'); }
  const khoaKy = bm => crypto.subtle.importKey('raw', mh.encode('qvb1-ky|' + bm), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  const ky = async (bm, chu) => hex(await crypto.subtle.sign('HMAC', await khoaKy(bm), mh.encode(chu)));
  async function kiemKy(bm, chu, k) { const b = /^[0-9a-f]{64}$/.test(k) && new Uint8Array(k.match(/../g).map(x => parseInt(x, 16))); if (!b || !await crypto.subtle.verify('HMAC', await khoaKy(bm), b, mh.encode(chu))) throw new Error('Mã trả lời không đến từ điện thoại vừa quét mã này. Hãy quét lại từ bước 1.'); }
  const CHO_NGUOI = 120000, CHO_MAY = 30000;                         // hạn chờ người bấm, hạn chờ máy kia phản hồi
  /** Chờ kênh vơi bớt; đóng kênh, hủy hoặc quá hạn thì dừng, luôn gỡ hết tai nghe */
  const choVoi = (k, huy) => new Promise((ok, loi) => {
    const het = e => { clearTimeout(t); k.removeEventListener('bufferedamountlow', voi); k.removeEventListener('close', dut); if (huy) huy.removeEventListener('abort', voi); e ? loi(e) : ok(); };
    const voi = () => het(), dut = () => het(new Error('Mất kết nối giữa hai máy')), t = setTimeout(dut, CHO_MAY);
    k.addEventListener('bufferedamountlow', voi); k.addEventListener('close', dut); if (huy) huy.addEventListener('abort', voi);
    if (k.readyState !== 'open') dut(); else if (k.bufferedAmount <= k.bufferedAmountLowThreshold) voi();
  });
  const gomXong = (pc, ms) => pc.iceGatheringState === 'complete' ? Promise.resolve() : new Promise(ok => { const xong = () => { clearTimeout(t); pc.removeEventListener('icegatheringstatechange', xem); ok(); }, xem = () => { if (pc.iceGatheringState === 'complete') xong(); }, t = setTimeout(xong, ms || 3000); pc.addEventListener('icegatheringstatechange', xem); });
  const moKenh = k => k.readyState === 'open' ? Promise.resolve() : new Promise((ok, loi) => { const t = setTimeout(() => loi(new Error('Hai máy không thấy nhau. Có thể mạng đang chặn, hoặc hai máy khác Wi-Fi.')), CHO_MAY); k.addEventListener('open', () => { clearTimeout(t); ok(); }, { once: true }); k.addEventListener('close', () => loi(new Error('Kết nối bị đóng')), { once: true }); });

  /** Gửi một file. Chỉ được gọi sau khi người dùng xác nhận mã số trên máy gửi. */
  async function gui(kenh, file, tienDo, huy) {
    if (file.size > TOI_DA) throw new Error('File quá lớn (tối đa 200 MB)');
    const buf = new Uint8Array(await file.arrayBuffer()), tin = [], cho = [];
    const nghe = e => { if (typeof e.data === 'string') { let m; try { m = JSON.parse(e.data) || {}; } catch (x) { m = {}; } cho.length ? cho.shift().ok(m) : tin.push(m); } }, dut = () => cho.splice(0).forEach(c => c.loi(new Error('Mất kết nối giữa hai máy')));
    const nhan = han => tin.length ? Promise.resolve(tin.shift()) : kenh.readyState !== 'open' ? Promise.reject(new Error('Mất kết nối giữa hai máy')) : new Promise((ok, loi) => { const t = setTimeout(() => loi(new Error('Máy tính không phản hồi')), han); cho.push({ ok: v => { clearTimeout(t); ok(v); }, loi: v => { clearTimeout(t); loi(v); } }); });
    kenh.addEventListener('message', nghe); kenh.addEventListener('close', dut);
    try {
      kenh.send(JSON.stringify({ k: 'dau', ten: file.name, loai: file.type, dai: buf.length, bam: await bam(buf) }));
      const s = await nhan(CHO_NGUOI); if (s.k !== 'san') throw new Error(typeof s.vi === 'string' && s.vi.slice(0, 120) || 'Máy tính từ chối nhận');
      kenh.bufferedAmountLowThreshold = DEM / 4;
      for (let i = 0; i < buf.length; i += KHUC) {
        if (huy && huy.aborted) { kenh.send(JSON.stringify({ k: 'huy' })); throw new Error('Đã hủy'); }
        if (kenh.readyState !== 'open') throw new Error('Mất kết nối giữa hai máy');
        if (kenh.bufferedAmount > DEM) { await choVoi(kenh, huy); if (huy && huy.aborted) { i -= KHUC; continue; } }
        kenh.send(buf.subarray(i, i + KHUC)); if (tienDo) tienDo(Math.min(1, (i + KHUC) / buf.length));
      }
      kenh.send(JSON.stringify({ k: 'het' }));
      const r = await nhan(CHO_MAY); if (r.k !== 'du') throw new Error(typeof r.vi === 'string' && r.vi.slice(0, 120) || 'Máy tính báo file không nguyên vẹn');
      return true;
    } finally { kenh.removeEventListener('message', nghe); kenh.removeEventListener('close', dut); }
  }

  /** Nhận một file. choPhep(tin) hỏi người dùng (mã số, tên, dung lượng); trả File đã kiểm SHA-256. */
  function nhan(kenh, choPhep, tienDo) {
    kenh.binaryType = 'arraybuffer';
    return new Promise((ok, loi) => {
      let d = null, buf = null, co = 0, dong = false, chuoi = Promise.resolve();
      let hen = 0; const giuHan = () => { clearTimeout(hen); hen = setTimeout(() => hong('Điện thoại không phản hồi'), buf ? CHO_MAY : CHO_NGUOI + 5000); };
      const xong = (f, x) => { if (dong) return; dong = true; buf = null; clearTimeout(hen); kenh.removeEventListener('message', nghe); kenh.removeEventListener('close', dut); f(x); };
      const hong = vi => { try { kenh.send(JSON.stringify({ k: 'loi', vi })); } catch (e) { /* đã đứt */ } xong(loi, new Error(vi)); };
      const dut = () => xong(loi, new Error('Mất kết nối giữa hai máy'));
      const xuLy = async v => {
        if (dong) return; giuHan();
        if (typeof v !== 'string') { if (!buf || co + v.byteLength > buf.length) return hong('Dữ liệu nhận không khớp'); buf.set(new Uint8Array(v), co); co += v.byteLength; if (tienDo) tienDo(co / buf.length); return; }
        const m = JSON.parse(v);
        if (m.k === 'dau' && !d) {
          if (!Number.isSafeInteger(m.dai) || m.dai < 1 || m.dai > TOI_DA || !/^[0-9a-f]{64}$/.test(m.bam)) return hong('File quá lớn hoặc sai định dạng');
          if (!['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'].includes(m.loai)) return hong('Chỉ nhận file PDF hoặc Word');
          d = { ten: String(m.ten).replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069\\\/:*?"<>|]/g, '-').slice(-150), loai: m.loai, dai: m.dai, bam: m.bam };
          if (!d.ten.toLowerCase().endsWith(m.loai === 'application/pdf' ? '.pdf' : '.docx')) d.ten += m.loai === 'application/pdf' ? '.pdf' : '.docx';
          if (!await choPhep({ ten: d.ten, dai: d.dai })) return hong('Máy tính từ chối nhận');
          if (dong) return; buf = new Uint8Array(d.dai); giuHan(); kenh.send('{"k":"san"}');
        } else if (m.k === 'het' && buf) {
          if (co !== d.dai || await bam(buf) !== d.bam) return hong('File nhận bị thiếu hoặc sai, hãy gửi lại');
          kenh.send('{"k":"du"}'); xong(ok, new File([buf], d.ten, { type: d.loai }));
        } else if (m.k === 'huy') xong(loi, new Error('Điện thoại đã hủy')); else hong('Tin nhắn lạ');
      };
      const nghe = e => { chuoi = chuoi.then(() => xuLy(e.data)).catch(() => hong('Dữ liệu nhận không đọc được')); };
      kenh.addEventListener('message', nghe); kenh.addEventListener('close', dut); giuHan();
    });
  }
  goc.QVChuyen = { phienMoi, dungPhien, ghimMay, kiemMay, ky, kiemKy, maSo, gomXong, moKenh, gui, nhan, vanTay, HAN };
})(self);
