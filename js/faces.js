/* 顔写真：読み込み時に face の値で丸用の正方形に切り抜いて使い回す。読めない人は色つき丸。 */
(function () {
  "use strict";
  var CROP = 256;
  var store = {};   // id -> { ok, img, w, h, crop(canvas), sx, sy, s }
  var FALLBACK_COLORS = ["#ED6D00", "#3A3A40", "#B85400", "#55555C", "#D06000", "#2A2A2E"];

  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); }
  function initial(m) { return (m.name || "?").replace(/^[\s・]+/, "").charAt(0); }

  /** 切り抜く正方形（元画像の座標） */
  function cropRect(m, w, h) {
    var f = m.face || { x: 0.5, y: 0.35, scale: 1.6 };
    var s = Math.min(w, h) / Math.max(1, f.scale || 1);
    var cx = f.x * w, cy = f.y * h;
    var sx = Math.min(Math.max(cx - s / 2, 0), w - s);
    var sy = Math.min(Math.max(cy - s / 2, 0), h - s);
    return { sx: sx, sy: sy, s: s };
  }

  function makeCrop(m, img) {
    var w = img.naturalWidth, h = img.naturalHeight, r = cropRect(m, w, h);
    var c = document.createElement("canvas"); c.width = c.height = CROP;
    var g = c.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.drawImage(img, r.sx, r.sy, r.s, r.s, 0, 0, CROP, CROP);
    return { crop: c, w: w, h: h, sx: r.sx, sy: r.sy, s: r.s };
  }

  var Faces = {
    init: function (members, done) {
      var left = members.length;
      if (!left) { done(); return; }
      function one() { left--; if (left === 0) done(); }
      members.forEach(function (m) {
        store[m.id] = { ok: false };
        if (!m.photo || m.photoMissing) { one(); return; }
        var img = new Image();
        img.decoding = "async";
        img.onload = function () {
          try {
            var info = makeCrop(m, img);
            info.ok = true; info.img = img;
            store[m.id] = info;
          } catch (e) { /* 失敗したら色つき丸 */ }
          one();
        };
        img.onerror = one;
        img.src = m.photo;
      });
      // 念のため 8 秒で打ち切り
      setTimeout(function () { if (left > 0) { left = 1; one(); } }, 8000);
    },
    hasPhoto: function (m) { return !!(store[m.id] && store[m.id].ok); },
    fallbackColor: function (m) { return FALLBACK_COLORS[hash(m.id) % FALLBACK_COLORS.length]; },

    /** Canvas に丸い顔を描く（cx, cy 中心・半径 r） */
    draw: function (g, m, cx, cy, r) {
      var info = store[m.id];
      g.save();
      g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.closePath(); g.clip();
      if (info && info.ok) {
        g.fillStyle = "#fff"; g.fillRect(cx - r, cy - r, r * 2, r * 2);
        g.drawImage(info.crop, cx - r, cy - r, r * 2, r * 2);
      } else {
        var col = Faces.fallbackColor(m);
        var grd = g.createLinearGradient(cx, cy - r, cx, cy + r);
        grd.addColorStop(0, col); grd.addColorStop(1, "#111113");
        g.fillStyle = grd; g.fillRect(cx - r, cy - r, r * 2, r * 2);
        g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle";
        if (m.type === "player") {
          g.font = "900 " + Math.round(r * 0.62) + "px " + Faces.FONT;
          g.fillText("#" + m.number, cx, cy - r * 0.18);
          g.font = "700 " + Math.round(r * 0.42) + "px " + Faces.FONT;
          g.fillText(initial(m), cx, cy + r * 0.42);
        } else {
          g.font = "900 " + Math.round(r * 0.9) + "px " + Faces.FONT;
          g.fillText(initial(m), cx, cy + r * 0.04);
        }
      }
      g.restore();
    },

    /** DOM 用の丸い顔（size は CSS の長さ） */
    avatar: function (m, size, ring) {
      var el = document.createElement("div");
      el.className = "avatar";
      el.style.width = el.style.height = size;
      if (ring) el.style.boxShadow = "0 0 0 4px " + ring + ", 0 4px 10px rgba(0,0,0,.25)";
      var info = store[m.id];
      if (info && info.ok) {
        el.style.backgroundImage = "url(\"" + m.photo + "\")";
        el.style.backgroundSize = (info.w / info.s * 100) + "% auto";
        var px = info.w > info.s ? info.sx / (info.w - info.s) * 100 : 50;
        var py = info.h > info.s ? info.sy / (info.h - info.s) * 100 : 50;
        el.style.backgroundPosition = px + "% " + py + "%";
      } else {
        el.classList.add("avatar-fb");
        el.style.background = "linear-gradient(" + Faces.fallbackColor(m) + ", #111113)";
        el.innerHTML = m.type === "player"
          ? "<b>#" + m.number + "</b><span>" + initial(m) + "</span>"
          : "<b>" + initial(m) + "</b>";
      }
      return el;
    },

    /** カード用：写真の全体を見せる（顔の位置を基準に寄せる） */
    photoBox: function (m) {
      var el = document.createElement("div");
      el.className = "photo-box";
      var info = store[m.id];
      if (info && info.ok) {
        var f = m.face || { x: 0.5, y: 0.3 };
        el.style.backgroundImage = "url(\"" + m.photo + "\")";
        el.style.backgroundPosition = (f.x * 100) + "% " + Math.max(0, Math.min(100, f.y * 100 - 8)) + "%";
      } else {
        el.classList.add("photo-fb");
        el.style.background = "linear-gradient(" + Faces.fallbackColor(m) + ", #111113)";
        el.innerHTML = (m.type === "player" ? "<b>#" + m.number + "</b>" : "<b>" + initial(m) + "</b>") +
          (m.photoMissing ? "<small>写真準備中</small>" : "");
      }
      return el;
    },
    FONT: "'Hiragino Maru Gothic ProN','Hiragino Sans','BIZ UDPGothic','Yu Gothic',Meiryo,sans-serif"
  };
  window.Faces = Faces;
})();
