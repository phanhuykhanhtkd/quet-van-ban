/* Ghi tệp Word (.docx): A4, Times New Roman 14, lề trong khung Nghị định 30/2020 (trên 20, dưới 20, trái 30, phải 15 mm).
 * Đầu vào: [{ doan: [{ can: 'trai'|'giua'|'phai'|'deu', manh: [[chữ, cầnKiểm]] }] }], mỗi phần tử là một trang quét. */
(function (goc) {
  'use strict';
  const mh = new TextEncoder(), MM = v => Math.round(v * 1440 / 25.4);
  const sach = s => String(s).replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const BANG = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc = u => { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = BANG[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zip(tep) {                                               // zip không nén, đủ cho Word
    const ra = [], muc = []; let vt = 0;
    const so = ds => { const b = new DataView(new ArrayBuffer(ds.reduce((s, x) => s + x[1], 0))); let o = 0; ds.forEach(([v, n]) => { n === 2 ? b.setUint16(o, v, true) : b.setUint32(o, v, true); o += n; }); return new Uint8Array(b.buffer); };
    tep.forEach(([ten, nd]) => {
      const t = mh.encode(ten), d = mh.encode(nd), chung = [[20, 2], [0x800, 2], [0, 2], [0, 2], [0x5C21, 2], [crc(d), 4], [d.length, 4], [d.length, 4], [t.length, 2], [0, 2]];
      const dau = so([[0x04034b50, 4]].concat(chung)); ra.push(dau, t, d);
      muc.push(so([[0x02014b50, 4], [20, 2]].concat(chung, [[0, 2], [0, 2], [0, 2], [0, 4], [vt, 4]])), t); vt += dau.length + t.length + d.length;
    });
    const dai = muc.reduce((s, u) => s + u.length, 0);
    return ra.concat(muc, so([[0x06054b50, 4], [0, 2], [0, 2], [tep.length, 2], [tep.length, 2], [dai, 4], [vt, 4], [0, 2]]));
  }
  const CAN = { trai: 'left', giua: 'center', phai: 'right', deu: 'both' };
  function doan(d, sangTrang) {
    const c = CAN[d.can] ? d.can : 'deu', gop = [];
    d.manh.forEach(([t, k]) => { const o = gop[gop.length - 1]; if (o && o[1] === !!k) o[0] += t; else gop.push([String(t), !!k]); });
    return '<w:p><w:pPr>' + (sangTrang ? '<w:pageBreakBefore/>' : '') + (c === 'deu' ? '<w:ind w:firstLine="' + MM(12.7) + '"/>' : '') + '<w:jc w:val="' + CAN[c] + '"/></w:pPr>' +
      gop.map(([t, k]) => '<w:r>' + (k ? '<w:rPr><w:highlight w:val="yellow"/></w:rPr>' : '') + '<w:t xml:space="preserve">' + sach(t) + '</w:t></w:r>').join('') + '</w:p>';
  }
  function taoDocx(trang) {
    const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', P = 'http://schemas.openxmlformats.org/package/2006/';
    const than = trang.map((t, i) => (t.doan.length ? t.doan : [{ can: 'trai', manh: [] }]).map((d, k) => doan(d, i > 0 && k === 0)).join('')).join('');
    const loai = 'application/vnd.openxmlformats-officedocument.wordprocessingml.';
    return zip([
      ['[Content_Types].xml', X + '<Types xmlns="' + P + 'content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="' + loai + 'document.main+xml"/><Override PartName="/word/styles.xml" ContentType="' + loai + 'styles+xml"/><Override PartName="/word/header1.xml" ContentType="' + loai + 'header+xml"/></Types>'],
      ['_rels/.rels', X + '<Relationships xmlns="' + P + 'relationships"><Relationship Id="rId1" Type="' + R + '/officeDocument" Target="word/document.xml"/></Relationships>'],
      ['word/_rels/document.xml.rels', X + '<Relationships xmlns="' + P + 'relationships"><Relationship Id="rId1" Type="' + R + '/styles" Target="styles.xml"/><Relationship Id="rId2" Type="' + R + '/header" Target="header1.xml"/></Relationships>'],
      ['word/styles.xml', X + '<w:styles ' + W + '><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="28"/><w:szCs w:val="28"/><w:lang w:val="vi-VN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>'],
      ['word/header1.xml', X + '<w:hdr ' + W + '><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:hdr>'],
      ['word/document.xml', X + '<w:document ' + W + ' xmlns:r="' + R + '"><w:body>' + than + '<w:sectPr><w:headerReference w:type="default" r:id="rId2"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="' + MM(20) + '" w:right="' + MM(15) + '" w:bottom="' + MM(20) + '" w:left="' + MM(30) + '" w:header="' + MM(10) + '" w:footer="' + MM(10) + '" w:gutter="0"/><w:titlePg/></w:sectPr></w:body></w:document>']
    ]);
  }
  /** Số hiệu, ngày tháng, số tiền, dãy số: luôn phải so lại với ảnh */
  const canKiem = t => /\d/.test(t) && /\d{2,}|\d[.,\/-]|\/[A-ZĐ]|^\D{0,2}\d+\D{0,2}$/.test(t);
  const API = { taoDocx, canKiem };
  goc.QVDocx = API; if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof self !== 'undefined' ? self : globalThis);
