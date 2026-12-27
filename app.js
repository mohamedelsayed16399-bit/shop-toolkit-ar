(function () {
  'use strict';

  var S = window.ShopToolkit;
  var WEEKDAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  var data = S.load();
  var totalTouched = false;

  function $(id) { return document.getElementById(id); }

  function save() { S.save(data); }

  function flash(id, text) {
    var n = $(id);
    n.textContent = text;
    setTimeout(function () { if (n.textContent === text) n.textContent = ''; }, 3000);
  }

  function download(name, text, type) {
    var url = URL.createObjectURL(new Blob([text], { type: type }));
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function activeProducts() {
    return data.products.filter(function (p) { return p.active; });
  }

  function computeTotal(items) {
    return S.round2(items.reduce(function (s, i) { return s + i.price * i.qty; }, 0));
  }

  function sortedOrders(list) {
    return list.slice().sort(function (a, b) { return a.createdAt.localeCompare(b.createdAt); });
  }

  // ---------- tabs ----------

  // الحقول اللي جوه قسم مخفي لازم تبقى disabled عشان المتصفح ما يحاولش
  // يعملها validation ويفشل في التركيز عليها ("invalid form control is not focusable").
  // الحقول الظاهرة بتفضل بنفس validation الأصلي.
  function syncHiddenControls() {
    document.querySelectorAll('[data-section]').forEach(function (s) {
      s.querySelectorAll('input, select, textarea, button').forEach(function (c) {
        c.disabled = !!s.hidden;
      });
    });
  }

  function showTab(name) {
    document.querySelectorAll('[data-tab]').forEach(function (b) {
      b.classList.toggle('active', b.dataset.tab === name);
    });
    document.querySelectorAll('[data-section]').forEach(function (s) {
      s.hidden = s.id !== 'tab-' + name;
    });
    syncHiddenControls();
    if (name === 'reports') renderReport();
  }

  // ---------- title and settings ----------

  function renderTitle() {
    var name = data.settings.shopName;
    $('shopTitle').textContent = name ? 'طلبات ' + name : 'أداة المحل';
    document.title = name ? 'طلبات ' + name : 'أداة المحل';
  }

  function renderSettings() {
    $('shopName').value = data.settings.shopName;
    $('shopPhone').value = data.settings.phone;
    var cfg = window.FIREBASE_CONFIG || {};
    $('storageStatus').textContent = cfg.apiKey && cfg.projectId
      ? 'ملف Firebase متظبط، بس المزامنة السحابية لسه مش شغالة في النسخة دي. البيانات لسه على الجهاز ده.'
      : 'التخزين على الجهاز ده بس (ملف Firebase لسه فاضي).';
  }

  // ---------- order form and list ----------

  function renderPicker() {
    var act = activeProducts();
    $('oItems').innerHTML = act.length
      ? '<div class="picker">' + act.map(function (p) {
          return '<div class="pick-row"><span>' + S.esc(p.name) + ' <small>' + S.money(p.price) + '</small></span>' +
            '<input type="number" min="0" max="' + S.MAXQ + '" step="any" value="0" data-pid="' + S.esc(p.id) + '" aria-label="كمية ' + S.esc(p.name) + '"></div>';
        }).join('') + '</div>'
      : '<p class="muted">ضيف منتجات في الكتالوج الأول عشان تختار منها</p>';
  }

  var qtyError = '';
  function pickedItems() {
    var out = [];
    qtyError = '';
    document.querySelectorAll('#oItems input[data-pid]').forEach(function (inp) {
      var qty = Number(inp.value);
      var p = data.products.find(function (x) { return x.id === inp.dataset.pid; });
      if (!p) return;
      if (inp.value.trim() !== '' && (!isFinite(qty) || qty < 0)) qtyError = 'الكمية بالسالب مش منطقية — اكتب صفر أو أكتر';
      else if (qty > S.MAXQ) qtyError = 'الكمية أكبر من ١٠٠ ألف — غالبًا صفر زيادة';
      else if (qty > 0) out.push({ productId: p.id, name: p.name, price: S.clampMoney(p.price), qty: qty });
    });
    return out;
  }

  function refreshAutoTotal() {
    if (totalTouched) return;
    var t = computeTotal(pickedItems());
    $('oTotal').value = t > 0 ? t : '';
  }

  function resetOrderForm() {
    $('orderForm').reset();
    totalTouched = false;
    renderPicker();
  }

  function customerMessage(o) {
    var shop = data.settings.shopName || 'المحل';
    return 'أهلاً ' + o.customerName + '، بخصوص طلبك رقم ' + o.no + ' من ' + shop +
      ': الحالة دلوقتي "' + S.statusLabel(o.status) + '". الإجمالي ' + S.money(o.total) + '.';
  }

  function orderCard(o) {
    var statusOpts = S.STATUSES.map(function (s) {
      return '<option value="' + s.id + '"' + (s.id === o.status ? ' selected' : '') + '>' + s.label + '</option>';
    }).join('');
    var when = new Date(o.createdAt);
    var items = (o.items || []).length
      ? '<ul class="items">' + o.items.map(function (i) {
          return '<li>' + S.esc(i.name) + ' × ' + S.esc(i.qty) + ' = ' + S.money(i.price * i.qty) + '</li>';
        }).join('') + '</ul>'
      : '';
    var wa = S.waLink(o.customerPhone, customerMessage(o));
    return '<article class="order status-' + o.status + '" data-id="' + S.esc(o.id) + '">' +
      '<div class="row between"><strong>' + S.esc(o.no) + '</strong>' +
      '<span class="muted">' + S.fmtDate(when) + ' ' + S.fmtTime(o.createdAt) + '</span></div>' +
      '<div><b>' + S.esc(o.customerName) + '</b>' +
      (o.customerPhone ? ' — <span dir="ltr">' + S.esc(o.customerPhone) + '</span>' : '') + '</div>' +
      (o.address ? '<div class="muted">العنوان: ' + S.esc(o.address) + '</div>' : '') +
      items +
      (o.note ? '<pre class="note">' + S.esc(o.note) + '</pre>' : '') +
      '<div class="row between wrap"><strong>الإجمالي: ' + S.money(o.total) + '</strong>' +
      '<label class="inline">الحالة <select data-action="status">' + statusOpts + '</select></label></div>' +
      '<div class="row wrap actions">' +
      (wa
        ? '<a class="btn" target="_blank" rel="noopener" href="' + S.esc(wa) + '">ابعت للعميل على واتساب</a>'
        : '<span class="muted">ضيف موبايل العميل عشان تبعتله على واتساب</span>') +
      '<button type="button" class="danger" data-action="delete">حذف</button></div>' +
      '</article>';
  }

  function renderOrders() {
    var filter = $('orderFilter').value;
    var list = sortedOrders(data.orders).reverse().filter(function (o) {
      return !filter || o.status === filter;
    });
    $('ordersList').innerHTML = list.length
      ? list.map(orderCard).join('')
      : '<p class="empty">ما فيش طلبات ' + (filter ? 'بالحالة دي' : 'لسه') + '</p>';
  }

  function renderOrderFilter() {
    var cur = $('orderFilter').value;
    $('orderFilter').innerHTML = '<option value="">الكل</option>' + S.STATUSES.map(function (s) {
      return '<option value="' + s.id + '">' + s.label + '</option>';
    }).join('');
    $('orderFilter').value = cur;
  }

  $('oItems').addEventListener('input', refreshAutoTotal);
  $('oTotal').addEventListener('input', function () { totalTouched = true; });

  $('orderForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var name = $('oName').value.trim();
    if (!name) {
      flash('orderMsg', 'اكتب اسم العميل');
      return;
    }
    var items = pickedItems();
    if (qtyError) { flash('orderMsg', qtyError); return; }
    var typed = $('oTotal').value.trim();
    var total = typed === '' ? computeTotal(items) : S.round2(Number(typed));
    var note = $('oNote').value.trim();
    if (!items.length && !note && !(total > 0)) {
      flash('orderMsg', 'ضيف منتج، أو اكتب الإجمالي، أو الصق رسالة العميل');
      return;
    }
    if (isNaN(total) || total < 0) {
      flash('orderMsg', 'الإجمالي بالسالب مش منطقي — اكتب صفر أو أكتر');
      return;
    }
    if (total > S.MAXM) {
      flash('orderMsg', 'الإجمالي أكبر من ١٠٠ مليون — غالبًا صفر زيادة');
      return;
    }
    var no = data.settings.nextOrderNo;
    data.settings.nextOrderNo = no + 1;
    data.orders.push({
      id: S.uid(),
      no: 'ORD-' + String(no).padStart(4, '0'),
      createdAt: new Date().toISOString(),
      customerName: name,
      customerPhone: S.normalizePhone($('oPhone').value),
      address: $('oAddress').value.trim(),
      note: note,
      items: items,
      total: total,
      status: 'new'
    });
    save();
    resetOrderForm();
    renderOrders();
    renderReport();
    flash('orderMsg', 'اتحفظ الطلب رقم ORD-' + String(no).padStart(4, '0'));
  });

  $('ordersList').addEventListener('change', function (e) {
    if (e.target.dataset.action !== 'status') return;
    var id = e.target.closest('.order').dataset.id;
    var o = data.orders.find(function (x) { return x.id === id; });
    if (!o) return;
    o.status = e.target.value;
    save();
    renderOrders();
    renderReport();
  });

  $('ordersList').addEventListener('click', function (e) {
    if (e.target.dataset.action !== 'delete') return;
    var id = e.target.closest('.order').dataset.id;
    var o = data.orders.find(function (x) { return x.id === id; });
    if (!o || !confirm('تحذف الطلب ' + o.no + ' نهائي؟')) return;
    data.orders = data.orders.filter(function (x) { return x.id !== id; });
    save();
    renderOrders();
    renderReport();
  });

  $('orderFilter').addEventListener('change', renderOrders);

  // ---------- catalog ----------

  function renderProducts() {
    $('productsList').innerHTML = data.products.length
      ? data.products.map(function (p) {
          return '<div class="product-row" data-id="' + S.esc(p.id) + '">' +
            '<input data-field="name" value="' + S.esc(p.name) + '" aria-label="اسم المنتج">' +
            '<input data-field="price" type="number" min="0" max="' + S.MAXM + '" step="any" value="' + S.esc(p.price) + '" aria-label="السعر">' +
            '<input data-field="stock" type="number" min="0" max="' + S.MAXSTOCK + '" step="1" value="' + (p.stock == null ? '' : S.esc(p.stock)) + '" placeholder="مخزون" aria-label="المخزون">' +
            (p.stock != null && Number(p.stock) <= 3 ? '<span class="hint" style="color:#b91c1c">⚠️ مخزون قليل</span>' : '') +
            '<label class="check"><input type="checkbox" data-field="active"' + (p.active ? ' checked' : '') + '> متاح للطلب</label>' +
            '<button type="button" class="danger" data-action="delProduct">حذف</button></div>';
        }).join('')
      : '<p class="empty">ضيف أول منتج من الفورم اللي فوق</p>';
  }

  function shareUrl() {
    var payload = {
      s: data.settings.shopName,
      p: data.settings.phone,
      items: activeProducts().map(function (p) { return { id: p.id, name: p.name, price: Number(p.price) || 0 }; })
    };
    return new URL('order.html', location.href).href + '#c=' + S.encodeShare(payload);
  }

  function renderShare() {
    var active = activeProducts().length;
    var notes = [];
    if (!active) notes.push('ضيف منتج متاح الأول عشان اللينك يشتغل.');
    if (!S.normalizePhone(data.settings.phone)) notes.push('اكتب رقم واتساب المحل في الإعدادات عشان الطلبات توصلك.');
    $('shareNote').textContent = notes.join(' ');
    if (active) {
      $('shareLink').value = shareUrl();
      $('openLinkBtn').href = $('shareLink').value;
      $('openLinkBtn').hidden = false;
    } else {
      $('shareLink').value = '';
      $('openLinkBtn').hidden = true;
    }
  }

  function productsChanged() {
    save();
    renderProducts();
    renderPicker();
    renderShare();
  }

  $('productForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var name = $('pName').value.trim();
    var price = Number($('pPrice').value);
    if (!name) {
      flash('productMsg', 'اكتب اسم المنتج');
      return;
    }
    if ($('pPrice').value.trim() === '' || isNaN(price) || price < 0) {
      flash('productMsg', 'السعر بالسالب مش منطقي — اكتب صفر أو أكتر');
      return;
    }
    if (price > S.MAXM) {
      flash('productMsg', 'السعر أكبر من ١٠٠ مليون — غالبًا صفر زيادة');
      return;
    }
    var stockRaw = $('pStock').value.trim();
    var stockNum = Number(stockRaw);
    if (stockRaw !== '' && (isNaN(stockNum) || stockNum < 0)) {
      flash('productMsg', 'المخزون بالسالب مش منطقي — اكتب صفر أو أكتر');
      return;
    }
    if (stockRaw !== '' && stockNum > S.MAXSTOCK) {
      flash('productMsg', 'المخزون أكبر من مليون — غالبًا صفر زيادة');
      return;
    }
    var stock = stockRaw === '' ? null : Math.floor(stockNum);
    data.products.push({ id: S.uid(), name: name, price: S.round2(price), active: true, stock: stock });
    $('productForm').reset();
    productsChanged();
    flash('productMsg', 'اتضاف المنتج');
  });

  $('productsList').addEventListener('change', function (e) {
    var row = e.target.closest('.product-row');
    if (!row) return;
    var p = data.products.find(function (x) { return x.id === row.dataset.id; });
    if (!p) return;
    var field = e.target.dataset.field;
    if (field === 'name') {
      var name = e.target.value.trim();
      if (!name) { e.target.value = p.name; return; }
      p.name = name;
    } else if (field === 'price') {
      var price = Number(e.target.value);
      if (e.target.value.trim() === '' || isNaN(price) || price < 0) { e.target.value = p.price; flash('productMsg', 'السعر بالسالب مش منطقي — رجعنا السعر القديم'); return; }
      if (price > S.MAXM) { e.target.value = p.price; flash('productMsg', 'السعر أكبر من ١٠٠ مليون — غالبًا صفر زيادة، رجعنا السعر القديم'); return; }
      p.price = S.round2(price);
    } else if (field === 'stock') {
      var sv = e.target.value.trim();
      if (sv === '') { p.stock = null; }
      else {
        var sn = Number(sv);
        if (isNaN(sn) || sn < 0) { e.target.value = p.stock == null ? '' : p.stock; flash('productMsg', 'المخزون بالسالب مش منطقي — رجعنا القيمة القديمة'); return; }
        if (sn > S.MAXSTOCK) { e.target.value = p.stock == null ? '' : p.stock; flash('productMsg', 'المخزون أكبر من مليون — غالبًا صفر زيادة'); return; }
        p.stock = Math.floor(sn);
      }
    } else if (field === 'active') {
      p.active = e.target.checked;
    }
    productsChanged();
  });

  $('productsList').addEventListener('click', function (e) {
    if (e.target.dataset.action !== 'delProduct') return;
    var row = e.target.closest('.product-row');
    var p = data.products.find(function (x) { return x.id === row.dataset.id; });
    if (!p || !confirm('تحذف المنتج "' + p.name + '"؟ الطلبات القديمة مش هتتغير.')) return;
    data.products = data.products.filter(function (x) { return x.id !== p.id; });
    productsChanged();
  });

  $('copyLinkBtn').addEventListener('click', function () {
    var box = $('shareLink');
    if (!box.value) return;
    box.select();
    var btn = $('copyLinkBtn');
    var done = function () {
      btn.textContent = 'اتنسخ ✓';
      setTimeout(function () { btn.textContent = 'انسخ اللينك'; }, 2000);
    };
    if (navigator.clipboard) {
      navigator.clipboard.writeText(box.value).then(done, function () { document.execCommand('copy'); done(); });
    } else {
      document.execCommand('copy');
      done();
    }
  });

  // ---------- reports ----------

  function reportRange() {
    var mode = $('reportMode').value === 'weekly' ? 'weekly' : 'daily';
    var base = $('reportDate').value ? S.parseDayKey($('reportDate').value) : S.startOfDay(new Date());
    var from = mode === 'weekly' ? S.weekStart(base) : base;
    var to = S.addDays(from, mode === 'weekly' ? 7 : 1);
    return { mode: mode, from: from, to: to };
  }

  function rangeOrders(r) {
    return sortedOrders(data.orders).filter(function (o) {
      var t = new Date(o.createdAt).getTime();
      return t >= r.from.getTime() && t < r.to.getTime();
    });
  }

  function salesTotal(list) {
    return S.round2(list.filter(function (o) { return o.status !== 'cancelled'; })
      .reduce(function (s, o) { return s + (Number(o.total) || 0); }, 0));
  }

  function summaryCard(label, value) {
    return '<div class="stat"><span>' + label + '</span><strong>' + value + '</strong></div>';
  }

  function reportTitle(r) {
    if (r.mode === 'weekly') {
      return 'تقرير الأسبوع من ' + S.fmtDate(r.from) + ' لحد ' + S.fmtDate(S.addDays(r.from, 6));
    }
    return 'تقرير يوم ' + S.fmtDate(r.from);
  }

  function renderReport() {
    var r = reportRange();
    var list = rangeOrders(r);
    var counted = list.filter(function (o) { return o.status !== 'cancelled'; });
    var delivered = list.filter(function (o) { return o.status === 'delivered'; });
    var cancelled = list.length - counted.length;
    var shop = data.settings.shopName ? '<p class="muted">' + S.esc(data.settings.shopName) + '</p>' : '';
    var html = '<div class="report-head"><h2>' + reportTitle(r) + '</h2>' + shop + '</div>';
    html += '<div class="stats">' +
      summaryCard('عدد الطلبات (من غير الملغي)', counted.length) +
      summaryCard('إجمالي المبيعات', S.money(salesTotal(list))) +
      summaryCard('اتسلّم منها', S.money(delivered.reduce(function (s, o) { return s + (Number(o.total) || 0); }, 0))) +
      summaryCard('ملغي', cancelled) + '</div>';

    if (r.mode === 'weekly') {
      var rows = '';
      for (var i = 0; i < 7; i++) {
        var day = S.addDays(r.from, i);
        var key = S.dayKey(day);
        var dayList = list.filter(function (o) { return S.dayKey(new Date(o.createdAt)) === key; });
        rows += '<tr><td>' + WEEKDAYS[day.getDay()] + '</td><td>' + S.fmtDate(day) + '</td>' +
          '<td>' + dayList.filter(function (o) { return o.status !== 'cancelled'; }).length + '</td>' +
          '<td>' + S.money(salesTotal(dayList)) + '</td></tr>';
      }
      html += '<table><thead><tr><th>اليوم</th><th>التاريخ</th><th>الطلبات</th><th>المبيعات</th></tr></thead><tbody>' +
        rows + '</tbody><tfoot><tr><th colspan="2">الإجمالي</th><th>' + counted.length + '</th><th>' +
        S.money(salesTotal(list)) + '</th></tr></tfoot></table>';
    } else {
      html += list.length
        ? '<table><thead><tr><th>الرقم</th><th>الوقت</th><th>العميل</th><th>المنتجات</th><th>الإجمالي</th><th>الحالة</th></tr></thead><tbody>' +
          list.map(function (o) {
            return '<tr><td>' + S.esc(o.no) + '</td><td>' + S.fmtTime(o.createdAt) + '</td><td>' + S.esc(o.customerName) +
              '</td><td>' + S.esc(S.itemsText(o.items)) + '</td><td>' + S.money(o.total) + '</td><td>' +
              S.statusLabel(o.status) + '</td></tr>';
          }).join('') + '</tbody></table>'
        : '<p class="empty">ما فيش طلبات في اليوم ده</p>';
    }
    $('reportOut').innerHTML = html;
  }

  function csvCell(v) {
    var s = String(v == null ? '' : v);
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }

  function exportCsv() {
    var r = reportRange();
    var list = rangeOrders(r);
    var rows = [['رقم الطلب', 'التاريخ', 'الوقت', 'العميل', 'الموبايل', 'المنتجات', 'الإجمالي', 'الحالة']];
    list.forEach(function (o) {
      rows.push([o.no, S.fmtDate(new Date(o.createdAt)), S.fmtTime(o.createdAt), o.customerName,
        o.customerPhone, S.itemsText(o.items), Number(o.total) || 0, S.statusLabel(o.status)]);
    });
    rows.push([]);
    rows.push(['إجمالي المبيعات (من غير الملغي)', '', '', '', '', '', salesTotal(list), '']);
    var text = '﻿' + rows.map(function (row) { return row.map(csvCell).join(','); }).join('\r\n');
    var name = (r.mode === 'weekly' ? 'sales-week-' : 'sales-day-') + S.dayKey(r.from) + '.csv';
    download(name, text, 'text/csv;charset=utf-8');
  }

  $('reportMode').addEventListener('change', renderReport);
  $('reportDate').addEventListener('change', renderReport);
  $('printBtn').addEventListener('click', function () { window.print(); });
  $('csvBtn').addEventListener('click', exportCsv);

  // ---------- settings and backup ----------

  $('settingsForm').addEventListener('submit', function (e) {
    e.preventDefault();
    data.settings.shopName = $('shopName').value.trim();
    data.settings.phone = S.normalizePhone($('shopPhone').value);
    save();
    $('shopPhone').value = data.settings.phone;
    renderTitle();
    renderShare();
    flash('settingsMsg', 'اتحفظت البيانات');
  });

  $('exportBtn').addEventListener('click', function () {
    download('shop-backup-' + S.dayKey(new Date()) + '.json', JSON.stringify(data, null, 2), 'application/json');
  });

  $('importFile').addEventListener('change', function (e) {
    var file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    file.text().then(function (text) {
      var parsed;
      try {
        parsed = JSON.parse(text);
      } catch (err) {
        parsed = null;
      }
      if (!parsed || !Array.isArray(parsed.orders) || !Array.isArray(parsed.products)) {
        flash('settingsMsg', 'الملف ده مش نسخة احتياطية صح');
        return;
      }
      if (!confirm('هيتبدل كل البيانات اللي على المتصفح ده بالنسخة دي. تكمل؟')) return;
      data = S.normalize(parsed);
      save();
      renderAll();
      flash('settingsMsg', 'اتسترجعت النسخة');
    });
  });

  // ---------- start ----------

  function renderAll() {
    renderTitle();
    renderOrderFilter();
    renderPicker();
    renderOrders();
    renderProducts();
    renderShare();
    renderReport();
    renderSettings();
    syncHiddenControls();
  }

  document.querySelectorAll('[data-tab]').forEach(function (b) {
    b.addEventListener('click', function () { showTab(b.dataset.tab); });
  });

  $('reportDate').value = S.dayKey(new Date());
  renderAll();
})();
