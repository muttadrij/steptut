// Arabic Reshaper - simplified version
// With fontkit + NotoSansArabic, the font handles shaping internally
// We only need this as a fallback identifier

const ArabicReshaper = {
  isArabic: function(ch) {
    if (!ch) return false;
    const c = ch.charCodeAt(0);
    return (c >= 0x0600 && c <= 0x06FF) || (c >= 0x0750 && c <= 0x077F) ||
           (c >= 0x08A0 && c <= 0x08FF) || (c >= 0xFB50 && c <= 0xFDFF) ||
           (c >= 0xFE70 && c <= 0xFEFF);
  },

  containsArabic: function(text) {
    if (!text) return false;
    return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text);
  },

  // No reshaping needed - fontkit handles it
  reshape: function(text) {
    return text;
  },

  processLine: function(text) {
    return text;
  }
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = ArabicReshaper;
}