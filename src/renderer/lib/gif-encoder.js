/**
 * GIF89a Encoder for Steptut.
 * High-quality animated GIFs with Median Cut quantization + Floyd-Steinberg dithering.
 * Optimized for performance: typed arrays, numeric LZW keys, palette caching between frames.
 */
var GifEncoder = (function () {

  function GifEncoder(width, height) {
    this.width = ~~width;
    this.height = ~~height;
    this.frames = [];
    this.delay = 100;
    this.repeat = 0;
    this.dither = true;
    this.quality = 10;
    this._paletteCache = null; // Reuse palette across similar frames
  }

  GifEncoder.prototype.setDelay = function (ms) { this.delay = Math.round(ms / 10); };
  GifEncoder.prototype.setRepeat = function (n) { this.repeat = n; };
  GifEncoder.prototype.setDither = function (v) { this.dither = !!v; };
  GifEncoder.prototype.setQuality = function (q) { this.quality = Math.max(1, Math.min(30, q)); };

  GifEncoder.prototype.addFrame = function (ctx) {
    var imgData = ctx.getImageData(0, 0, this.width, this.height);
    this.frames.push({ data: imgData, delay: this.delay });
  };

  GifEncoder.prototype.finish = function () {
    if (this.frames.length === 0) return new Uint8Array(0);

    // Pre-allocate buffer with estimated size
    var buf = new ByteArray(this.width * this.height * this.frames.length);

    // Header
    buf.writeStr('GIF89a');
    buf.writeU16(this.width);
    buf.writeU16(this.height);
    buf.writeByte(0x70);
    buf.writeByte(0);
    buf.writeByte(0);

    // Netscape looping extension
    buf.writeByte(0x21);
    buf.writeByte(0xFF);
    buf.writeByte(0x0B);
    buf.writeStr('NETSCAPE2.0');
    buf.writeByte(0x03);
    buf.writeByte(0x01);
    buf.writeU16(this.repeat);
    buf.writeByte(0x00);

    // Build palette from first frame, reuse for similar consecutive frames
    var lastPalette = null;
    var lastPaletteFlat = null;
    var lastPaletteHash = '';

    for (var f = 0; f < this.frames.length; f++) {
      var frame = this.frames[f];
      var data = frame.data.data;
      var w = this.width;
      var h = this.height;
      var len = w * h;

      // Decide whether to rebuild palette
      var palette, paletteFlat;
      if (f === 0 || f % 3 === 0) {
        // Build new palette every 3rd frame or first frame
        palette = this._medianCut(data, len);
        paletteFlat = this._flattenPalette(palette);
        lastPalette = palette;
        lastPaletteFlat = paletteFlat;
      } else {
        // Reuse last palette for in-between frames (huge speedup)
        palette = lastPalette;
        paletteFlat = lastPaletteFlat;
      }

      // Quantize pixels
      var cache = new Int32Array(32768).fill(-1);
      var indices;
      if (this.dither) {
        indices = this._ditherFS(data, w, h, palette, paletteFlat, cache);
      } else {
        indices = new Uint8Array(len);
        for (var i = 0; i < len; i++) {
          var off = i * 4;
          indices[i] = this._nearestCached(cache, paletteFlat, data[off], data[off + 1], data[off + 2]);
        }
      }

      // Graphic Control Extension
      buf.writeByte(0x21);
      buf.writeByte(0xF9);
      buf.writeByte(0x04);
      buf.writeByte(0x00);
      buf.writeU16(frame.delay);
      buf.writeByte(0x00);
      buf.writeByte(0x00);

      // Image Descriptor
      buf.writeByte(0x2C);
      buf.writeU16(0);
      buf.writeU16(0);
      buf.writeU16(w);
      buf.writeU16(h);
      buf.writeByte(0x87); // local color table, 256 entries

      // Local Color Table (768 bytes)
      for (var p = 0; p < 768; p++) buf.writeByte(paletteFlat[p]);

      // LZW compressed pixel data
      buf.writeByte(8); // min code size
      this._writeLZW(buf, indices);
      buf.writeByte(0x00);

      // Free frame data to reduce memory
      this.frames[f].data = null;
    }

    // Trailer
    buf.writeByte(0x3B);
    return buf.toArray();
  };

  // ── Flatten palette for fast access ──
  GifEncoder.prototype._flattenPalette = function (palette) {
    var flat = new Uint8Array(768);
    for (var i = 0; i < 256; i++) {
      if (i < palette.length) {
        flat[i * 3] = palette[i][0];
        flat[i * 3 + 1] = palette[i][1];
        flat[i * 3 + 2] = palette[i][2];
      }
    }
    return flat;
  };

  // ── Median Cut Color Quantization (optimized) ──

  GifEncoder.prototype._medianCut = function (data, pixelCount) {
    // Sample pixels - quality 1 = every 2nd pixel, quality 10 = every 10th, etc.
    var step = Math.max(2, Math.floor(this.quality * 2));
    var maxSamples = 40000; // Cap samples for performance
    var sampleStep = Math.max(step, Math.floor(pixelCount / maxSamples));

    // Use flat typed array instead of array-of-arrays (much faster)
    var sampled = 0;
    var pixelsBuf = new Uint8Array(maxSamples * 3);
    for (var i = 0; i < pixelCount && sampled < maxSamples; i += sampleStep) {
      var off = i * 4;
      if (data[off + 3] < 128) continue;
      pixelsBuf[sampled * 3] = data[off];
      pixelsBuf[sampled * 3 + 1] = data[off + 1];
      pixelsBuf[sampled * 3 + 2] = data[off + 2];
      sampled++;
    }

    if (sampled === 0) {
      var empty = [];
      for (var e = 0; e < 256; e++) empty.push([0, 0, 0]);
      return empty;
    }

    // Build boxes using index ranges (avoid copying pixel data)
    var indices = new Uint32Array(sampled);
    for (var k = 0; k < sampled; k++) indices[k] = k;

    var boxes = [{ idx: indices, count: sampled }];

    // Split until we have 256 boxes
    while (boxes.length < 256) {
      var bestBI = -1;
      var bestVol = -1;
      for (var b = 0; b < boxes.length; b++) {
        if (boxes[b].count < 2) continue;
        var vol = this._boxVolumeFlat(pixelsBuf, boxes[b]);
        if (vol > bestVol) { bestVol = vol; bestBI = b; }
      }
      if (bestBI === -1) break;

      var split = this._splitBoxFlat(pixelsBuf, boxes[bestBI]);
      boxes.splice(bestBI, 1, split[0], split[1]);
    }

    // Get average color from each box
    var palette = [];
    for (var j = 0; j < boxes.length; j++) {
      palette.push(this._boxAverageFlat(pixelsBuf, boxes[j]));
    }
    while (palette.length < 256) palette.push([0, 0, 0]);
    return palette;
  };

  GifEncoder.prototype._boxVolumeFlat = function (buf, box) {
    var idx = box.idx;
    var n = box.count;
    var rMin = 255, rMax = 0, gMin = 255, gMax = 0, bMin = 255, bMax = 0;
    for (var i = 0; i < n; i++) {
      var off = idx[i] * 3;
      var r = buf[off], g = buf[off + 1], b = buf[off + 2];
      if (r < rMin) rMin = r; if (r > rMax) rMax = r;
      if (g < gMin) gMin = g; if (g > gMax) gMax = g;
      if (b < bMin) bMin = b; if (b > bMax) bMax = b;
    }
    var rR = rMax - rMin, gR = gMax - gMin, bR = bMax - bMin;
    box._ranges = [rR, gR, bR];
    return rR * rR + gR * gR * 1.2 + bR * bR * 0.8;
  };

  GifEncoder.prototype._splitBoxFlat = function (buf, box) {
    var ranges = box._ranges || [0, 0, 0];
    var channel;
    if (ranges[1] * 1.1 >= ranges[0] && ranges[1] * 1.1 >= ranges[2]) channel = 1;
    else if (ranges[0] >= ranges[2]) channel = 0;
    else channel = 2;

    var idx = box.idx;
    var n = box.count;
    // Sort indices by chosen channel
    var ch = channel;
    var sortArr = new Array(n);
    for (var i = 0; i < n; i++) sortArr[i] = idx[i];
    sortArr.sort(function (a, b) { return buf[a * 3 + ch] - buf[b * 3 + ch]; });

    var mid = n >> 1;
    var left = new Uint32Array(mid);
    var right = new Uint32Array(n - mid);
    for (var j = 0; j < mid; j++) left[j] = sortArr[j];
    for (var k = mid; k < n; k++) right[k - mid] = sortArr[k];

    return [
      { idx: left, count: mid },
      { idx: right, count: n - mid }
    ];
  };

  GifEncoder.prototype._boxAverageFlat = function (buf, box) {
    var idx = box.idx;
    var n = box.count;
    if (n === 0) return [0, 0, 0];
    var rS = 0, gS = 0, bS = 0;
    for (var i = 0; i < n; i++) {
      var off = idx[i] * 3;
      rS += buf[off]; gS += buf[off + 1]; bS += buf[off + 2];
    }
    return [Math.round(rS / n), Math.round(gS / n), Math.round(bS / n)];
  };

  // ── Floyd-Steinberg Dithering (optimized with typed arrays) ──

  GifEncoder.prototype._ditherFS = function (data, w, h, palette, paletteFlat, cache) {
    var len = w * h;
    var indices = new Uint8Array(len);

    // Work with single Int16 arrays for error diffusion (faster than Float32)
    var errR = new Int16Array(len);
    var errG = new Int16Array(len);
    var errB = new Int16Array(len);

    // Initialize with original pixel values
    for (var i = 0; i < len; i++) {
      var off = i * 4;
      errR[i] = data[off];
      errG[i] = data[off + 1];
      errB[i] = data[off + 2];
    }

    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var idx = y * w + x;

        // Clamp current pixel
        var r = errR[idx]; if (r < 0) r = 0; else if (r > 255) r = 255;
        var g = errG[idx]; if (g < 0) g = 0; else if (g > 255) g = 255;
        var b = errB[idx]; if (b < 0) b = 0; else if (b > 255) b = 255;

        // Find nearest palette color
        var ci = this._nearestCached(cache, paletteFlat, r, g, b);
        indices[idx] = ci;

        // Calculate error
        var pOff = ci * 3;
        var eR = r - paletteFlat[pOff];
        var eG = g - paletteFlat[pOff + 1];
        var eB = b - paletteFlat[pOff + 2];

        // Distribute error - use integer math (multiply then shift)
        // 7/16 ~= 7>>4, 3/16 ~= 3>>4, 5/16 ~= 5>>4, 1/16 ~= 1>>4
        if (x + 1 < w) {
          var ri = idx + 1;
          errR[ri] += (eR * 7) >> 4;
          errG[ri] += (eG * 7) >> 4;
          errB[ri] += (eB * 7) >> 4;
        }
        if (y + 1 < h) {
          if (x > 0) {
            var bli = idx + w - 1;
            errR[bli] += (eR * 3) >> 4;
            errG[bli] += (eG * 3) >> 4;
            errB[bli] += (eB * 3) >> 4;
          }
          var bi = idx + w;
          errR[bi] += (eR * 5) >> 4;
          errG[bi] += (eG * 5) >> 4;
          errB[bi] += (eB * 5) >> 4;
          if (x + 1 < w) {
            var bri = idx + w + 1;
            errR[bri] += (eR) >> 4;
            errG[bri] += (eG) >> 4;
            errB[bri] += (eB) >> 4;
          }
        }
      }
    }

    return indices;
  };

  // ── Color Matching with Int32Array Cache ──

  GifEncoder.prototype._nearestCached = function (cache, paletteFlat, r, g, b) {
    // 15-bit key: 5 bits per channel = 32768 entries
    var key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    var cached = cache[key];
    if (cached >= 0) return cached;
    var best = this._nearestColorFlat(paletteFlat, r, g, b);
    cache[key] = best;
    return best;
  };

  GifEncoder.prototype._nearestColorFlat = function (paletteFlat, r, g, b) {
    var best = 0, bestDist = 0x7FFFFFFF;
    for (var i = 0; i < 768; i += 3) {
      var dr = r - paletteFlat[i];
      var dg = g - paletteFlat[i + 1];
      var db = b - paletteFlat[i + 2];
      // Weighted distance (human eye is more sensitive to green)
      var d = (dr * dr * 2) + (dg * dg * 4) + (db * db * 3);
      if (d < bestDist) {
        bestDist = d;
        best = (i / 3) | 0;
        if (d === 0) break;
      }
    }
    return best;
  };

  // ── LZW Compression (optimized with numeric keys) ──

  GifEncoder.prototype._writeLZW = function (buf, indices) {
    var minCodeSize = 8;
    var clearCode = 256;
    var eoiCode = 257;
    var codeSize = 9;
    var nextCode = 258;
    var maxCode = 512;
    // Use Map for faster string-free lookups
    var table = new Map();
    var outBits = 0;
    var outBuf = 0;
    // Pre-allocate output buffer
    var outBytes = new Uint8Array(indices.length + 1024);
    var outPos = 0;

    function ensureSpace() {
      if (outPos + 4 >= outBytes.length) {
        var newBuf = new Uint8Array(outBytes.length * 2);
        newBuf.set(outBytes);
        outBytes = newBuf;
      }
    }

    function emit(code) {
      outBuf |= (code << outBits);
      outBits += codeSize;
      while (outBits >= 8) {
        ensureSpace();
        outBytes[outPos++] = outBuf & 0xFF;
        outBuf >>= 8;
        outBits -= 8;
      }
    }

    emit(clearCode);

    if (indices.length === 0) {
      emit(eoiCode);
    } else {
      var cur = indices[0];
      for (var i = 1; i < indices.length; i++) {
        // Numeric key: cur * 256 + next (works because palette indices < 256 and codes < 4096)
        var key = cur * 4096 + indices[i];
        var existing = table.get(key);
        if (existing !== undefined) {
          cur = existing;
        } else {
          emit(cur);
          if (nextCode < 4096) {
            table.set(key, nextCode++);
            if (nextCode > maxCode && codeSize < 12) {
              codeSize++;
              maxCode = 1 << codeSize;
            }
          } else {
            emit(clearCode);
            table.clear();
            nextCode = 258;
            codeSize = 9;
            maxCode = 512;
          }
          cur = indices[i];
        }
      }
      emit(cur);
      emit(eoiCode);
    }

    if (outBits > 0) {
      ensureSpace();
      outBytes[outPos++] = outBuf & 0xFF;
    }

    // Write sub-blocks (max 255 bytes each)
    for (var s = 0; s < outPos; s += 255) {
      var chunk = Math.min(255, outPos - s);
      buf.writeByte(chunk);
      for (var c = 0; c < chunk; c++) buf.writeByte(outBytes[s + c]);
    }
  };

  // ── Byte Array Helper (pre-allocated) ──

  function ByteArray(estimatedSize) {
    this.data = new Uint8Array(Math.max(estimatedSize || 65536, 65536));
    this.pos = 0;
  }
  ByteArray.prototype._grow = function () {
    var newData = new Uint8Array(this.data.length * 2);
    newData.set(this.data);
    this.data = newData;
  };
  ByteArray.prototype.writeByte = function (b) {
    if (this.pos >= this.data.length) this._grow();
    this.data[this.pos++] = b & 0xFF;
  };
  ByteArray.prototype.writeU16 = function (v) {
    if (this.pos + 2 > this.data.length) this._grow();
    this.data[this.pos++] = v & 0xFF;
    this.data[this.pos++] = (v >> 8) & 0xFF;
  };
  ByteArray.prototype.writeStr = function (s) {
    for (var i = 0; i < s.length; i++) {
      if (this.pos >= this.data.length) this._grow();
      this.data[this.pos++] = s.charCodeAt(i);
    }
  };
  ByteArray.prototype.toArray = function () {
    return this.data.subarray(0, this.pos);
  };

  return GifEncoder;
})();

if (typeof module !== 'undefined') module.exports = GifEncoder;
