import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  ChevronDown,
  ChevronUp,
  Clock,
  Cloud,
  CreditCard,
  Edit3,
  Flame,
  FolderKanban,
  History,
  Lock,
  LogOut,
  MapPin,
  Merge,
  Plus,
  Printer,
  Search,
  Sparkles,
  Split,
  Trash2,
  User,
  UserCheck,
  Users,
  UtensilsCrossed,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { useOnlineStatus } from '../../lib/usePWAInstall';
import {
  DEFAULT_TABLE_SECTIONS,
  formatElapsed,
  formatMoney,
  Order,
  RestaurantTable,
  TableSection,
  TableStatus,
} from '../../types/pos';
import { PaymentModal } from '../common/PaymentModal';

const STATUS_META: Record<
  TableStatus,
  {
    label: string;
    dot: string;
    border: string;
    bg: string;
    badgeBg: string;
    badgeText: string;
    accentText: string;
  }
> = {
  available: {
    label: 'AVAILABLE',
    dot: 'bg-emerald-500',
    border: 'border-emerald-300/90 dark:border-emerald-800/80 hover:border-emerald-500',
    bg: 'bg-white dark:bg-[#101A2F]',
    badgeBg: 'bg-emerald-50 dark:bg-emerald-950/60',
    badgeText: 'text-emerald-700 dark:text-emerald-300',
    accentText: 'text-emerald-600 dark:text-emerald-400',
  },
  occupied: {
    label: 'OCCUPIED',
    dot: 'bg-orange-500',
    border: 'border-orange-300/90 dark:border-orange-800/80 hover:border-orange-500',
    bg: 'bg-orange-50/45 dark:bg-orange-950/20',
    badgeBg: 'bg-orange-100/80 dark:bg-orange-950/60',
    badgeText: 'text-orange-700 dark:text-orange-300',
    accentText: 'text-orange-600 dark:text-orange-400',
  },
  reserved: {
    label: 'RESERVED',
    dot: 'bg-rose-500',
    border: 'border-rose-300/90 dark:border-rose-800/80 hover:border-rose-500',
    bg: 'bg-rose-50/40 dark:bg-rose-950/20',
    badgeBg: 'bg-rose-100/80 dark:bg-rose-950/60',
    badgeText: 'text-rose-700 dark:text-rose-300',
    accentText: 'text-rose-600 dark:text-rose-400',
  },
  cleaning: {
    label: 'CLEANING',
    dot: 'bg-slate-400',
    border: 'border-slate-300 dark:border-slate-700 hover:border-slate-400',
    bg: 'bg-slate-50/80 dark:bg-slate-900/50',
    badgeBg: 'bg-slate-200/75 dark:bg-slate-800',
    badgeText: 'text-slate-600 dark:text-slate-300',
    accentText: 'text-slate-600 dark:text-slate-400',
  },
};

function getKitchenStatusChip(ordersList: Order[]): { label: string; cls: string } | null {
  if (ordersList.length === 0) return null;
  const statuses = ordersList.map((o) => o.status);
  if (statuses.some((s) => s === 'ready')) {
    return {
      label: 'Ready',
      cls: 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300',
    };
  }
  if (statuses.some((s) => s === 'in_progress')) {
    return {
      label: 'Cooking',
      cls: 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300',
    };
  }
  if (statuses.some((s) => s === 'pending')) {
    return {
      label: 'Pending',
      cls: 'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300',
    };
  }
  if (statuses.some((s) => s === 'served')) {
    return {
      label: 'Served',
      cls: 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300',
    };
  }
  return null;
}

type TopFilter = 'all' | 'mine' | TableStatus;

export const TableManagementScreen: React.FC = () => {
  const {
    state,
    currentStaff,
    cloudSyncActive,
    setSelectedTableId,
    navigate,
    upsertTable,
    deleteTable,
    addTableSection,
    renameTableSection,
    deleteTableSection,
    setTableStatus,
    assignWaiterToTable,
    transferTable,
    mergeTables,
    splitTable,
    issueReceipt,
    logoutStaff,
    showToast,
  } = usePOS();
  const { settings, tables, orders, staff, auditLogs, tableSections } = state;
  const isOnline = useOnlineStatus();

  // Live clock for top header date/time & elapsed order times
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  const tick = Math.floor(now.getTime() / 30000);

  const [section, setSection] = useState<'All' | TableSection>('All');
  const [topFilter, setTopFilter] = useState<TopFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Clicking any compact card opens the Table Details Modal
  const [detailTableId, setDetailTableId] = useState<string | null>(null);
  const detailTable = useMemo(
    () => (detailTableId ? tables.find((t) => t.id === detailTableId) || null : null),
    [detailTableId, tables]
  );

  // Add / Edit Table Modal
  const [editModal, setEditModal] = useState<{ mode: 'add' | 'edit'; table: RestaurantTable } | null>(null);
  const [customSectionInput, setCustomSectionInput] = useState('');
  const [addingCustomSection, setAddingCustomSection] = useState(false);
  const [formError, setFormError] = useState('');

  // Manage Sections Modal (Admin / Manager)
  const [sectionsModalOpen, setSectionsModalOpen] = useState(false);
  const [newSectionName, setNewSectionName] = useState('');
  const [renamingSection, setRenamingSection] = useState<{ oldName: string; nextName: string } | null>(null);
  const [sectionError, setSectionError] = useState('');

  // Delete confirmation & occupied protection modal
  const [deleteTarget, setDeleteTarget] = useState<{
    table: RestaurantTable;
    unpaidOrder?: Order;
    blocked: boolean;
  } | null>(null);

  // Action modal (Assign / Transfer / Merge / History)
  const [actionModal, setActionModal] = useState<{
    mode: 'transfer' | 'merge' | 'assign' | 'history';
    table: RestaurantTable;
  } | null>(null);
  const [targetTableId, setTargetTableId] = useState('');
  const [targetWaiterId, setTargetWaiterId] = useState('');

  // In-table direct payment modal
  const [payTable, setPayTable] = useState<RestaurantTable | null>(null);

  // Collapsible audit log
  const [auditOpen, setAuditOpen] = useState(false);

  const canManageTables =
    currentStaff?.role === 'admin' ||
    currentStaff?.role === 'manager' ||
    Boolean(currentStaff?.permissions.canManageTables);

  const canProcessPayments =
    currentStaff?.role === 'admin' ||
    currentStaff?.role === 'manager' ||
    Boolean(currentStaff?.permissions.canProcessPayments);

  const canPrintBill =
    currentStaff?.role === 'admin' ||
    currentStaff?.role === 'manager' ||
    currentStaff?.role === 'cashier' ||
    Boolean(currentStaff?.permissions.canPrint);

  const waiters = useMemo(
    () => staff.filter((s) => s.active && ['waiter', 'manager', 'admin', 'cashier'].includes(s.role)),
    [staff]
  );

  // Build ordered list of sections from state.tableSections + defaults + any custom sections on tables
  const sections = useMemo(() => {
    const set = new Set<string>(
      tableSections && tableSections.length > 0 ? tableSections : [...DEFAULT_TABLE_SECTIONS]
    );
    for (const tb of tables) {
      if (tb.section?.trim()) set.add(tb.section.trim());
    }
    return Array.from(set);
  }, [tableSections, tables]);

  const getUnpaidOrders = (tb: RestaurantTable): Order[] =>
    orders.filter(
      (o) =>
        (o.id === tb.currentOrderId || o.tableId === tb.id || o.tableNumber === tb.number) &&
        !['paid', 'cancelled', 'refunded'].includes(o.status)
    );

  const isMyTable = (tb: RestaurantTable): boolean => {
    if (!currentStaff) return false;
    if (tb.assignedWaiterId === currentStaff.id) return true;
    return getUnpaidOrders(tb).some((o) => o.waiterId === currentStaff.id);
  };

  // Derive effective status: never show an empty unassigned table without unpaid orders as occupied unless explicitly reserved/cleaning
  const getEffectiveStatus = (tb: RestaurantTable): TableStatus => {
    const unpaid = getUnpaidOrders(tb);
    if (unpaid.length > 0) return 'occupied';
    if (tb.status === 'occupied') return 'available';
    return tb.status;
  };

  const counts = useMemo(
    () => ({
      all: tables.length,
      mine: tables.filter((tb) => isMyTable(tb)).length,
      available: tables.filter((tb) => getEffectiveStatus(tb) === 'available').length,
      occupied: tables.filter((tb) => getEffectiveStatus(tb) === 'occupied').length,
      reserved: tables.filter((tb) => getEffectiveStatus(tb) === 'reserved').length,
      cleaning: tables.filter((tb) => getEffectiveStatus(tb) === 'cleaning').length,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tables, orders, currentStaff?.id]
  );

  const sectionCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const tb of tables) {
      map[tb.section] = (map[tb.section] || 0) + 1;
    }
    return map;
  }, [tables]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tables.filter((tb) => {
      if (section !== 'All' && tb.section !== section) return false;
      const effStatus = getEffectiveStatus(tb);
      if (topFilter === 'mine' && !isMyTable(tb)) return false;
      if (topFilter !== 'all' && topFilter !== 'mine' && effStatus !== topFilter) return false;
      if (q) {
        const hay = `${tb.number} ${tb.name || ''} ${tb.section} ${tb.assignedWaiterName || ''} ${tb.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tables, orders, section, topFilter, searchQuery, currentStaff?.id]);

  const tableAuditLogs = useMemo(
    () => auditLogs.filter((l) => l.module === 'Tables').slice(0, 12),
    [auditLogs]
  );

  const openTableInPOS = (tb: RestaurantTable) => {
    const lockedByOther =
      tb.assignedWaiterId &&
      tb.assignedWaiterId !== currentStaff?.id &&
      !currentStaff?.permissions.canOverrideTableLock;
    if (lockedByOther) {
      showToast(`Table ${tb.number} is assigned to ${tb.assignedWaiterName}. Ask Admin to override.`, 'error');
      return;
    }
    setDetailTableId(null);
    setSelectedTableId(tb.id);
    navigate('pos');
  };

  const openAddModal = () => {
    const nextIdx = tables.length + 1;
    const existingNums = new Set(tables.map((x) => x.number.toLowerCase()));
    let num = `T-${String(nextIdx).padStart(2, '0')}`;
    let counter = nextIdx;
    while (existingNums.has(num.toLowerCase())) {
      counter += 1;
      num = `T-${String(counter).padStart(2, '0')}`;
    }
    setFormError('');
    setAddingCustomSection(false);
    setCustomSectionInput('');
    setEditModal({
      mode: 'add',
      table: {
        id: `t-${Date.now()}`,
        number: num,
        name: '',
        section: section === 'All' ? sections[0] || 'Indoor' : section,
        seats: 4,
        status: 'available',
        assignedWaiterId: null,
        assignedWaiterName: null,
        currentOrderId: null,
        mergedWith: [],
        openedAt: null,
        notes: '',
      },
    });
  };

  const openEditModal = (tb: RestaurantTable) => {
    setFormError('');
    setAddingCustomSection(false);
    setCustomSectionInput('');
    setEditModal({
      mode: 'edit',
      table: { ...tb, name: tb.name || '', notes: tb.notes || '' },
    });
  };

  const handleSaveTable = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editModal) return;
    setFormError('');

    const finalSection = addingCustomSection ? customSectionInput.trim() : editModal.table.section.trim();
    if (!editModal.table.number.trim()) {
      setFormError('Please enter a table number.');
      return;
    }
    if (!finalSection) {
      setFormError('Please select or enter a section / area.');
      return;
    }

    // Do not mark a table occupied unless an order has actually been submitted
    const hasSubmittedOrder = editModal.mode === 'edit' && getUnpaidOrders(editModal.table).length > 0;
    const requestedStatus = editModal.table.status;
    const safeStatus: TableStatus =
      requestedStatus === 'occupied' && !hasSubmittedOrder ? 'available' : requestedStatus;

    if (addingCustomSection && finalSection && !sections.includes(finalSection)) {
      addTableSection(finalSection);
    }

    const assignedWaiter = editModal.table.assignedWaiterId
      ? waiters.find((w) => w.id === editModal.table.assignedWaiterId) || null
      : null;

    const payload: RestaurantTable = {
      ...editModal.table,
      number: editModal.table.number.trim(),
      name: (editModal.table.name || '').trim(),
      section: finalSection,
      seats: Math.max(1, Math.min(50, Number(editModal.table.seats) || 4)),
      status: safeStatus,
      assignedWaiterId: assignedWaiter?.id ?? null,
      assignedWaiterName: assignedWaiter?.name ?? null,
      notes: (editModal.table.notes || '').trim(),
    };

    const res = upsertTable(payload);
    if (!res.ok) {
      setFormError(res.error || 'Could not save table.');
      showToast(res.error || 'Could not save table.', 'error');
      return;
    }

    showToast(
      editModal.mode === 'add'
        ? `Added table ${payload.number} in ${payload.section}`
        : `Updated table ${payload.number}`,
      'success'
    );
    setEditModal(null);
    setAddingCustomSection(false);
    setCustomSectionInput('');
  };

  const handleRequestDelete = (tb: RestaurantTable) => {
    const unpaid = getUnpaidOrders(tb);
    const unpaidOrder = unpaid.find((o) => !o.isExtraOrder) || unpaid[0];
    const blocked = getEffectiveStatus(tb) === 'occupied' || Boolean(unpaidOrder);
    setDeleteTarget({ table: tb, unpaidOrder, blocked });
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    const res = deleteTable(deleteTarget.table.id);
    if (!res.ok) {
      showToast(res.error || 'Unable to delete table.', 'error');
      return;
    }
    showToast(`Deleted table ${deleteTarget.table.number}`, 'success');
    setDeleteTarget(null);
    if (detailTableId === deleteTarget.table.id) setDetailTableId(null);
  };

  // Compact top filter pills
  const filterItems: { id: TopFilter; label: string; count: number; dot?: string }[] = [
    { id: 'all', label: 'ALL TABLES', count: counts.all },
    { id: 'mine', label: 'MY TABLES', count: counts.mine, dot: 'bg-blue-500' },
    { id: 'available', label: 'AVAILABLE', count: counts.available, dot: 'bg-emerald-500' },
    { id: 'occupied', label: 'OCCUPIED', count: counts.occupied, dot: 'bg-orange-500' },
    { id: 'reserved', label: 'RESERVED', count: counts.reserved, dot: 'bg-rose-500' },
    { id: 'cleaning', label: 'CLEANING', count: counts.cleaning, dot: 'bg-slate-400' },
  ];

  // Ensure elapsed time uses tick dependency cleanly
  const elapsedFor = (iso: string | null) => {
    void tick;
    return formatElapsed(iso);
  };

  return (
    <div className="flex-1 w-full bg-[#F4F6FA] dark:bg-[#080E1E] text-slate-900 dark:text-slate-100">
      <div className="max-w-[1680px] w-full mx-auto px-2.5 sm:px-4 py-3 space-y-2.5">
        {/* Logged-in User Session Bar (Current authenticated user — separate from table waiters) */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900 text-white border border-slate-800 rounded-xl px-3.5 py-2 shadow-sm">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <div
                className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold text-white shrink-0"
                style={{ backgroundColor: currentStaff?.avatarColor || '#4F46E5' }}
              >
                {currentStaff?.initials || (currentStaff?.name ? currentStaff.name.slice(0, 2).toUpperCase() : '?')}
              </div>
              <div className="min-w-0 leading-tight">
                <div className="text-xs sm:text-sm font-bold text-white truncate">
                  {currentStaff?.name || 'Not Signed In'}
                </div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-blue-300 truncate">
                  {currentStaff?.title || currentStaff?.role || 'Guest'}
                </div>
              </div>
            </div>

            <span className="hidden sm:inline-block h-5 w-px bg-slate-700" aria-hidden="true" />

            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                isOnline
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                  : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
              }`}
            >
              {isOnline ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
              <span>{isOnline ? 'Online' : 'Offline'}</span>
            </span>

            <span className="hidden md:inline-flex items-center gap-1.5 text-[11px] font-mono-num text-slate-300">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              <span>
                {now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                {' · '}
                {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </span>
            </span>
          </div>

          <button
            type="button"
            onClick={logoutStaff}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-violet-600 text-[11px] font-bold text-white border border-slate-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Switch User</span>
          </button>
        </div>

        {/* Compact Top Bar: Title, Sync, Search, Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-[#111C35] border border-slate-200/90 dark:border-slate-800 rounded-xl px-3 py-2.5 shadow-sm">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="font-display text-base sm:text-lg font-bold tracking-tight whitespace-nowrap">
              Floor Tables
            </h1>
            <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800/80 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
              <Cloud className="w-3 h-3 text-emerald-500" />
              {cloudSyncActive ? 'Live Sync' : 'Local Sync'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 flex-1 sm:flex-initial justify-end">
            <div className="relative flex-1 sm:flex-initial sm:w-52 min-w-[140px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search table, waiter..."
                className="w-full pl-7 pr-6 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs focus:outline-none focus:border-blue-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {canManageTables && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setSectionError('');
                    setSectionsModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-bold cursor-pointer whitespace-nowrap"
                >
                  <FolderKanban className="w-3.5 h-3.5" />
                  <span>Sections</span>
                </button>
                <button
                  type="button"
                  onClick={openAddModal}
                  className="btn-pos-gradient inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer whitespace-nowrap shadow-sm"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Table</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Compact Status Filters + Counts */}
        <div className="flex flex-wrap items-center gap-1.5">
          {filterItems.map((item) => {
            const active = topFilter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTopFilter(item.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold tracking-tight transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 dark:bg-blue-600 text-white border-slate-900 dark:border-blue-500 shadow-sm'
                    : 'bg-white dark:bg-[#111C35] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-slate-400'
                }`}
              >
                {item.dot && <span className={`w-2 h-2 rounded-full shrink-0 ${item.dot}`} />}
                <span>{item.label}</span>
                <span
                  className={`font-mono-num text-[10px] px-1.5 py-0.2 rounded ${
                    active
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {item.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Compact Section / Area Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
          <button
            type="button"
            onClick={() => setSection('All')}
            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
              section === 'All'
                ? 'bg-blue-600 text-white'
                : 'bg-white dark:bg-[#111C35] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            All Areas ({tables.length})
          </button>
          {sections.map((sec) => (
            <button
              key={sec}
              type="button"
              onClick={() => setSection(sec)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                section === sec
                  ? 'bg-blue-600 text-white'
                  : 'bg-white dark:bg-[#111C35] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {sec} ({sectionCounts[sec] || 0})
            </button>
          ))}
        </div>

        {/* DENSE COMPACT MULTI-COLUMN GRID (6 columns on large screens, 2 on mobile) */}
        {filtered.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111C35] p-8 text-center space-y-2">
            <MapPin className="w-6 h-6 text-slate-400 mx-auto" />
            <div className="text-sm font-bold">No matching tables</div>
            <p className="text-xs text-slate-500">
              Try another status filter or section{canManageTables ? ', or add a new table.' : '.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-2.5">
            {filtered.map((tb) => {
              const effStatus = getEffectiveStatus(tb);
              const meta = STATUS_META[effStatus];
              const unpaidOrders = getUnpaidOrders(tb);
              const primaryOrder = unpaidOrders.find((o) => !o.isExtraOrder) || unpaidOrders[0];
              const extraCount = unpaidOrders.filter((o) => o.isExtraOrder).length;
              const itemCount = unpaidOrders.reduce(
                (sum, o) => sum + o.items.reduce((s, it) => s + it.qty, 0),
                0
              );
              const totalDue = unpaidOrders.reduce(
                (sum, o) => sum + Math.max(0, o.total - o.paidAmount),
                0
              );
              const guestCount = primaryOrder?.partySize || tb.seats;
              const kitchenChip = getKitchenStatusChip(unpaidOrders);
              const lockedByOther =
                Boolean(tb.assignedWaiterId) &&
                tb.assignedWaiterId !== currentStaff?.id &&
                !currentStaff?.permissions.canOverrideTableLock;

              return (
                <button
                  key={tb.id}
                  type="button"
                  onClick={() => setDetailTableId(tb.id)}
                  className={`group text-left rounded-xl border p-2.5 flex flex-col justify-between gap-2 min-h-[126px] transition-all shadow-[0_1px_4px_rgba(15,23,42,0.06)] hover:shadow-md cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${meta.border} ${meta.bg}`}
                >
                  {/* Row 1: Table # + Status Dot */}
                  <div className="flex items-start justify-between gap-1">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1 flex-wrap">
                        <span className="font-mono-num text-[15px] font-extrabold leading-none text-slate-900 dark:text-white">
                          {tb.number}
                        </span>
                        {tb.mergedWith.length > 0 && (
                          <span className="text-[9px] font-bold text-blue-600 dark:text-blue-400">
                            +{tb.mergedWith.join(',')}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5 leading-tight">
                        {tb.section}
                      </div>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8.5px] font-extrabold tracking-wide shrink-0 ${meta.badgeBg} ${meta.badgeText}`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                      {meta.label}
                    </span>
                  </div>

                  {/* Row 2: Guests · Waiter · Items */}
                  <div className="space-y-1 text-[10.5px] leading-tight">
                    <div className="flex items-center justify-between gap-1 text-slate-600 dark:text-slate-300">
                      <span className="inline-flex items-center gap-1 truncate min-w-0">
                        {lockedByOther ? (
                          <Lock className="w-2.5 h-2.5 text-orange-500 shrink-0" />
                        ) : (
                          <User className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                        )}
                        <span className="truncate font-medium">
                          {tb.assignedWaiterName ? tb.assignedWaiterName.split(' ')[0] : 'Unassigned'}
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-0.5 font-mono-num font-semibold shrink-0">
                        <Users className="w-2.5 h-2.5 text-slate-400" />
                        {guestCount}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-1">
                      <span className="inline-flex items-center gap-0.5 text-slate-500 dark:text-slate-400 font-mono-num">
                        <UtensilsCrossed className="w-2.5 h-2.5 shrink-0" />
                        {itemCount > 0 ? `${itemCount} item${itemCount === 1 ? '' : 's'}` : '0 items'}
                      </span>
                      {primaryOrder ? (
                        <span className="inline-flex items-center gap-0.5 text-slate-500 dark:text-slate-400 font-mono-num">
                          <Clock className="w-2.5 h-2.5 shrink-0" />
                          {elapsedFor(tb.openedAt || primaryOrder.createdAt)}
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-400 font-mono-num">—</span>
                      )}
                    </div>
                  </div>

                  {/* Row 3: Total + Kitchen Status */}
                  <div className="pt-1.5 border-t border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-1">
                    <span
                      className={`font-mono-num text-[12px] font-extrabold leading-none ${
                        totalDue > 0 ? meta.accentText : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {totalDue > 0
                        ? formatMoney(totalDue, settings.currency, settings.exchangeRate)
                        : '$0.00'}
                    </span>

                    <div className="flex items-center gap-1 shrink-0">
                      {extraCount > 0 && (
                        <span className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded bg-rose-600 text-white text-[8.5px] font-extrabold">
                          <Flame className="w-2.5 h-2.5" />+{extraCount}
                        </span>
                      )}
                      {kitchenChip ? (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-bold leading-none ${kitchenChip.cls}`}
                        >
                          {kitchenChip.label}
                        </span>
                      ) : (
                        <span className="text-[9px] text-slate-400 font-medium">
                          {effStatus === 'available' ? 'Ready' : effStatus === 'cleaning' ? 'Clean' : 'Hold'}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Compact Collapsible Table Activity Log */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] overflow-hidden">
          <button
            type="button"
            onClick={() => setAuditOpen((v) => !v)}
            className="w-full px-3.5 py-2 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5 text-xs font-bold">
              <History className="w-3.5 h-3.5 text-blue-500" />
              Table Activity Log
              <span className="font-mono-num text-[11px] font-normal text-slate-500">
                ({tableAuditLogs.length})
              </span>
            </span>
            {auditOpen ? (
              <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            )}
          </button>
          {auditOpen && (
            <div className="border-t border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800/70 max-h-56 overflow-y-auto text-[11px]">
              {tableAuditLogs.length === 0 ? (
                <div className="p-4 text-center text-slate-500">No table changes logged yet.</div>
              ) : (
                tableAuditLogs.map((log) => (
                  <div key={log.id} className="px-3.5 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0 truncate">
                      <span className="font-semibold">{log.action}</span>{' '}
                      <span className="text-slate-500">· {log.details}</span>
                    </div>
                    <span className="font-mono-num text-[10px] text-slate-400 shrink-0">
                      {new Date(log.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* ================= TABLE DETAILS MODAL (Opened by clicking any compact card) ================= */}
      {detailTable && (() => {
        const effStatus = getEffectiveStatus(detailTable);
        const meta = STATUS_META[effStatus];
        const unpaidOrders = getUnpaidOrders(detailTable);
        const primaryOrder = unpaidOrders.find((o) => !o.isExtraOrder) || unpaidOrders[0];
        const totalDue = unpaidOrders.reduce((s, o) => s + Math.max(0, o.total - o.paidAmount), 0);
        const itemCount = unpaidOrders.reduce((s, o) => s + o.items.reduce((a, it) => a + it.qty, 0), 0);
        const lockedByOther =
          Boolean(detailTable.assignedWaiterId) &&
          detailTable.assignedWaiterId !== currentStaff?.id &&
          !currentStaff?.permissions.canOverrideTableLock;

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-3 sm:p-4">
            <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
              {/* Header */}
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-display text-xl font-bold font-mono-num">
                      {detailTable.number}
                    </h3>
                    {detailTable.name && (
                      <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                        · {detailTable.name}
                      </span>
                    )}
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold ${meta.badgeBg} ${meta.badgeText}`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                      {meta.label}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 flex items-center gap-2 flex-wrap">
                    <span>{detailTable.section}</span>
                    <span>·</span>
                    <span>{primaryOrder?.partySize || detailTable.seats} guests</span>
                    <span>·</span>
                    <span>Waiter: {detailTable.assignedWaiterName || 'Unassigned'}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailTableId(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Body */}
              <div className="p-5 overflow-y-auto space-y-4 text-xs">
                {unpaidOrders.length > 0 ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between font-bold text-slate-700 dark:text-slate-200">
                      <span>Open Orders ({unpaidOrders.length}) · {itemCount} items</span>
                      <span className="font-mono-num text-sm text-orange-600 dark:text-orange-400">
                        {formatMoney(totalDue, settings.currency, settings.exchangeRate)} Due
                      </span>
                    </div>
                    <div className="space-y-2 max-h-48 overflow-y-auto">
                      {unpaidOrders.map((ord) => (
                        <div
                          key={ord.id}
                          className={`rounded-xl border p-3 space-y-1.5 ${
                            ord.isExtraOrder
                              ? 'border-rose-300 dark:border-rose-800 bg-rose-50/60 dark:bg-rose-950/25'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono-num font-bold flex items-center gap-1.5">
                              {ord.orderNumber}
                              {ord.isExtraOrder && (
                                <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-bold uppercase">
                                  EXTRA · HIGH
                                </span>
                              )}
                            </span>
                            <span className="font-mono-num font-bold">
                              {formatMoney(Math.max(0, ord.total - ord.paidAmount), settings.currency, settings.exchangeRate)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-slate-500">
                            <span className="capitalize">
                              {ord.items.length} line(s) · {ord.status.replace('_', ' ')}
                            </span>
                            <span className="font-mono-num">
                              {elapsedFor(ord.createdAt)} ago
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-4 text-center text-slate-500">
                    No active submitted order on this table. Opening the POS will not mark it occupied until an order is actually sent to the kitchen.
                  </div>
                )}

                {/* Primary Buttons */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {unpaidOrders.length > 0 && canPrintBill && (
                    <button
                      type="button"
                      onClick={() => {
                        const cust = primaryOrder?.customerId
                          ? state.customers.find((c) => c.id === primaryOrder.customerId) || null
                          : null;
                        issueReceipt(unpaidOrders, {
                          customer: cust,
                          table: detailTable,
                          billType: 'preliminary',
                          persistHistory: true,
                          openModal: true,
                          autoPrint: true,
                        });
                      }}
                      className="py-3 rounded-xl border-2 border-amber-500/70 bg-amber-50 dark:bg-amber-950/35 hover:bg-amber-100 dark:hover:bg-amber-950/55 text-amber-800 dark:text-amber-200 font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Printer className="w-4 h-4" />
                      <span>PRINT BILL</span>
                    </button>
                  )}
                  {unpaidOrders.length > 0 && canProcessPayments && (
                    <button
                      type="button"
                      onClick={() => {
                        setPayTable(detailTable);
                        setDetailTableId(null);
                      }}
                      className="py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <CreditCard className="w-4 h-4" />
                      <span>PAY / PAYMENT</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openTableInPOS(detailTable)}
                    className={`py-3 rounded-xl font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                      lockedByOther
                        ? 'bg-slate-200 dark:bg-slate-800 text-slate-500 cursor-not-allowed'
                        : 'btn-pos-gradient'
                    } ${unpaidOrders.length > 0 && (canProcessPayments || canPrintBill) ? 'sm:col-span-2' : 'sm:col-span-2'}`}
                  >
                    <UtensilsCrossed className="w-4 h-4" />
                    <span>
                      {lockedByOther
                        ? `Locked (${detailTable.assignedWaiterName})`
                        : unpaidOrders.length > 0
                        ? 'Open Order / Add Extra'
                        : 'Start Order in POS'}
                    </span>
                  </button>
                </div>

                {/* Operational Actions */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setActionModal({ mode: 'assign', table: detailTable });
                      setTargetWaiterId(detailTable.assignedWaiterId || '');
                    }}
                    className="py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <UserCheck className="w-3.5 h-3.5" /> Waiter
                  </button>
                  {unpaidOrders.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setActionModal({ mode: 'transfer', table: detailTable });
                        setTargetTableId('');
                      }}
                      className="py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5" /> Transfer
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setActionModal({ mode: 'merge', table: detailTable });
                      setTargetTableId('');
                    }}
                    className="py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Merge className="w-3.5 h-3.5" /> Merge
                  </button>
                  {detailTable.mergedWith.length > 0 && (
                    <button
                      type="button"
                      onClick={() => splitTable(detailTable.id)}
                      className="py-2 rounded-xl border border-blue-300 dark:border-blue-800 text-blue-600 dark:text-blue-400 font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Split className="w-3.5 h-3.5" /> Split
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActionModal({ mode: 'history', table: detailTable })}
                    className="py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <History className="w-3.5 h-3.5" /> History
                  </button>
                  {unpaidOrders.length === 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const next: TableStatus = effStatus === 'available' ? 'reserved' : 'available';
                        setTableStatus(detailTable.id, next);
                      }}
                      className="py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {effStatus === 'cleaning'
                        ? 'Mark Clean'
                        : effStatus === 'reserved'
                        ? 'Set Available'
                        : 'Reserve'}
                    </button>
                  )}
                </div>

                {/* Admin Edit & Delete */}
                {canManageTables && (
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const tb = detailTable;
                        setDetailTableId(null);
                        openEditModal(tb);
                      }}
                      className="py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Edit Table
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRequestDelete(detailTable)}
                      className="py-2 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete Table
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* ================= MANAGE SECTIONS MODAL (Admin / Manager) ================= */}
      {sectionsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="font-display font-bold text-base">Manage Table Sections</h3>
                <p className="text-[11px] text-slate-500">
                  Add, rename, or remove dining areas synced via Firestore.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSectionsModalOpen(false);
                  setRenamingSection(null);
                  setSectionError('');
                }}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSectionError('');
                const res = addTableSection(newSectionName);
                if (!res.ok) {
                  setSectionError(res.error || 'Could not add section.');
                  return;
                }
                showToast(`Added section "${newSectionName.trim()}"`, 'success');
                setNewSectionName('');
              }}
              className="flex gap-2"
            >
              <input
                value={newSectionName}
                onChange={(e) => setNewSectionName(e.target.value)}
                placeholder="New section name (e.g. Rooftop)"
                className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
              />
              <button
                type="submit"
                className="btn-pos-gradient px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </form>

            {sectionError && (
              <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{sectionError}</span>
              </div>
            )}

            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto text-xs">
              {sections.map((sec) => {
                const count = sectionCounts[sec] || 0;
                const isEditing = renamingSection?.oldName === sec;
                return (
                  <div key={sec} className="py-2 flex items-center justify-between gap-2">
                    {isEditing ? (
                      <form
                        className="flex-1 flex items-center gap-1.5"
                        onSubmit={(e) => {
                          e.preventDefault();
                          setSectionError('');
                          const res = renameTableSection(sec, renamingSection.nextName);
                          if (!res.ok) {
                            setSectionError(res.error || 'Could not rename section.');
                            return;
                          }
                          if (section === sec) setSection(renamingSection.nextName.trim());
                          showToast(`Renamed "${sec}" to "${renamingSection.nextName.trim()}"`, 'success');
                          setRenamingSection(null);
                        }}
                      >
                        <input
                          autoFocus
                          value={renamingSection.nextName}
                          onChange={(e) =>
                            setRenamingSection({ ...renamingSection, nextName: e.target.value })
                          }
                          className="flex-1 px-2.5 py-1 rounded-lg border border-blue-500 bg-white dark:bg-slate-900 text-xs"
                        />
                        <button
                          type="submit"
                          className="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-bold cursor-pointer"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setRenamingSection(null)}
                          className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </form>
                    ) : (
                      <>
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-semibold truncate">{sec}</span>
                          <span className="font-mono-num text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                            {count}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setRenamingSection({ oldName: sec, nextName: sec })}
                            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                            title="Rename section"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSectionError('');
                              const res = deleteTableSection(sec);
                              if (!res.ok) {
                                setSectionError(res.error || 'Could not delete section.');
                                return;
                              }
                              if (section === sec) setSection('All');
                              showToast(`Deleted section "${sec}"`, 'info');
                            }}
                            className="p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-500 cursor-pointer"
                            title="Delete section"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ================= ADD / EDIT TABLE MODAL ================= */}
      {editModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSaveTable}
            className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] p-6 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="font-display font-bold text-lg">
                  {editModal.mode === 'add' ? 'Add New Table' : `Edit Table ${editModal.table.number}`}
                </h3>
                <p className="text-xs text-slate-500">
                  Changes sync instantly across all terminals.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditModal(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Table Number *</span>
                  <input
                    required
                    value={editModal.table.number}
                    onChange={(e) => setEditModal({ ...editModal, table: { ...editModal.table, number: e.target.value } })}
                    placeholder="e.g. T-09"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Display Name</span>
                  <input
                    value={editModal.table.name || ''}
                    onChange={(e) => setEditModal({ ...editModal, table: { ...editModal.table, name: e.target.value } })}
                    placeholder="Optional (e.g. Corner)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                </label>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Section / Area *</span>
                  <button
                    type="button"
                    onClick={() => setAddingCustomSection((v) => !v)}
                    className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    {addingCustomSection ? 'Choose existing' : '+ New section'}
                  </button>
                </div>
                {addingCustomSection ? (
                  <input
                    required
                    value={customSectionInput}
                    onChange={(e) => setCustomSectionInput(e.target.value)}
                    placeholder="e.g. Private, Rooftop"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                ) : (
                  <select
                    value={editModal.table.section}
                    onChange={(e) =>
                      setEditModal({ ...editModal, table: { ...editModal.table, section: e.target.value } })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  >
                    {sections.map((sec) => (
                      <option key={sec} value={sec}>
                        {sec}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Guests / Seats *</span>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    required
                    value={editModal.table.seats}
                    onChange={(e) =>
                      setEditModal({ ...editModal, table: { ...editModal.table, seats: Number(e.target.value) } })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Status</span>
                  <select
                    value={editModal.table.status}
                    onChange={(e) =>
                      setEditModal({
                        ...editModal,
                        table: { ...editModal.table, status: e.target.value as TableStatus },
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  >
                    <option value="available">Available</option>
                    <option value="reserved">Reserved</option>
                    <option value="cleaning">Cleaning</option>
                    {editModal.mode === 'edit' && getUnpaidOrders(editModal.table).length > 0 && (
                      <option value="occupied">Occupied</option>
                    )}
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Assigned Waiter</span>
                <select
                  value={editModal.table.assignedWaiterId || ''}
                  onChange={(e) => {
                    const w = waiters.find((x) => x.id === e.target.value) || null;
                    setEditModal({
                      ...editModal,
                      table: {
                        ...editModal.table,
                        assignedWaiterId: w?.id ?? null,
                        assignedWaiterName: w?.name ?? null,
                      },
                    });
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                >
                  <option value="">Unassigned</option>
                  {waiters.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} ({w.title})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Notes</span>
                <textarea
                  rows={2}
                  value={editModal.table.notes || ''}
                  onChange={(e) => setEditModal({ ...editModal, table: { ...editModal.table, notes: e.target.value } })}
                  placeholder="Optional table notes"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 resize-none"
                />
              </label>
            </div>

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setEditModal(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button type="submit" className="flex-1 btn-pos-gradient py-2.5 rounded-xl text-xs font-bold cursor-pointer">
                {editModal.mode === 'add' ? 'Create Table' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================= DELETE CONFIRMATION / OCCUPIED PROTECTION ================= */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    deleteTarget.blocked
                      ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                      : 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {deleteTarget.blocked ? <AlertTriangle className="w-4 h-4" /> : <Trash2 className="w-4 h-4" />}
                </div>
                <div>
                  <h3 className="font-display font-bold text-base">
                    {deleteTarget.blocked ? 'Cannot Delete Table' : `Delete ${deleteTarget.table.number}?`}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {deleteTarget.table.section} · {deleteTarget.table.seats} seats
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {deleteTarget.blocked ? (
              <>
                <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                  <p className="font-semibold">
                    {deleteTarget.unpaidOrder
                      ? `Unpaid order ${deleteTarget.unpaidOrder.orderNumber} (${formatMoney(deleteTarget.unpaidOrder.total, settings.currency, settings.exchangeRate)}) must be paid or transferred first.`
                      : 'This table is occupied and cannot be deleted.'}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const tb = deleteTarget.table;
                      setDeleteTarget(null);
                      setActionModal({ mode: 'transfer', table: tb });
                      setTargetTableId('');
                    }}
                    className="py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
                  >
                    Transfer Order
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const tb = deleteTarget.table;
                      setDeleteTarget(null);
                      setPayTable(tb);
                    }}
                    className="py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                  >
                    Pay Bill
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Remove {deleteTarget.table.number} from all connected Cashier, Waiter, Kitchen, and Admin screens?
                </p>
                <div className="flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(null)}
                    className="flex-1 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmDelete}
                    className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
                  >
                    Delete Table
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ================= ASSIGN / TRANSFER / MERGE / HISTORY MODAL ================= */}
      {actionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
              <h3 className="font-display font-bold text-base capitalize">
                {actionModal.mode} · {actionModal.table.number}
              </h3>
              <button
                type="button"
                onClick={() => setActionModal(null)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {actionModal.mode === 'assign' && (
              <div className="space-y-3">
                <select
                  value={targetWaiterId}
                  onChange={(e) => setTargetWaiterId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
                >
                  <option value="">Unassigned</option>
                  {waiters.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} ({w.title})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    assignWaiterToTable(actionModal.table.id, targetWaiterId || null);
                    showToast(`Updated waiter for ${actionModal.table.number}`, 'success');
                    setActionModal(null);
                  }}
                  className="btn-pos-gradient w-full py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                >
                  Confirm Assignment
                </button>
              </div>
            )}

            {(actionModal.mode === 'transfer' || actionModal.mode === 'merge') && (
              <div className="space-y-3">
                <select
                  value={targetTableId}
                  onChange={(e) => setTargetTableId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
                >
                  <option value="">Select target table...</option>
                  {tables
                    .filter((x) => x.id !== actionModal.table.id && (actionModal.mode === 'merge' || getEffectiveStatus(x) !== 'occupied'))
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.number} ({x.section} · {x.seats} seats · {getEffectiveStatus(x)})
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  disabled={!targetTableId}
                  onClick={() => {
                    const res =
                      actionModal.mode === 'transfer'
                        ? transferTable(actionModal.table.id, targetTableId)
                        : mergeTables(actionModal.table.id, targetTableId);
                    if (!res.ok) showToast(res.error || 'Action failed', 'error');
                    else setActionModal(null);
                  }}
                  className="btn-pos-gradient w-full py-2.5 rounded-xl text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  Confirm {actionModal.mode === 'transfer' ? 'Transfer' : 'Merge'}
                </button>
              </div>
            )}

            {actionModal.mode === 'history' && (
              <div className="max-h-64 overflow-y-auto space-y-2 text-xs">
                {orders.filter((o) => o.tableId === actionModal.table.id || o.tableNumber === actionModal.table.number).length === 0 ? (
                  <p className="text-slate-500 text-center py-6">No order history recorded yet.</p>
                ) : (
                  orders
                    .filter((o) => o.tableId === actionModal.table.id || o.tableNumber === actionModal.table.number)
                    .map((o) => (
                      <div
                        key={o.id}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-3 space-y-1"
                      >
                        <div className="flex justify-between font-bold">
                          <span className="font-mono-num">
                            {o.orderNumber}
                            {o.isExtraOrder ? ' (EXTRA)' : ''}
                          </span>
                          <span className="font-mono-num">
                            {formatMoney(o.total, settings.currency, settings.exchangeRate)}
                          </span>
                        </div>
                        <div className="text-slate-500 flex justify-between">
                          <span>{o.waiterName} · {o.status}</span>
                          <span className="font-mono-num">
                            {new Date(o.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                      </div>
                    ))
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= DIRECT IN-TABLE PAYMENT MODAL ================= */}
      {payTable && (
        <PaymentModal
          orders={getUnpaidOrders(payTable)}
          table={payTable}
          onClose={() => setPayTable(null)}
        />
      )}
    </div>
  );
};
