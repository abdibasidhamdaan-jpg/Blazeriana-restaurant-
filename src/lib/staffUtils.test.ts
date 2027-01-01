import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterStaffByQuery,
  getInitials,
  isStaffLoginAudit,
  normalizePhoneForSearch,
} from './staffUtils.ts';
import { DEFAULT_ROLE_PERMISSIONS, type StaffMember } from '../types/pos.ts';

const sampleStaff: StaffMember[] = [
  {
    id: 'w1',
    name: 'Abdi Omar',
    initials: 'AO',
    role: 'waiter',
    title: 'Senior Waiter',
    phone: '+252 63 411 2201',
    pinHash: 'h1',
    avatarColor: 'from-indigo-500 to-purple-600',
    active: true,
    online: true,
    lastActiveAt: '2026-12-31T00:00:00.000Z',
    permissions: DEFAULT_ROLE_PERMISSIONS.waiter,
  },
  {
    id: 'w2',
    name: 'Fadumo Jama',
    initials: 'FJ',
    role: 'waiter',
    title: 'Terrace',
    phone: '+252 63 411 2202',
    pinHash: 'h2',
    avatarColor: 'from-emerald-500 to-green-600',
    active: true,
    online: false,
    lastActiveAt: '2026-12-31T00:00:00.000Z',
    permissions: DEFAULT_ROLE_PERMISSIONS.waiter,
  },
  {
    id: 'w3',
    name: 'Inactive Waiter',
    initials: 'IW',
    role: 'waiter',
    title: 'Former Staff',
    phone: '+252 63 999 0000',
    pinHash: 'h3',
    avatarColor: 'from-rose-500 to-red-600',
    active: false,
    online: false,
    lastActiveAt: '2026-12-31T00:00:00.000Z',
    permissions: DEFAULT_ROLE_PERMISSIONS.waiter,
  },
  {
    id: 'c1',
    name: 'Yusuf Ali',
    initials: 'YA',
    role: 'cashier',
    title: 'Lead Cashier',
    phone: '+252 63 400 1003',
    pinHash: 'h4',
    avatarColor: 'from-emerald-600 to-teal-600',
    active: true,
    online: true,
    lastActiveAt: '2026-12-31T00:00:00.000Z',
    permissions: DEFAULT_ROLE_PERMISSIONS.cashier,
  },
];

test('getInitials generates uppercase 2-letter initials', () => {
  assert.equal(getInitials('Abdi Omar'), 'AO');
  assert.equal(getInitials('  fadumo  jama  ali '), 'FJ');
  assert.equal(getInitials(''), 'ST');
});

test('normalizePhoneForSearch strips formatting characters', () => {
  assert.equal(normalizePhoneForSearch('+252 63-411 (2201)'), '252634112201');
});

test('filterStaffByQuery filters active waiters by name or phone digits', () => {
  assert.equal(filterStaffByQuery(sampleStaff, '', true).length, 2);
  assert.equal(filterStaffByQuery(sampleStaff, '', false).length, 3);
  assert.deepEqual(
    filterStaffByQuery(sampleStaff, '4112202', true).map((s) => s.id),
    ['w2']
  );
  assert.deepEqual(
    filterStaffByQuery(sampleStaff, 'abdi', true).map((s) => s.id),
    ['w1']
  );
});

test('isStaffLoginAudit matches login and logout events', () => {
  assert.equal(isStaffLoginAudit('Auth', 'Staff Login'), true);
  assert.equal(isStaffLoginAudit('Auth', 'Staff Logout'), true);
  assert.equal(isStaffLoginAudit('Orders', 'Created Order'), false);
});
