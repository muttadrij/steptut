/**
 * On-demand loading of heavy libraries (≈1.1 MB of JS that v1 parsed on every editor start).
 * Usage: await SteptutLibs.load('jspdf', 'html2canvas');
 */
(function () {
  'use strict';
  var LIBS = {
    tesseract: { src: 'lib/tesseract.min.js', ready: function () { return !!window.Tesseract; } },
    html2canvas: { src: 'lib/html2canvas.min.js', ready: function () { return !!window.html2canvas; } },
    jspdf: { src: 'lib/jspdf.umd.min.js', ready: function () { return !!(window.jspdf && window.jspdf.jsPDF); } },
    pptx: { src: 'lib/pptxgen.bundle.js', ready: function () { return !!window.PptxGenJS; } },
    gif: { src: 'lib/gif-encoder.js', ready: function () { return !!window.GifEncoder; } },
    qrcode: { src: 'lib/qrcode.min.js', ready: function () { return !!window.QRCode; } }
  };
  var pending = {};

  function loadOne(name) {
    var lib = LIBS[name];
    if (!lib) return Promise.reject(new Error('Unknown library: ' + name));
    if (lib.ready()) return Promise.resolve();
    if (pending[name]) return pending[name];
    pending[name] = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = lib.src;
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { delete pending[name]; reject(new Error('Failed to load ' + lib.src)); };
      document.head.appendChild(s);
    });
    return pending[name];
  }

  window.SteptutLibs = {
    load: function () {
      return Promise.all(Array.prototype.map.call(arguments, loadOne));
    },
    /** Warm the cache in idle time so the first export is instant. */
    prefetch: function () {
      var names = Array.prototype.slice.call(arguments);
      var idle = window.requestIdleCallback || function (fn) { return setTimeout(fn, 1500); };
      idle(function () { names.forEach(function (n) { loadOne(n).catch(function () { }); }); });
    }
  };
})();
