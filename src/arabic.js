// Normalize Egyptian Arabic text so matching is forgiving (spelling varies a lot in chat).
const DIGITS = { '٠':'0','١':'1','٢':'2','٣':'3','٤':'4','٥':'5','٦':'6','٧':'7','٨':'8','٩':'9' };

function normalize(s = '') {
  return String(s)
    .toLowerCase()
    .replace(/[٠-٩]/g, d => DIGITS[d])
    .replace(/[\u064B-\u0652\u0640]/g, '')   // tashkeel + tatweel
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[؟?!.,،؛:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function has(text, words) {
  const t = ' ' + normalize(text) + ' ';
  return words.some(w => t.includes(normalize(w)));
}

module.exports = { normalize, has };
