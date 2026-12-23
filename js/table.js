/* 台の形（座標と大きさだけ。DOM に頼らない）。横 400 × 縦 700 の仮の単位で、左上が (0,0)。
 * 上から見たバスケットのハーフコート：上にゴール、下にフリッパー、右端がランチャーの通り道。
 * 物理（physics.js）も描画（game.js）も、ここの値を使う。 */
(function (root) {
  "use strict";
  var T = { W: 400, H: 700, CX: 186, BALL_R: 12 };

  /* ---------- 物理の定数（1 秒あたり） ---------- */
  T.G = 470;                 // 重力
  T.VMAX = 960;              // ボールの速さの上限
  T.HZ = 240;                // 1 秒を 240 回に刻んで計算する
  T.LEFT = 6; T.RIGHT = 366; // プレイする所の左右の壁
  T.TOP = 6;

  /* ---------- 壁（線分）：r は太さの半分、e ははね返り ---------- */
  T.walls = [];
  function wall(x1, y1, x2, y2, o) {
    var w = { x1: x1, y1: y1, x2: x2, y2: y2, r: 2, e: 0.5, kind: "wall" };
    Object.keys(o || {}).forEach(function (k) { w[k] = o[k]; });
    T.walls.push(w); return w;
  }
  function arc(cx, cy, R, a0, a1, n) {
    for (var i = 0; i < n; i++) {
      var a = a0 + (a1 - a0) * i / n, b = a0 + (a1 - a0) * (i + 1) / n;
      wall(cx + R * Math.cos(a), cy + R * Math.sin(a), cx + R * Math.cos(b), cy + R * Math.sin(b), { e: 0.35, kind: "arc" });
    }
  }
  var PI = Math.PI;
  T.ARC_R = 96;                                                             // 上の角の丸み（小さいほど、応援レーンの写真を大きく置ける）
  T.ARC_Y = T.TOP + T.ARC_R; T.ARC_XL = T.LEFT + T.ARC_R; T.ARC_XR = 396 - T.ARC_R;
  wall(T.LEFT, T.ARC_Y, T.LEFT, 740);
  arc(T.ARC_XL, T.ARC_Y, T.ARC_R, PI, PI * 1.5, 14);
  wall(T.ARC_XL, T.TOP, T.ARC_XR, T.TOP, { e: 0.35, kind: "arc" });
  arc(T.ARC_XR, T.ARC_Y, T.ARC_R, PI * 1.5, PI * 2, 14);
  wall(396, T.ARC_Y, 396, 740);
  wall(T.RIGHT, 140, T.RIGHT, 740, { kind: "divider" });
  wall(T.RIGHT, 140, 396, 108, { oneway: true, kind: "gate", e: 0.4 });    // 打ち出したボールは通り、戻ってきたボールは通さない
  T.LANE = { x: 381, y: 660, floor: 674 };
  wall(T.RIGHT, T.LANE.floor, 396, T.LANE.floor, { kind: "floor", e: 0.1 });

  /* 3P レーン（左右の外側の通り道。壁は無く、床の印だけ） */
  T.THREE = { w: 54, y0: 262, y1: 428, gate: 412 };

  /* 応援レーン（上の 3 本・幅 80）。x・y は通ったと数える所、px・py は床の写真の中心（ボールはぶつからない）。
   * 内側のしきりは、口を外へ開いた「く」の字：まん中のレーンに少し入りやすくして、CHEER TIME とシュートの出やすさを保つ */
  T.LANE_W = 80; T.LANE_HALF = 28; T.CREW_R = 29;
  T.lanes = [{ x: 106, y: 62, px: 102, py: 39.5 }, { x: 186, y: 62, px: 186, py: 39.5 }, { x: 266, y: 62, px: 270, py: 39.5 }];
  [66, 146, 226, 306].forEach(function (x) { wall(x, 48, x, 86, { r: 4, kind: "lane" }); });
  wall(138, 40, 146, 48, { r: 4, kind: "lane" }); wall(234, 40, 226, 48, { r: 4, kind: "lane" });

  /* ゴール：リングの両端（board はバックボードの絵、net は網の長さ。上の応援レーンのまん中から落ちてきたボールも入る） */
  T.GOAL = { x: 186, y: 152, r: 13, rim: 35, net: 36, board: { w: 116, h: 46, y: 94 } };

  /* 下の斜めの壁（フリッパーへころがす） */
  T.GUIDE = { x: 39, y: 540 };

  /* ---------- フリッパー ---------- */
  T.FLIP = { len: 68, r: 8, rest: 28 * PI / 180, up: -28 * PI / 180, wUp: 13.6, wDown: 3, e: 0.2 };
  T.flippers = [{ side: "L", x: 98, y: 620 }, { side: "R", x: 274, y: 620 }];
  wall(T.GUIDE.x, T.GUIDE.y, 94, 613, { r: 4, e: 0.45, kind: "guide" });
  wall(372 - T.GUIDE.x, T.GUIDE.y, 278, 613, { r: 4, e: 0.45, kind: "guide" });

  /* ---------- 丸いもの ---------- */
  T.POST_R = 34; T.POST_KICK = 240;
  T.posts = [                 // PG・SG・SF・PF・C の順（logic.js の POSITIONS）
    { pos: "PG", x: 264, y: 400 }, { pos: "SG", x: 108, y: 400 },
    { pos: "SF", x: 270, y: 308 }, { pos: "PF", x: 102, y: 308 },
    { pos: "C", x: 186, y: 250 }
  ];
  T.HC = { x: 28, y: 488, r: 24 };
  wall(T.LEFT, 432, 26, 462, { r: 3, kind: "guide", e: 0.4 });              // HC の上の斜めの板：真上に落ちたボールを内側へ
  T.PEG = { x: 186, y: 578, r: 6 };
  T.BOARD_PEG = { y: 120, r: 7 };                          // ゴールの上の丸い留め具：まん中のレーンからの入りすぎを防ぐ
  T.circles = [];
  T.posts.forEach(function (p, i) { T.circles.push({ x: p.x, y: p.y, r: T.POST_R, e: 0.6, kick: T.POST_KICK, kind: "post", i: i }); });
  T.circles.push({ x: T.HC.x, y: T.HC.y, r: T.HC.r, e: 0.6, kick: 140, kind: "hc" });
  T.circles.push({ x: T.GOAL.x, y: T.BOARD_PEG.y, r: T.BOARD_PEG.r, e: 0.5, kick: 0, kind: "board" });
  T.circles.push({ x: T.PEG.x, y: T.PEG.y, r: T.PEG.r, e: 0.5, kick: 0, kind: "peg" });
  T.circles.push({ x: T.GOAL.x - T.GOAL.rim, y: T.GOAL.y - 2, r: 3, e: 0.5, kick: 0, kind: "rim" });
  T.circles.push({ x: T.GOAL.x + T.GOAL.rim, y: T.GOAL.y - 2, r: 3, e: 0.5, kick: 0, kind: "rim" });

  /* ---------- 通ると反応する所（はね返らない） ---------- */
  T.RAMP = { x: 186, y: 372, half: 9, v: 330 };          // DUNK のランプ：この速さ以上で上向きに通ると成功
  T.THREE.v = 80;                                         // 3P レーン：同じく
  T.targets = [98, 142, 186, 230, 274].map(function (x) { return { x: x, y: 498, half: 13 }; });
  T.OUT = { y: 608, xl: 78, xr: 294 };                     // 左右の端の穴（バルトの持ち場）
  T.BALTO = [{ x: 36, y: 656 }, { x: 336, y: 656 }];
  T.DRAIN_Y = 724;

  /* ---------- ランチャー ---------- */
  T.LAUNCH = { vMin: 800, vMax: 950, charge: 900 };        // charge：長押しがいっぱいになるまで（ms）

  if (typeof module !== "undefined" && module.exports) module.exports = T;
  else root.Table = T;
})(typeof window !== "undefined" ? window : this);
