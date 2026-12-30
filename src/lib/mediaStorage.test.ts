import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chunkString,
  computeCropDimensions,
  estimateDataUrlBytes,
  formatBytes,
  inferMediaCategory,
  reassembleChunks,
  sanitizeSvg,
  svgTextToDataUrl,
  validateImageFileInfo,
} from './mediaStorage';

test('validateImageFileInfo accepts JPG, JPEG, PNG, WEBP, SVG and rejects others', () => {
  assert.equal(validateImageFileInfo('logo.png', 'image/png').ok, true);
  assert.equal(validateImageFileInfo('photo.jpg', 'image/jpeg').ok, true);
  assert.equal(validateImageFileInfo('photo.jpeg', 'image/jpg').normalizedMime, 'image/jpeg');
  assert.equal(validateImageFileInfo('dish.webp', 'image/webp').ok, true);
  assert.equal(validateImageFileInfo('mark.svg', 'image/svg+xml').ok, true);
  assert.equal(validateImageFileInfo('doc.pdf', 'application/pdf').ok, false);
  assert.equal(validateImageFileInfo('script.exe', 'application/octet-stream').ok, false);
});

test('sanitizeSvg removes scripts, foreignObject, inline handlers, and javascript URLs', () => {
  const dirty =
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script><foreignObject><div>bad</div></foreignObject><a href="javascript:alert(3)"><circle cx="10" cy="10" r="8" onclick="evil()" /></a></svg>';
  const clean = sanitizeSvg(dirty);
  assert.equal(clean.includes('<script'), false);
  assert.equal(clean.includes('foreignObject'), false);
  assert.equal(clean.includes('onload='), false);
  assert.equal(clean.includes('onclick='), false);
  assert.equal(clean.includes('javascript:'), false);
  assert.equal(clean.includes('<circle'), true);

  const dataUrl = svgTextToDataUrl(dirty);
  assert.equal(dataUrl.startsWith('data:image/svg+xml;charset=utf-8,'), true);
});

test('chunkString and reassembleChunks round-trip large payloads accurately', () => {
  const payload = 'A'.repeat(2500) + 'B'.repeat(2500) + 'C'.repeat(777);
  const chunks = chunkString(payload, 1024);
  assert.equal(chunks.length, 6);
  const shuffled = chunks
    .map((data, index) => ({ index, data }))
    .reverse();
  assert.equal(reassembleChunks(shuffled), payload);
});

test('computeCropDimensions respects crop ratio, rotation, and max bounds', () => {
  const res = computeCropDimensions(2000, 1000, {
    cropX: 0.25,
    cropY: 0,
    cropW: 0.5,
    cropH: 1,
    rotationDeg: 90,
    maxWidth: 800,
    maxHeight: 800,
  });
  assert.equal(res.sx, 500);
  assert.equal(res.sw, 1000);
  assert.equal(res.sh, 1000);
  assert.equal(res.outW, 800);
  assert.equal(res.outH, 800);
});

test('formatBytes, estimateDataUrlBytes, and inferMediaCategory behave accurately', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(5 * 1024 * 1024), '5.0 MB');
  assert.equal(estimateDataUrlBytes('data:image/png;base64,AAAA'), 3);
  assert.equal(inferMediaCategory('restaurant-logo.svg'), 'logo');
  assert.equal(inferMediaCategory('iced-latte.jpg'), 'drinks');
  assert.equal(inferMediaCategory('woodfired-pizza.webp'), 'food');
  assert.equal(inferMediaCategory('summer-banner.png'), 'banner');
});
