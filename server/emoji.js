// Validation for free-choice reactions: exactly one emoji (including skin tones, ZWJ sequences,
// flags and keycaps), never arbitrary text.
const MAX_LENGTH = 64; // UTF-16 units; the longest real sequences (e.g. couple with skin tones) are ~35

const ONLY_EMOJI_PARTS = /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|‍|️|⃣)+$/u;
// Must contain something that is an emoji on its own (digits/#/* only count as part of a keycap).
const HAS_EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u;

const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });

function isSingleEmoji(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_LENGTH) return false;
  if (!ONLY_EMOJI_PARTS.test(value) || !HAS_EMOJI.test(value)) return false;
  // Flags are a pair of regional indicators; a lone one is just a letter symbol.
  const indicators = value.match(/\p{Regional_Indicator}/gu);
  if (indicators && indicators.length !== 2) return false;
  let graphemes = 0;
  for (const _ of segmenter.segment(value)) if (++graphemes > 1) return false;
  return true;
}

module.exports = { isSingleEmoji };
