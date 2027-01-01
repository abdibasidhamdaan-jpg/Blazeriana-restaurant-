import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectDeviceInfo,
  isAllowedCorsOrigin,
  sanitizeDeviceId,
} from './deviceRegistry.ts';

test('detectDeviceInfo classifies Android phone, iPhone, tablet, and desktop Chrome cleanly', () => {
  assert.equal(
    detectDeviceInfo('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36').name,
    'Android Phone · Chrome'
  );
  assert.equal(
    detectDeviceInfo('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1').name,
    'iPhone · Safari'
  );
  assert.equal(
    detectDeviceInfo('Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 CriOS/126.0 Safari/604.1').name,
    'Tablet · Chrome'
  );
  assert.equal(
    detectDeviceInfo('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36').name,
    'Windows PC · Chrome'
  );
});

test('isAllowedCorsOrigin permits run.app, localhost, LAN, and configured custom domain while rejecting arbitrary domains', () => {
  assert.equal(isAllowedCorsOrigin('https://ais-pre-xyz.europe-west3.run.app'), true);
  assert.equal(isAllowedCorsOrigin('http://localhost:3000'), true);
  assert.equal(isAllowedCorsOrigin('http://192.168.1.45:3000'), true);
  assert.equal(isAllowedCorsOrigin('https://village.tilmaansys.com', 'https://village.tilmaansys.com'), true);
  assert.equal(isAllowedCorsOrigin('https://evil-attacker.example.com', 'https://village.tilmaansys.com'), false);
  assert.equal(isAllowedCorsOrigin(undefined), true);
});

test('sanitizeDeviceId strips unsafe characters and bounds length', () => {
  assert.equal(sanitizeDeviceId('dev-abc_123!@#<>'), 'dev-abc_123');
  assert.equal(sanitizeDeviceId('a'.repeat(200)).length, 120);
});
