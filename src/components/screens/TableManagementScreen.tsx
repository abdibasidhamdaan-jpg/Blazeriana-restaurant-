import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Box,
  ChevronDown,
  ChevronUp,
  Clock,
  Cloud,
  CreditCard,
  Crown,
  Edit3,
  Flame,
  FolderKanban,
  History,
  ImagePlus,
  LayoutGrid,
  Lock,
  LogOut,
  Map as MapIcon,
  MapPin,
  Merge,
  Move,
  Palette,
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
  TableDisplayStatus,
  TableGridColumns,
  TableSection,
  TableShape,
  TableSize,
  TableStatus,
  TableViewMode,
} from '../../types/pos';
import {
  ALL_TABLE_STATUSES,
  CORE_8_DISPLAY_STATUSES,
  DEFAULT_TABLE_LAYOUT_CONFIG,
  getEffectiveTableTheme,
  getGridColumnsClass,
  hexToRgba,
  normalizeTableLayoutConfig,
  resolveTableDisplayStatus,
  TABLE_DISPLAY_STATUS_META,
  TABLE_SHAPE_OPTIONS,
  TABLE_STATUS_LABELS,
} from '../../lib/tableDesign';
import { PaymentModal } from '../common/PaymentModal';
import { getStatusIcon, TableFloorPlan } from './TableFloorPlan';
import { TableCustomizeDrawer } from './TableCustomizeDrawer';
import { TableLeftCartPanel } from './TableLeftCartPanel';

async function resizeTableIconFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 96;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(16, Math.round(img.width * scale));
        const h = Math.max(16, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Could not process image.'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png', 0.88));
      };
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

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

type TopFilter = 'all' | 'mine' | TableDisplayStatus;

export const TableManagementScreen: React.FC = () => {
  const {
    state,
    currentStaff,
    cloudSyncActive,
    connectedDevicesCount,
    sharedSyncMode,
    setSelectedTableId,
    selectedTableId,
    navigate,
    upsertTable,
    deleteTable,
    addTableSection,
    renameTableSection,
    deleteTableSection,
    updateTableLayoutConfig,
    saveTableLayoutTemplate,
    applyTableLayoutTemplate,
    deleteTableLayoutTemplate,
    updateTablePositionAndSize,
    setTableStatus,
    toggleTableDisabled,
    ensureAll99Tables,
    assignWaiterToTable,
    transferTable,
    mergeTables,
    splitTable,
    issueReceipt,
    logoutStaff,
    showToast,
  } = usePOS();
  const { settings, tables, orders, staff, auditLogs, tableSections, tableTemplates, issuedReceipts, tableDrafts } = state;
  const layoutConfig = useMemo(
    () => normalizeTableLayoutConfig(state.tableLayoutConfig || DEFAULT_TABLE_LAYOUT_CONFIG),
    [state.tableLayoutConfig]
  );
  const floorTheme = useMemo(() => getEffectiveTableTheme(layoutConfig), [layoutConfig]);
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

  // Selected table loaded into the permanent LEFT Order Cart
  const [cartTableId, setCartTableId] = useState<string | null>(() => selectedTableId || tables[0]?.id || null);
  useEffect(() => {
    if (selectedTableId && tables.some((t) => t.id === selectedTableId)) {
      setCartTableId(selectedTableId);
    } else if ((!cartTableId || !tables.some((t) => t.id === cartTableId)) && tables.length > 0) {
      setCartTableId(tables[0].id);
    }
  }, [selectedTableId, tables, cartTableId]);

  const activeCartTable = useMemo(
    () => (cartTableId ? tables.find((t) => t.id === cartTableId) || null : null),
    [cartTableId, tables]
  );

  // Table Details Modal (Waiter assign, Transfer, Merge, History, Admin Edit/Disable/Delete)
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

  // Floor plan customization & interactive edit mode
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const iconFileInputRef = useRef<HTMLInputElement | null>(null);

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

  // Derive effective status across all 7 statuses (auto-detects waiting_payment when preliminary bill was printed)
  const getEffectiveStatus = (tb: RestaurantTable): TableStatus => {
    const unpaid = getUnpaidOrders(tb);
    if (unpaid.length > 0) {
      if (tb.status === 'waiting_payment') return 'waiting_payment';
      const unpaidIds = new Set(unpaid.map((o) => o.id));
      const billPrinted = issuedReceipts.some(
        (r) =>
          (r.isPreliminary || r.billType === 'preliminary') &&
          (r.tableNumber === tb.number || r.orderIds?.some((oid) => unpaidIds.has(oid)))
      );
      if (billPrinted) return 'waiting_payment';
      return 'occupied';
    }
    if (tb.status === 'occupied' || tb.status === 'waiting_payment') {
      return tb.isVip ? 'vip' : 'available';
    }
    return tb.status;
  };

  const getPaymentStatusLabel = (tb: RestaurantTable, unpaid: Order[]): string => {
    if (unpaid.length === 0) return 'Paid';
    const paidSum = unpaid.reduce((s, o) => s + (o.paidAmount || 0), 0);
    const totalSum = unpaid.reduce((s, o) => s + (o.total || 0), 0);
    if (tb.status === 'waiting_payment' || getEffectiveStatus(tb) === 'waiting_payment') {
      return 'Waiting Pay';
    }
    if (paidSum > 0 && paidSum < totalSum) return 'Partial';
    return 'Unpaid';
  };

  const hasRecentPaidOrder = (tb: RestaurantTable): boolean => {
    const paidOrders = orders.filter(
      (o) =>
        (o.tableId === tb.id || o.tableNumber === tb.number) &&
        o.status === 'paid'
    );
    if (paidOrders.length === 0) return false;
    const latest = paidOrders.reduce((max, o) => {
      const ts = Date.parse(o.updatedAt || o.createdAt) || 0;
      return ts > max ? ts : max;
    }, 0);
    // Show Paid status badge for 2 hours after settlement unless table is reset/reserved/cleaning
    return latest > 0 && Date.now() - latest < 2 * 60 * 60 * 1000;
  };

  const getDisplayStatus = (tb: RestaurantTable): TableDisplayStatus => {
    const unpaid = getUnpaidOrders(tb);
    const unpaidIds = new Set(unpaid.map((o) => o.id));
    const billPrinted =
      unpaid.length > 0 &&
      issuedReceipts.some(
        (r) =>
          (r.isPreliminary || r.billType === 'preliminary') &&
          (r.tableNumber === tb.number || r.orderIds?.some((oid) => unpaidIds.has(oid)))
      );
    return resolveTableDisplayStatus(tb, unpaid, billPrinted, hasRecentPaidOrder(tb));
  };

  const counts = useMemo(() => {
    const map: Record<string, number> = {
      all: tables.length,
      mine: tables.filter((tb) => isMyTable(tb)).length,
      available: 0,
      occupied: 0,
      pending: 0,
      preparing: 0,
      ready: 0,
      served: 0,
      waiting_payment: 0,
      paid: 0,
      reserved: 0,
      cleaning: 0,
      out_of_service: 0,
      vip: 0,
    };
    for (const tb of tables) {
      const ds = getDisplayStatus(tb);
      map[ds] = (map[ds] || 0) + 1;
      if (tb.isVip && ds !== 'vip') map.vip += 1;
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tables, orders, issuedReceipts, currentStaff?.id]);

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
      const ds = getDisplayStatus(tb);
      if (topFilter === 'mine' && !isMyTable(tb)) return false;
      if (topFilter === 'vip') {
        if (ds !== 'vip' && !tb.isVip) return false;
      } else if (topFilter !== 'all' && topFilter !== 'mine' && ds !== topFilter) {
        return false;
      }
      if (q) {
        const hay = `${tb.number} ${tb.name || ''} ${tb.section} ${tb.assignedWaiterName || ''} ${tb.notes || ''} ${tb.shape || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tables, orders, issuedReceipts, section, topFilter, searchQuery, currentStaff?.id]);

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
        shape: 'square',
        size: 'md',
        seatingStyle: 'standard',
        isVip: false,
        rotation: 0,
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

    // Do not mark a table occupied/waiting_payment unless an order has actually been submitted
    const hasSubmittedOrder = editModal.mode === 'edit' && getUnpaidOrders(editModal.table).length > 0;
    const requestedStatus = editModal.table.status;
    const safeStatus: TableStatus =
      (requestedStatus === 'occupied' || requestedStatus === 'waiting_payment') && !hasSubmittedOrder
        ? editModal.table.isVip
          ? 'vip'
          : 'available'
        : requestedStatus;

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

  // Compact top filter pills across all 8 core visual statuses + operational states
  const filterItems: { id: TopFilter; label: string; count: number; color?: string }[] = [
    { id: 'all', label: 'ALL', count: counts.all || 0 },
    { id: 'mine', label: 'MINE', count: counts.mine || 0, color: '#3B82F6' },
    ...CORE_8_DISPLAY_STATUSES.map((st) => ({
      id: st as TopFilter,
      label: TABLE_DISPLAY_STATUS_META[st].label,
      count: counts[st] || 0,
      color:
        st in layoutConfig.statusColors
          ? layoutConfig.statusColors[st as TableStatus]
          : TABLE_DISPLAY_STATUS_META[st].color,
    })),
    { id: 'reserved', label: 'Reserved', count: counts.reserved || 0, color: layoutConfig.statusColors.reserved },
    { id: 'cleaning', label: 'Cleaning', count: counts.cleaning || 0, color: layoutConfig.statusColors.cleaning },
    { id: 'out_of_service', label: 'Disabled', count: counts.out_of_service || 0, color: layoutConfig.statusColors.out_of_service },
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

        {/* Compact Top Bar: Title, Shared Sync, View Mode, Theme, Search, Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-[#111C35] border border-slate-200/90 dark:border-slate-800 rounded-xl px-3 py-2.5 shadow-sm">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <h1 className="font-display text-base sm:text-lg font-bold tracking-tight whitespace-nowrap">
              Floor Tables
            </h1>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold whitespace-nowrap ${
                sharedSyncMode !== 'offline'
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60'
                  : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60'
              }`}
              title="All devices share this single restaurant database in real time"
            >
              <Cloud className="w-3 h-3" />
              {cloudSyncActive
                ? `Cloud + ${connectedDevicesCount} Live`
                : sharedSyncMode === 'live-hub'
                ? `Shared DB · ${connectedDevicesCount} Live`
                : 'Offline Mode'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 flex-1 sm:flex-initial justify-end">
            {/* View Mode Switcher */}
            <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 p-0.5">
              {(
                [
                  { id: 'grid', label: 'Grid', icon: <LayoutGrid className="w-3.5 h-3.5" /> },
                  { id: 'floor2d', label: '2D', icon: <MapIcon className="w-3.5 h-3.5" /> },
                  { id: 'floor3d', label: '3D', icon: <Box className="w-3.5 h-3.5" /> },
                ] as Array<{ id: TableViewMode; label: string; icon: React.ReactNode }>
              ).map((vm) => (
                <button
                  key={vm.id}
                  type="button"
                  onClick={() => {
                    updateTableLayoutConfig({ viewMode: vm.id });
                    if (vm.id === 'grid') setEditMode(false);
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold cursor-pointer transition-colors ${
                    layoutConfig.viewMode === vm.id
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800'
                  }`}
                >
                  {vm.icon}
                  <span>{vm.label}</span>
                </button>
              ))}
            </div>

            {/* Admin 6 / 7 / 8 Columns Per Row Switcher */}
            {layoutConfig.viewMode === 'grid' && (
              <div
                data-testid="grid-columns-switcher"
                className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 p-0.5"
                title="Tables per row (Desktop)"
              >
                {([6, 7, 8] as TableGridColumns[]).map((cols) => (
                  <button
                    key={cols}
                    type="button"
                    onClick={() => updateTableLayoutConfig({ gridColumns: cols })}
                    className={`px-2 py-1 rounded-md text-[10.5px] font-bold font-mono-num cursor-pointer transition-colors ${
                      (layoutConfig.gridColumns || 6) === cols
                        ? 'bg-slate-900 dark:bg-blue-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800'
                    }`}
                  >
                    {cols} Col
                  </button>
                ))}
              </div>
            )}

            {canManageTables && layoutConfig.viewMode !== 'grid' && (
              <button
                type="button"
                onClick={() => setEditMode((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer whitespace-nowrap ${
                  editMode
                    ? 'bg-amber-500 text-white border-amber-500 shadow-xs'
                    : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <Move className="w-3.5 h-3.5" />
                <span>{editMode ? 'Done Layout' : 'Edit Layout'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setCustomizeOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-bold cursor-pointer whitespace-nowrap"
            >
              <Palette className="w-3.5 h-3.5 text-violet-500" />
              <span className="hidden sm:inline">Theme</span>
            </button>

            <div className="relative flex-1 sm:flex-initial sm:w-44 min-w-[120px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search table..."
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

            {canManageTables && tables.length < 99 && (
              <button
                type="button"
                onClick={() => ensureAll99Tables()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-400/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold cursor-pointer whitespace-nowrap"
              >
                <span>Fill T-01..T-99</span>
              </button>
            )}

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
                  <span className="hidden sm:inline">Sections</span>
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

        {/* Compact Status Filters + Counts (All 7 Customizable Colors) */}
        <div className="flex flex-wrap items-center gap-1.5">
          {filterItems.map((item) => {
            const active = topFilter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTopFilter(item.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[10.5px] font-bold tracking-tight transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? 'text-white border-transparent shadow-sm'
                    : 'bg-white dark:bg-[#111C35] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-slate-400'
                }`}
                style={
                  active
                    ? { backgroundColor: item.color || floorTheme.accent }
                    : undefined
                }
              >
                {item.color && (
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: active ? '#FFFFFF' : item.color }}
                  />
                )}
                <span>{item.label}</span>
                <span
                  className={`font-mono-num text-[10px] px-1.5 py-0.2 rounded ${
                    active
                      ? 'bg-white/25 text-white'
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

        {/* MAIN WORKSPACE: Permanent ORDER CART on LEFT + 99-Table Grid on RIGHT */}
        <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-start">
          <TableLeftCartPanel
            selectedTable={activeCartTable}
            displayStatus={activeCartTable ? getDisplayStatus(activeCartTable) : null}
            unpaidOrders={activeCartTable ? getUnpaidOrders(activeCartTable) : []}
            canPrintBill={canPrintBill}
            canProcessPayments={canProcessPayments}
            onOpenDetails={(tb) => setDetailTableId(tb.id)}
            onOpenPayment={(tb) => setPayTable(tb)}
            onOpenFullPOS={(tb) => openTableInPOS(tb)}
            tick={tick}
          />

          <div className="flex-1 min-w-0">
            {filtered.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111C35] p-8 text-center space-y-2">
                <MapPin className="w-6 h-6 text-slate-400 mx-auto" />
                <div className="text-sm font-bold">No matching tables</div>
                <p className="text-xs text-slate-500">
                  Try another status filter or section{canManageTables ? ', or add a new table.' : '.'}
                </p>
              </div>
            ) : layoutConfig.viewMode === 'floor2d' || layoutConfig.viewMode === 'floor3d' ? (
              <TableFloorPlan
                tables={filtered}
                layoutConfig={layoutConfig}
                settings={settings}
                editMode={editMode}
                is3D={layoutConfig.viewMode === 'floor3d'}
                canManageTables={canManageTables}
                currentStaffId={currentStaff?.id}
                canOverrideTableLock={currentStaff?.permissions.canOverrideTableLock}
                getUnpaidOrders={getUnpaidOrders}
                getEffectiveStatus={getEffectiveStatus}
                getPaymentStatusLabel={getPaymentStatusLabel}
                onSelectTable={(id) => {
                  setCartTableId(id);
                  setSelectedTableId(id);
                }}
                onCommitGeometry={updateTablePositionAndSize}
                tick={tick}
              />
            ) : (
              <div
                data-testid="tables-99-grid"
                className="rounded-2xl border p-2.5 sm:p-3 transition-colors"
                style={{
                  backgroundColor: floorTheme.canvasBg,
                  borderColor: floorTheme.canvasGrid,
                }}
              >
                <div className={`grid ${getGridColumnsClass(layoutConfig.gridColumns)} gap-2`}>
                  {filtered.map((tb) => {
                    const ds = getDisplayStatus(tb);
                    const effStatus = getEffectiveStatus(tb);
                    const statusColor =
                      tb.customColor ||
                      (ds in layoutConfig.statusColors
                        ? layoutConfig.statusColors[ds as TableStatus]
                        : TABLE_DISPLAY_STATUS_META[ds].color) ||
                      '#10B981';
                    const statusMeta = TABLE_DISPLAY_STATUS_META[ds];
                    const unpaidOrders = getUnpaidOrders(tb);
                    const primaryOrder = unpaidOrders.find((o) => !o.isExtraOrder) || unpaidOrders[0];
                    const extraCount = unpaidOrders.filter((o) => o.isExtraOrder).length;
                    const draftCount = (tableDrafts?.[tb.id]?.items || []).reduce((s, it) => s + it.qty, 0);
                    const totalDue = unpaidOrders.reduce(
                      (sum, o) => sum + Math.max(0, o.total - o.paidAmount),
                      0
                    );
                    const isSelected = activeCartTable?.id === tb.id;
                    const isVip = tb.shape === 'vip' || Boolean(tb.isVip) || effStatus === 'vip';
                    const isRound = tb.shape === 'round';
                    const lockedByOther =
                      Boolean(tb.assignedWaiterId) &&
                      tb.assignedWaiterId !== currentStaff?.id &&
                      !currentStaff?.permissions.canOverrideTableLock;

                    return (
                      <button
                        key={tb.id}
                        type="button"
                        data-testid={`table-card-${tb.number}`}
                        onClick={() => {
                          setCartTableId(tb.id);
                          setSelectedTableId(tb.id);
                        }}
                        onDoubleClick={() => setDetailTableId(tb.id)}
                        style={{
                          backgroundColor: floorTheme.cardBg,
                          color: floorTheme.cardText,
                          borderColor: isSelected ? '#2563EB' : hexToRgba(statusColor, 0.72),
                          borderRadius: isRound ? '20px' : '12px',
                          boxShadow: isSelected
                            ? '0 0 0 3px rgba(37, 99, 235, 0.28)'
                            : `0 2px 8px ${hexToRgba(statusColor, floorTheme.isDark ? 0.16 : 0.08)}`,
                          opacity: tb.disabled ? 0.55 : 1,
                        }}
                        className="group text-left border-2 p-2 flex flex-col justify-between gap-1.5 min-h-[100px] transition-all hover:scale-[1.02] cursor-pointer focus:outline-none"
                      >
                        {/* Row 1: Table # + Status dot */}
                        <div className="flex items-start justify-between gap-1">
                          <div className="min-w-0 flex items-center gap-1">
                            {isVip && <Crown className="w-3 h-3 text-amber-400 shrink-0" />}
                            <span className="font-mono-num text-xs sm:text-[13px] font-extrabold leading-none truncate">
                              {tb.number}
                            </span>
                          </div>
                          <span
                            style={{
                              backgroundColor: hexToRgba(statusColor, 0.18),
                              color: statusColor,
                            }}
                            className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded text-[8px] font-extrabold tracking-wide shrink-0 leading-none"
                          >
                            {statusMeta.shortLabel}
                          </span>
                        </div>

                        {/* Row 2: Section / Seats / Waiter / Draft badge */}
                        <div className="space-y-0.5 text-[9.5px] leading-tight opacity-85">
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate">{tb.section}</span>
                            <span className="inline-flex items-center gap-0.5 font-mono-num shrink-0">
                              <Users className="w-2.5 h-2.5 opacity-60" />
                              {primaryOrder?.partySize || tb.seats}
                            </span>
                          </div>
                          {tb.assignedWaiterName ? (
                            <div className="flex items-center gap-0.5 truncate">
                              {lockedByOther ? (
                                <Lock className="w-2.5 h-2.5 text-orange-400 shrink-0" />
                              ) : (
                                <User className="w-2.5 h-2.5 opacity-60 shrink-0" />
                              )}
                              <span className="truncate">{tb.assignedWaiterName.split(' ')[0]}</span>
                            </div>
                          ) : null}
                          {draftCount > 0 && (
                            <div className="text-[8.5px] font-bold text-blue-600 dark:text-blue-400">
                              +{draftCount} in cart
                            </div>
                          )}
                        </div>

                        {/* Row 3: Total + Elapsed Duration */}
                        <div
                          className="pt-1 border-t flex items-center justify-between gap-1"
                          style={{ borderColor: hexToRgba(floorTheme.cardText, 0.12) }}
                        >
                          <span
                            className="font-mono-num text-[10.5px] font-extrabold leading-none truncate"
                            style={{ color: totalDue > 0 ? statusColor : hexToRgba(floorTheme.cardText, 0.45) }}
                          >
                            {totalDue > 0
                              ? formatMoney(totalDue, settings.currency, settings.exchangeRate)
                              : '$0'}
                          </span>
                          {primaryOrder ? (
                            <span className="inline-flex items-center gap-0.5 font-mono-num text-[8.5px] opacity-80 shrink-0">
                              <Clock className="w-2 h-2" />
                              {elapsedFor(tb.openedAt || primaryOrder.createdAt)}
                            </span>
                          ) : extraCount > 0 ? (
                            <span className="px-1 rounded bg-rose-600 text-white text-[8px] font-bold">
                              +{extraCount}
                            </span>
                          ) : null}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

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
        const statusColor = detailTable.customColor || layoutConfig.statusColors[effStatus] || '#10B981';
        const statusMeta = TABLE_STATUS_LABELS[effStatus];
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
                    {detailTable.iconUrl && (
                      <img src={detailTable.iconUrl} alt="" className="w-6 h-6 rounded object-cover" />
                    )}
                    <h3 className="font-display text-xl font-bold font-mono-num">
                      {detailTable.number}
                    </h3>
                    {detailTable.name && (
                      <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                        · {detailTable.name}
                      </span>
                    )}
                    <span
                      style={{
                        backgroundColor: hexToRgba(statusColor, 0.18),
                        color: statusColor,
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase"
                    >
                      {getStatusIcon(effStatus, 'w-3 h-3')}
                      {statusMeta.label}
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

                {/* Admin Edit, Disable/Enable & Delete */}
                {canManageTables && (
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const tb = detailTable;
                        setDetailTableId(null);
                        openEditModal(tb);
                      }}
                      className="py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const res = toggleTableDisabled(detailTable.id, !detailTable.disabled);
                        if (!res.ok) showToast(res.error || 'Could not update table.', 'error');
                      }}
                      className={`py-2 rounded-xl border font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                        detailTable.disabled
                          ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                          : 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      <Lock className="w-3.5 h-3.5" /> {detailTable.disabled ? 'Enable' : 'Disable'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRequestDelete(detailTable)}
                      className="py-2 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete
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
                    <option value="available">Available (Green)</option>
                    <option value="reserved">Reserved (Blue)</option>
                    <option value="cleaning">Cleaning (Purple)</option>
                    <option value="out_of_service">Out of Service (Grey)</option>
                    <option value="vip">VIP (Gold)</option>
                    {editModal.mode === 'edit' && getUnpaidOrders(editModal.table).length > 0 && (
                      <>
                        <option value="occupied">Occupied (Red)</option>
                        <option value="waiting_payment">Waiting for Payment (Orange)</option>
                      </>
                    )}
                  </select>
                </label>
              </div>

              {/* Shape, Size, Seating Style & Custom Color */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Shape</span>
                  <select
                    value={editModal.table.shape || 'square'}
                    onChange={(e) => {
                      const sh = e.target.value as TableShape;
                      setEditModal({
                        ...editModal,
                        table: { ...editModal.table, shape: sh, isVip: sh === 'vip' ? true : editModal.table.isVip },
                      });
                    }}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                  >
                    {TABLE_SHAPE_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>{opt.label}</option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Size</span>
                  <select
                    value={editModal.table.size || 'md'}
                    onChange={(e) =>
                      setEditModal({
                        ...editModal,
                        table: {
                          ...editModal.table,
                          size: e.target.value as TableSize,
                          width: undefined,
                          height: undefined,
                        },
                      })
                    }
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                  >
                    <option value="sm">Small</option>
                    <option value="md">Medium</option>
                    <option value="lg">Large</option>
                    <option value="xl">Extra Large</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Seating</span>
                  <select
                    value={editModal.table.seatingStyle || 'standard'}
                    onChange={(e) =>
                      setEditModal({
                        ...editModal,
                        table: {
                          ...editModal.table,
                          seatingStyle: e.target.value as 'standard' | 'booth' | 'lounge' | 'bar',
                        },
                      })
                    }
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                  >
                    <option value="standard">Standard</option>
                    <option value="booth">Booth</option>
                    <option value="lounge">Lounge</option>
                    <option value="bar">Bar</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Color</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="color"
                      value={editModal.table.customColor || layoutConfig.statusColors[editModal.table.status] || '#10B981'}
                      onChange={(e) =>
                        setEditModal({
                          ...editModal,
                          table: { ...editModal.table, customColor: e.target.value },
                        })
                      }
                      className="w-10 h-9 rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer bg-transparent"
                    />
                    {editModal.table.customColor && (
                      <button
                        type="button"
                        onClick={() =>
                          setEditModal({ ...editModal, table: { ...editModal.table, customColor: undefined } })
                        }
                        className="text-[10px] text-blue-500 hover:underline cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </label>
              </div>

              {/* VIP toggle, Rotation & Custom Table Icon Upload */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3">
                <div className="space-y-2">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(editModal.table.isVip)}
                      onChange={(e) =>
                        setEditModal({
                          ...editModal,
                          table: { ...editModal.table, isVip: e.target.checked },
                        })
                      }
                      className="accent-amber-500 w-4 h-4"
                    />
                    <Crown className="w-3.5 h-3.5 text-amber-500" />
                    <span>Mark as VIP Table</span>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10.5px] font-semibold text-slate-500">
                      Rotation: {Number(editModal.table.rotation) || 0}°
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={345}
                      step={15}
                      value={Number(editModal.table.rotation) || 0}
                      onChange={(e) =>
                        setEditModal({
                          ...editModal,
                          table: { ...editModal.table, rotation: Number(e.target.value) },
                        })
                      }
                      className="w-full"
                    />
                  </label>
                </div>

                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center overflow-hidden shrink-0">
                    {editModal.table.iconUrl ? (
                      <img src={editModal.table.iconUrl} alt="Table icon" className="w-full h-full object-cover" />
                    ) : (
                      <ImagePlus className="w-5 h-5 text-slate-400" />
                    )}
                  </div>
                  <div className="space-y-1 min-w-0">
                    <input
                      ref={iconFileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        try {
                          const dataUrl = await resizeTableIconFile(file);
                          setEditModal((prev) =>
                            prev ? { ...prev, table: { ...prev.table, iconUrl: dataUrl } } : prev
                          );
                        } catch (err) {
                          showToast(err instanceof Error ? err.message : 'Icon upload failed.', 'error');
                        }
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => iconFileInputRef.current?.click()}
                      className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-bold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Upload Icon
                    </button>
                    {editModal.table.iconUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          setEditModal({ ...editModal, table: { ...editModal.table, iconUrl: undefined } })
                        }
                        className="ml-2 text-[10.5px] text-rose-500 hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                    <div className="text-[10px] text-slate-500">Auto-optimized PNG icon</div>
                  </div>
                </div>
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

      {/* ================= CUSTOMIZE FLOOR DESIGN DRAWER ================= */}
      <TableCustomizeDrawer
        open={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        layoutConfig={layoutConfig}
        templates={tableTemplates || []}
        canManageTables={canManageTables}
        onUpdateConfig={(patch) => {
          const res = updateTableLayoutConfig(patch);
          if (!res.ok) showToast(res.error || 'Could not update design.', 'error');
        }}
        onSaveTemplate={(name) => {
          const res = saveTableLayoutTemplate(name);
          if (!res.ok) showToast(res.error || 'Could not save template.', 'error');
        }}
        onApplyTemplate={(tplId) => {
          const res = applyTableLayoutTemplate(tplId);
          if (!res.ok) showToast(res.error || 'Could not apply template.', 'error');
        }}
        onDeleteTemplate={(tplId) => {
          const res = deleteTableLayoutTemplate(tplId);
          if (!res.ok) showToast(res.error || 'Could not delete template.', 'error');
        }}
      />
    </div>
  );
};
