(function (global) {
  'use strict';

  var KEY = 'shopToolkit.v1';
  var MAXM = 100000000; // 100 million: above this is almost surely an extra zero
  var MAXQ = 100000;
  var MAXSTOCK = 1000000;
  function clampMoney(v) { var n = Number(v); return isFinite(n) ? Math.min(MAXM, Math.max(0, n)) : 0; }

  var STATUSES = [
    { id: 'new', label: 'جديد' },
    { id: 'preparing', label: 'قيد التجهيز' },
    { id: 'delivered', label: 'تم التسليم' },
    { id: 'cancelled', label: 'ملغي' }
  ];

  function statusLabel(id) {
    for (var i = 0; i < STATUSES.length; i++) {
      if (STATUSES[i].id === id) return STATUSES[i].label;
    }
    return id;
  }

  function emptyData() {
    return { settings: { shopName: '', phone: '', nextOrderNo: 1 }, products: [], orders: [] };
  }

  function normalize(d) {
    d = d && typeof d === 'object' ? d : {};
    var s = d.settings && typeof d.settings === 'object' ? d.settings : {};
    var orders = Array.isArray(d.orders) ? d.orders : [];
    var maxNo = 0;
    orders.forEach(function (o) {
      var m = /(\d+)$/.exec(String(o && o.no || ''));
      if (m && Number(m[1]) > maxNo) maxNo = Number(m[1]);
    });
    var next = Number(s.nextOrderNo) > 0 ? Number(s.nextOrderNo) : 1;
    return {
      settings: {
        shopName: String(s.shopName || ''),
        phone: String(s.phone || ''),
        nextOrderNo: Math.max(next, maxNo + 1)
      },
      products: (Array.isArray(d.products) ? d.products : []).filter(function (p) { return p && typeof p === 'object'; })
        .map(function (p) { return Object.assign({}, p, { price: clampMoney(p.price),
          stock: p.stock == null ? null : Math.min(MAXSTOCK, Math.max(0, Math.floor(Number(p.stock)) || 0)) }); }),
      orders: orders.filter(function (o) { return o && typeof o === 'object'; })
        .map(function (o) { return Object.assign({}, o, { total: clampMoney(o.total),
          items: (Array.isArray(o.items) ? o.items : []).map(function (i) {
            return Object.assign({}, i, { price: clampMoney(i && i.price),
              qty: Math.min(MAXQ, Math.max(0, Number(i && i.qty) || 0)) }); }) }); })
    };
  }

  function load() {
    var raw = null;
    try {
      raw = localStorage.getItem(KEY);
    } catch (e) {
      return normalize(null);
    }
    if (!raw) return normalize(null);
    try {
      return normalize(JSON.parse(raw));
    } catch (e) {
      localStorage.setItem(KEY + '.broken-' + Date.now(), raw);
      return normalize(null);
    }
  }

  function save(data) {
    localStorage.setItem(KEY, JSON.stringify(data));
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function money(n) {
    return round2(n).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' ج.م';
  }

  function normalizePhone(raw) {
    var d = String(raw || '').replace(/\D/g, '');
    if (d.indexOf('00') === 0) d = d.slice(2);
    if (d.length === 11 && d.charAt(0) === '0') d = '20' + d.slice(1);
    return d;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function waLink(phone, text) {
    var p = normalizePhone(phone);
    if (!p) return '';
    return 'https://wa.me/' + p + '?text=' + encodeURIComponent(text || '');
  }

  function pad(n) {
    return n < 10 ? '0' + n : '' + n;
  }

  function dayKey(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function parseDayKey(s) {
    var p = String(s).split('-');
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  }

  function startOfDay(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function addDays(d, n) {
    var x = startOfDay(d);
    x.setDate(x.getDate() + n);
    return x;
  }

  // Egyptian week runs Saturday to Friday.
  function weekStart(d) {
    var s = startOfDay(d);
    return addDays(s, -((s.getDay() - 6 + 7) % 7));
  }

  function fmtDate(d) {
    return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear();
  }

  function fmtTime(iso) {
    var d = new Date(iso);
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function itemsText(items) {
    return (items || []).map(function (i) { return i.name + ' × ' + i.qty; }).join('، ');
  }

  function encodeShare(obj) {
    var bytes = new TextEncoder().encode(JSON.stringify(obj));
    var bin = '';
    bytes.forEach(function (b) { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodeShare(s) {
    s = String(s).replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = atob(s);
    var bytes = Uint8Array.from(bin, function (c) { return c.charCodeAt(0); });
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  global.ShopToolkit = {
    KEY: KEY,
    MAXM: MAXM,
    MAXQ: MAXQ,
    MAXSTOCK: MAXSTOCK,
    clampMoney: clampMoney,
    STATUSES: STATUSES,
    statusLabel: statusLabel,
    emptyData: emptyData,
    normalize: normalize,
    load: load,
    save: save,
    uid: uid,
    round2: round2,
    money: money,
    normalizePhone: normalizePhone,
    esc: esc,
    waLink: waLink,
    pad: pad,
    dayKey: dayKey,
    parseDayKey: parseDayKey,
    startOfDay: startOfDay,
    addDays: addDays,
    weekStart: weekStart,
    fmtDate: fmtDate,
    fmtTime: fmtTime,
    itemsText: itemsText,
    encodeShare: encodeShare,
    decodeShare: decodeShare
  };
})(window);
