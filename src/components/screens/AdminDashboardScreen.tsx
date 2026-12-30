import React, { useState } from 'react';
import {
  BarChart3,
  BookOpen,
  CalendarClock,
  CreditCard,
  DownloadCloud,
  FileText,
  Globe2,
  Image as ImageIcon,
  LayoutDashboard,
  LayoutGrid,
  Package,
  Plus,
  Receipt,
  Settings,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Users,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import {
  DEFAULT_ROLE_PERMISSIONS,
  formatMoney,
  Customer,
  MenuItem,
  StaffMember,
  StaffRole,
  Station,
} from '../../types/pos';
import { ReportsModule } from '../admin/ReportsModule';
import { SettingsModule } from '../admin/SettingsModule';
import { LanguageSettingsModule } from '../admin/LanguageSettingsModule';
import { MediaManagerModule } from '../admin/MediaManagerModule';
import { AIAppBuilderModule } from '../admin/AIAppBuilderModule';
import { UpdateCenterModule } from '../admin/UpdateCenterModule';
import { TableManagementScreen } from './TableManagementScreen';
import { CustomerCreditReportsScreen } from './CustomerCreditReportsScreen';
import { RecordCreditPaymentModal } from '../common/RecordCreditPaymentModal';
import { computeCustomerCreditSummary } from '../../lib/creditReports';
import { processUploadedImageFile } from '../../lib/mediaStorage';

type AdminTab =
  | 'overview'
  | 'tables'
  | 'staff'
  | 'menu'
  | 'media'
  | 'inventory'
  | 'customers'
  | 'credit_reports'
  | 'reservations'
  | 'expenses'
  | 'reports'
  | 'languages'
  | 'ai_builder'
  | 'update_center'
  | 'settings';

export const AdminDashboardScreen: React.FC = () => {
  const {
    state,
    currentStaff,
    navigate,
    upsertStaff,
    deleteStaff,
    upsertCategory,
    upsertMenuItem,
    deleteMenuItem,
    upsertInventoryItem,
    recordWastage,
    recordPurchase,
    upsertCustomer,
    upsertReservation,
    updateReservationStatus,
    addExpense,
    deleteExpense,
    upsertMediaAsset,
    showToast,
  } = usePOS();
  const { settings, staff, categories, menu, inventory, suppliers, customers, reservations, expenses, orders, tables } = state;

  const [tab, setTabState] = useState<AdminTab>(() => {
    try {
      const saved = localStorage.getItem('my_restaurant_pos_admin_tab_v1') as AdminTab | null;
      const valid: AdminTab[] = [
        'overview',
        'tables',
        'staff',
        'menu',
        'media',
        'inventory',
        'customers',
        'credit_reports',
        'reservations',
        'expenses',
        'reports',
        'languages',
        'ai_builder',
        'update_center',
        'settings',
      ];
      return saved && valid.includes(saved) ? saved : 'overview';
    } catch {
      return 'overview';
    }
  });
  const setTab = (next: AdminTab) => {
    setTabState(next);
    try {
      localStorage.setItem('my_restaurant_pos_admin_tab_v1', next);
    } catch {
      // ignore storage errors
    }
  };

  // Staff form state
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<StaffRole>('waiter');
  const [newStaffPin, setNewStaffPin] = useState('');

  // Menu form state
  const [newCatName, setNewCatName] = useState('');
  const [newCatStation, setNewCatStation] = useState<Station>('kitchen');
  const [itemForm, setItemForm] = useState({ name: '', price: '', categoryId: categories[0]?.id || '', station: 'kitchen' as Station, description: '', imageUrl: '' });

  // Inventory form state
  const [invName, setInvName] = useState('');
  const [invUnit, setInvUnit] = useState('kg');
  const [invQty, setInvQty] = useState('10');
  const [invAlert, setInvAlert] = useState('3');
  const [invCost, setInvCost] = useState('2.5');
  const [purchaseQty, setPurchaseQty] = useState('5');
  const [purchaseItemId, setPurchaseItemId] = useState(inventory[0]?.id || '');

  // Customer form
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custLimit, setCustLimit] = useState('300');
  const [payingCustomer, setPayingCustomer] = useState<Customer | null>(null);
  const [statementCustomerId, setStatementCustomerId] = useState<string | null>(null);

  // Reservation form
  const [resName, setResName] = useState('');
  const [resPhone, setResPhone] = useState('');
  const [resTableId, setResTableId] = useState(tables[0]?.id || '');
  const [resDate, setResDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [resTime, setResTime] = useState('19:30');
  const [resGuests, setResGuests] = useState('4');

  // Expense form
  const [expCat, setExpCat] = useState('Utilities');
  const [expDesc, setExpDesc] = useState('');
  const [expAmt, setExpAmt] = useState('');
  const [expMethod, setExpMethod] = useState('Cash');

  const isAdmin = currentStaff?.role === 'admin';

  const navItems: { id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'overview', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'tables', label: 'Tables', icon: LayoutGrid },
    { id: 'staff', label: 'Staff & Roles', icon: Users },
    { id: 'menu', label: 'Menu', icon: BookOpen },
    { id: 'media', label: 'Media Manager', icon: ImageIcon },
    { id: 'inventory', label: 'Inventory', icon: Package },
    { id: 'customers', label: 'Customers & Credit', icon: UserCheck },
    { id: 'credit_reports', label: 'Credit Reports', icon: FileText },
    { id: 'reservations', label: 'Reservations', icon: CalendarClock },
    { id: 'expenses', label: 'Expenses', icon: Receipt },
    { id: 'reports', label: 'Reports & Accounting', icon: BarChart3 },
    ...(isAdmin ? [{ id: 'languages' as AdminTab, label: 'Language Settings', icon: Globe2 }] : []),
    ...(isAdmin ? [{ id: 'ai_builder' as AdminTab, label: 'AI Builder', icon: Sparkles }] : []),
    ...(isAdmin ? [{ id: 'update_center' as AdminTab, label: 'Update Center', icon: DownloadCloud }] : []),
    { id: 'settings', label: 'Settings & Theme', icon: Settings },
  ];

  const handleMenuPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const processed = await processUploadedImageFile(file, { maxWidth: 1600, maxHeight: 1600, quality: 0.88 });
      const now = new Date().toISOString();
      await upsertMediaAsset(
        {
          id: `med-menu-${Date.now()}`,
          name: file.name,
          mimeType: processed.mimeType,
          category: 'menu',
          originalSize: processed.originalSize,
          optimizedSize: processed.optimizedSize,
          width: processed.width,
          height: processed.height,
          chunkCount: 1,
          thumbnailUrl: processed.thumbnailUrl,
          uploadedBy: currentStaff?.name || 'Admin',
          createdAt: now,
          updatedAt: now,
        },
        processed.dataUrl
      );
      setItemForm((prev) => ({ ...prev, imageUrl: processed.thumbnailUrl }));
      showToast('Photo optimized & added to Media Library', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not process image.', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const paidRevenue = orders.filter((o) => o.status === 'paid').reduce((s, o) => s + o.total, 0);
  const lowStockCount = inventory.filter((i) => i.quantity <= i.minAlert).length;
  const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0);

  return (
    <div className="flex-1 flex flex-col lg:flex-row max-w-[1600px] w-full mx-auto w-full min-h-0">
      {/* Sidebar */}
      <aside className="lg:w-60 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D162B] p-3 flex lg:flex-col gap-1 overflow-x-auto no-print">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                active
                  ? 'btn-pos-gradient shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </aside>

      {/* Main Content */}
      <div className="flex-1 p-4 sm:p-6 overflow-y-auto space-y-6">
        {tab === 'overview' && (
          <div className="space-y-6">
            <h1 className="font-display text-2xl font-bold">Admin & Manager Overview</h1>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5">
                <div className="text-xs text-slate-500">Total Paid Revenue</div>
                <div className="font-mono-num text-2xl font-bold text-blue-600 dark:text-blue-400 mt-1">
                  {formatMoney(paidRevenue, settings.currency, settings.exchangeRate)}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {formatMoney(paidRevenue, settings.currency === 'USD' ? 'SLSH' : 'USD', settings.exchangeRate)}
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5">
                <div className="text-xs text-slate-500">Active Employees</div>
                <div className="font-mono-num text-2xl font-bold mt-1">{staff.filter((s) => s.active).length}</div>
              </div>
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5">
                <div className="text-xs text-slate-500">Low Stock Alerts</div>
                <div className={`font-mono-num text-2xl font-bold mt-1 ${lowStockCount > 0 ? 'text-rose-500' : 'text-emerald-500'}`}>
                  {lowStockCount}
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5">
                <div className="text-xs text-slate-500">Expenses Today</div>
                <div className="font-mono-num text-2xl font-bold text-amber-500 mt-1">
                  {formatMoney(totalExpenses, settings.currency, settings.exchangeRate)}
                </div>
              </div>
            </div>
            {state.customModules.some((m) => m.target === 'admin') && (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {state.customModules
                  .filter((m) => m.target === 'admin')
                  .map((mod) => (
                    <div
                      key={mod.id}
                      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-2"
                      style={{ borderTopWidth: 3, borderTopColor: mod.accentColor || '#2563EB' }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-display font-bold text-sm">{mod.title}</div>
                        <span className="text-[10px] uppercase font-bold text-slate-400">
                          {mod.kind.replace('_', ' ')}
                        </span>
                      </div>
                      {mod.valueText && (
                        <div className="font-mono-num text-xl font-extrabold">{mod.valueText}</div>
                      )}
                      <p className="text-xs text-slate-500">{mod.description}</p>
                      {mod.actionScreen && (
                        <button
                          type="button"
                          onClick={() => navigate(mod.actionScreen!)}
                          className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          Open Screen →
                        </button>
                      )}
                    </div>
                  ))}
              </div>
            )}
            <ReportsModule />
          </div>
        )}

        {tab === 'staff' && (
          <div className="space-y-6">
            <h1 className="font-display text-2xl font-bold">Staff Management & Permissions</h1>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newStaffName.trim() || newStaffPin.length < 4) {
                  showToast('Enter staff name and at least 4-digit PIN.', 'error');
                  return;
                }
                const initials = newStaffName
                  .trim()
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((p) => p[0]?.toUpperCase() || '')
                  .join('');
                await upsertStaff({
                  id: `st-${Date.now()}`,
                  name: newStaffName.trim(),
                  initials: initials || 'ST',
                  role: newStaffRole,
                  title: newStaffRole.charAt(0).toUpperCase() + newStaffRole.slice(1),
                  avatarColor: 'from-blue-600 to-indigo-600',
                  active: true,
                  online: false,
                  permissions: { ...DEFAULT_ROLE_PERMISSIONS[newStaffRole] },
                  newPin: newStaffPin,
                });
                setNewStaffName('');
                setNewStaffPin('');
              }}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 grid grid-cols-1 sm:grid-cols-4 gap-3 text-sm"
            >
              <input value={newStaffName} onChange={(e) => setNewStaffName(e.target.value)} placeholder="Employee full name" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900" />
              <select value={newStaffRole} onChange={(e) => setNewStaffRole(e.target.value as StaffRole)} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
                <option value="admin">Admin</option>
                <option value="manager">Manager</option>
                <option value="cashier">Cashier</option>
                <option value="waiter">Waiter</option>
                <option value="kitchen">Kitchen Staff</option>
                <option value="barista">Barista</option>
                <option value="inventory">Inventory Manager</option>
                <option value="accountant">Accountant</option>
                <option value="view_print">View & Print Only</option>
              </select>
              <input type="password" value={newStaffPin} onChange={(e) => setNewStaffPin(e.target.value)} placeholder="Individual PIN (4+ digits)" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900" />
              <button type="submit" className="btn-pos-gradient px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer">
                <Plus className="w-4 h-4" /> Add Employee
              </button>
            </form>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {staff.map((m: StaffMember) => (
                <div key={m.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${m.avatarColor} text-white font-bold text-sm flex items-center justify-center`}>
                        {m.initials}
                      </div>
                      <div>
                        <div className="font-bold text-sm">{m.name}</div>
                        <div className="text-xs text-slate-500 capitalize">{m.role} · {m.active ? 'Active' : 'Inactive'}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => upsertStaff({ ...m, active: !m.active, existingPinHash: m.pinHash })}
                        className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        {m.active ? 'Deactivate' : 'Activate'}
                      </button>
                      {m.role !== 'admin' && (
                        <button type="button" onClick={() => deleteStaff(m.id)} className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 text-[11px]">
                    {([
                      ['canTakeOrders', 'Orders'],
                      ['canProcessPayments', 'Payments'],
                      ['canApplyDiscounts', 'Discounts'],
                      ['canRefund', 'Refunds'],
                      ['canViewReports', 'Reports'],
                      ['canManageStock', 'Stock'],
                      ['canManageTables', 'Manage Tables'],
                      ['canCreateCustomers', 'Create Customers'],
                      ['canOverrideTableLock', 'Table Override'],
                    ] as const).map(([key, label]) => (
                      <label key={key} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-900 cursor-pointer">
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
          </div>
        )}

        {tab === 'menu' && (
          <div className="space-y-6">
            <h1 className="font-display text-2xl font-bold">Menu & Routing Management</h1>
            {/* Add Category */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 flex flex-wrap gap-3 text-sm">
              <input value={newCatName} onChange={(e) => setNewCatName(e.target.value)} placeholder="New category name..." className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900" />
              <select value={newCatStation} onChange={(e) => setNewCatStation(e.target.value as Station)} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
                <option value="kitchen">Route to Kitchen</option>
                <option value="barista">Route to Barista</option>
                <option value="bakery">Route to Bakery</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  if (!newCatName.trim()) return;
                  upsertCategory({ id: `cat-${Date.now()}`, name: newCatName.trim(), station: newCatStation, sortOrder: categories.length + 1 });
                  setNewCatName('');
                }}
                className="btn-pos-gradient px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
              >
                Add Category
              </button>
            </div>

            {/* Add Product */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-3 text-sm">
              <div className="font-bold">Add Menu Product</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <input value={itemForm.name} onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })} placeholder="Product name" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900" />
                <input type="number" step="0.25" value={itemForm.price} onChange={(e) => setItemForm({ ...itemForm, price: e.target.value })} placeholder="Price (USD)" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num" />
                <select value={itemForm.categoryId} onChange={(e) => setItemForm({ ...itemForm, categoryId: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <select value={itemForm.station} onChange={(e) => setItemForm({ ...itemForm, station: e.target.value as Station })} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
                  <option value="kitchen">Kitchen KDS</option>
                  <option value="barista">Barista KDS</option>
                  <option value="bakery">Bakery</option>
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <input value={itemForm.description} onChange={(e) => setItemForm({ ...itemForm, description: e.target.value })} placeholder="Short description..." className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900" />
                <label className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" /> Photo
                  <input type="file" accept=".jpg,.jpeg,.png,.webp,.svg,image/jpeg,image/png,image/webp,image/svg+xml" onChange={handleMenuPhotoUpload} className="hidden" />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    if (!itemForm.name.trim() || !itemForm.price) return;
                    const created: MenuItem = {
                      id: `m-${Date.now()}`,
                      name: itemForm.name.trim(),
                      categoryId: itemForm.categoryId || categories[0]?.id,
                      price: Number(itemForm.price),
                      station: itemForm.station,
                      imageUrl: itemForm.imageUrl || undefined,
                      accentGradient: 'from-blue-700 to-indigo-900',
                      description: itemForm.description,
                      available: true,
                      variants: [],
                      modifiers: [],
                      recipe: [],
                    };
                    upsertMenuItem(created);
                    setItemForm({ name: '', price: '', categoryId: categories[0]?.id || '', station: 'kitchen', description: '', imageUrl: '' });
                  }}
                  className="btn-pos-gradient px-5 py-2 rounded-xl text-xs font-bold cursor-pointer"
                >
                  Save Product
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {menu.map((item) => (
                <div key={item.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-4 flex items-center gap-3">
                  {item.imageUrl ? (
                    <img src={item.imageUrl} alt={item.name} className="w-16 h-16 rounded-xl object-cover shrink-0" />
                  ) : (
                    <div className={`w-16 h-16 rounded-xl bg-gradient-to-br ${item.accentGradient} shrink-0`} />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-sm truncate">{item.name}</div>
                    <div className="text-xs text-slate-500 capitalize">
                      {item.station} · {formatMoney(item.price, settings.currency, settings.exchangeRate)}
                    </div>
                    <div className="flex items-center gap-3 mt-1.5 text-xs">
                      <button
                        onClick={() => upsertMenuItem({ ...item, available: !item.available })}
                        className={`font-semibold cursor-pointer ${item.available ? 'text-emerald-500' : 'text-amber-500'}`}
                      >
                        {item.available ? 'Available' : 'Disabled'}
                      </button>
                      <button onClick={() => deleteMenuItem(item.id)} className="text-rose-500 font-semibold cursor-pointer">
                        Delete
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'inventory' && (
          <div className="space-y-6">
            <h1 className="font-display text-2xl font-bold">Inventory, Purchases & Suppliers</h1>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-3 text-xs">
                <div className="font-bold text-sm">Add Ingredient / Beverage Stock</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <input value={invName} onChange={(e) => setInvName(e.target.value)} placeholder="Name" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900" />
                  <input value={invUnit} onChange={(e) => setInvUnit(e.target.value)} placeholder="Unit (kg/L/pcs)" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900" />
                  <input type="number" value={invQty} onChange={(e) => setInvQty(e.target.value)} placeholder="Qty" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900" />
                  <input type="number" value={invAlert} onChange={(e) => setInvAlert(e.target.value)} placeholder="Low Alert" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900" />
                  <input type="number" step="0.1" value={invCost} onChange={(e) => setInvCost(e.target.value)} placeholder="Cost/unit" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900" />
                  <button
                    type="button"
                    onClick={() => {
                      if (!invName.trim()) return;
                      upsertInventoryItem({
                        id: `ing-${Date.now()}`,
                        name: invName.trim(),
                        unit: invUnit,
                        quantity: Number(invQty) || 0,
                        minAlert: Number(invAlert) || 0,
                        costPerUnit: Number(invCost) || 0,
                        category: 'General',
                        wastageTotal: 0,
                        updatedAt: new Date().toISOString(),
                      });
                      setInvName('');
                    }}
                    className="btn-pos-gradient rounded-lg font-bold cursor-pointer"
                  >
                    Add Stock
                  </button>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-3 text-xs">
                <div className="font-bold text-sm">Record Restock Purchase</div>
                <div className="flex flex-wrap gap-2">
                  <select value={purchaseItemId} onChange={(e) => setPurchaseItemId(e.target.value)} className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
                    {inventory.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                  </select>
                  <input type="number" value={purchaseQty} onChange={(e) => setPurchaseQty(e.target.value)} className="w-24 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num" />
                  <button
                    type="button"
                    onClick={() => {
                      const item = inventory.find((x) => x.id === purchaseItemId);
                      const qty = Number(purchaseQty) || 0;
                      if (!item || qty <= 0) return;
                      recordPurchase({
                        ingredientId: item.id,
                        ingredientName: item.name,
                        supplierName: suppliers[0]?.name || 'Direct',
                        qty,
                        unitCost: item.costPerUnit,
                        totalCost: qty * item.costPerUnit,
                        paymentMethod: 'Cash',
                      });
                    }}
                    className="btn-pos-gradient px-4 rounded-lg font-bold cursor-pointer"
                  >
                    Log Purchase
                  </button>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                    <th className="p-3.5">Ingredient</th>
                    <th className="p-3.5 text-right">Quantity</th>
                    <th className="p-3.5 text-right">Alert</th>
                    <th className="p-3.5 text-right">Wastage</th>
                    <th className="p-3.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {inventory.map((item) => (
                    <tr key={item.id}>
                      <td className="p-3.5 font-semibold">{item.name}</td>
                      <td className={`p-3.5 text-right font-mono-num font-bold ${item.quantity <= item.minAlert ? 'text-rose-500' : ''}`}>
                        {item.quantity} {item.unit} {item.quantity <= item.minAlert ? '(LOW)' : ''}
                      </td>
                      <td className="p-3.5 text-right font-mono-num">{item.minAlert} {item.unit}</td>
                      <td className="p-3.5 text-right font-mono-num">{item.wastageTotal} {item.unit}</td>
                      <td className="p-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => recordWastage(item.id, 1, 'Kitchen spoilage')}
                          className="text-amber-600 dark:text-amber-400 font-semibold hover:underline cursor-pointer"
                        >
                          -1 Wastage
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'customers' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h1 className="font-display text-2xl font-bold">Customers & Credit Accounts</h1>
              <button
                type="button"
                onClick={() => {
                  setStatementCustomerId(null);
                  setTab('credit_reports');
                }}
                className="px-4 py-2 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" /> Open Full Credit Reports
              </button>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 flex flex-wrap gap-3 text-xs">
              <input value={custName} onChange={(e) => setCustName(e.target.value)} placeholder="Customer full name" className="flex-1 min-w-[160px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900" />
              <input value={custPhone} onChange={(e) => setCustPhone(e.target.value)} placeholder="Phone" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900" />
              <input type="number" value={custLimit} onChange={(e) => setCustLimit(e.target.value)} placeholder="Credit limit ($)" className="w-32 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num" />
              <button
                type="button"
                onClick={() => {
                  const res = upsertCustomer({
                    id: `cust-${Date.now()}`,
                    name: custName.trim(),
                    phone: custPhone.trim(),
                    email: '',
                    address: '',
                    creditLimit: Number(custLimit) || 0,
                    balance: 0,
                    totalSpent: 0,
                    history: [],
                    createdAt: new Date().toISOString(),
                  });
                  if (!res.ok) {
                    showToast(res.error || 'Could not add customer.', 'error');
                    return;
                  }
                  setCustName('');
                  setCustPhone('');
                }}
                className="btn-pos-gradient px-4 py-2 rounded-xl font-bold cursor-pointer"
              >
                Add Customer
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {customers.map((c) => {
                const summary = computeCustomerCreditSummary(c, orders);
                const statusCls =
                  summary.status === 'paid'
                    ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70'
                    : summary.status === 'partial'
                    ? 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/70'
                    : 'text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/70';
                const statusLabel =
                  summary.status === 'paid' ? 'Paid' : summary.status === 'partial' ? 'Partially Paid' : 'Unpaid';
                return (
                  <div key={c.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-3 text-xs">
                    <div className="flex justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-base">{c.name}</span>
                          <span className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold ${statusCls}`}>
                            {statusLabel}
                          </span>
                        </div>
                        <div className="text-slate-500 mt-0.5">{c.phone}</div>
                      </div>
                      <div className="text-right">
                        <div className="text-slate-500">Outstanding</div>
                        <div className="font-mono-num text-lg font-bold text-amber-500">
                          {formatMoney(summary.remainingBalance, settings.currency, settings.exchangeRate)}
                        </div>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div>
                        <div className="text-[11px] text-slate-500">Original Credit</div>
                        <div className="font-mono-num font-semibold">{formatMoney(summary.originalCredit, settings.currency, settings.exchangeRate)}</div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">Total Paid</div>
                        <div className="font-mono-num font-semibold text-emerald-600 dark:text-emerald-400">{formatMoney(summary.totalPaid, settings.currency, settings.exchangeRate)}</div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">Credit Limit</div>
                        <div className="font-mono-num font-semibold">{formatMoney(c.creditLimit, settings.currency, settings.exchangeRate)}</div>
                      </div>
                    </div>
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setStatementCustomerId(c.id);
                          setTab('credit_reports');
                        }}
                        className="flex-1 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer inline-flex items-center justify-center gap-1.5"
                      >
                        <FileText className="w-3.5 h-3.5" /> Statement
                      </button>
                      <button
                        type="button"
                        disabled={summary.remainingBalance <= 0}
                        onClick={() => setPayingCustomer(c)}
                        className="flex-1 btn-pos-gradient py-2 rounded-xl font-bold cursor-pointer inline-flex items-center justify-center gap-1.5 disabled:opacity-45"
                      >
                        <CreditCard className="w-3.5 h-3.5" /> Collect Payment
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            {payingCustomer && (
              <RecordCreditPaymentModal
                customer={payingCustomer}
                onClose={() => setPayingCustomer(null)}
              />
            )}
          </div>
        )}

        {tab === 'credit_reports' && (
          <CustomerCreditReportsScreen
            key={statementCustomerId || 'all'}
            initialCustomerId={statementCustomerId}
          />
        )}

        {tab === 'reservations' && (
          <div className="space-y-6">
            <h1 className="font-display text-2xl font-bold">Table Reservations</h1>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
              <input value={resName} onChange={(e) => setResName(e.target.value)} placeholder="Guest Name" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900" />
              <input value={resPhone} onChange={(e) => setResPhone(e.target.value)} placeholder="Phone" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900" />
              <select value={resTableId} onChange={(e) => setResTableId(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
                {tables.map((t) => <option key={t.id} value={t.id}>{t.number} ({t.section})</option>)}
              </select>
              <input type="date" value={resDate} onChange={(e) => setResDate(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900" />
              <input type="time" value={resTime} onChange={(e) => setResTime(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900" />
              <button
                type="button"
                onClick={() => {
                  const tb = tables.find((x) => x.id === resTableId);
                  if (!resName.trim() || !tb) return;
                  const res = upsertReservation({
                    customerName: resName.trim(),
                    phone: resPhone,
                    tableId: tb.id,
                    tableNumber: tb.number,
                    date: resDate,
                    time: resTime,
                    guests: Number(resGuests) || 2,
                    status: 'confirmed',
                    notes: '',
                  });
                  if (!res.ok) showToast(res.error || 'Booking conflict', 'error');
                  else {
                    setResName('');
                    setResPhone('');
                    setResGuests('4');
                  }
                }}
                className="btn-pos-gradient rounded-xl font-bold py-2 cursor-pointer"
              >
                Book Table
              </button>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                    <th className="p-3.5">Guest</th>
                    <th className="p-3.5">Table</th>
                    <th className="p-3.5">Date & Time</th>
                    <th className="p-3.5">Status</th>
                    <th className="p-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {reservations.map((r) => (
                    <tr key={r.id}>
                      <td className="p-3.5 font-semibold">{r.customerName} <span className="text-slate-400">({r.phone})</span></td>
                      <td className="p-3.5 font-bold">{r.tableNumber}</td>
                      <td className="p-3.5 font-mono-num">{r.date} {r.time}</td>
                      <td className="p-3.5 capitalize">{r.status}</td>
                      <td className="p-3.5 text-right space-x-2">
                        <button onClick={() => updateReservationStatus(r.id, 'seated')} className="text-emerald-500 font-semibold cursor-pointer">Seat</button>
                        <button onClick={() => updateReservationStatus(r.id, 'cancelled')} className="text-rose-500 font-semibold cursor-pointer">Cancel</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'expenses' && (
          <div className="space-y-6">
            <h1 className="font-display text-2xl font-bold">Expenses & Purchases</h1>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
              <select value={expCat} onChange={(e) => setExpCat(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
                <option value="Utilities">Utilities</option>
                <option value="Fresh Produce">Fresh Produce</option>
                <option value="Packaging">Packaging</option>
                <option value="Salaries">Salaries</option>
                <option value="Maintenance">Maintenance</option>
              </select>
              <input value={expDesc} onChange={(e) => setExpDesc(e.target.value)} placeholder="Description" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900" />
              <input type="number" step="0.5" value={expAmt} onChange={(e) => setExpAmt(e.target.value)} placeholder="Amount (USD)" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num" />
              <select value={expMethod} onChange={(e) => setExpMethod(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
                <option value="Cash">Cash</option>
                <option value="Zaad">Zaad</option>
                <option value="eDahab">eDahab</option>
                <option value="Card">Card</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  if (!expDesc.trim() || !expAmt) return;
                  addExpense({
                    category: expCat,
                    description: expDesc.trim(),
                    amount: Number(expAmt),
                    paymentMethod: expMethod,
                    receiptRef: `RCP-${Math.floor(100 + Math.random() * 900)}`,
                    date: new Date().toISOString().slice(0, 10),
                  });
                  setExpDesc('');
                  setExpAmt('');
                }}
                className="btn-pos-gradient rounded-xl font-bold py-2 cursor-pointer"
              >
                Add Expense
              </button>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                    <th className="p-3.5">Date</th>
                    <th className="p-3.5">Category</th>
                    <th className="p-3.5">Description</th>
                    <th className="p-3.5">Method</th>
                    <th className="p-3.5 text-right">Amount</th>
                    <th className="p-3.5 text-right">Delete</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {expenses.map((ex) => (
                    <tr key={ex.id}>
                      <td className="p-3.5 font-mono-num">{ex.date}</td>
                      <td className="p-3.5 font-semibold">{ex.category}</td>
                      <td className="p-3.5">{ex.description}</td>
                      <td className="p-3.5">{ex.paymentMethod}</td>
                      <td className="p-3.5 text-right font-mono-num font-bold text-rose-500">{formatMoney(ex.amount, settings.currency, settings.exchangeRate)}</td>
                      <td className="p-3.5 text-right">
                        <button onClick={() => deleteExpense(ex.id)} className="text-rose-500 cursor-pointer"><Trash2 className="w-4 h-4 inline" /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'tables' && <div className="-m-4 sm:-m-6"><TableManagementScreen /></div>}
        {tab === 'reports' && (
          <ReportsModule
            onOpenCreditReports={() => {
              setStatementCustomerId(null);
              setTab('credit_reports');
            }}
          />
        )}
        {tab === 'media' && <MediaManagerModule />}
        {tab === 'languages' && isAdmin && <LanguageSettingsModule />}
        {tab === 'ai_builder' && <AIAppBuilderModule />}
        {tab === 'update_center' && <UpdateCenterModule />}
        {tab === 'settings' && <SettingsModule />}
      </div>
    </div>
  );
};
