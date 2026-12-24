/* Lưu tạm phiên đang quét trong IndexedDB của trình duyệt trên máy này. */
(function (goc) {
  'use strict';
  const TEN = 'quet-van-ban', BANG = ['anh', 'thu', 'phien'];
  let db = null;
  const mo = () => db || (db = new Promise((ok, loi) => {
    const r = indexedDB.open(TEN, 1);
    r.onupgradeneeded = () => BANG.forEach(b => r.result.createObjectStore(b));
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); db = null; }; r.result.onclose = () => { db = null; }; ok(r.result); };
    r.onerror = () => { db = null; loi(r.error); };
  }));
  async function gd(bang, che, viec) {
    const d = await mo();
    return new Promise((ok, loi) => {
      const t = d.transaction(bang, che), r = viec(t);
      t.oncomplete = () => ok(r && r.result); t.onabort = t.onerror = () => loi(t.error || new Error('Không ghi được bộ nhớ tạm'));
    });
  }
  goc.QVKho = {
    doc: (b, k) => gd(b, 'readonly', t => t.objectStore(b).get(k)),
    khoa: b => gd(b, 'readonly', t => t.objectStore(b).getAllKeys()),
    ghi: (b, k, v) => gd(b, 'readwrite', t => t.objectStore(b).put(v, k)),
    xoa: (b, ks) => gd(b, 'readwrite', t => { [].concat(ks).forEach(k => t.objectStore(b).delete(k)); }),
    xoaSach: () => gd(BANG, 'readwrite', t => { BANG.forEach(b => t.objectStore(b).clear()); })
  };
})(self);
