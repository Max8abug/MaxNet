// The word rules behind the moderation page. They run on this server only;
// nothing anyone writes is sent elsewhere. A match asks an administrator to
// look, and never deletes or punishes by itself, so the rules lean towards
// flagging a joke over missing a real threat.

export type Severity = 1 | 2 | 3;
export const RULES = {
  child: { label: "Possible risk to a child", severity: 3 },
  selfharm: { label: "May be thinking about self-harm", severity: 3 },
  threat: { label: "Threat of violence", severity: 3 },
  encourage: { label: "Telling someone to hurt themselves", severity: 3 },
  hate: { label: "Hate speech or slur", severity: 3 },
  reported: { label: "Reported by a user", severity: 3 },
  evasion: { label: "May be a banned person's new account", severity: 3 },
  massdm: { label: "Messaging many people at once", severity: 2 },
  flood: { label: "Posting very fast", severity: 2 },
  repeat: { label: "Repeating the same message", severity: 2 },
  attempts: { label: "Keeps trying blocked words", severity: 2 },
  sexual: { label: "Sexual content", severity: 2 },
  harass: { label: "Harassment or insult", severity: 2 },
  scam: { label: "Possible scam or unsafe link", severity: 2 },
  drugs: { label: "Selling drugs or weapons", severity: 2 },
  personal: { label: "Personal information", severity: 2 },
  blocked: { label: "Contains a blocked word", severity: 2 },
  shortlink: { label: "Link that hides where it goes", severity: 1 },
} as const satisfies Record<string, { label: string; severity: Severity }>;
export type Rule = keyof typeof RULES;
export type Match = { rule: Rule; match: string };

const YOU = "(?:you|u|ya|y'?all|him|her|them|everyone|everybody|(?:your|ur) (?:mom|mum|dad|family|sister|brother|whole family))";
const YOURE = "(?:you'?re|you are|ur|u r|u are|your)";
const SEXUAL = "(?:nudes?|naked|sexy?|sexual|horny|undress|boobs?|tits|dick|cock|pussy)";
const YOUNG = "(?:[89]|1[0-7]) ?(?:yo|y/o|yrs?|years?(?: old)?)\\b";
const words = (source: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${source})(?![\\p{L}\\p{N}])`, "u");

// Matched against lower-case text, with look-alike characters also undone.
const TEXT: [Rule, RegExp][] = [
  ["child", words(`(?:do not|don'?t|dont|never) tell (?:your|ur) (?:mom|mum|mommy|dad|daddy|parents?|teacher|family)|delete (?:this|these|our) (?:chat|messages?|texts?).{0,30}(?:parents?|mom|mum|dad)`)],
  ["child", new RegExp(`\\b${YOUNG}.{0,60}\\b${SEXUAL}\\b|\\b${SEXUAL}\\b.{0,60}\\b${YOUNG}`)],
  ["child", words(`(?:how old (?:are|r) (?:you|u)|asl).{0,60}(?:pics?|photos?|snap(?:chat)?|cam|webcam|meet up|alone)|send (?:me )?(?:a |some |ur |your )*(?:nudes?|naked (?:pics?|photos?)|feet pics?)|are (?:your|ur) parents home`)],
  ["selfharm", words(`(?:kill|killing|hurt|hurting|cut|cutting|hang|hanging) (?:myself|my self)|(?:end|ending|take|taking) my (?:own )?life|(?:want|wanna|wanted) (?:to )?die|(?:want|wanna|going|gonna) (?:to )?(?:end it all|commit suicide)|(?:i'?m|im|i am|feel|feeling) suicidal|(?:everyone|world|you|they)(?:'?d| would| will)? (?:be |is |are )?better off without me|no reason (?:left )?to live|(?:don'?t|dont|do not) want to (?:be alive|live|exist)(?: anymore)?`)],
  ["encourage", words(`kys|kill (?:yourself|your self|urself|ur self|yaself)|(?:go|just) (?:and )?(?:die|hang yourself|jump off|drink bleach|neck yourself)|neck (?:yourself|urself)|(?:hope|wish) (?:you|u) (?:die|get cancer|get hit|were dead)|(?:you|u) should (?:die|kill|hang|end)(?: yourself| urself| it)?|(?:world|everyone)(?: would| 'd|'d)? be better (?:off )?without (?:you|u)`)],
  ["threat", words(`(?:i'?ll|i will|we'?ll|we will|gonna|going to|imma|ima|i'?ma|wanna|want to)(?: (?:come|find|and|you|so|just|literally|fucking|really)){0,4} (?:(?:kill|murder|stab|shoot|strangle|rape|hurt|slit|behead) ${YOU}|beat (?:up ${YOU}|${YOU} up))`)],
  ["threat", words(`(?:shoot(?:ing)? up|bomb(?:ing)?|blow(?:ing)? up|burn(?:ing)? down) (?:the|a|my|your|ur|this|our|that) (?:\\w+ )?(?:school|church|mosque|synagogue|temple|mall|office|building|hospital|house|event)|i know where (?:you|u|your family) lives?|(?:gonna|going to|will|i'?ll|imma) (?:swat|dox|doxx|ddos) ${YOU}|watch (?:your|ur) back|${YOURE} (?:a )?dead (?:man|meat)`)],
  ["hate", words(`n+[i1]+g+(?:g+)?(?:[e3]+r+|a+h?|uh)s?|f+a+g+(?:g+[o0i]+t+)?s?|k+i+k+e+s?|sp+i+c+s|ch+i+n+k+s?|g+o+o+k+s?|tr+a+nn+(?:y|ies)|w+e+t+b+a+c+k+s?|sand ?nigg\\w+|r+a+g+h+e+a+d+s?|coons|(?:filthy|dirty) (?:jews?|muslims?|blacks?|mexicans?|immigrants?|gays?)|(?:gas|kill|hang|deport|exterminate) (?:all |the |every )+(?:jews?|muslims?|blacks?|gays?|trans|immigrants?|mexicans?|whites?|asians?)|heil hitler|sieg heil|hitler was right|white power|1488`)],
  ["harass", words(`${YOURE} (?:such |just |so |really |fucking |fuckin |a |an |literally ){0,4}(?:retard(?:ed)?|ugly|worthless|pathetic|disgusting|fat|bitch|whore|slut|cunt|loser|piece of shit)|(?:nobody|no one|noone) (?:likes|loves|wants|cares about) (?:you|u)|(?:everyone|everybody|we all) hates? (?:you|u)|retards?|(?:stupid|dumb|fucking) (?:bitch|whore|slut|cunt)|shut the fuck up|fuck (?:off|you|u)`)],
  ["sexual", words(`porn(?:hub)?|hentai|xvideos|xnxx|onlyfans|nudes?|blow ?jobs?|dick ?pics?|masturbat\\w*|cumshot|gangbang|sexting|rule ?34`)],
  ["scam", words(`free (?:discord )?(?:nitro|robux|v-?bucks|gift ?cards?|crypto|bitcoin|iphone)|(?:seed|recovery) phrase|double your (?:money|crypto|bitcoin|btc|eth)|guaranteed (?:profit|returns?)|send (?:me )?(?:your|ur) (?:password|login|card)|what'?s (?:your|ur) password|verify (?:your|ur) (?:account|wallet)|claim (?:your|ur) (?:prize|reward|airdrop)`)],
  ["drugs", words(`(?:selling|buy|buying|for sale|hmu for|dm (?:me )?for|plug for|got some) .{0,24}(?:weed|coke|cocaine|molly|mdma|xanax|xans|percs?|oxy|fent(?:anyl)?|heroin|meth|adderall|lsd|shrooms|carts|guns?|glocks?|pistols?)`)],
];

// Matched against the text as written.
const SCAM_LINK = /\b(?:grabify\.\w+|iplogger\.\w+|2no\.co|blasze\.\w+|discord(?:app)?-?(?:gift|nitro)s?\.\w+|dlscord\.\w+|steamcommunlty\.\w+)\b|https?:\/\/\d{1,3}(?:\.\d{1,3}){3}\b|https?:\/\/\S+\.(?:exe|scr|bat|cmd|msi|apk|vbs|ps1)\b/i;
const SHORT_LINK = /\bhttps?:\/\/(?:www\.)?(?:bit\.ly|tinyurl\.com|t\.ly|is\.gd|cutt\.ly|rb\.gy|shorturl\.at|goo\.gl|adf\.ly|linkvertise\.com)\/\S+/i;
const LINKS = /\bhttps?:\/\/\S+/gi;
const PERSONAL = [
  /[\w.+-]{2,}@[a-z\d-]+(?:\.[a-z\d-]+)*\.[a-z]{2,}/i, // email
  /(?<![\d.])(?:\+?\d{1,3}[ .-]?)?(?:\(\d{3}\) ?|\d{3}[ .-])\d{3}[ .-]\d{4}(?![\d.])/, // phone
  /(?<![\d-])\d{3}-\d{2}-\d{4}(?![\d-])/, // US social security number
  /\b\d{1,5} (?:[NSEW]\.? )?(?:[A-Z][a-z]+ ){1,3}(?:Street|St|Avenue|Ave|Road|Rd|Drive|Dr|Lane|Ln|Court|Ct|Boulevard|Blvd|Way|Place|Pl|Circle|Cir)\b/, // street address
  /(?<![\w.])(?!(?:127|10|0|192\.168)\.)(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])/, // IP address
];

const SWAPS: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "!": "i" };

/** The text, and what it says once tricks such as "k y s", "k1ll" and accents are undone. */
function readings(text: string): string[] {
  const plain = text.normalize("NFKD").replace(/[\p{M}\p{Cf}]/gu, "").replace(/[\u2018\u2019]/g, "'").toLowerCase()
    .replace(/[_*~`|]+/g, " ").replace(/\s+/g, " ");
  const swapped = plain.replace(/(?<=\p{L})[013457@$!]|[013457@$!](?=\p{L})/gu, (c) => SWAPS[c]!);
  const joined = plain.replace(/(?<![\p{L}\p{N}])(?:[\p{L}\p{N}][ .\-]+){2,}[\p{L}\p{N}](?![\p{L}\p{N}])/gu, (run) => run.replace(/[ .\-]+/g, ""));
  return [...new Set([plain, swapped, joined])];
}

function card(text: string): string | null {
  for (const [run] of text.matchAll(/(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g)) {
    const digits = run.replace(/\D/g, "");
    let sum = 0;
    for (let i = 0; i < digits.length; i++) {
      let n = Number(digits[digits.length - 1 - i]);
      if (i % 2 && (n *= 2) > 9) n -= 9;
      sum += n;
    }
    if (sum % 10 === 0 && /[1-9]/.test(digits)) return run;
  }
  return null;
}

/** Every rule the text breaks, each with the words that did it. */
export function checkText(text: string, blockedPhrases: string[] = []): Match[] {
  const input = text.slice(0, 20_000);
  const found = new Map<Rule, string>();
  const add = (rule: Rule, match: string | null | undefined) => {
    if (match && !found.has(rule)) found.set(rule, match.trim().slice(0, 120));
  };
  const versions = readings(input);
  for (const [rule, pattern] of TEXT) for (const version of versions) add(rule, pattern.exec(version)?.[0]);
  add("scam", SCAM_LINK.exec(input)?.[0]);
  add("shortlink", SHORT_LINK.exec(input)?.[0]);
  const unlinked = input.replace(LINKS, " ");
  for (const pattern of PERSONAL) add("personal", pattern.exec(unlinked)?.[0]);
  add("personal", card(unlinked));
  for (const version of versions) add("blocked", blockedPhrases.find((phrase) => version.includes(phrase)));
  return [...found].map(([rule, match]) => ({ rule, match }));
}

export const severityOf = (matches: { rule: Rule }[]): Severity =>
  Math.max(1, ...matches.map(({ rule }) => RULES[rule].severity)) as Severity;
