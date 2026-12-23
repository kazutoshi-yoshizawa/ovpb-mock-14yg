// data/members.js が読めなかったときだけ使う仮データ（写真なし＝色つき丸で表示される）
(function () {
  if (window.MEMBERS && window.MEMBERS.length) return;
  var players = [[1, "林 瑛司"], [2, "古野 拓巳"], [3, "マイケル・パーカー"], [5, "伊久江 ロイ英輝"], [8, "青木 龍史"], [11, "ネマニャ・ラドヴィッチ"], [13, "俊野 佳彦"], [14, "兒玉 貴通"], [16, "マット・ハームス"], [17, "武内 理貴"], [44, "シャキール・ハインズ"], [50, "ミッチェル・ワット"], [65, "玉木 祥護"], [78, "田渡 凌"]];
  var list = players.map(function (p) {
    return { id: "p" + p[0], type: "player", inGame: true, number: p[0], name: p[1], kana: "", kanaVerified: false, en: null, position: null, role: null, photo: null, face: null, profile: {} };
  });
  list.push({ id: "s1", type: "staff", inGame: true, number: null, name: "ペナ・ガルセス・マヌエル", kana: "", kanaVerified: false, en: null, position: null, role: "ヘッドコーチ", photo: null, face: null, profile: {} });
  list.push({ id: "m1", type: "mascot", inGame: true, number: null, name: "バルト", kana: "ばると", kanaVerified: true, en: null, position: null, role: "マスコットキャラクター", photo: null, face: null, profile: {} });
  ["YUI", "MIU", "KAHO", "RINA", "SARINA", "HINAKO", "RION", "NANAMI"].forEach(function (n, i) {
    list.push({ id: "c" + (i + 1), type: "crew", inGame: true, number: null, name: n, kana: n, kanaVerified: true, en: null, position: null, role: "パフォーマンスクルー", photo: null, face: null, profile: {} });
  });
  if (!window.CREW_TEAM_NAME) window.CREW_TEAM_NAME = "SEIRENES";
  window.MEMBERS = list;
})();
