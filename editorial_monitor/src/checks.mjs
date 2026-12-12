// Rule checks that code can measure exactly. Each finding is
// { rule, severity: 'problem' | 'check', evidence, note }; `rule` is a key of catalog RULES.
// 'problem' breaks a rule for sure; 'check' is likely wrong but needs a human eye.
import { articleBlocks, links, unquoted, quoteMask, sentences, caseStyle, curseWords, drugWords, saWords, badCensoring, findDates, hasPostDate,
  METRIC_RE, MONEY_NOT_USD, smallDigits, handles, hostOf, words, norm, clip, stripTags, SOCIAL, providerOf } from './text.mjs';

// A paragraph's sentences as written, each with its own words only (quotes blanked). The quote
// state is worked out over the whole paragraph, so a sentence in the middle of a quote that
// started in an earlier sentence counts as quoted.
export function ownSentences(text) {
  const t = String(text || ''), m = quoteMask(t);
  let at = 0;
  return sentences(t).map(s => {
    const i = t.indexOf(s, at);
    if (i < 0) return { s, own: quoteMask(s) };
    at = i + s.length;
    return { s, own: m.slice(i, i + s.length) };
  });
}

const f = (rule, severity, evidence, note = '') => ({ rule, severity, evidence: clip(String(evidence ?? ''), 400), note, by: 'code' });

const NUMBER_WORDS = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|half|a';
// Names and terms that can't be written without their hyphen: anything with a digit (AR-15,
// COVID-19, F-150) and a few fixed words (the editor's ruling, 2026-12-08).
const FIXED_HYPHENS = /^(x-rays?|t-shirts?|wi-fi|k-pop|j-pop|e-mails?|u-turns?|a-list(ers?)?|b-list|t-rex|e-bikes?|e-scooters?|g-strings?)(’s|'s)?$/i;
const NUMBER_COMPOUND = new RegExp(`^\\$?(\\d[\\d.,]*|(${NUMBER_WORDS})(-(${NUMBER_WORDS}))?)(-[a-z]+)+(’s|'s)?$`, 'i');

export function headlineChecks(title, { max = 150 } = {}) {
  const t = String(title || '').trim();
  const out = [];
  if (!t) return out;
  const style = caseStyle(t);
  if (style === 'title') out.push(f('headline.case', 'problem', t, 'Looks like title case.'));
  else if (style === 'maybe') out.push(f('headline.case', 'check', t, 'Most words are capitalized; fine only if they are all names.'));
  if (t.length >= max) out.push(f('headline.length', 'problem', t, `${t.length} characters.`));
  // Dashes (– —) break the rule. Hyphens in number words ("2-year-old", "31-year-old",
  // "nine-month-old", "5-foot") are allowed (the editor's ruling, 2026-11-23); any other
  // hyphenated word is left for a human to judge.
  const dashes = t.match(/\S*[–—]\S*/g) || [];
  const hyphens = (t.match(/[^\s–—]*\w-\w[^\s–—]*/g) || []).map(w => w.replace(/^[‘'"“(]+|[’'"”),.:;!?]+$/g, ''))
    .filter(w => !NUMBER_COMPOUND.test(w) && !/\d/.test(w) && !FIXED_HYPHENS.test(w));
  if (dashes.length) out.push(f('headline.dashes', 'problem', dashes.join(', '), 'Dashes get cut off in partner feeds.'));
  if (hyphens.length) out.push(f('headline.dashes', 'check', hyphens.join(', '), 'Hyphenated words other than ages and numbers ("2-year-old" is fine).'));
  if (/["“”]/.test(t)) out.push(f('headline.quotes', 'problem', t, 'Uses double quotes.'));
  if (/:(?!\s*[‘'“"])/.test(t.replace(/\d:\d/g, ''))) out.push(f('headline.colon', 'check', t, 'Has a colon; fine only if it does not join two headlines.'));
  const curses = curseWords(t), drugs = drugWords(t), stars = /\*/.test(t) ? [t.match(/\S*\*\S*/)[0]] : [];
  if (curses.length || drugs.length || stars.length) out.push(f('headline.bad-words', 'problem', [...curses, ...drugs, ...stars].join(', ')));
  const sa = saWords(t).filter(w => !/^sexual/.test(w));
  if (sa.length) out.push(f('headline.sa', 'problem', sa.join(', '), 'Write SA instead.'));
  return out;
}

// TikTok and X post times are inside their IDs; others come from the source fetch.
export function postedFromUrl(url) {
  const u = String(url || '');
  const tt = /tiktok\.com\/.*\/(?:video|photo)\/(\d{15,22})/.exec(u);
  if (tt) return Number(BigInt(tt[1]) >> 32n) * 1000;
  const x = /(?:twitter|x)\.com\/[^/]+\/status(?:es)?\/(\d{15,22})/.exec(u);
  if (x) return Number((BigInt(x[1]) >> 22n) + 1288834974657n);
  return null;
}

const DAY = 86400000, SOURCE_MAX_AGE = 7 * DAY;
export function pitchChecks({ title, description, sources = [], created, sourceInfo = [], descriptionKnown = true }) {
  const out = headlineChecks(title);
  if (!sources.length) out.push(f('pitch.sources', 'problem', 'No source links on the card.'));
  const social = sources.filter(s => SOCIAL.has(providerOf(s)));
  if (descriptionKnown && social.some(s => ['tiktok', 'x', 'reddit', 'youtube'].includes(providerOf(s))) && !hasPostDate(description)) {
    out.push(f('pitch.post-date', 'check', 'No original post date written on the card.', `Source: ${social[0]}`));
  }
  const at = Date.parse(created) || Date.now();
  for (const s of sources) {
    const info = sourceInfo.find(i => i.url === s) || {};
    const posted = info.postedAt ? Date.parse(info.postedAt) : postedFromUrl(s);
    if (!posted) continue;
    // Every source may be up to 7 days old (the editor's ruling, 2026-11-23: the guide's 24 hours
    // for news flagged too many pitches).
    const age = at - posted;
    if (age > SOURCE_MAX_AGE) out.push(f('pitch.fresh', 'problem', `${s}`, `Posted ${ageText(age)} before the pitch; sources can be up to 7 days old.`));
  }
  return out;
}
export const ageText = ms => (ms >= 2 * DAY ? `${Math.round(ms / DAY)} days` : `${Math.round(ms / 3600000)} hours`);

// The published article. `post` is normalized by wp.mjs.
export function articleChecks(post, { site, cardSources = [], embedTexts = [], charsPerLine = 100 }) {
  const out = headlineChecks(post.title);
  const blocks = articleBlocks(post.content);
  const paras = blocks.filter(b => b.type === 'p');
  const ownHost = hostOf(site.wp);

  // Shape: p p p h2 p embed. An article without an embed is fine (some writers don't add
  // one), so then the shape ends at the paragraph under the H2.
  const hasEmbed = blocks.some(b => b.type === 'embed' || b.type === 'bare-link');
  const want = hasEmbed ? ['p', 'p', 'p', 'h2', 'p', 'embed'] : ['p', 'p', 'p', 'h2', 'p'];
  const got = blocks.slice(0, want.length).map(b => (b.type === 'bare-link' ? 'embed' : b.type));
  const firstBad = want.findIndex((w, i) => got[i] !== w);
  if (firstBad >= 0) {
    const names = { p: 'a paragraph', h2: 'the H2', embed: 'the embed', image: 'an image', list: 'a list', quote: 'a quote', other: 'another block', h3: 'an H3' };
    out.push(f('format.shape', 'problem', `Block ${firstBad + 1} is ${names[got[firstBad]] || 'missing'}; it should be ${names[want[firstBad]]}.`, `Order found: ${got.map(g => names[g] || g).join(', ')}.`));
  }

  const body = blocks.filter(b => /^(p|h\d|list|quote)$/.test(b.type)).map(b => b.text).join(' ');
  const count = words(body).length;
  if (count < 400) out.push(f('format.words', 'problem', `${count} words.`));

  paras.forEach((p, i) => {
    const s = sentences(p.text);
    const last = i === paras.length - 1;
    if (s.length < 2 && !last) out.push(f('format.two-sentences', 'problem', p.text));
    if (p.text.length > charsPerLine * 5) out.push(f('format.five-lines', 'check', clip(p.text, 220), `${p.text.length} characters, about ${Math.ceil(p.text.length / charsPerLine)} lines.`));
    const opener = ownSentences(p.text).find(x => /^(And|But|Moreover)\b/.test(x.own));
    if (opener) out.push(f('format.openers', 'problem', opener.s));
    if (/^However\b/.test(p.text)) out.push(f('format.however', 'problem', s[0] || p.text));
  });

  const h2s = blocks.filter(b => b.type === 'h2');
  for (const h of h2s) {
    if (/\.\s*$/.test(h.text)) out.push(f('format.h2', 'problem', h.text, 'Ends with a period.'));
    const style = caseStyle(h.text);
    if (style === 'title') out.push(f('format.h2', 'problem', h.text, 'Looks like title case.'));
    else if (style === 'maybe') out.push(f('format.h2', 'check', h.text, 'Most words are capitalized.'));
  }

  // Quotes are blanked one block at a time, so an unclosed quote can't swallow the next paragraph.
  const own = blocks.filter(b => /^(p|h\d|list|quote)$/.test(b.type)).map(b => unquoted(b.text)).join(' ');
  const dates = findDates(own);
  if (dates.length) out.push(f('format.dates', 'check', dates.join(', '), 'Fine only if the story needs the date.'));
  const metric = [...own.matchAll(METRIC_RE), ...own.matchAll(MONEY_NOT_USD)].map(m => m[0]);
  if (metric.length) out.push(f('format.units', 'check', [...new Set(metric)].join(', ')));
  const small = paras.flatMap(p => smallDigits(unquoted(p.text)));
  if (small.length) out.push(f('format.numbers', 'check', small.slice(0, 4).map(s => `…${s}…`).join(' | ')));
  const hs = Object.entries(handles(paras.map(p => p.text).join(' '))).filter(([, n]) => n > 1);
  if (hs.length) out.push(f('format.handles', 'problem', hs.map(([h, n]) => `@${h} (${n} times)`).join(', ')));
  const curses = curseWords(body, { mild: false }), badStars = badCensoring(body);
  if (curses.length) out.push(f('format.curses', 'problem', curses.join(', '), 'Written out in full.'));
  if (badStars.length) out.push(f('format.curses', 'check', badStars.join(', '), 'Use the first letter and stars (f***) or all stars (****).'));
  // Quotes are skipped when looking for the word, but the evidence is the whole sentence as
  // written, quote included, from its own paragraph.
  const apparently = paras.flatMap(p => ownSentences(p.text)).find(x => /\bapparently\b/i.test(x.own));
  if (apparently) out.push(f('value.apparently', 'check', apparently.s));

  // Links
  const internal = [], seen = new Map();
  paras.forEach((p, i) => {
    const ls = links(p.html).filter(l => /^https?:/.test(l.href));
    // "Never put two links in the same paragraph" means two interlinks; an interlink next to an
    // outside source link is fine (the editor's ruling, 2026-11-23).
    const ownLinks = ls.filter(l => hostOf(l.href) === ownHost && !/\/(tag|category|author)\//.test(l.href)).length;
    if (ownLinks > 1) out.push(f('links.same-paragraph', 'problem', p.text, `${ownLinks} interlinks in paragraph ${i + 1}.`));
    for (const l of ls) {
      const own = hostOf(l.href) === ownHost && !/\/(tag|category|author)\//.test(l.href);
      if (/^(click here|here|read more|this|this story|this article)$/i.test(l.text.trim())) out.push(f('links.click-here', 'problem', l.text));
      if (!own) continue;
      internal.push({ ...l, para: i });
      const key = l.href.replace(/[#?].*$/, '').replace(/\/$/, '');
      if (seen.has(key)) out.push(f('links.repeat', 'problem', l.href)); else seen.set(key, l);
      const n = words(l.text).length;
      // The editor's ruling (2026-12-12): 7 words is the limit; shorter anchors are fine.
      if (n > 7) out.push(f('links.anchor-length', 'problem', `"${l.text}"`, `${n} words; 7 is the most.`));
    }
  });
  const need = site.interlinks;
  if (seen.size < need) out.push(f('links.count', 'problem', `${seen.size} interlink${seen.size === 1 ? '' : 's'}.`, `${site.label} needs ${need}.`));

  // Source named and linked in the first three paragraphs; only the name is linked.
  const early = paras.slice(0, 3).flatMap(p => links(p.html)).filter(l => /^https?:/.test(l.href) && hostOf(l.href) !== ownHost);
  if (!early.length) out.push(f('source.linked', 'problem', 'No outside source link in the first three paragraphs.'));
  for (const l of early) if (words(l.text).length > 4) out.push(f('format.source-link-text', 'check', `"${l.text}"`, 'Only the source\'s name should be the link.'));

  // A story about a social post links to it in the text; the embed alone doesn't count (the
  // editor's rule, 2026-12-09). Any link to the same platform passes. Only the pitch card's
  // sources are what the story is about; a post embedded just to have an embed isn't (2026-12-12).
  const social = cardSources.filter(u => u && SOCIAL.has(providerOf(u)));
  const textLinks = paras.flatMap(p => links(p.html)).map(l => providerOf(l.href));
  if (social.length && !social.some(u => textLinks.includes(providerOf(u)))) out.push(f('source.social-link', 'problem', social[0], 'No link to this post in the article text; the embed doesn\'t count.'));

  // A quote in the headline appears word for word in the article (the editor's rule, 2026-12-09).
  // Words only: quote marks go, apostrophes inside words stay.
  const plain = s => ` ${norm(s).replace(/"|\B'|'\B/g, ' ').replace(/\s+/g, ' ').trim()} `;
  const bodyPlain = plain(body);
  for (const hq of headlineQuotes(post.title)) if (!bodyPlain.includes(plain(hq))) out.push(f('headline.body-quote', 'problem', hq, 'Not in the article word for word.'));

  // Embeds
  const embeds = blocks.filter(b => b.type === 'embed');
  const bare = blocks.filter(b => b.type === 'bare-link');
  for (const b of bare) out.push(f('embed.rendered', 'problem', b.url, b.provider === 'facebook' ? 'A plain Facebook link; use the Custom HTML embed code.' : 'Shows as a plain link, not an embed.'));
  for (const e of embedTexts) {
    const bad = curseWords(e.text, { mild: false });
    if (bad.length) out.push(f('embed.curses', 'problem', `${e.url}: ${bad.join(', ')}`, 'Use a censored screenshot instead.'));
  }

  // Featured image
  const img = post.image;
  if (!img) out.push(f('image.present', 'problem', 'The article has no featured image.'));
  else {
    if (img.width && img.height && (img.width !== 1280 || img.height !== 720)) out.push(f('image.size', 'problem', `${img.width} x ${img.height}`));
    if (!/(^|\/)Gamurs-Imager-/i.test(img.file || img.url || '')) out.push(f('image.imager', 'check', (img.file || img.url || '').split('/').pop(), 'File name isn\'t an Imager download (Gamurs-Imager-...).'));
    const title = String(img.title || '').trim();
    if (!title || words(title).length < 3 || /^(Gamurs-Imager|IMG|DSC|screenshot|image)[\w-]*$/i.test(title.replace(/\s/g, '-'))) out.push(f('image.title', 'problem', title || '(empty)', 'Describe what is happening in the picture.'));
    else if (findDates(title).length || /\b(19|20)\d{2}\b/.test(title)) out.push(f('image.title', 'problem', title, 'Has a date.'));
    const cap = stripTags(img.caption);
    // Only the "Image by" start is checked: "Image by An Date on Pexels." is fine (the editor's ruling, 2026-12-08).
    if (!/^Images? by\s+\S/i.test(cap)) out.push(f('image.credit', 'problem', cap || '(empty)', 'Should start with "Image by".'));
    if (/instagram/i.test(cap + ' ' + title)) out.push(f('image.instagram', 'problem', cap || title));
  }

  // SEO
  const seo = String(post.seoTitle || '').trim();
  const siteName = site.name.toLowerCase();
  // An empty SEO title shows as Yoast's default: the headline, a separator and the site name.
  // A typed title that kept " | Site name" on the end was filled in; seo.format flags the pipe.
  const core = (seo.toLowerCase().endsWith(siteName) ? seo.slice(0, -siteName.length) : seo).replace(/\s*[|–—-]\s*$/, '');
  if (!seo || norm(core) === norm(post.title)) out.push(f('seo.title', 'problem', seo || '(empty)', 'This is Yoast\'s default (the headline and site name), so the SEO title wasn\'t filled in.'));
  else {
    const bits = [];
    if (seo.includes('|')) bits.push('a pipe');
    if (/:/.test(seo)) bits.push('a colon');
    if (seo.toLowerCase().includes(siteName)) bits.push('the site name');
    if (bits.length) out.push(f('seo.format', 'problem', seo, `Has ${bits.join(' and ')}.`));
    if (caseStyle(seo) === 'title') out.push(f('seo.case', 'problem', seo));
    if ((seo.match(/\?/g) || []).length > 1) out.push(f('seo.question', 'problem', seo, 'Two questions in one.'));
  }
  if (post.metaDescription && metaLooksTyped(post)) out.push(f('seo.meta', 'check', post.metaDescription, 'Doesn\'t match the excerpt or the first paragraph, so it looks typed into the meta description box.'));

  // Tags and categories
  if (!post.tags.length) out.push(f('tags.present', 'problem', 'No tags.'));
  const fresh = post.tags.filter(t => t.count === 1);
  if (fresh.length) out.push(f('tags.existing', 'check', fresh.map(t => t.name).join(', '), 'Used by this article only, so probably created for it.'));
  const want1 = site.primaryCategory;
  if (want1 && !post.categories.some(c => c.toLowerCase() === want1.toLowerCase())) out.push(f('category.primary', 'problem', post.categories.join(', ') || '(none)', `${want1} isn't one of the categories.`));
  else if (want1 && post.primaryCategory && post.primaryCategory.toLowerCase() !== want1.toLowerCase()) out.push(f('category.primary', 'check', post.primaryCategory, `The link shows ${post.primaryCategory} as the primary category, not ${want1}.`));
  if (site.topicCategory && post.categories.length < 2) out.push(f('category.topic', 'check', post.categories.join(', ') || '(none)', 'No topic as the second category.'));

  return { findings: out, stats: { words: count, paragraphs: paras.length, h2: h2s.length, interlinks: seen.size, embeds: embeds.length } };
}

export function mediaId(u) {
  const s = String(u || '');
  return (/tiktok\.com\/(?:.*\/video\/|player\/v1\/|embed\/v2\/)(\d{15,22})/.exec(s) || /(?:twitter|x)\.com\/[^/]+\/status(?:es)?\/(\d+)/.exec(s)
    || /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/.exec(s) || [])[1] || null;
}

// Yoast fills an empty meta description from the excerpt or the start of the article,
// so one that matches neither was typed in by hand.
export function metaLooksTyped(post) {
  const d = norm(post.metaDescription).slice(0, 60);
  if (!d) return false;
  const ex = norm(stripTags(post.excerpt)), first = norm(stripTags(post.content)).slice(0, 2000);
  return !(ex.startsWith(d) || first.includes(d) || (ex && d.startsWith(ex.slice(0, 40))));
}

// A finding's verdict counts only what's still shown: findings marked hidden don't.
export const visible = fs => (fs || []).filter(f => !f.hidden);
export const verdictOf = fs => (visible(fs).some(f => f.severity === 'problem') ? 'problem' : visible(fs).length ? 'check' : 'clear');
// Quotes in a headline: ‘…’, “…”, '…' or "…". A closing mark followed by a letter is an
// apostrophe (‘It’s over’), not the end of the quote.
export const headlineQuotes = t => [...String(t || '').matchAll(/‘(.+?)’(?![a-z])|“(.+?)”|(?<![\w’'])'(.+?)'(?![a-z])|"(.+?)"/gi)]
  .map(m => (m[1] || m[2] || m[3] || m[4]).trim()).filter(x => norm(x));

// Desk order (the editor's ask, 2026-12-09): what needs them most comes first. A sure problem
// counts 10, a "to check" 1, and rules that can hurt the site (legal, partner bans, missing
// source, wrong quotes) count ten times that.
const MAJOR = new Set(['image.present', 'source.linked', 'source.social-link', 'headline.body-quote', 'headline.source-only', 'headline.commenter-quote', 'headline.bad-words', 'headline.sa',
  'value.quotes', 'value.minor', 'value.alleged', 'value.police', 'value.sensitive', 'value.claims-linked', 'image.banned', 'image.mugshot', 'image.instagram', 'embed.instagram', 'embed.curses',
  'format.curses', 'links.crime', 'pitch.sources', 'pitch.fresh', 'pitch.sensitive', 'pitch.real', 'pitch.dont-pitch']);
export const scoreOf = fs => visible(fs).reduce((n, x) => n + (x.severity === 'problem' ? 10 : 1) * (MAJOR.has(x.rule) ? 10 : 1), 0);
export const findingKey =f => `${f.rule}|${norm(String(f.evidence || '').replace(/^"|"$/g, ''))}`;

// The editor's rulings of 2026-12-12, applied to every new check and, on start, to stored ones:
// "Comments used rarely" is gone, anchors only count past 7 words, and "Exact quotes" only
// stands when the tool could read every source in full (an article or an X post). A video's
// words aren't in its caption, so a quote from a TikTok can't be checked. Stored checks pass no
// sources, so their quote findings go. A social-link flag stays only for a post that's on the
// pitch card (cardSources, when known), not one embedded just to have an embed.
const FULL_TEXT = new Set(['web', 'x']);
export function editorRulings(findings, sources = [], cardSources) {
  const readable = sources.length > 0 && sources.every(s => FULL_TEXT.has(s.provider) && s.text);
  return findings.filter(f => f && !['value.comments', 'pitch.description'].includes(f.rule)
    && !(f.rule === 'value.quotes' && !readable)
    && !(f.rule === 'source.social-link' && Array.isArray(cardSources) && !cardSources.includes(f.evidence))
    && !(f.rule === 'links.anchor-length' && words(String(f.evidence || '').replace(/^"|"$/g, '')).length <= 7));
}

// Wording the editor marked "Never flag this again" ({ rule, text }). A finding whose evidence
// is that text is dropped; one that lists several ("AR-15, self-driving") loses just that part.
export function applyIgnores(findings, ignores = []) {
  return findings.flatMap(f => {
    const mine = ignores.filter(x => x.rule === f.rule).map(x => norm(x.text));
    if (!mine.length) return [f];
    const ev = String(f.evidence || '').replace(/^"|"$/g, '');
    if (mine.includes(norm(ev))) return [];
    const parts = ev.split(/, | \| /);
    const keep = parts.filter(p => !mine.includes(norm(p.replace(/^…|…$/g, ''))));
    if (!keep.length) return [];
    return keep.length === parts.length ? [f] : [{ ...f, evidence: keep.join(', ') }];
  });
}
