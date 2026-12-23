/* バスケのタイムボードふうの LED 数字。丸い粒を並べて 7 セグメントの数字を描く（画像・フォントは使わない）。
 * どの粒が点くかは logic.js の ledGlyph。描くのは呼ばれたときだけ（数字が変わったときに呼ぶ）。 */
(function () {
  "use strict";
  var L = window.Logic;
  var COLORS = {   // hot：粒の中心、on：粒、glow：にじみ
    amber: { hot: "#FFE9B0", on: "#FF9F1C", glow: "255,140,20" },
    red: { hot: "#FFC9BF", on: "#FF3B30", glow: "255,50,36" }
  };
  var OFF = "#2C2622";   // 消えている粒：パネルより少し明るい暗い茶

  /**
   * canvas に text（0〜9・コロン・空白＝全部消灯）を描く。canvas の大きさも合わせる。
   * o.pitch：粒の間隔（px）、o.thick：セグメントの太さ（粒の列の数）、o.len：セグメントの長さ（粒の数）、
   * o.color：amber / red、o.off：消えている粒も描く、o.rim：点いた粒の下に敷く、数字の形の暗い影の濃さ（0〜1。写真の上に浮かべるとき）、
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
  window.LED = { draw: draw };
})();
