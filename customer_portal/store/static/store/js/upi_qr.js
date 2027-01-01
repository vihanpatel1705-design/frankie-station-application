/* Pure-JS ISO-18004 QR Code SVG Generator (Byte mode, EC Level M, Versions 1-12) */
(function (global) {
  'use strict';

  const ECC_M = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22];
  const BLK_M = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8];

  function getBit(x, i) {
    return ((x >>> i) & 1) !== 0;
  }

  function rsMultiply(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11D);
      z ^= ((y >>> i) & 1) * x;
    }
    return z;
  }

  function rsComputeDivisor(degree) {
    const res = new Uint8Array(degree);
    res[degree - 1] = 1;
    let root = 1;
    for (let i = 0; i < degree; i++) {
      for (let j = 0; j < degree; j++) {
        res[j] = rsMultiply(res[j], root);
        if (j + 1 < degree) res[j] ^= res[j + 1];
      }
      root = rsMultiply(root, 0x02);
    }
    return res;
  }

  function rsComputeRemainder(data, divisor) {
    const res = new Uint8Array(divisor.length);
    for (let k = 0; k < data.length; k++) {
      const factor = data[k] ^ res[0];
      res.copyWithin(0, 1);
      res[res.length - 1] = 0;
      for (let j = 0; j < divisor.length; j++) {
        res[j] ^= rsMultiply(divisor[j], factor);
      }
    }
    return res;
  }

  function getNumRawDataModules(ver) {
    let res = (16 * ver + 128) * ver + 64;
    if (ver >= 2) {
      const numAlign = Math.floor(ver / 7) + 2;
      res -= (25 * numAlign - 10) * numAlign - 55;
      if (ver >= 7) res -= 36;
    }
    return res;
  }

  function getNumDataCodewords(ver) {
    return Math.floor(getNumRawDataModules(ver) / 8) - ECC_M[ver] * BLK_M[ver];
  }

  function getAlignmentPatternPositions(ver) {
    if (ver === 1) return [];
    const numAlign = Math.floor(ver / 7) + 2;
    const step = ver === 32 ? 26 : Math.ceil((ver * 4 + 4) / (numAlign * 2 - 2)) * 2;
    const res = [6];
    for (let pos = ver * 4 + 10; res.length < numAlign; pos -= step) {
      res.splice(1, 0, pos);
    }
    return res;
  }

  function appendBits(arr, val, len) {
    for (let i = len - 1; i >= 0; i--) {
      arr.push((val >>> i) & 1);
    }
  }

  function encodeDataBytes(text) {
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(String(text || ''));
    }
    const utf8 = unescape(encodeURIComponent(String(text || '')));
    const out = new Uint8Array(utf8.length);
    for (let i = 0; i < utf8.length; i++) out[i] = utf8.charCodeAt(i);
    return out;
  }

  function buildQrMatrix(text) {
    const bytes = encodeDataBytes(text);
    let version = -1;
    for (let v = 1; v <= 12; v++) {
      const ccBits = v <= 9 ? 8 : 16;
      const capBits = getNumDataCodewords(v) * 8;
      if (4 + ccBits + bytes.length * 8 <= capBits) {
        version = v;
        break;
      }
    }
    if (version === -1) {
      throw new Error('QR payload too long for Versions 1-12.');
    }

    const dataCapBytes = getNumDataCodewords(version);
    const bits = [];
    appendBits(bits, 0b0100, 4); // Byte mode
    appendBits(bits, bytes.length, version <= 9 ? 8 : 16);
    for (let i = 0; i < bytes.length; i++) appendBits(bits, bytes[i], 8);
    appendBits(bits, 0, Math.min(4, dataCapBytes * 8 - bits.length));
    while (bits.length % 8 !== 0) bits.push(0);
    for (let padByte = 0xEC; bits.length < dataCapBytes * 8; padByte ^= 0xEC ^ 0x11) {
      appendBits(bits, padByte, 8);
    }

    const dataCodewords = new Uint8Array(dataCapBytes);
    for (let i = 0; i < bits.length; i++) {
      dataCodewords[i >>> 3] |= bits[i] << (7 - (i & 7));
    }

    // Add Reed-Solomon ECC & interleave blocks
    const numBlocks = BLK_M[version];
    const blockEccLen = ECC_M[version];
    const rawCodewords = Math.floor(getNumRawDataModules(version) / 8);
    const numShortBlocks = numBlocks - (rawCodewords % numBlocks);
    const shortBlockLen = Math.floor(rawCodewords / numBlocks);
    const rsDiv = rsComputeDivisor(blockEccLen);

    const blocks = [];
    let k = 0;
    for (let i = 0; i < numBlocks; i++) {
      const datLen = shortBlockLen - blockEccLen + (i < numShortBlocks ? 0 : 1);
      const dat = dataCodewords.subarray(k, k + datLen);
      k += datLen;
      const ecc = rsComputeRemainder(dat, rsDiv);
      const full = new Uint8Array(shortBlockLen + 1);
      full.set(dat, 0);
      full.set(ecc, shortBlockLen - blockEccLen);
      blocks.push({ dat, ecc, full, shortLen: shortBlockLen - blockEccLen });
    }

    const allCodewords = [];
    const maxDatLen = shortBlockLen - blockEccLen + (numShortBlocks < numBlocks ? 1 : 0);
    for (let i = 0; i < maxDatLen; i++) {
      for (let j = 0; j < numBlocks; j++) {
        if (i < blocks[j].dat.length) allCodewords.push(blocks[j].dat[i]);
      }
    }
    for (let i = 0; i < blockEccLen; i++) {
      for (let j = 0; j < numBlocks; j++) {
        allCodewords.push(blocks[j].ecc[i]);
      }
    }

    // Build QR matrix & place function modules
    const size = version * 4 + 17;
    const modules = Array.from({ length: size }, () => new Uint8Array(size));
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

    function setFunc(x, y, dark) {
      modules[y][x] = dark ? 1 : 0;
      isFunc[y][x] = 1;
    }

    function drawFinder(cx, cy) {
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const xx = cx + dx;
          const yy = cy + dy;
          if (xx >= 0 && xx < size && yy >= 0 && yy < size) {
            const dist = Math.max(Math.abs(dx), Math.abs(dy));
            setFunc(xx, yy, dist !== 2 && dist !== 4);
          }
        }
      }
    }

    function drawAlignment(cx, cy) {
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          setFunc(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    }

    function drawFormatBits(mask) {
      const data = (0 << 3) | mask; // EC Level M formatBits = 0
      let rem = data;
      for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      const fbits = ((data << 10) | rem) ^ 0x5412;

      for (let i = 0; i <= 5; i++) setFunc(8, i, getBit(fbits, i));
      setFunc(8, 7, getBit(fbits, 6));
      setFunc(8, 8, getBit(fbits, 7));
      setFunc(7, 8, getBit(fbits, 8));
      for (let i = 9; i < 15; i++) setFunc(14 - i, 8, getBit(fbits, i));

      for (let i = 0; i < 8; i++) setFunc(size - 1 - i, 8, getBit(fbits, i));
      for (let i = 8; i < 15; i++) setFunc(8, size - 15 + i, getBit(fbits, i));
      setFunc(8, size - 8, true);
    }

    function drawVersionBits() {
      if (version < 7) return;
      let rem = version;
      for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
      const vbits = (version << 12) | rem;
      for (let i = 0; i < 18; i++) {
        const bit = getBit(vbits, i);
        const a = size - 11 + (i % 3);
        const b = Math.floor(i / 3);
        setFunc(a, b, bit);
        setFunc(b, a, bit);
      }
    }

    // Timing patterns
    for (let i = 0; i < size; i++) {
      setFunc(6, i, i % 2 === 0);
      setFunc(i, 6, i % 2 === 0);
    }
    drawFinder(3, 3);
    drawFinder(size - 4, 3);
    drawFinder(3, size - 4);

    const alignPos = getAlignmentPatternPositions(version);
    for (let i = 0; i < alignPos.length; i++) {
      for (let j = 0; j < alignPos.length; j++) {
        const isCorner = (i === 0 && j === 0) || (i === 0 && j === alignPos.length - 1) || (i === alignPos.length - 1 && j === 0);
        if (!isCorner) drawAlignment(alignPos[i], alignPos[j]);
      }
    }

    drawFormatBits(0);
    drawVersionBits();

    // Zigzag place codewords
    let bitIdx = 0;
    const totalBits = allCodewords.length * 8;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        for (let j = 0; j < 2; j++) {
          const x = right - j;
          const upward = ((right + 1) & 2) === 0;
          const y = upward ? size - 1 - vert : vert;
          if (!isFunc[y][x] && bitIdx < totalBits) {
            modules[y][x] = (allCodewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
            bitIdx++;
          }
        }
      }
    }

    function applyMask(mask) {
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          if (isFunc[y][x]) continue;
          let invert = false;
          switch (mask) {
            case 0: invert = (x + y) % 2 === 0; break;
            case 1: invert = y % 2 === 0; break;
            case 2: invert = x % 3 === 0; break;
            case 3: invert = (x + y) % 3 === 0; break;
            case 4: invert = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
            case 5: invert = ((x * y) % 2 + (x * y) % 3) === 0; break;
            case 6: invert = (((x * y) % 2 + (x * y) % 3) % 2) === 0; break;
            case 7: invert = (((x + y) % 2 + (x * y) % 3) % 2) === 0; break;
          }
          if (invert) modules[y][x] ^= 1;
        }
      }
    }

    function getPenaltyScore() {
      let result = 0;
      function countRunPenalty(isRow) {
        for (let a = 0; a < size; a++) {
          let runColor = 0;
          let runLen = 0;
          for (let b = 0; b < size; b++) {
            const c = isRow ? modules[a][b] : modules[b][a];
            if (c === runColor) {
              runLen++;
              if (runLen === 5) result += 3;
              else if (runLen > 5) result += 1;
            } else {
              runColor = c;
              runLen = 1;
            }
            if (b + 6 < size) {
              const s = (k) => (isRow ? modules[a][b + k] : modules[b + k][a]);
              if (s(0) === 1 && s(1) === 0 && s(2) === 1 && s(3) === 1 && s(4) === 1 && s(5) === 0 && s(6) === 1) {
                const leftWhite = b >= 4 && [1, 2, 3, 4].every((k) => (isRow ? modules[a][b - k] : modules[b - k][a]) === 0);
                const rightWhite = b + 10 < size && [7, 8, 9, 10].every((k) => s(k) === 0);
                if (leftWhite || rightWhite) result += 40;
              }
            }
          }
        }
      }
      countRunPenalty(true);
      countRunPenalty(false);

      // 2x2 same color blocks
      for (let y = 0; y < size - 1; y++) {
        for (let x = 0; x < size - 1; x++) {
          const c = modules[y][x];
          if (c === modules[y][x + 1] && c === modules[y + 1][x] && c === modules[y + 1][x + 1]) {
            result += 3;
          }
        }
      }
      // Balance dark/light
      let dark = 0;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) if (modules[y][x]) dark++;
      }
      const total = size * size;
      const kBal = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1;
      if (kBal > 0) result += kBal * 10;
      return result;
    }

    let bestMask = 0;
    let bestScore = Infinity;
    for (let m = 0; m < 8; m++) {
      applyMask(m);
      drawFormatBits(m);
      const sc = getPenaltyScore();
      if (sc < bestScore) {
        bestScore = sc;
        bestMask = m;
      }
      applyMask(m);
    }
    applyMask(bestMask);
    drawFormatBits(bestMask);
    return { size, version, mask: bestMask, modules };
  }

  function renderSvg(text, displayPx) {
    const qr = buildQrMatrix(text);
    const quiet = 4;
    const dim = qr.size + quiet * 2;
    const px = displayPx || 160;
    const parts = [];
    for (let y = 0; y < qr.size; y++) {
      for (let x = 0; x < qr.size; x++) {
        if (qr.modules[y][x]) {
          parts.push(`M${x + quiet},${y + quiet}h1v1h-1z`);
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" width="${px}" height="${px}" shape-rendering="crispEdges" role="img" aria-label="Frankie Station UPI Payment QR"><rect width="${dim}" height="${dim}" fill="#ffffff"/><path d="${parts.join('')}" fill="#111827"/></svg>`;
  }

  global.FrankiePosQr = { buildMatrix: buildQrMatrix, renderSvg };
})(window);
