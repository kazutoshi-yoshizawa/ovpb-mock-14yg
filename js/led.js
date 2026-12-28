/* バスケのタイムボードふうの LED 数字。丸い粒を並べて 7 セグメントの数字を描く（画像・フォントは使わない）。
 * どの粒が点くかは logic.js の ledGlyph。描くのは呼ばれたときだけ（数字が変わったときに呼ぶ）。 */
(function () {
  "use strict";
  var L = window.Logic;
  var COLORS = {   // hot：粒の中心、on：粒、glow：にじみ
    amber: { hot: "#FFE9B0", on: "#FF9F1C", glow: "255,140,20" },
    white: { hot: "#FFFFFF", on: "#FFFFFF", glow: "255,255,255" },   // 今日の最高記録を超えたあとのスコア。この白に虹の帯を掛け合わせる（board の rb）
    red: { hot: "#FFC9BF", on: "#FF3B30", glow: "255,50,36" }
  };
  var OFF = "#1D1A18";   // 消えている粒：パネルよりほんの少し明るい暗い茶（2026-12-28 暗くした。点いている数字にまぎれないように）

  /**
   * canvas に text（0〜9・コロン・カンマ・ハイフン・空白＝全部消灯）を描く。canvas の大きさも合わせる。
   * o.pitch：粒の間隔（px）、o.thick：セグメントの太さ（粒の列の数）、o.len：セグメントの長さ（粒の数）、
   * o.color：amber / white / red、o.off：消えている粒も描く、o.rim：点いた粒の下に敷く、数字の形の暗い影の濃さ（0〜1。写真の上に浮かべるとき）、
   * o.glow：にじみの強さ（省くと 0.34）、o.glowR：にじみの広さ（粒の間隔の何倍か。省くと 1.25）
   */
  function draw(canvas, text, o) {
    var dpr = Math.min(window.devicePixelRatio || 1, 3), p = Math.max(1, Math.round(o.pitch * dpr));   // 粒の間隔を画素に合わせる（粒の形がそろう）
    var col = COLORS[o.color], pad = Math.round(p * (o.pad == null ? 0.5 : o.pad)), gap = Math.round(p * o.thick * 0.9);
    var gl = String(text).split("").map(function (ch) { return L.ledGlyph(ch, o.thick, o.len); });
    var gR = o.glowR || 1.25;
    var w = pad * 2 + gap * (gl.length - 1), h = pad * 2 + gl[0].h * p;
    gl.forEach(function (x) { w += x.w * p; });
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; canvas.style.width = w / dpr + "px"; canvas.style.height = h / dpr + "px"; }
    var g = canvas.getContext("2d"), x0 = pad, on = [];
    g.clearRect(0, 0, w, h);
    function dot(x, y, r, fill) { g.fillStyle = fill; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
    gl.forEach(function (x) {
      x.dots.forEach(function (d) {
        var cx = x0 + (d.c + 0.5) * p, cy = pad + (d.r + 0.5) * p;
        if (d.on) on.push([cx, cy]); else if (o.off) dot(cx, cy, p * 0.38, OFF);
      });
      x0 += x.w * p + gap;
    });
    if (o.rim) {                                                          // 数字の形の暗い影（1 回で塗るので、重なっても濃くならない）
      g.fillStyle = "rgba(6,6,6," + o.rim + ")"; g.beginPath();
      on.forEach(function (q) { g.moveTo(q[0] + p * 0.95, q[1]); g.arc(q[0], q[1], p * 0.95, 0, Math.PI * 2); });
      g.fill();
    }
    on.forEach(function (q) {                                             // にじみ
      var gr = g.createRadialGradient(q[0], q[1], p * 0.3, q[0], q[1], p * gR);
      gr.addColorStop(0, "rgba(" + col.glow + "," + (o.glow || 0.34) + ")"); gr.addColorStop(1, "rgba(" + col.glow + ",0)");
      dot(q[0], q[1], p * gR, gr);
    });
    on.forEach(function (q) {
      var r = p * 0.43, gr = g.createRadialGradient(q[0], q[1], 0, q[0], q[1], r);
      gr.addColorStop(0, col.hot); gr.addColorStop(0.5, col.on); gr.addColorStop(1, col.on);
      dot(q[0], q[1], r, gr);
    });
  }

  /* ---------- スコアボードの数字（値が何度も変わるので、1 文字ずつ描いた絵を使い回す） ---------- */
  var glyphs = {}, PAD = 1;               // PAD：文字の絵のまわりの、にじみのための余白（粒の数）
  function scale() { return Math.max(2, Math.min(window.devicePixelRatio || 1, 3)); }   // 画面が粗くても、粒の大きさを細かく選べるように
  function gapOf(p, thick) { return Math.round(p * thick * 0.9); }
  function glyph(ch, p, o, color) {
    var key = [ch, p, o.thick, o.len, color].join("|"), c = glyphs[key];
    if (!c) { c = glyphs[key] = document.createElement("canvas"); draw(c, ch, { pitch: p / Math.min(window.devicePixelRatio || 1, 3), thick: o.thick, len: o.len, color: color, off: true, pad: PAD }); }
    return c;
  }
  function widthAt(text, p, o) {
    return text.split("").reduce(function (a, ch) { return a + L.ledGlyph(ch, o.thick, o.len).w * p + gapOf(p, o.thick); }, PAD * 2 * p - gapOf(p, o.thick));
  }
  /** text が w×h（px）に収まる、いちばん大きな粒の間隔（canvas の画素） */
  function fit(text, w, h, o) {
    var k = scale(), p = Math.max(1, Math.floor(h * k / (2 * o.len + 3 * o.thick + PAD * 2)));
    while (p > 1 && widthAt(text, p, o) > w * k) p--;
    return p;
  }
  /* 虹色の数字（今日の最高記録を超えている間のスコア。2026-12-28）：白い数字の絵に、横に流れる虹の帯を掛け合わせる。
   * 色は帯がゆっくり横へ動くだけで、明るさは変わらない（点滅させない） */
  var tintA = null, tintB = null;
  function sized(c, w, h) { c = c || document.createElement("canvas"); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } else c.getContext("2d").clearRect(0, 0, w, h); return c; }
  /** src（白い数字の絵）を虹色に染めた絵を返す。phase（0〜1）：帯の位置 */
  function rainbow(src, w, h, phase) {
    tintB = sized(tintB, w, h);
    var g = tintB.getContext("2d"), span = Math.max(w, h * 4), x0 = -((phase % 1 + 1) % 1) * span;
    var gr = g.createLinearGradient(x0, 0, x0 + span * 2, 0);
    for (var i = 0; i <= 12; i++) gr.addColorStop(i / 12, "hsl(" + (i * 60) % 360 + ",100%,62%)");   // 虹 2 周ぶん（帯が動いても切れ目が出ない）
    g.globalCompositeOperation = "source-over"; g.drawImage(src, 0, 0);
    g.globalCompositeOperation = "multiply"; g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = "destination-in"; g.drawImage(src, 0, 0);                            // 数字の形だけを残す
    g.globalCompositeOperation = "source-over";
    return tintB;
  }
  /** 粒の間隔 p で text を描く。mix（0〜1）：amber の上に、明るい white をどれだけ重ねるか。
   *  rb（0〜1。省くと白のまま）：重ねる分を虹色にする。数字は帯の位置 */
  function board(canvas, text, p, o, mix, rb) {
    var k = scale(), w = widthAt(text, p, o), h = (2 * o.len + 3 * o.thick + PAD * 2) * p, x = 0, g = canvas.getContext("2d");
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; canvas.style.width = w / k + "px"; canvas.style.height = h / k + "px"; }
    else g.clearRect(0, 0, w, h);
    var tint = rb != null && mix > 0, tg = null;
    if (tint) { tintA = sized(tintA, w, h); tg = tintA.getContext("2d"); }
    text.split("").forEach(function (ch) {
      var a = glyph(ch, p, o, "amber");
      if (!(mix >= 1)) g.drawImage(a, x, 0);
      if (tint) tg.drawImage(glyph(ch, p, o, "white"), x, 0);
      else if (mix > 0) { g.globalAlpha = mix; g.drawImage(glyph(ch, p, o, "white"), x, 0); g.globalAlpha = 1; }
      x += a.width - PAD * 2 * p + gapOf(p, o.thick);
    });
    if (tint) { g.globalAlpha = Math.min(1, mix); g.drawImage(rainbow(tintA, w, h, rb), 0, 0); g.globalAlpha = 1; }
  }
  window.LED = { draw: draw, fit: fit, board: board, clear: function () { glyphs = {}; } };
})();
