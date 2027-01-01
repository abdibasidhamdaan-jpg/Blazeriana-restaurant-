import React, { useMemo, useState } from 'react';
import {
  Camera,
  Clock,
  Edit3,
  KeyRound,
  MonitorPlay,
  Phone,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import {
  DEFAULT_ROLE_PERMISSIONS,
  StaffMember,
  StaffRole,
} from '../../types/pos';
import {
  getInitials,
  isStaffLoginAudit,
  resizeStaffPhoto,
  STAFF_AVATAR_PRESETS,
} from '../../lib/staffUtils';

const ROLE_OPTIONS: Array<{ value: StaffRole; label: string }> = [
  { value: 'waiter', label: 'Waiter' },
  { value: 'cashier', label: 'Cashier' },
  { value: 'kitchen', label: 'Kitchen Staff' },
  { value: 'barista', label: 'Barista' },
  { value: 'manager', label: 'Manager' },
  { value: 'admin', label: 'Admin' },
  { value: 'inventory', label: 'Inventory Manager' },
  { value: 'accountant', label: 'Accountant' },
  { value: 'view_print', label: 'View & Print Only' },
];

const PERMISSION_KEYS = [
  ['canTakeOrders', 'Orders'],
  ['canProcessPayments', 'Payments'],
  ['canApplyDiscounts', 'Discounts'],
  ['canRefund', 'Refunds'],
  ['canViewReports', 'Reports'],
  ['canManageStock', 'Stock'],
  ['canManageTables', 'Manage Tables'],
  ['canCreateCustomers', 'Create Customers'],
  ['canOverrideTableLock', 'Table Override'],
] as const;

export const StaffManagementModule: React.FC = () => {
  const { state, upsertStaff, deleteStaff, navigate, showToast } = usePOS();
  const { staff, auditLogs } = state;

  // Create form state
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newRole, setNewRole] = useState<StaffRole>('waiter');
  const [newTitle, setNewTitle] = useState('');
  const [newPin, setNewPin] = useState('');
  const [newColor, setNewColor] = useState(STAFF_AVATAR_PRESETS[0].gradient);
  const [newPhoto, setNewPhoto] = useState<string | undefined>(undefined);
  const [creating, setCreating] = useState(false);

  // List filter state
  const [listQuery, setListQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | StaffRole>('all');

  // Edit / Reset PIN modal state
  const [editing, setEditing] = useState<StaffMember | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editRole, setEditRole] = useState<StaffRole>('waiter');
  const [editTitle, setEditTitle] = useState('');
  const [editColor, setEditColor] = useState(STAFF_AVATAR_PRESETS[0].gradient);
  const [editPhoto, setEditPhoto] = useState<string | undefined>(undefined);
  const [editNewPin, setEditNewPin] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Login history search
  const [historyQuery, setHistoryQuery] = useState('');

  const waiterCount = useMemo(() => staff.filter((s) => s.role === 'waiter' && s.active).length, [staff]);
  const onlineCount = useMemo(() => staff.filter((s) => s.online).length, [staff]);

  const filteredStaff = useMemo(() => {
    const q = listQuery.trim().toLowerCase();
    return staff.filter((m) => {
      if (roleFilter !== 'all' && m.role !== roleFilter) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        (m.phone || '').toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q) ||
        m.title.toLowerCase().includes(q)
      );
    });
  }, [staff, listQuery, roleFilter]);

  const loginHistory = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    return auditLogs
      .filter((log) => isStaffLoginAudit(log.module, log.action))
      .filter((log) => {
        if (!q) return true;
        return (
          log.actorName.toLowerCase().includes(q) ||
          log.action.toLowerCase().includes(q) ||
          log.details.toLowerCase().includes(q)
        );
      })
      .slice(0, 40);
  }, [auditLogs, historyQuery]);

  const handlePhotoUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    setter: (url: string | undefined) => void
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const resized = await resizeStaffPhoto(file, 128);
      setter(resized);
      showToast('Profile photo ready (optimized for sync).', 'success');
    } catch {
      showToast('Could not process that image file.', 'error');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || newPin.trim().length < 4) {
      showToast('Enter staff name and a PIN/password of at least 4 characters.', 'error');
      return;
    }
    setCreating(true);
    try {
      await upsertStaff({
        id: `st-${Date.now()}`,
        name: newName.trim(),
        initials: getInitials(newName),
        role: newRole,
        title: newTitle.trim() || newRole.charAt(0).toUpperCase() + newRole.slice(1),
        phone: newPhone.trim() || undefined,
        avatarColor: newColor,
        photoUrl: newPhoto,
        active: true,
        online: false,
        permissions: { ...DEFAULT_ROLE_PERMISSIONS[newRole] },
        newPin: newPin.trim(),
      });
      setNewName('');
      setNewPhone('');
      setNewTitle('');
      setNewPin('');
      setNewPhoto(undefined);
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = (m: StaffMember) => {
    setEditing(m);
    setEditName(m.name);
    setEditPhone(m.phone || '');
    setEditRole(m.role);
    setEditTitle(m.title);
    setEditColor(m.avatarColor);
    setEditPhoto(m.photoUrl);
    setEditNewPin('');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    if (!editName.trim()) {
      showToast('Staff name cannot be empty.', 'error');
      return;
    }
    if (editNewPin.trim() && editNewPin.trim().length < 4) {
      showToast('New PIN/password must be at least 4 characters.', 'error');
      return;
    }
    setSavingEdit(true);
    try {
      const roleChanged = editRole !== editing.role;
      await upsertStaff({
        ...editing,
        name: editName.trim(),
        initials: getInitials(editName),
        phone: editPhone.trim() || undefined,
        role: editRole,
        title: editTitle.trim() || editRole.charAt(0).toUpperCase() + editRole.slice(1),
        avatarColor: editColor,
        photoUrl: editPhoto,
        permissions: roleChanged
          ? { ...DEFAULT_ROLE_PERMISSIONS[editRole] }
          : editing.permissions,
        ...(editNewPin.trim() ? { newPin: editNewPin.trim() } : { existingPinHash: editing.pinHash }),
      });
      setEditing(null);
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold">Staff & Central Waiter Station</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
            <span>{staff.length} total accounts</span>
            <span>·</span>
            <span>{waiterCount} active waiters</span>
            <span>·</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
              {onlineCount} online now
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('login')}
          className="px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-violet-600 hover:bg-slate-800 dark:hover:bg-violet-500 text-white text-xs font-bold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer shadow-sm"
        >
          <MonitorPlay className="w-4 h-4" />
          <span>Open Shared Waiter Station</span>
        </button>
      </div>

      {/* Add Staff / Waiter Form */}
      <form
        onSubmit={handleCreate}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-4 text-sm"
      >
        <div className="font-display font-bold text-sm flex items-center gap-2">
          <Plus className="w-4 h-4 text-blue-500" />
          <span>Add Waiter or Staff Member</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Full name *"
            className="px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
          />
          <input
            value={newPhone}
            onChange={(e) => setNewPhone(e.target.value)}
            placeholder="Phone number (for search)"
            className="px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
          />
          <select
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as StaffRole)}
            className="px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
          >
            {ROLE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Title / section (optional)"
            className="px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
          />
          <input
            type="password"
            value={newPin}
            onChange={(e) => setNewPin(e.target.value)}
            placeholder="PIN / Password (4+) *"
            className="px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-medium text-slate-500">Avatar Color:</span>
            <div className="flex items-center gap-1.5">
              {STAFF_AVATAR_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.label}
                  onClick={() => setNewColor(preset.gradient)}
                  style={{ backgroundColor: preset.swatch }}
                  className={`w-6 h-6 rounded-lg transition-transform cursor-pointer ${
                    newColor === preset.gradient
                      ? 'ring-2 ring-offset-2 ring-violet-500 dark:ring-offset-[#111C35] scale-110'
                      : 'opacity-80 hover:opacity-100'
                  }`}
                />
              ))}
            </div>

            <label className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
              <Camera className="w-3.5 h-3.5" />
              <span>{newPhoto ? 'Change Photo' : 'Upload Photo'}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => handlePhotoUpload(e, setNewPhoto)}
                className="hidden"
              />
            </label>
            {newPhoto && (
              <div className="flex items-center gap-1.5">
                <img src={newPhoto} alt="Preview" className="w-7 h-7 rounded-lg object-cover border border-slate-300 dark:border-slate-600" />
                <button
                  type="button"
                  onClick={() => setNewPhoto(undefined)}
                  className="text-xs text-rose-500 hover:underline cursor-pointer"
                >
                  Clear
                </button>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={creating}
            className="btn-pos-gradient px-5 py-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{creating ? 'Saving...' : 'Add Employee'}</span>
          </button>
        </div>
      </form>

      {/* Search & Role Filter */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={listQuery}
            onChange={(e) => setListQuery(e.target.value)}
            placeholder="Search staff by name, phone, or role..."
            className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] text-sm"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value as 'all' | StaffRole)}
          className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] text-sm"
        >
          <option value="all">All Roles</option>
          {ROLE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {/* Staff Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredStaff.map((m) => (
          <div
            key={m.id}
            className={`rounded-2xl border bg-white dark:bg-[#111C35] p-5 space-y-3.5 transition-opacity ${
              m.active
                ? 'border-slate-200 dark:border-slate-800'
                : 'border-slate-200/70 dark:border-slate-800/60 opacity-70'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="relative shrink-0">
                  {m.photoUrl ? (
                    <img
                      src={m.photoUrl}
                      alt={m.name}
                      className="w-12 h-12 rounded-xl object-cover border border-slate-200 dark:border-slate-700"
                    />
                  ) : (
                    <div
                      className={`w-12 h-12 rounded-xl bg-gradient-to-br ${m.avatarColor} text-white font-display font-bold text-sm flex items-center justify-center shadow-sm`}
                    >
                      {m.initials}
                    </div>
                  )}
                  <span
                    title={m.online ? 'Online' : 'Offline'}
                    className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white dark:border-[#111C35] ${
                      m.online ? 'bg-emerald-500' : 'bg-slate-400'
                    }`}
                  />
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-sm truncate flex items-center gap-2">
                    <span className="truncate">{m.name}</span>
                    {!m.active && (
                      <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-500 text-[10px] font-bold uppercase">
                        Inactive
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 capitalize truncate">
                    {m.role} · {m.title}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-400 mt-0.5">
                    {m.phone && (
                      <span className="inline-flex items-center gap-1 font-mono-num">
                        <Phone className="w-3 h-3" /> {m.phone}
                      </span>
                    )}
                    <span className={m.online ? 'text-emerald-500 font-semibold' : ''}>
                      {m.online ? 'Online' : 'Offline'} ·{' '}
                      {new Date(m.lastActiveAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => openEditModal(m)}
                  title="Edit profile & reset PIN"
                  className="p-2 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
                >
                  <Edit3 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => upsertStaff({ ...m, active: !m.active, existingPinHash: m.pinHash })}
                  className="px-2 py-1 rounded-lg text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
                >
                  {m.active ? 'Deactivate' : 'Activate'}
                </button>
                {m.role !== 'admin' && (
                  <button
                    type="button"
                    onClick={() => deleteStaff(m.id)}
                    title="Delete staff member"
                    className="p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2 text-[11px]">
              {PERMISSION_KEYS.map(([key, label]) => (
                <label
                  key={key}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-900 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={m.permissions[key]}
                    onChange={() =>
                      upsertStaff({
                        ...m,
                        existingPinHash: m.pinHash,
                        permissions: { ...m.permissions, [key]: !m.permissions[key] },
                      })
                    }
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Staff Login History */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display font-bold text-base flex items-center gap-2">
            <Clock className="w-4 h-4 text-violet-500" />
            <span>Staff Login History</span>
          </h2>
          <div className="relative min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              value={historyQuery}
              onChange={(e) => setHistoryQuery(e.target.value)}
              placeholder="Filter login history..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
            />
          </div>
        </div>

        {loginHistory.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500 flex flex-col items-center gap-1.5">
            <Users className="w-6 h-6 text-slate-400" />
            <span>No staff login events recorded yet.</span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                  <th className="p-2.5">Date & Time</th>
                  <th className="p-2.5">Staff Member</th>
                  <th className="p-2.5">Event</th>
                  <th className="p-2.5">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {loginHistory.map((log) => {
                  const isLogout = log.action.toLowerCase().includes('logout') || log.action.toLowerCase().includes('sign out');
                  return (
                    <tr key={log.id}>
                      <td className="p-2.5 font-mono-num whitespace-nowrap text-slate-500">
                        {new Date(log.createdAt).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </td>
                      <td className="p-2.5 font-semibold">{log.actorName}</td>
                      <td className="p-2.5">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded text-[11px] font-bold ${
                            isLogout
                              ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                              : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {log.action}
                        </span>
                      </td>
                      <td className="p-2.5 text-slate-500">{log.details}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit Staff / Reset PIN Modal */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditing(null);
          }}
        >
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-lg rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] shadow-2xl overflow-hidden"
          >
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Edit3 className="w-4 h-4 text-violet-400" />
                <h3 className="font-display font-bold text-base">Edit Staff Profile</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-sm">
              {/* Avatar preview + photo upload + color presets */}
              <div className="flex items-center gap-4">
                {editPhoto ? (
                  <img
                    src={editPhoto}
                    alt={editName}
                    className="w-16 h-16 rounded-2xl object-cover border border-slate-300 dark:border-slate-600 shrink-0"
                  />
                ) : (
                  <div
                    className={`w-16 h-16 rounded-2xl bg-gradient-to-br ${editColor} text-white font-display font-bold text-xl flex items-center justify-center shrink-0`}
                  >
                    {getInitials(editName)}
                  </div>
                )}
                <div className="space-y-2 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                      <Camera className="w-3.5 h-3.5" />
                      <span>Upload Photo</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => handlePhotoUpload(e, setEditPhoto)}
                        className="hidden"
                      />
                    </label>
                    {editPhoto && (
                      <button
                        type="button"
                        onClick={() => setEditPhoto(undefined)}
                        className="text-xs font-semibold text-rose-500 hover:underline cursor-pointer"
                      >
                        Remove Photo
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {STAFF_AVATAR_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        title={preset.label}
                        onClick={() => setEditColor(preset.gradient)}
                        style={{ backgroundColor: preset.swatch }}
                        className={`w-6 h-6 rounded-lg cursor-pointer ${
                          editColor === preset.gradient
                            ? 'ring-2 ring-offset-2 ring-violet-500 dark:ring-offset-[#111C35]'
                            : 'opacity-80 hover:opacity-100'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-xs font-medium text-slate-500">Full Name</span>
                  <input
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs font-medium text-slate-500">Phone Number</span>
                  <input
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    placeholder="+252 ..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs font-medium text-slate-500">Role</span>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as StaffRole)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  >
                    {ROLE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-xs font-medium text-slate-500">Title / Section</span>
                  <input
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                </label>
              </div>

              <label className="space-y-1 block">
                <span className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-amber-500" />
                  <span>Reset PIN / Password (leave blank to keep current)</span>
                </span>
                <input
                  type="password"
                  value={editNewPin}
                  onChange={(e) => setEditNewPin(e.target.value)}
                  placeholder="Enter new 4+ digit PIN or password"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </label>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="btn-pos-gradient px-5 py-2 rounded-xl text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
