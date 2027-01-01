import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSmsShareUrl,
  buildSystemLinkUrl,
  buildTelegramShareUrl,
  buildWhatsAppShareUrl,
  DEFAULT_WHATSAPP_TEMPLATE,
  formatWhatsAppMessage,
  isPreviewOrDevUrl,
  isProductionUrlConfirmed,
  isScreenDisabledByAdmin,
  isSystemLinkActive,
  normalizeAppSharingConfig,
  parseLinkFromLocation,
  parseLinkFromSearch,
  resolveOfficialBaseUrl,
  SYSTEM_LINK_DEFINITIONS,
} from './appSharing.ts';

test('contains all 13 required system links with unique IDs and clean paths', () => {
  const expectedIds = [
    'main',
    'admin',
    'cashier',
    'waiter',
    'kitchen',
    'bar',
    'manager',
    'reports',
    'inventory',
    'customers',
    'staff',
    'orders',
    'settings',
  ];
  assert.equal(SYSTEM_LINK_DEFINITIONS.length, 13);
  assert.deepEqual(
    SYSTEM_LINK_DEFINITIONS.map((d) => d.id),
    expectedIds
  );
  assert.equal(new Set(SYSTEM_LINK_DEFINITIONS.map((d) => d.path)).size, 13);
});

test('resolveOfficialBaseUrl prioritizes custom domain, then production env APP_URL, skipping preview hosts', () => {
  assert.deepEqual(
    resolveOfficialBaseUrl(
      { customOfficialUrl: 'https://village.tilmaansys.com/cafe' },
      'https://env.example.app',
      'https://origin.example.app'
    ),
    { url: 'https://village.tilmaansys.com', source: 'custom', isPreview: false }
  );
  assert.deepEqual(
    resolveOfficialBaseUrl({}, 'https://env.example.app', 'https://origin.example.app'),
    { url: 'https://env.example.app', source: 'env', isPreview: false }
  );
  assert.deepEqual(
    resolveOfficialBaseUrl({}, 'https://ais-pre-abc.europe-west3.run.app', 'https://pos.example.com'),
    { url: 'https://pos.example.com', source: 'origin', isPreview: false }
  );
  assert.deepEqual(
    resolveOfficialBaseUrl({}, '', 'https://ais-dev-abc.europe-west3.run.app'),
    { url: 'https://ais-dev-abc.europe-west3.run.app', source: 'origin', isPreview: true }
  );
});

test('isPreviewOrDevUrl identifies AI Studio preview/dev and localhost URLs', () => {
  assert.equal(isPreviewOrDevUrl('https://ais-dev-xyz.europe-west3.run.app'), true);
  assert.equal(isPreviewOrDevUrl('https://ais-pre-xyz.europe-west3.run.app'), true);
  assert.equal(isPreviewOrDevUrl('https://aistudio.google.com/apps'), true);
  assert.equal(isPreviewOrDevUrl('http://localhost:3000'), true);
  assert.equal(isPreviewOrDevUrl('https://village.tilmaansys.com'), false);
  assert.equal(isPreviewOrDevUrl('https://my-restaurant-pos.run.app'), false);
});

test('isProductionUrlConfirmed only accepts matching, verified, non-preview HTTPS URLs', () => {
  assert.equal(
    isProductionUrlConfirmed('https://pos.example.com', {
      verifiedProductionUrl: 'https://pos.example.com',
    }),
    true
  );
  assert.equal(
    isProductionUrlConfirmed('https://pos.example.com', {
      verifiedProductionUrl: 'https://other.example.com',
    }),
    false
  );
  assert.equal(
    isProductionUrlConfirmed('http://pos.example.com', {
      verifiedProductionUrl: 'http://pos.example.com',
    }),
    false
  );
  assert.equal(
    isProductionUrlConfirmed('https://ais-pre-xyz.europe-west3.run.app', {
      verifiedProductionUrl: 'https://ais-pre-xyz.europe-west3.run.app',
    }),
    false
  );
  assert.equal(isProductionUrlConfirmed('https://pos.example.com', {}), false);
});

test('Telegram and SMS share URLs encode official link cleanly', () => {
  const tg = buildTelegramShareUrl('https://village.tilmaansys.com/', 'Open POS');
  assert.ok(tg.startsWith('https://t.me/share/url?'));
  assert.ok(tg.includes(encodeURIComponent('https://village.tilmaansys.com/')));

  const sms = buildSmsShareUrl('Open POS: https://village.tilmaansys.com/');
  assert.ok(sms.startsWith('sms:?&body='));
  assert.ok(sms.includes(encodeURIComponent('https://village.tilmaansys.com/')));
});

test('buildSystemLinkUrl generates clean path URLs like /cafe and /kitchen', () => {
  assert.equal(buildSystemLinkUrl('https://village.tilmaansys.com', 'main'), 'https://village.tilmaansys.com/');
  assert.equal(buildSystemLinkUrl('https://village.tilmaansys.com', 'bar'), 'https://village.tilmaansys.com/cafe');
  assert.equal(buildSystemLinkUrl('https://village.tilmaansys.com', 'kitchen'), 'https://village.tilmaansys.com/kitchen');
  assert.equal(buildSystemLinkUrl('https://village.tilmaansys.com', 'cashier'), 'https://village.tilmaansys.com/cashier');
  assert.equal(buildSystemLinkUrl('https://village.tilmaansys.com', 'waiter'), 'https://village.tilmaansys.com/waiter');
});

test('parseLinkFromLocation matches clean paths, aliases, and legacy ?link= queries', () => {
  assert.equal(parseLinkFromLocation('/cafe')?.id, 'bar');
  assert.equal(parseLinkFromLocation('/cafe/')?.targetScreen, 'barista_kds');
  assert.equal(parseLinkFromLocation('/bar')?.id, 'bar');
  assert.equal(parseLinkFromLocation('/barista')?.id, 'bar');
  assert.equal(parseLinkFromLocation('/tables')?.id, 'waiter');
  assert.equal(parseLinkFromLocation('/kds')?.id, 'kitchen');
  assert.equal(parseLinkFromLocation('/', '?link=kitchen')?.id, 'kitchen');
  assert.equal(parseLinkFromLocation('/api/shared-state'), null);
  assert.equal(parseLinkFromSearch('?link=cafe')?.id, 'bar');
});

test('protected core links cannot be disabled and section disable check matches screens/tabs', () => {
  const cfg = normalizeAppSharingConfig({
    disabledLinks: ['main', 'admin', 'settings', 'kitchen', 'reports'],
  });
  assert.equal(isSystemLinkActive(cfg, 'main'), true);
  assert.equal(isSystemLinkActive(cfg, 'admin'), true);
  assert.equal(isSystemLinkActive(cfg, 'settings'), true);
  assert.equal(isSystemLinkActive(cfg, 'kitchen'), false);
  assert.equal(isSystemLinkActive(cfg, 'reports'), false);
  assert.equal(isScreenDisabledByAdmin(cfg, 'kitchen_kds'), true);
  assert.equal(isScreenDisabledByAdmin(cfg, 'admin', 'reports'), true);
  assert.equal(isScreenDisabledByAdmin(cfg, 'admin', 'overview'), false);
});

test('WhatsApp message formats official clean URL and encodes share URL', () => {
  const msg = formatWhatsAppMessage(DEFAULT_WHATSAPP_TEMPLATE, 'https://village.tilmaansys.com/cafe', 'Bar & Cafe Display URL');
  assert.match(msg, /Welcome to MY RESTAURANT POS/);
  assert.match(msg, /https:\/\/village\.tilmaansys\.com\/cafe/);
  const waUrl = buildWhatsAppShareUrl(msg);
  assert.ok(waUrl.startsWith('https://wa.me/?text='));
  assert.ok(waUrl.includes(encodeURIComponent('https://village.tilmaansys.com/cafe')));
});
