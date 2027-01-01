import React, { useRef, useState } from 'react';
import {
  Ban,
  CalendarClock,
  CheckCircle2,
  Clock,
  CreditCard,
  Crown,
  Flame,
  Lock,
  Move,
  RotateCw,
  Sparkles,
  User,
  Users,
  UtensilsCrossed,
} from 'lucide-react';
import {
  formatElapsed,
  formatMoney,
  Order,
  RestaurantSettings,
  RestaurantTable,
  TableLayoutConfig,
  TableStatus,
} from '../../types/pos';
import {
  clampTableCoords,
  computeChairPositions,
  getEffectiveTableTheme,
  getTableDefaultPosition,
  getTableEffectiveDimensions,
  hexToRgba,
  TABLE_STATUS_LABELS,
} from '../../lib/tableDesign';

export function getStatusIcon(status: TableStatus, className = 'w-3 h-3') {
  switch (status) {
    case 'available':
      return <CheckCircle2 className={className} />;
    case 'occupied':
      return <UtensilsCrossed className={className} />;
    case 'reserved':
      return <CalendarClock className={className} />;
    case 'waiting_payment':
      return <CreditCard className={className} />;
    case 'cleaning':
      return <Sparkles className={className} />;
    case 'out_of_service':
      return <Ban className={className} />;
    case 'vip':
      return <Crown className={className} />;
  }
}

interface TableFloorPlanProps {
  tables: RestaurantTable[];
  layoutConfig: TableLayoutConfig;
  settings: RestaurantSettings;
  editMode: boolean;
  is3D: boolean;
  canManageTables: boolean;
  currentStaffId?: string;
  canOverrideTableLock?: boolean;
  getUnpaidOrders: (tb: RestaurantTable) => Order[];
  getEffectiveStatus: (tb: RestaurantTable) => TableStatus;
  getPaymentStatusLabel: (tb: RestaurantTable, unpaid: Order[]) => string;
  onSelectTable: (tableId: string) => void;
  onCommitGeometry: (
    tableId: string,
    geom: { x?: number; y?: number; width?: number; height?: number; rotation?: number }
  ) => void;
  tick: number;
}

const CANVAS_WIDTH = 1120;
const CANVAS_HEIGHT = 680;

export const TableFloorPlan: React.FC<TableFloorPlanProps> = ({
  tables,
  layoutConfig,
  settings,
  editMode,
  is3D,
  canManageTables,
  currentStaffId,
  canOverrideTableLock,
  getUnpaidOrders,
  getEffectiveStatus,
  getPaymentStatusLabel,
  onSelectTable,
  onCommitGeometry,
  tick,
}) => {
  const theme = getEffectiveTableTheme(layoutConfig);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [dragState, setDragState] = useState<{
    tableId: string;
    mode: 'move' | 'resize';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
    currX: number;
    currY: number;
    currW: number;
    currH: number;
    moved: boolean;
  } | null>(null);

  const handlePointerDown = (
    e: React.PointerEvent,
    tb: RestaurantTable,
    idx: number,
    mode: 'move' | 'resize'
  ) => {
    if (!editMode || !canManageTables) return;
    e.stopPropagation();
    e.preventDefault();
    const defPos = getTableDefaultPosition(idx, tables.length);
    const dims = getTableEffectiveDimensions(tb);
    const origX = typeof tb.x === 'number' ? tb.x : defPos.x;
    const origY = typeof tb.y === 'number' ? tb.y : defPos.y;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDragState({
      tableId: tb.id,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      origX,
      origY,
      origW: dims.width,
      origH: dims.height,
      currX: origX,
      currY: origY,
      currW: dims.width,
      currH: dims.height,
      moved: false,
    });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragState) return;
    const dx = e.clientX - dragState.startX;
    const dy = e.clientY - dragState.startY;
    const moved = dragState.moved || Math.abs(dx) > 3 || Math.abs(dy) > 3;

    if (dragState.mode === 'move') {
      const clamped = clampTableCoords(
        dragState.origX + dx,
        dragState.origY + dy,
        dragState.currW,
        dragState.currH,
        CANVAS_WIDTH,
        CANVAS_HEIGHT,
        Boolean(layoutConfig.snapToGrid),
        layoutConfig.gridSize || 16
      );
      setDragState({ ...dragState, currX: clamped.x, currY: clamped.y, moved });
    } else {
      const nextW = Math.max(96, Math.min(340, Math.round((dragState.origW + dx) / (layoutConfig.snapToGrid ? 8 : 1)) * (layoutConfig.snapToGrid ? 8 : 1)));
      const nextH = Math.max(96, Math.min(260, Math.round((dragState.origH + dy) / (layoutConfig.snapToGrid ? 8 : 1)) * (layoutConfig.snapToGrid ? 8 : 1)));
      setDragState({ ...dragState, currW: nextW, currH: nextH, moved });
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!dragState) return;
    const final = dragState;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // Ignore release errors
    }
    setDragState(null);
    if (final.moved) {
      if (final.mode === 'move') {
        onCommitGeometry(final.tableId, { x: final.currX, y: final.currY });
      } else {
        onCommitGeometry(final.tableId, { width: final.currW, height: final.currH });
      }
    } else {
      onSelectTable(final.tableId);
    }
  };

  const gridStyle: React.CSSProperties = {
    backgroundColor: theme.canvasBg,
    backgroundImage: `radial-gradient(${theme.canvasGrid} 1.4px, transparent 1.4px)`,
    backgroundSize: '24px 24px',
  };

  const stageStyle: React.CSSProperties = is3D
    ? {
        perspective: '1300px',
      }
    : {};

  const boardStyle: React.CSSProperties = {
    ...gridStyle,
    width: `${CANVAS_WIDTH}px`,
    minHeight: `${CANVAS_HEIGHT}px`,
    ...(is3D
      ? {
          transform: 'rotateX(19deg) scale(0.95)',
          transformOrigin: 'center top',
          transformStyle: 'preserve-3d',
          boxShadow: '0 40px 70px -20px rgba(0,0,0,0.45), 0 12px 0 rgba(15,23,42,0.55)',
        }
      : {}),
  };

  void tick;

  return (
    <div
      className="w-full overflow-x-auto overflow-y-hidden rounded-2xl border p-2 sm:p-4"
      style={{
        backgroundColor: theme.isDark ? '#050914' : '#E2E8F0',
        borderColor: theme.canvasGrid,
      }}
    >
      <div className="flex items-center justify-between text-[11px] mb-2 px-1 gap-2 flex-wrap" style={{ color: theme.isDark ? '#94A3B8' : '#475569' }}>
        <div className="flex items-center gap-2">
          <span className="font-bold uppercase tracking-wider">
            {is3D ? '3D Elevated Floor' : '2D Interactive Floor'}
          </span>
          {editMode && canManageTables ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-600 text-white text-[10px] font-bold">
              <Move className="w-3 h-3" /> Drag tables to move · Corner handle to resize
            </span>
          ) : (
            <span className="text-[10px]">Tap any table to open live details, print bill, or collect payment</span>
          )}
        </div>
        <span className="font-mono-num text-[10px] opacity-80">
          {tables.length} table{tables.length === 1 ? '' : 's'} · {theme.name}
        </span>
      </div>

      <div style={stageStyle} className={is3D ? 'pb-12 pt-2 flex justify-center min-w-[1120px]' : 'flex justify-center min-w-[1120px]'}>
        <div
          ref={canvasRef}
          className="relative rounded-2xl border overflow-hidden transition-transform duration-300"
          style={boardStyle}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
        >
          {tables.map((tb, idx) => {
            const effStatus = getEffectiveStatus(tb);
            const statusColor = tb.customColor || layoutConfig.statusColors[effStatus] || '#10B981';
            const statusMeta = TABLE_STATUS_LABELS[effStatus];
            const unpaid = getUnpaidOrders(tb);
            const primaryOrder = unpaid.find((o) => !o.isExtraOrder) || unpaid[0];
            const extraCount = unpaid.filter((o) => o.isExtraOrder).length;
            const totalDue = unpaid.reduce((s, o) => s + Math.max(0, o.total - o.paidAmount), 0);
            const payLabel = getPaymentStatusLabel(tb, unpaid);
            const guestCount = primaryOrder?.partySize || tb.seats;
            const startTimeLabel = primaryOrder
              ? new Date(tb.openedAt || primaryOrder.createdAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : null;
            const lockedByOther =
              Boolean(tb.assignedWaiterId) &&
              tb.assignedWaiterId !== currentStaffId &&
              !canOverrideTableLock;

            const isDraggingThis = dragState?.tableId === tb.id;
            const defPos = getTableDefaultPosition(idx, tables.length);
            const dims = getTableEffectiveDimensions(tb);
            const x = isDraggingThis ? dragState.currX : typeof tb.x === 'number' ? tb.x : defPos.x;
            const y = isDraggingThis ? dragState.currY : typeof tb.y === 'number' ? tb.y : defPos.y;
            const width = isDraggingThis ? dragState.currW : dims.width;
            const height = isDraggingThis ? dragState.currH : dims.height;
            const rotation = Number(tb.rotation) || 0;
            const shape = tb.shape || (tb.isVip ? 'vip' : 'square');
            const isRound = shape === 'round';
            const isVip = shape === 'vip' || Boolean(tb.isVip) || effStatus === 'vip';

            const chairs = layoutConfig.showChairs
              ? computeChairPositions(tb.seats, shape, width, height)
              : [];

            const borderRadius = isRound ? '9999px' : shape === 'vip' ? '22px' : '16px';
            const shadow3d = is3D
              ? `0 12px 0 ${hexToRgba(statusColor, 0.45)}, 0 18px 28px rgba(0,0,0,0.42)`
              : `0 8px 20px ${hexToRgba(statusColor, theme.isDark ? 0.25 : 0.16)}`;

            return (
              <div
                key={tb.id}
                style={{
                  position: 'absolute',
                  left: `${x}px`,
                  top: `${y}px`,
                  width: `${width}px`,
                  height: `${height}px`,
                  transform: `rotate(${rotation}deg)${is3D ? ' translateZ(16px)' : ''}`,
                  zIndex: isDraggingThis ? 40 : isVip ? 15 : 10,
                  touchAction: editMode ? 'none' : 'auto',
                }}
                className="select-none group"
              >
                {/* Chairs around table */}
                {chairs.map((ch, cIdx) => (
                  <span
                    key={cIdx}
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      left: `${ch.left - 10}px`,
                      top: `${ch.top - 6}px`,
                      width: '20px',
                      height: '12px',
                      borderRadius: '4px',
                      backgroundColor: hexToRgba(statusColor, theme.isDark ? 0.38 : 0.28),
                      border: `1.5px solid ${hexToRgba(statusColor, 0.72)}`,
                      transform: `rotate(${ch.angle}deg)`,
                      pointerEvents: 'none',
                    }}
                  />
                ))}

                {/* Main Table Surface */}
                <button
                  type="button"
                  onPointerDown={(e) => handlePointerDown(e, tb, idx, 'move')}
                  onClick={() => {
                    if (!editMode) onSelectTable(tb.id);
                  }}
                  style={{
                    width: '100%',
                    height: '100%',
                    borderRadius,
                    background: isVip
                      ? `linear-gradient(145deg, ${theme.cardBg}, ${hexToRgba('#EAB308', theme.isDark ? 0.22 : 0.16)})`
                      : `linear-gradient(160deg, ${theme.cardBg}, ${hexToRgba(statusColor, theme.isDark ? 0.18 : 0.08)})`,
                    border: `2.5px solid ${statusColor}`,
                    boxShadow: isDraggingThis
                      ? `0 20px 35px rgba(0,0,0,0.45), 0 0 0 3px ${hexToRgba(statusColor, 0.5)}`
                      : shadow3d,
                    color: theme.cardText,
                  }}
                  className={`relative w-full h-full px-2.5 py-2 flex flex-col items-center justify-center text-center transition-shadow overflow-hidden ${
                    editMode && canManageTables ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer hover:brightness-105'
                  }`}
                >
                  {/* Custom Icon or VIP Crown */}
                  <div className="flex items-center justify-center gap-1 max-w-full">
                    {tb.iconUrl ? (
                      <img src={tb.iconUrl} alt="" className="w-4 h-4 rounded object-cover shrink-0" />
                    ) : isVip ? (
                      <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    ) : null}
                    <span className="font-mono-num text-sm font-extrabold leading-none truncate">
                      {tb.number}
                    </span>
                    {extraCount > 0 && (
                      <span className="inline-flex items-center px-1 py-0.2 rounded bg-rose-600 text-white text-[8px] font-bold">
                        <Flame className="w-2.5 h-2.5" />+{extraCount}
                      </span>
                    )}
                  </div>

                  {/* Status Label */}
                  <span
                    style={{
                      backgroundColor: hexToRgba(statusColor, 0.2),
                      color: statusColor,
                    }}
                    className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8.5px] font-extrabold uppercase tracking-wide leading-none"
                  >
                    {getStatusIcon(effStatus, 'w-2.5 h-2.5')}
                    {statusMeta.shortLabel}
                  </span>

                  {/* Waiter & Guests */}
                  <div className="mt-1 flex items-center justify-center gap-1.5 text-[9.5px] opacity-90 max-w-full truncate">
                    <span className="inline-flex items-center gap-0.5 truncate">
                      {lockedByOther ? (
                        <Lock className="w-2.5 h-2.5 text-orange-400 shrink-0" />
                      ) : (
                        <User className="w-2.5 h-2.5 shrink-0 opacity-75" />
                      )}
                      <span className="truncate">
                        {tb.assignedWaiterName ? tb.assignedWaiterName.split(' ')[0] : 'Open'}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-0.5 font-mono-num font-bold shrink-0">
                      <Users className="w-2.5 h-2.5 opacity-75" />
                      {guestCount}
                    </span>
                  </div>

                  {/* Live Order Time / Bill / Payment Status */}
                  {layoutConfig.showLiveBill && primaryOrder && (
                    <div className="mt-1 space-y-0.5 leading-tight max-w-full">
                      <div className="font-mono-num text-[10.5px] font-extrabold" style={{ color: statusColor }}>
                        {formatMoney(totalDue, settings.currency, settings.exchangeRate)}
                        <span className="ml-1 text-[8px] opacity-80 uppercase">{payLabel}</span>
                      </div>
                      <div className="font-mono-num text-[8.5px] opacity-75 flex items-center justify-center gap-1">
                        <Clock className="w-2.5 h-2.5 shrink-0" />
                        <span>
                          {startTimeLabel} · {formatElapsed(tb.openedAt || primaryOrder.createdAt)}
                        </span>
                      </div>
                    </div>
                  )}

                  {!primaryOrder && tb.name && (
                    <div className="mt-0.5 text-[9px] opacity-75 truncate max-w-full">{tb.name}</div>
                  )}
                </button>

                {/* Edit Mode Handles: Rotate & Resize */}
                {editMode && canManageTables && (
                  <>
                    <button
                      type="button"
                      title="Rotate +15°"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCommitGeometry(tb.id, { rotation: (rotation + 15) % 360 });
                      }}
                      className="absolute -top-2.5 -right-2.5 w-6 h-6 rounded-full bg-slate-900 text-white border border-slate-500 flex items-center justify-center shadow cursor-pointer hover:bg-blue-600"
                    >
                      <RotateCw className="w-3 h-3" />
                    </button>
                    <div
                      title="Drag to resize"
                      onPointerDown={(e) => handlePointerDown(e, tb, idx, 'resize')}
                      className="absolute -bottom-2 -right-2 w-5 h-5 rounded-md bg-blue-600 border-2 border-white shadow cursor-nwse-resize"
                    />
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
