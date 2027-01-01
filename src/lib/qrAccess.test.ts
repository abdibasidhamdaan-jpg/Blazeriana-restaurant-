import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildQrTargetUrl,
  buildQrWhatsAppMessage,
  extractQrTokenFromSearch,
  generateQrToken,
  normalizeQrAccessConfig,
  validateScannedQrToken,
} from './qrAccess';

test('buildQrTargetUrl returns exact permanent official live URL by default', () => {
  const url = buildQrTargetUrl('https://village.tilmaansys.com', {
    mode: 'permanent',
    targetLinkId: 'main',
    accessToken: 'SHOULD_NOT_APPEAR',
  });
  assert.equal(url, 'https://village.tilmaansys.com/');

  const cafeUrl = buildQrTargetUrl('https://village.tilmaansys.com/', {
    mode: 'permanent',
    targetLinkId: 'bar',
  });
  assert.equal(cafeUrl, 'https://village.tilmaansys.com/cafe');
});

test('buildQrTargetUrl appends ?qr= token in protected rotation mode', () => {
  const url = buildQrTargetUrl('https://ais-pre-example.run.app', {
    mode: 'protected',
    targetLinkId: 'waiter',
    accessToken: 'AB12CD34',
  });
  assert.equal(url, 'https://ais-pre-example.run.app/waiter?qr=AB12CD34');
});

test('validateScannedQrToken blocks rotated old QR tokens only when enforced', () => {
  const config = normalizeQrAccessConfig({
    mode: 'protected',
    accessToken: 'NEWTOKEN99',
    invalidateOldTokens: true,
  });

  assert.deepEqual(validateScannedQrToken('', config), { valid: true });
  assert.deepEqual(validateScannedQrToken('NEWTOKEN99', config), { valid: true });
  assert.deepEqual(validateScannedQrToken('OLDTOKEN01', config), {
    valid: false,
    reason: 'rotated',
  });

  const relaxed = normalizeQrAccessConfig({
    mode: 'permanent',
    accessToken: 'NEWTOKEN99',
    invalidateOldTokens: false,
  });
  assert.deepEqual(validateScannedQrToken('OLDTOKEN01', relaxed), { valid: true });
});

test('extractQrTokenFromSearch reads ?qr= safely', () => {
  assert.equal(extractQrTokenFromSearch('?qr=XYZ789&foo=bar'), 'XYZ789');
  assert.equal(extractQrTokenFromSearch('?foo=bar'), '');
});

test('generateQrToken returns expected length alphanumeric code', () => {
  const token = generateQrToken(12);
  assert.equal(token.length, 12);
  assert.match(token, /^[A-Z0-9]+$/);
});

test('buildQrWhatsAppMessage includes restaurant name, official URL, and QR ID', () => {
  const msg = buildQrWhatsAppMessage({
    restaurantName: 'THE VILLAGE',
    targetUrl: 'https://village.tilmaansys.com/',
    sectionLabel: 'Cashier Panel URL',
    qrId: 'QR-V2-TEST',
  });
  assert.ok(msg.includes('THE VILLAGE'));
  assert.ok(msg.includes('https://village.tilmaansys.com/'));
  assert.ok(msg.includes('Cashier Panel URL'));
  assert.ok(msg.includes('QR-V2-TEST'));
});
