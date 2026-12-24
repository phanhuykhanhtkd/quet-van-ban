/* Cho trang mở được khi mất mạng. Chỉ phục vụ tệp cùng trang; không gửi gì ra ngoài.
 * Đổi PHIEN_BAN mỗi khi sửa bất kỳ tệp nào (bài kiểm sẽ báo đỏ nếu quên). */
'use strict';
const PHIEN_BAN = 'qvb-73f456d98c';
const LOI = ['./', 'index.html', 'quet.css', 'js/app.js', 'js/anh.js', 'js/xu-ly.js', 'js/pdf.js', 'js/kho.js', 'js/docx.js', 'js/ocr.js', 'nhan.html', 'js/chuyen.js', 'js/bat-tay.js', 'js/nhan.js', 'js/gui.js', 'manifest.webmanifest', 'icon-180.png'];
const NANG = 'qvb-nang-1';                                           // bộ nhận dạng chữ: chỉ lưu sau lần bấm đầu
self.addEventListener('install', e => e.waitUntil(caches.open(PHIEN_BAN).then(c => c.addAll(LOI.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('qvb-') && k !== PHIEN_BAN && k !== NANG).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(self.registration.scope)) return;
  // GitHub Pages dùng chung tên miền cho mọi kho của một tài khoản: chỉ tra đúng bộ nhớ đệm của trang này
  const nang = u.pathname.includes('/thu-vien/'), tim = e.request.mode === 'navigate' && !/\/(kiem-thu|nhan)/.test(u.pathname) ? 'index.html' : e.request;
  e.respondWith(caches.open(nang ? NANG : PHIEN_BAN).then(k => k.match(tim)).then(c => c || fetch(e.request).then(r => {
    if (nang && r.ok && r.status === 200) { const b = r.clone(); e.waitUntil(caches.open(NANG).then(k => k.put(e.request, b)).catch(() => {})); }
    return r;
  })));
});
