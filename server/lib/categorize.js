/**
 * Deterministic classification helpers derived from trend text only.
 * Priority order (contract): ai → gaming → music → sports → film → tech →
 * society → business → life → other.
 *
 * `tech` (科技) covers non-AI technology: consumer electronics, phones,
 * chips/semiconductors, space, gadgets, software. Entertainment categories
 * keep priority over tech so a ゲームアプリ stays gaming; AI keywords keep
 * priority over tech so a Galaxy AI launch stays ai.
 */

export const CATEGORY_LABELS = {
  ai: 'AI 科技',
  gaming: '游戏',
  music: '音乐',
  sports: '体育',
  film: '影视娱乐',
  tech: '科技',
  society: '社会时事',
  business: '商业品牌',
  life: '生活节日',
  other: '其他',
};

export const CATEGORY_ORDER = [
  'ai',
  'gaming',
  'music',
  'sports',
  'film',
  'tech',
  'society',
  'business',
  'life',
];

const RULES = {
  ai: [
    /\bai\b/,
    /人工智能|人工知能|大模型|生成式|生成ai|ai生成|ai活用|aiエージェント|aiニュース/,
    /\b(chatgpt|openai|gemini|claude|anthropic|seedance|sora|deepseek|grok|copilot|perplexity|midjourney|llm|aigc|qwen|kimi|manus|gpt|gpts)\b/,
  ],
  gaming: [
    /\b(miyamoto|nintendo|playstation|ps5|ps4|xbox|steam|game|games|gaming|esports|valorant|fortnite|minecraft|roblox|pokemon|zelda|mario|splatoon|apex|genshin|honkai|steamdeck|twitch)\b/,
    /ゲーム|任天堂|ポケモン|マリオ|ゼルダ|スマブラ|スプラトゥーン|ゲーム実況|eスポーツ|攻略|アップデート|課金/,
  ],
  music: [
    /\b(jeezy|boa|bts|blackpink|twice|spotify|grammy|billboard|album|single|concert|tour|music|song|kpop|k-pop|hiphop|rapper|singer|band|ost|mv)\b/,
    /\b(keith richards|rolling stones|los tigres del norte)\b/,
    /音楽|新曲|歌詞|ライブ|コンサート|ツアー|アルバム|シングル|ミュージック|歌手|アイドル|カラオケ|紅白|歌番組|主題歌|歌曲|演唱会|专辑/,
  ],
  sports: [
    /\b(sports?|cricket|football|soccer|nba|nfl|mlb|nhl|f1|ufc|boxing|tennis|olympics?|ipl|bcci|wwe|wrestling|premier league|champions league|world cup|grand prix|formula 1|test match|odi|t20|bowl)\b/,
    /サッカー|野球|スポーツ|試合|優勝|選手|リーグ|ワールドカップ|オリンピック|テニス|バスケ|ラグビー|相撲|プロ野球|jリーグ|プレミアリーグ|板球|足球|篮球|网球|比赛|夺冠/,
  ],
  film: [
    /\b(letterboxd|movie|movies|film|films|cinema|netflix|hulu|disney|hbo|anime|manga|trailer|box office|oscars?|emmy|episode|episodes|season|series|drama|imdb|theatre|theater|sitcom|documentary|doomsday|secret wars|marvel|loki|thor|thanos|avengers|batman|superman|watched)\b/,
    /letterboxd|primevideo|prime video|ドゥームズデイ|watched/,
    /(?<!st)ep\s*\d+/,
    /映画|ドラマ|アニメ|主演|監督|配信|シーズン|最終回|第\d+話|声優|劇場版|主題歌|予告|电影|电视剧|动画|预告|票房|影视/,
  ],
  tech: [
    /\b(iphone|ipad|ios|ipados|macos|macbook|imac|airpods|visionpro|android|windows|samsung|galaxy|huawei|xiaomi|oneplus|oppo|vivo|pixel|smartphone|handset|laptop|headphones?|earbuds|charger|chip|chips|semiconductor|tsmc|intel|amd|qualcomm|mediatek|nvidia|asus|lenovo|spacex|rocket|rockets|nasa|satellite|telescope|drone|drones|robot|robots|gadget|gadgets|software|hardware|internet|browser|bluetooth|wifi|5g|6g|app|apps|tech|technology)\b/,
    /科技|芯片|半导体|手机|智能手机|电脑|笔记本电脑|平板|数码|发布会|互联网|卫星|火箭|航天|无人机|机器人|华为|小米|5G|6G/,
    /スマホ|スマートフォン|携帯|ガジェット|半導体|テクノロジー|アプリ|ソフトウェア|ハードウェア|ロケット|人工衛星|ドローン|ロボット|家電|ノートPC/,
  ],
  society: [
    /\b(epstein|trump|house of lords|lords|commons|senate|congress|parliament|labour|labor|burnham|noncetax|luigi mangione|richard allen|politics|political|government|election|elections|president|prime minister|minister|police|arrest|arrested|court|trial|verdict|scandal|protest|strike|war|military|governor|mayor|senator|congressman|immigration|migrant|refugee|budget|policy|tax|debate|news|bbc|hol|deployed|m[0-9]\.[0-9])\b/,
    /地震|震度|北海道|hokkaido|選挙|政治|首相|大統領|政府|国会|議員|警察|事件|事故|裁判|容疑|逮捕|速報|災害|台風|豪雨|避難|戦争|紛争|抗議|デモ|汚職|辞任|不祥事|会見|炎上|政策|税收|选举|政府|事故|新闻/,
  ],
  business: [
    /\b(aldi|lidl|tesla|apple|amazon|google|meta|microsoft|nvidia|starbucks|mcdonalds|mcdonald's|walmart|costco|nike|adidas|toyota|sony|samsung|business|brand|brands|company|companies|ceo|cfo|stock|stocks|shares|market|economy|inflation|earnings|revenue|profit|ipo|startup|merger|acquisition|layoff|layoffs|sale|deal|discount|price|pricing|tariff|tariffs|retail|shopper|shoppers)\b/,
    /ビジネス|企業|会社|決算|株価|経済|円安|円高|物価|値上げ|セール|発売|新発売|商品|ブランド|倒産|上場|買収|提携|広告|マーケティング|キャンペーン|商业|品牌|公司|股价|经济|涨价|促销/,
  ],
  life: [
    /\b(good friday|happy birthday|fridayvibes|fursuitfriday|red friday|friyay|birthday|holiday|holidays|christmas|xmas|new year|newyear|weekend|friday|saturday|sunday|monday|tuesday|wednesday|thursday|vibes|tgif|halloween|thanksgiving|easter|valentine|valentines|summer|winter|spring|autumn|weather|sunny|rain|snow)\b/,
    /fridayvibes|fursuitfriday|friyay|friday|birthday|christmas|weekend|holiday/,
    /誕生日|おめでとう|クリスマス|年末|年始|正月|休日|週末|天気|ありがとう|おはよう|おやすみ|可愛い|癒し|グルメ|料理|旅行|温泉|花火|祭|ハッピー|幸せ|楽しい|嬉しい|生日|快乐|圣诞|周末|节日|天气|美食|旅行/,
  ],
};

/** Returns { category, categoryKey } for a trend name. */
export function categorize(name) {
  const raw = String(name ?? '').trim().replace(/^#+\s*/, '');
  const lower = raw.toLowerCase();
  // Match-up tags such as "SAvENG" / "INDvAUS": uppercase sides around a
  // lowercase "v". Checked on the original casing to avoid matching words.
  const compactRaw = raw.replace(/[^\p{L}\p{N}]/gu, '');
  const isMatchup = /^[A-Z]{2,4}v[A-Z]{2,4}$/.test(compactRaw);
  for (const key of CATEGORY_ORDER) {
    if (RULES[key].some((re) => re.test(lower))) {
      return { category: CATEGORY_LABELS[key], categoryKey: key };
    }
    if (key === 'sports' && isMatchup) {
      return { category: CATEGORY_LABELS.sports, categoryKey: 'sports' };
    }
  }
  return { category: CATEGORY_LABELS.other, categoryKey: 'other' };
}

const VIDEO_KEYWORDS = [
  /\btrailer\b/,
  /\blive\b/,
  /\bvs\b/,
  /\bmv\b/,
  /\bvideo\b/,
  /新曲/,
  /映画/,
  /試合/,
];

/** Video-friendly: AV categories, or explicit video-ish keywords. */
export function isVideoFit(name, categoryKey) {
  if (['ai', 'film', 'sports', 'gaming', 'music'].includes(categoryKey)) return true;
  const lower = String(name ?? '').toLowerCase();
  return VIDEO_KEYWORDS.some((re) => re.test(lower));
}

/**
 * Commentary-friendly:
 * - ai / society / business / life are easy to write about;
 * - music only when the name is short and clean (≤16 chars, no hashtag/symbols);
 * - other only when the name is a single short Latin token (≤16 chars, no
 *   hashtag / spaces / emoji) — a plain short name is easy to turn into text;
 * - gaming / sports / film are treated as video-first, not "easy" text topics.
 */
export function isEasyFit(name, categoryKey, hashtag) {
  if (['ai', 'tech', 'society', 'business', 'life'].includes(categoryKey)) return true;

  const raw = String(name ?? '').trim();
  if (!raw || raw.startsWith('#') || hashtag) return false;

  if (categoryKey === 'music') {
    if (raw.length > 16) return false;
    return /^[\p{L}\p{N}\p{M} .'&+\-]+$/u.test(raw);
  }

  if (categoryKey === 'other') {
    if (raw.length > 16) return false;
    return /^[A-Za-z][A-Za-z0-9]*$/.test(raw);
  }

  return false;
}

const NEGATIVE_TERMS = [
  // EN
  'death', 'dead', 'died', 'dies', 'war', 'crisis', 'attack', 'attacked', 'killed', 'kill', 'killing',
  'crash', 'scandal', 'tax', 'arrest', 'arrested', 'shooting', 'fire', 'flood', 'storm', 'protest',
  'strike', 'lawsuit', 'fraud', 'scam', 'boycott', 'controversy', 'backlash', 'slam', 'slammed',
  'destroy', 'destroyed', 'collapse', 'layoff', 'layoffs', 'recession', 'inflation', 'probe',
  'investigation', 'guilty', 'sentenced', 'missing', 'injured', 'victim', 'victims', 'threat',
  'warning', 'recall', 'outage', 'fail', 'failed', 'failure', 'worst', 'angry', 'fear', 'epstein',
  'noncetax', 'shooting', 'stabbed', 'murder', 'murdered', 'abuse', 'racist', 'racism', 'crisis',
  // JA / ZH
  '地震', '震度', '災害', '事故', '逮捕', '容疑', '炎上', '崩壊', '倒産', '値上げ', '不祥事',
  '批判', '反発', '暴行', '詐欺', '汚職', '辞任', '失敗', '最悪', '不安', '悲しい', '怖い',
  '盗難', '火事', '台風', '豪雨', '避難', '戦争', '死亡', '殺', '死', '危機', '攻撃', '崩落',
  '丑闻', '事故', '地震', '战争', '危机', '袭击', '死亡', '逮捕', '丑闻', '暴跌', '崩盘',
];

const POSITIVE_TERMS = [
  // EN
  'happy', 'birthday', 'win', 'winner', 'wins', 'won', 'love', 'launch', 'record', 'celebrate',
  'hope', 'thanks', 'thank', 'good', 'great', 'best', 'amazing', 'awesome', 'congrats',
  'congratulations', 'welcome', 'release', 'debut', 'success', 'successful', 'proud', 'joy',
  'smile', 'beautiful', 'favorite', 'favourite', 'excited', 'exciting', 'brilliant', 'perfect',
  'milestone', 'anniversary', 'festival', 'holiday', 'christmas', 'gift', 'celebrates',
  // JA / ZH
  'おめでとう', '誕生日', '祝', '優勝', '勝利', '成功', '発表', '新発売', '発売', '可愛い',
  '嬉しい', '楽しい', '最高', '素敵', '好き', '幸せ', 'ありがとう', 'おはよう', 'おやすみ',
  '癒し', '話題', '注目', '新曲', '記念', '祭', 'クリスマス', '年末', '正月', '快乐', '成功',
  '庆祝', '生日', '夺冠', '胜利', '发布', '新品', '可爱', '喜欢', '幸福', '感谢',
];

function termHits(lowerText, term) {
  if (/[^\x00-\x7f]/.test(term)) return lowerText.includes(term);
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(lowerText);
}

/**
 * Weak lexicon signal: count matching positive/negative terms; ties → neutral.
 * @returns {'positive'|'negative'|'neutral'}
 */
export function detectSentiment(name) {
  const lower = String(name ?? '').toLowerCase();
  let positive = 0;
  let negative = 0;
  for (const term of POSITIVE_TERMS) if (termHits(lower, term)) positive += 1;
  for (const term of NEGATIVE_TERMS) if (termHits(lower, term)) negative += 1;
  if (positive > negative) return 'positive';
  if (negative > positive) return 'negative';
  return 'neutral';
}
