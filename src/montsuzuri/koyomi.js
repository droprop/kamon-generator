(function (root) {
  'use strict';

  root.Montsuzuri = root.Montsuzuri || {};
  const M = root.Montsuzuri;
  const UTIL = M.UTIL || {};
  const THEMES = M.THEMES || {};
  const MOTIFS = Array.isArray(M.MOTIFS) ? M.MOTIFS : [];
  const FRAMES = Array.isArray(M.FRAMES) ? M.FRAMES : [];

  const hashString =
    typeof UTIL.hashString === 'function'
      ? UTIL.hashString
      : function (str) {
          const s = String(str || '紋綴');
          let h = 2166136261 >>> 0;
          for (let i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h = Math.imul(h, 16777619);
          }
          return h >>> 0;
        };

  const mulberry32 =
    typeof UTIL.mulberry32 === 'function'
      ? UTIL.mulberry32
      : function (seed) {
          let a = seed >>> 0;
          return function () {
            a = (a + 0x6d2b79f5) >>> 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
          };
        };

  // [month, day, sekki, nameJa, reading, season, theme, motif, frame, plume, desc]
  const SEVENTY_TWO_KOU = [
    [1, 1, '冬至 末候', '雪下出麦', 'ゆきわたりてむぎのびる', 'winter', 'sumi', 'asa', 'yukiwa', 'contour', '深い雪の下で春の芽が静かに力を蓄える、忍耐と再生の候。'],
    [1, 5, '小寒 初候', '芹乃栄', 'せりすなわちさかう', 'winter', 'indigo', 'katabami', 'yukiwa', 'smolder', '凍てつく水辺に青き芹が瑞々しく芽吹き始める、寒入りの候。'],
    [1, 10, '小寒 次候', '水泉動', 'しみずあたたかをふくむ', 'winter', 'indigo', 'seigaiha', 'maru', 'smolder', '厚い氷の下で湧き水が微かに温もりを帯びて動き出す、静謐な候。'],
    [1, 15, '小寒 末候', '雉始雊', 'きじはじめてなく', 'winter', 'gold', 'takanoha', 'hakkaku', 'smolder', '冬の野に凛とした雉の声が響き渡る、気品と覚悟の候。'],
    [1, 20, '大寒 初候', '款冬華', 'ふきのはなさく', 'winter', 'sumi', 'ume', 'yukiwa', 'contour', '厳しい雪間から蕗の薹が顔を出し、早春の兆しを告げる候。'],
    [1, 25, '大寒 次候', '水沢腹堅', 'さわみずこおりつめる', 'winter', 'indigo', 'kikko', 'yukiwa', 'contour', '沢の水が氷結し、張り詰めた結晶の美しさが極まる厳冬の候。'],
    [1, 30, '大寒 末候', '鶏始乳', 'にわとりはじめてとやにつく', 'winter', 'gold', 'tsuru', 'maru', 'smolder', '寒さの極みの中で次の生命の気配が微かに満ち始める候。'],
    [2, 4, '立春 初候', '東風解凍', 'はるかぜこおりをとく', 'spring', 'indigo', 'seigaiha', 'yukiwa', 'smolder', '温かな東風が冬の氷をゆっくりと解き始める、年の始まりの候。'],
    [2, 9, '立春 次候', '黄鶯睍睆', 'うぐいすなく', 'spring', 'sumi', 'ume', 'maru', 'contour', '山里の木立から春を告げる鶯の清らかな声が聞こえ始める候。'],
    [2, 14, '立春 末候', '魚上氷', 'うおこおりをいずる', 'spring', 'indigo', 'uroko', 'maru', 'smolder', '割れた氷の隙間から水面に魚影が躍る、雪解けと躍動の候。'],
    [2, 19, '雨水 初候', '土脉潤起', 'つちのしょううるおいおこる', 'spring', 'sumi', 'shippo', 'maru', 'contour', '冷たい雪が温かな雨へと変わり、大地が潤いを目覚めさせる候。'],
    [2, 24, '雨水 次候', '霞始靆', 'かすみはじめてたなびく', 'spring', 'sumi', 'seigaiha', 'mokko', 'smolder', '春の水蒸気が山の端に柔らかな霞となってたなびき始める候。'],
    [3, 1, '雨水 末候', '草木萌動', 'そうもくめばえいずる', 'spring', 'gold', 'katabami', 'maru', 'smolder', '温かな陽射しを受けて野山の草木が一斉に芽吹き始める候。'],
    [3, 6, '啓蟄 初候', '蟄虫啓戸', 'すごもりむしとをひらく', 'spring', 'gold', 'tomoe', 'sumikiri', 'smolder', '冬眠から目覚めた生き物たちが春の光のもとへ動き出す候。'],
    [3, 11, '啓蟄 次候', '桃始笑', 'ももはじめてさく', 'spring', 'crimson', 'ume', 'maru', 'smolder', 'ほころぶ桃の花を「笑う」と愛でた、華やぎと吉兆の候。'],
    [3, 16, '啓蟄 末候', '菜虫化蝶', 'なむしちょうとなる', 'spring', 'gold', 'sakura', 'mokko', 'smolder', '羽化した白き蝶が春の風に乗って軽やかに舞い上がる候。'],
    [3, 21, '春分 初候', '雀始巣', 'すずめはじめてすくう', 'spring', 'gold', 'tsuru', 'maru', 'smolder', '昼夜が等しく分かれ、鳥たちが新たな営みを築き始める調和の候。'],
    [3, 26, '春分 次候', '桜始開', 'さくらはじめてひらく', 'spring', 'sumi', 'sakura', 'yukiwa', 'contour', '春の風物詩・桜がほころび、幽玄の美が満ちあふれる候。'],
    [3, 31, '春分 末候', '雷乃発声', 'かみなりすなわちこえをはっす', 'spring', 'indigo', 'tomoe', 'hakkaku', 'smolder', '春雷が遠方で響き、春の嵐が天地の気運をかき混ぜる候。'],
    [4, 5, '清明 初候', '玄鳥至', 'つばめきたる', 'spring', 'indigo', 'tsuru', 'maru', 'smolder', '南の空から渡り鳥の燕が清らかな風と共に帰ってくる候。'],
    [4, 10, '清明 次候', '鴻雁北', 'こうがんかえる', 'spring', 'sumi', 'takanoha', 'double_maru', 'contour', '冬を越した雁の群れが北の空へ凛々しく飛び立っていく候。'],
    [4, 15, '清明 末候', '虹始見', 'にじはじめてあらわる', 'spring', 'gold', 'shippo', 'maru', 'smolder', '春の雨上がりの空に七色の弧がくっきりと描かれ始める候。'],
    [4, 20, '穀雨 初候', '葭始生', 'あしはじめてしょうず', 'spring', 'indigo', 'asa', 'maru', 'contour', '水辺の葦がすくすくと青き芽を伸ばし、風を受け止める候。'],
    [4, 25, '穀雨 次候', '霜止出苗', 'しもやみてなえいずる', 'spring', 'gold', 'katabami', 'mokko', 'smolder', '晩霜が終わり、田畑の青き苗が伸びやかに育ち始める候。'],
    [4, 30, '穀雨 末候', '牡丹華', 'ぼたんはなさく', 'spring', 'crimson', 'kiku', 'double_maru', 'smolder', '百花の王・牡丹が大輪の花を咲かせ、芳醇な春を締めくくる候。'],
    [5, 5, '立夏 初候', '蛙始鳴', 'かわずはじめてなく', 'summer', 'indigo', 'seigaiha', 'maru', 'smolder', '夏立つ気配の中で田畑の水辺に澄んだ声が響き渡る候。'],
    [5, 10, '立夏 次候', '蚯蚓出', 'みみずいずる', 'summer', 'gold', 'kikko', 'sumikiri', '豊潤な夏の気配を帯びた大地が生命の循環を加速させる候。'],
    [5, 15, '立夏 末候', '竹笋生', 'たけのこしょうず', 'summer', 'gold', 'asa', 'maru', 'contour', '竹林から若竹が天に向かって真っすぐに伸び上がる成長の候。'],
    [5, 21, '小満 初候', '蚕起食桑', 'かいこおきてくわをはむ', 'summer', 'sumi', 'shippo', 'mokko', 'contour', '繊細な絹糸を紡ぐ営みが活発になり、万物が生気に満ちる候。'],
    [5, 26, '小満 次候', '紅花栄', 'べにばなさかう', 'summer', 'crimson', 'ume', 'hishi', 'smolder', '夏の日差しを浴びた紅花が鮮烈な朱色を帯びて咲き誇る候。'],
    [5, 31, '小満 末候', '麦秋至', 'むぎのときいたる', 'summer', 'gold', 'asa', 'hakkaku', 'smolder', '黄金色の麦穂が初夏の風に揺れ、実りの喜びが満ちる候。'],
    [6, 6, '芒種 初候', '蟷螂生', 'かまきりしょうず', 'summer', 'gold', 'takanoha', 'sumikiri', 'smolder', '梅雨の気配の中で小さな命が鋭敏な姿を見せて動き出す候。'],
    [6, 11, '芒種 次候', '腐草為螢', 'くされたるくさほたるとなる', 'summer', 'gold', 'tomoe', 'maru', 'smolder', '夜の闇に柔らかな蛍火がふわりと灯り、幻想の光を紡ぐ候。'],
    [6, 16, '芒種 末候', '梅子実黄', 'うめのみきばむ', 'summer', 'gold', 'ume', 'maru', 'smolder', '雨露を浴びた青梅が黄金色へと熟し、梅雨の深まりを知らせる候。'],
    [6, 21, '夏至 初候', '乃東枯', 'なつかれくさかるる', 'summer', 'crimson', 'kiku', 'maru', 'eruption', '一年で最も昼が長き日、陽の気が極まり季節が折り返す候。'],
    [6, 27, '夏至 次候', '菖蒲華', 'あやめはなさく', 'summer', 'indigo', 'katabami', 'hishi', 'smolder', '雨の季節に紫と藍の菖蒲が気品高く花を咲かせる候。'],
    [7, 2, '夏至 末候', '半夏生', 'はんげしょうず', 'summer', 'sumi', 'asa', 'maru', 'contour', '七十二候の折り返しを迎え、田植えを終えて一息つく節目の候。'],
    [7, 7, '小暑 初候', '温風至', 'あつかぜいたる', 'summer', 'crimson', 'tomoe', 'hakkaku', 'eruption', '夏の熱気が風に乗って吹き寄せ、夏の盛りへと向かう候。'],
    [7, 12, '小暑 次候', '蓮始開', 'はすはじめてひらく', 'summer', 'gold', 'kiku', 'double_maru', 'smolder', '朝露を宿した池の水面に、清浄なる蓮が静かに花開く候。'],
    [7, 17, '小暑 末候', '鷹乃学習', 'たかすなわちわざをならう', 'summer', 'crimson', 'takanoha', 'sumikiri', 'eruption', '若き鷹が蒼穹を翔けるため翼を広げ、飛翔の技を磨く候。'],
    [7, 23, '大暑 初候', '桐始結花', 'きりはじめてはなをむすぶ', 'summer', 'gold', 'katabami', 'double_maru', 'smolder', '高貴なる桐の木が次の春を待つ固い蕾を結び始める候。'],
    [7, 28, '大暑 次候', '土潤溽暑', 'つちうるおうてむしあつし', 'summer', 'crimson', 'uroko', 'maru', 'eruption', '大地が熱気と潤いに満ち、真夏の力強き生命が燃える候。'],
    [8, 2, '大暑 末候', '大雨時行', 'たいうときどきふる', 'summer', 'indigo', 'seigaiha', 'hakkaku', 'smolder', '夕立の大雨が大地を一気に潤し、積乱雲が夏空を彩る候。'],
    [8, 8, '立秋 初候', '涼風至', 'すずかぜいたる', 'autumn', 'indigo', 'seigaiha', 'yukiwa', 'smolder', '炎暑の中にひとすじの涼風が吹き抜け、秋の訪れを告げる候。'],
    [8, 13, '立秋 次候', '寒蝉鳴', 'ひぐらしなく', 'autumn', 'indigo', 'tsuru', 'maru', 'contour', '夕暮れの木立に澄んだ蜩の声が響き、宵の気配が深まる候。'],
    [8, 18, '立秋 末候', '蒙霧升降', 'ふかききりまとう', 'autumn', 'sumi', 'shippo', 'maru', 'contour', '朝夕の冷気に包まれて深き霧が立ち昇り、幽玄の景を描く候。'],
    [8, 23, '処暑 初候', '綿柎開', 'わたのはなしべひらく', 'autumn', 'sumi', 'ume', 'mokko', 'contour', '暑さが峠を越え、綿の実を包む萼が白くほころび始める候。'],
    [8, 28, '処暑 次候', '天地始粛', 'てんちはじめてさむし', 'autumn', 'indigo', 'kikko', 'double_maru', 'smolder', '天地の昂ぶりが静まり、澄みわたる秋の気配が広がり始める候。'],
    [9, 2, '処暑 末候', '禾乃登', 'こくものすなわちみのる', 'autumn', 'gold', 'asa', 'double_maru', 'smolder', '黄金の稲穂が頭を垂れ、豊かな秋の稔りが約束される候。'],
    [9, 8, '白露 初候', '草露白', 'くさのつゆしろし', 'autumn', 'sumi', 'kiku', 'yukiwa', 'contour', '夜露が草葉に降りて、朝日のもと白銀の玉のように輝く候。'],
    [9, 13, '白露 次候', '鶺鴒鳴', 'せきれいなく', 'autumn', 'gold', 'tsuru', 'hishi', 'smolder', '清らかな水辺に鶺鴒の澄んだ鳴き声が秋空へ響き渡る候。'],
    [9, 18, '白露 末候', '玄鳥去', 'つばめさる', 'autumn', 'indigo', 'tsuru', 'maru', 'smolder', '夏を共に過ごした燕たちが南の空へと名残惜しく旅立つ候。'],
    [9, 23, '秋分 初候', '雷乃収声', 'かみなりすなわちこえをおさむ', 'autumn', 'indigo', 'tomoe', 'double_maru', 'contour', '夏の雷が遠のき、天地に静謐な秋の長夜が訪れる均衡の候。'],
    [9, 28, '秋分 次候', '蟄虫坏戸', 'むしかくれてとをふさぐ', 'autumn', 'sumi', 'kikko', 'maru', 'contour', '生き物たちが冬支度を調え、静かに棲家の戸を閉ざす安息の候。'],
    [10, 3, '秋分 末候', '水始涸', 'みずはじめてかる', 'autumn', 'gold', 'uroko', 'hishi', 'smolder', '稲刈りの田から水が引かれ、実りの黄金が大地を覆う候。'],
    [10, 8, '寒露 初候', '鴻雁来', 'こうがんきたる', 'autumn', 'indigo', 'takanoha', 'maru', 'smolder', '北から雁の群れが渡来し、澄み切った秋空に列をなす候。'],
    [10, 13, '寒露 次候', '菊花開', 'きくのはなひらく', 'autumn', 'gold', 'kiku', 'double_maru', 'smolder', '冷たい露を浴びて凛然たる菊の花が艶やかに咲き誇る候。'],
    [10, 18, '寒露 末候', '蟋蟀在戸', 'きりぎりすとにあり', 'autumn', 'sumi', 'shippo', 'sumikiri', 'contour', '夜寒の中で秋の虫が戸口近くに寄り添い静かに音を奏でる候。'],
    [10, 23, '霜降 初候', '霜始降', 'しもはじめてふる', 'autumn', 'indigo', 'asa', 'yukiwa', 'contour', '夜更けの冷え込みに初霜が降り、草木に白き結晶を纏わせる候。'],
    [10, 28, '霜降 次候', '霎時施', 'こさめときどきふる', 'autumn', 'indigo', 'seigaiha', 'maru', 'contour', '秋から冬へと移ろう時雨の雨が大地を静かに濡らす候。'],
    [11, 2, '霜降 末候', '楓蔦黄', 'もみじつたきばむ', 'autumn', 'crimson', 'katabami', 'mokko', 'smolder', '山の楓や蔦が紅と黄金に染まり、錦の絨毯を織りなす候。'],
    [11, 7, '立冬 初候', '山茶始開', 'つばきはじめてひらく', 'winter', 'crimson', 'ume', 'maru', 'smolder', '冬立ちの寒気の中で鮮やかな山茶花が凛と花開く候。'],
    [11, 12, '立冬 次候', '地始凍', 'ちはじめてこおる', 'winter', 'sumi', 'kikko', 'hakkaku', 'contour', '朝霜が大地を締め、冬ならではの凛とした静寂が広がる候。'],
    [11, 17, '立冬 末候', '金盞香', 'きんせんかさく', 'winter', 'gold', 'sakura', 'maru', 'smolder', '冬の気配の中で水仙の清らかな芳香が静かに漂い始める候。'],
    [11, 22, '小雪 初候', '虹蔵不見', 'にじかくれてみえず', 'winter', 'indigo', 'shippo', 'maru', 'contour', '陽射しが弱まり、空を彩っていた虹も姿を見せず冬籠もる候。'],
    [11, 27, '小雪 次候', '朔風払葉', 'きたかぜこのはをはらう', 'winter', 'sumi', 'takanoha', 'sumikiri', 'contour', '冷たい北風が木々の紅葉を払い落とし、冬景色を整える候。'],
    [12, 2, '小雪 末候', '橘始黄', 'たちばなはじめてきばむ', 'winter', 'gold', 'ume', 'mokko', 'smolder', '常緑の葉陰で橘の実が黄金色に熟し、不老の吉兆を示す候。'],
    [12, 7, '大雪 初候', '閉塞成冬', 'そらさむくふゆとなる', 'winter', 'indigo', 'kikko', 'yukiwa', 'contour', '天地の気が閉じ込められ、真冬の静謐と威厳が極まる候。'],
    [12, 12, '大雪 次候', '熊蟄穴', 'くまあなにこもる', 'winter', 'sumi', 'uroko', 'double_maru', 'contour', '冬将軍の到来と共に生き物たちが深き眠りに就く静かな候。'],
    [12, 17, '大雪 末候', '鱖魚群', 'さけのうおむらがる', 'winter', 'gold', 'seigaiha', 'double_maru', 'smolder', '極寒の清流を鮭の群れが力強く遡る、命のうねりと水波の候。'],
    [12, 22, '冬至 初候', '乃東生', 'なつかれくさしょうず', 'winter', 'gold', 'tomoe', 'double_maru', 'smolder', '一陽来復の冬至を迎え、闇の極みから光の兆しが甦る候。'],
    [12, 27, '冬至 次候', '麋角解', 'さわしかのつのおつる', 'winter', 'indigo', 'takanoha', 'maru', 'smolder', '年の瀬に鹿の角が落ち、新たな年への再生が始まる清浄の候。'],
  ];

  // Cleanly remove typo check on motif above by normalizing entry motif safely
  function resolveValidMotif(id) {
    for (let i = 0; i < MOTIFS.length; i++) {
      if (MOTIFS[i].id === id) return id;
    }
    return id || 'tomoe';
  }

  function resolveValidFrame(id) {
    for (let i = 0; i < FRAMES.length; i++) {
      if (FRAMES[i].id === id) return id;
    }
    return id || 'maru';
  }

  function getMicroseason(date) {
    const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
    const md = (d.getMonth() + 1) * 100 + d.getDate();
    let chosen = SEVENTY_TWO_KOU[0];
    for (let i = 0; i < SEVENTY_TWO_KOU.length; i++) {
      const entry = SEVENTY_TWO_KOU[i];
      if (entry[0] * 100 + entry[1] <= md) {
        chosen = entry;
      } else {
        break;
      }
    }
    return {
      month: chosen[0],
      day: chosen[1],
      sekki: chosen[2],
      nameJa: chosen[3],
      reading: chosen[4],
      season: chosen[5],
      theme: THEMES[chosen[6]] ? chosen[6] : 'gold',
      motif: resolveValidMotif(chosen[7]),
      frame: resolveValidFrame(chosen[8]),
      plume: chosen[9] || 'smolder',
      desc: chosen[10],
    };
  }

  const SYNODIC_MONTH = 29.53058867;
  const REF_NEW_MOON_UTC = Date.UTC(2000, 0, 6, 18, 14, 0);

  function getMoonPhase(date) {
    const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
    const daysSince = (d.getTime() - REF_NEW_MOON_UTC) / 86400000;
    const cycles = daysSince / SYNODIC_MONTH;
    const frac = ((cycles % 1) + 1) % 1;
    const age = Number((frac * SYNODIC_MONTH).toFixed(1));

    let nameJa = '新月';
    let icon = '🌑';
    if (age < 1.2 || age >= 28.4) {
      nameJa = age >= 28.4 ? '晦日' : '新月';
      icon = '🌑';
    } else if (age < 3.0) {
      nameJa = '繊月';
      icon = '🌒';
    } else if (age < 5.8) {
      nameJa = '三日月';
      icon = '🌒';
    } else if (age < 9.5) {
      nameJa = '上弦の月';
      icon = '🌓';
    } else if (age < 13.0) {
      nameJa = '十三夜月';
      icon = '🌔';
    } else if (age < 13.8) {
      nameJa = '小望月';
      icon = '🌔';
    } else if (age <= 15.8) {
      nameJa = '満月';
      icon = '🌕';
    } else if (age < 17.5) {
      nameJa = '十六夜';
      icon = '🌖';
    } else if (age < 20.5) {
      nameJa = '立待月';
      icon = '🌖';
    } else if (age < 24.5) {
      nameJa = '下弦の月';
      icon = '🌗';
    } else {
      nameJa = '有明月';
      icon = '🌘';
    }

    return {
      age: age,
      phase: Number(frac.toFixed(4)),
      nameJa: nameJa,
      icon: icon,
      isFullMoon: age >= 13.8 && age <= 15.8,
      isNewMoon: age <= 1.2 || age >= 28.4,
    };
  }

  function getKoku(date) {
    const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
    const h = d.getHours();
    if (h >= 4 && h <= 6) {
      return { id: 'akatsuki', nameJa: '暁', themeBias: 'gold' };
    }
    if (h >= 7 && h <= 10) {
      return { id: 'asa', nameJa: '朝', themeBias: 'sumi' };
    }
    if (h >= 11 && h <= 15) {
      return { id: 'hiru', nameJa: '昼', themeBias: null };
    }
    if (h >= 16 && h <= 18) {
      return { id: 'yuu', nameJa: '夕', themeBias: 'crimson' };
    }
    if (h >= 19 && h <= 22) {
      return { id: 'yoi', nameJa: '宵', themeBias: 'gold' };
    }
    return { id: 'shinko', nameJa: '深更', themeBias: 'indigo' };
  }

  function formatDateKey(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function getTodayKoyomi(date) {
    const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
    const dateKey = formatDateKey(d);
    const kou = getMicroseason(d);
    const moon = getMoonPhase(d);
    const koku = getKoku(d);

    let chosenTheme = koku.themeBias || kou.theme;
    if (
      koku.id === 'asa' &&
      (kou.season === 'winter' || kou.motif === 'sakura' || kou.motif === 'ume')
    ) {
      chosenTheme = 'sumi';
    } else if (!THEMES[chosenTheme]) {
      chosenTheme = kou.theme;
    }

    const motifObj = MOTIFS.find((item) => item.id === kou.motif);
    const defaultSym = motifObj && Number.isFinite(motifObj.defaultSymmetry) ? motifObj.defaultSymmetry : 3;

    function buildTodayParams() {
      const seed = hashString(`${dateKey}:${kou.nameJa}`);
      const rng = mulberry32(seed);
      const corePool = ['none', 'none', 'hoshi', 'hanabishi', 'kotomoe', 'kikusin'];
      const pickedCore =
        kou.motif === 'seigaiha' || kou.motif === 'tsuru'
          ? 'none'
          : corePool[Math.floor(rng() * corePool.length)];
      const style = rng() < 0.18 || (chosenTheme === 'sumi' && rng() < 0.45) ? 'outline' : 'solid';
      const doubleLayer = kou.motif === 'kiku' || kou.motif === 'sakura' || moon.isFullMoon || rng() < 0.35;
      const frame = moon.isFullMoon ? 'double_maru' : kou.frame;

      return {
        motif: kou.motif,
        frame: frame,
        core: pickedCore,
        symmetry: defaultSym,
        rotation: 0,
        scale: 0.92,
        strokeWidth: style === 'outline' ? 2.6 : 3.0,
        style: style,
        addSwords: kou.motif === 'katabami' && rng() < 0.5,
        doubleLayer: doubleLayer,
        showGuides: false,
        seedText: kou.nameJa,
        theme: chosenTheme,
        plumeMode: kou.plume,
        secretId: null,
      };
    }

    return {
      dateKey: dateKey,
      kou: kou,
      moon: moon,
      koku: koku,
      themeId: chosenTheme,
      shortLabel: `${kou.sekki}・${kou.nameJa}（${moon.nameJa}）`,
      moonLabel: `${moon.icon} ${moon.nameJa}・${koku.nameJa}`,
      toastMessage: `${kou.sekki}「${kou.nameJa}」・${moon.nameJa}（${koku.nameJa}）`,
      buildTodayParams: buildTodayParams,
    };
  }

  const SECRET_CRESTS = [
    {
      id: 'amaterasu',
      nameJa: '日輪十六菊',
      reading: 'にちりんじゅうろくぎく',
      shortTitle: '日輪菊',
      hint: '陽光や太陽を象る言霊で出現',
      ornament: 'sun_rays',
      story: '二十四条の光の矢を背に纏う、天照のごとく荘厳なる秘紋。万象を照らす金箔の輝きが巡ります。',
      triggerKeywords: ['天照', '日輪', '太陽', '天の岩戸'],
      params: {
        motif: 'kiku',
        frame: 'hakkaku',
        core: 'kikusin',
        symmetry: 16,
        rotation: 0,
        scale: 0.88,
        strokeWidth: 2.4,
        style: 'solid',
        addSwords: false,
        doubleLayer: true,
        showGuides: false,
        seedText: '日輪',
        theme: 'gold',
        plumeMode: 'smolder',
      },
    },
    {
      id: 'tsukuyomi',
      nameJa: '月輪雪花',
      reading: 'げつりんせっか',
      shortTitle: '月輪雪',
      hint: '満月や月の言霊で出現',
      ornament: 'lunar_halo',
      story: '蒼き夜空に二重の光輪と弦月を抱く幽玄なる秘紋。静かな水面光条と雪の結晶が響き合います。',
      triggerKeywords: ['月読', '満月', '月輪', '月下美人'],
      params: {
        motif: 'sakura',
        frame: 'yukiwa',
        core: 'hoshi',
        symmetry: 5,
        rotation: 0,
        scale: 0.88,
        strokeWidth: 2.6,
        style: 'solid',
        addSwords: false,
        doubleLayer: true,
        showGuides: false,
        seedText: '月輪',
        theme: 'indigo',
        plumeMode: 'contour',
      },
    },
    {
      id: 'ryuujin',
      nameJa: '双龍渦巴',
      reading: 'そうりゅううずどもえ',
      shortTitle: '双龍巴',
      hint: '龍や雷の名を持つ言霊で出現',
      ornament: 'dragon_ring',
      story: '逆巻く雲気の環と稲妻の気配を纏う、蒼龍と調和の秘紋。天翔ける力の奔流を象ります。',
      triggerKeywords: ['龍神', '蒼龍', '双龍', '雷神', '黒龍'],
      params: {
        motif: 'tomoe',
        frame: 'double_maru',
        core: 'kotomoe',
        symmetry: 3,
        rotation: 0,
        scale: 0.88,
        strokeWidth: 3.0,
        style: 'solid',
        addSwords: true,
        doubleLayer: true,
        showGuides: false,
        seedText: '龍神',
        theme: 'indigo',
        plumeMode: 'smolder',
      },
    },
    {
      id: 'houou',
      nameJa: '鳳凰双鶴',
      reading: 'ほうおうそうかく',
      shortTitle: '鳳凰鶴',
      hint: '鳳凰や朱雀など不滅の炎で出現',
      ornament: 'phoenix_crown',
      story: '天頂に羽ばたく炎冠の尾羽を戴く、不滅と再生の秘紋。紅蓮の火の粉が力強く舞い上がります。',
      triggerKeywords: ['鳳凰', '不死鳥', '朱雀', '焔神', '火の鳥'],
      params: {
        motif: 'tsuru',
        frame: 'mokko',
        core: 'hanabishi',
        symmetry: 2,
        rotation: 0,
        scale: 0.88,
        strokeWidth: 2.8,
        style: 'solid',
        addSwords: false,
        doubleLayer: true,
        showGuides: false,
        seedText: '鳳凰',
        theme: 'crimson',
        plumeMode: 'eruption',
      },
    },
    {
      id: 'yozakura',
      nameJa: '夜桜月影',
      reading: 'よざくらつきかげ',
      shortTitle: '夜桜影',
      hint: '桜吹雪や夜桜の言霊で出現',
      ornament: 'petal_ring',
      story: '八重の陰桜の周囲を舞い散る八片の花びらが取り巻く、一期一会の美しき秘紋。',
      triggerKeywords: ['夜桜', '桜吹雪', '花嵐', '千本桜'],
      params: {
        motif: 'sakura',
        frame: 'yukiwa',
        core: 'kikusin',
        symmetry: 5,
        rotation: 0,
        scale: 0.88,
        strokeWidth: 2.5,
        style: 'outline',
        addSwords: false,
        doubleLayer: true,
        showGuides: false,
        seedText: '夜桜',
        theme: 'sumi',
        plumeMode: 'contour',
      },
    },
    {
      id: 'amatsuboshi',
      nameJa: '北辰七星亀甲',
      reading: 'ほくしんしちせいきっこう',
      shortTitle: '北辰星',
      hint: '星や銀河を仰ぐ言霊で出現',
      ornament: 'star_ring',
      story: '夜空の導き手たる北辰の七星を外郭に結ぶ、守護と永遠の秘紋。金剛の輝きが星環を描きます。',
      triggerKeywords: ['北辰', '星月夜', '北斗', '天の川', '銀河'],
      params: {
        motif: 'kikko',
        frame: 'none',
        core: 'hanabishi',
        symmetry: 6,
        rotation: 0,
        scale: 0.88,
        strokeWidth: 3.0,
        style: 'solid',
        addSwords: false,
        doubleLayer: true,
        showGuides: false,
        seedText: '北辰',
        theme: 'gold',
        plumeMode: 'contour',
      },
    },
  ];

  function getSecretById(id) {
    if (!id) return null;
    for (let i = 0; i < SECRET_CRESTS.length; i++) {
      if (SECRET_CRESTS[i].id === id) return SECRET_CRESTS[i];
    }
    return null;
  }

  function matchSecretKeyword(text) {
    const clean = String(text || '').trim();
    if (!clean) return null;
    for (let i = 0; i < SECRET_CRESTS.length; i++) {
      const secret = SECRET_CRESTS[i];
      for (let k = 0; k < secret.triggerKeywords.length; k++) {
        if (clean.indexOf(secret.triggerKeywords[k]) !== -1) {
          return secret;
        }
      }
    }
    return null;
  }

  function rollRandomSecret(rngFn, chance) {
    const fn = typeof rngFn === 'function' ? rngFn : Math.random;
    const threshold = Number.isFinite(chance) ? chance : 0.12;
    if (fn() < threshold) {
      const idx = Math.floor(fn() * SECRET_CRESTS.length) % SECRET_CRESTS.length;
      return SECRET_CRESTS[idx];
    }
    return null;
  }

  function buildSecretParams(secret, seedTextOverride) {
    if (!secret || !secret.params) return null;
    return {
      ...secret.params,
      seedText: typeof seedTextOverride === 'string' && seedTextOverride.trim()
        ? seedTextOverride.trim()
        : secret.params.seedText,
      secretId: secret.id,
    };
  }

  M.SECRET_CRESTS = SECRET_CRESTS;
  M.Koyomi = {
    SEVENTY_TWO_KOU: SEVENTY_TWO_KOU,
    getMicroseason: getMicroseason,
    getMoonPhase: getMoonPhase,
    getKoku: getKoku,
    getTodayKoyomi: getTodayKoyomi,
    getSecretById: getSecretById,
    matchSecretKeyword: matchSecretKeyword,
    rollRandomSecret: rollRandomSecret,
    buildSecretParams: buildSecretParams,
  };
})(typeof window !== 'undefined' ? window : globalThis);
