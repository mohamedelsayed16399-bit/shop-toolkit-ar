(function () {
  'use strict';

  var S = window.ShopToolkit;

  function $(id) { return document.getElementById(id); }

  // The owner shares a link with the catalog inside the #hash, so customers on
  // other devices can see it. Without a link, the same browser's data is used.
  function readCatalog() {
    var m = /#c=([A-Za-z0-9_\-]+)/.exec(location.hash);
    if (m) {
      try {
        var d = S.decodeShare(m[1]);
        return {
          shopName: String(d.s || ''),
          phone: String(d.p || ''),
          items: (d.items || []).filter(function (x) { return x && x.name; })
            .map(function (x) { return { id: String(x.id), name: String(x.name), price: S.clampMoney(x.price) }; })
        };
      } catch (e) {
        return null;
      }
    }
    var data = S.load();
    var active = data.products.filter(function (p) { return p.active; });
    if (!active.length) return null;
    return {
      shopName: data.settings.shopName,
      phone: data.settings.phone,
      items: active.map(function (p) { return { id: p.id, name: p.name, price: S.clampMoney(p.price) }; })
    };
  }

  var catalog = readCatalog();

  if (!catalog || !catalog.items.length) {
    $('notice').hidden = false;
    $('notice').textContent = 'الكتالوج مش متاح هنا. اطلب من صاحب المحل اللينك الصح.';
    $('catalogCard').hidden = true;
    $('customerCard').hidden = true;
    return;
  }

  var shopLabel = catalog.shopName || 'المحل';
  document.title = 'اطلب من ' + shopLabel;
  $('shopName').textContent = 'اطلب من ' + shopLabel;

  $('products').innerHTML = catalog.items.map(function (p, i) {
    return '<div class="pick-row"><span>' + S.esc(p.name) + ' <small>' + S.money(p.price) + '</small></span>' +
      '<input type="number" min="0" max="' + S.MAXQ + '" step="any" value="0" data-idx="' + i + '" aria-label="كمية ' + S.esc(p.name) + '"></div>';
  }).join('');

  var qtyError = '';
  function pickedLines() {
    var lines = [];
    qtyError = '';
    document.querySelectorAll('#products input[data-idx]').forEach(function (inp) {
      var qty = Number(inp.value);
      var p = catalog.items[Number(inp.dataset.idx)];
      if (!p) return;
      if (inp.value.trim() !== '' && (!isFinite(qty) || qty < 0)) qtyError = 'الكمية بالسالب مش منطقية — اكتب صفر أو أكتر';
      else if (qty > S.MAXQ) qtyError = 'الكمية أكبر من ١٠٠ ألف — غالبًا صفر زيادة';
      else if (qty > 0) lines.push({ name: p.name, price: p.price, qty: qty });
    });
    return lines;
  }

  function sumLines(lines) {
    return S.round2(lines.reduce(function (s, l) { return s + l.price * l.qty; }, 0));
  }

  function updateTotal() {
    $('orderTotal').textContent = S.money(sumLines(pickedLines()));
  }

  function buildMessage(lines, total, c) {
    var out = ['أهلاً، عايز أطلب من ' + shopLabel + ':'];
    lines.forEach(function (l) {
      out.push('- ' + l.name + ' × ' + l.qty + ' = ' + S.money(l.price * l.qty));
    });
    out.push('الإجمالي: ' + S.money(total));
    out.push('الاسم: ' + c.name);
    if (c.phone) out.push('الموبايل: ' + c.phone);
    if (c.address) out.push('العنوان: ' + c.address);
    if (c.note) out.push('ملاحظات: ' + c.note);
    return out.join('\n');
  }

  $('products').addEventListener('input', updateTotal);

  $('customerForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var name = $('cName').value.trim();
    if (!name) {
      $('formMsg').textContent = 'اكتب اسمك الأول';
      return;
    }
    var lines = pickedLines();
    if (qtyError) { $('formMsg').textContent = qtyError; return; }
    if (!lines.length) {
      $('formMsg').textContent = 'اختار منتج واحد على الأقل وحدد الكمية';
      return;
    }
    var total = sumLines(lines);
    if (total > S.MAXM) { $('formMsg').textContent = 'الإجمالي أكبر من ١٠٠ مليون — راجع الكميات، غالبًا صفر زيادة'; return; }
    var message = buildMessage(lines, total, {
      name: name,
      phone: $('cPhone').value.trim(),
      address: $('cAddress').value.trim(),
      note: $('cNote').value.trim()
    });
    $('fallbackText').value = message;
    $('fallback').hidden = false;
    var link = S.waLink(catalog.phone, message);
    if (!link) {
      $('formMsg').textContent = 'رقم واتساب المحل مش متظبط. ابعت الرسالة اللي تحت للمحل بنفسك.';
      return;
    }
    $('formMsg').textContent = 'اتفتح الواتساب برسالة الطلب. ابعتها عشان المحل يستلمها.';
    window.open(link, '_blank', 'noopener');
  });

  $('copyBtn').addEventListener('click', function () {
    var box = $('fallbackText');
    box.select();
    if (navigator.clipboard) {
      navigator.clipboard.writeText(box.value).then(function () {
        $('formMsg').textContent = 'اتنسخت الرسالة';
      }, function () {
        document.execCommand('copy');
      });
    } else {
      document.execCommand('copy');
    }
  });

  updateTotal();
})();
