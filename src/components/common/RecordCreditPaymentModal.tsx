import React, { useState } from 'react';
import { Banknote, CheckCircle2, CreditCard, Smartphone, Wallet, X } from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { CreditPaymentMethod, Customer, formatMoney } from '../../types/pos';
import { roundMoney } from '../../lib/creditReports';

interface RecordCreditPaymentModalProps {
  customer: Customer;
  onClose: () => void;
}

const METHODS: {
  id: CreditPaymentMethod;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'cash', label: 'Cash', icon: Banknote },
  { id: 'card', label: 'Card', icon: CreditCard },
  { id: 'zaad', label: 'ZAAD', icon: Smartphone },
  { id: 'edahab', label: 'eDahab', icon: Wallet },
];

export const RecordCreditPaymentModal: React.FC<RecordCreditPaymentModalProps> = ({
  customer,
  onClose,
}) => {
  const { state, currentStaff, recordCustomerPayment } = usePOS();
  const { settings } = state;

  // Read live balance from context so updates reflect immediately
  const liveCustomer = state.customers.find((c) => c.id === customer.id) || customer;
  const currentBalance = Math.max(0, roundMoney(liveCustomer.balance));

  const [amountInput, setAmountInput] = useState(() =>
    currentBalance > 0 ? currentBalance.toFixed(2) : ''
  );
  const [method, setMethod] = useState<CreditPaymentMethod>('cash');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // Unique idempotency key per modal session prevents accidental double-submission
  const [idemKey] = useState(
    () => `cpay-${liveCustomer.id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  );

  const parsedAmount = roundMoney(Number(amountInput) || 0);
  const previewRemaining = Math.max(0, roundMoney(currentBalance - parsedAmount));
  const exceedsBalance = parsedAmount > roundMoney(currentBalance + 0.01);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    if (parsedAmount <= 0) {
      setError('Enter a valid payment amount greater than zero.');
      return;
    }
    if (exceedsBalance) {
      setError(
        `Amount cannot exceed remaining balance (${formatMoney(currentBalance, settings.currency, settings.exchangeRate)}).`
      );
      return;
    }
    setSubmitting(true);
    const res = recordCustomerPayment(liveCustomer.id, parsedAmount, note.trim(), {
      method,
      idempotencyKey: idemKey,
    });
    if (!res.ok) {
      setSubmitting(false);
      setError(res.error || 'Could not record payment.');
      return;
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="record-credit-payment-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2
              id="record-credit-payment-title"
              className="font-display font-bold text-base text-slate-900 dark:text-white"
            >
              Record Credit Payment
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {liveCustomer.name}
              {liveCustomer.phone ? ` · ${liveCustomer.phone}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close payment modal"
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800">
            <div>
              <div className="text-[11px] text-slate-500">Current Balance</div>
              <div className="font-mono-num text-base font-bold text-amber-600 dark:text-amber-400 mt-0.5">
                {formatMoney(currentBalance, settings.currency, settings.exchangeRate)}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[11px] text-slate-500">After Payment</div>
              <div className="font-mono-num text-base font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                {formatMoney(previewRemaining, settings.currency, settings.exchangeRate)}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="credit-pay-amount" className="block font-semibold text-slate-700 dark:text-slate-200">
              Payment Amount (USD)
            </label>
            <div className="flex gap-2">
              <input
                id="credit-pay-amount"
                type="number"
                step="0.01"
                min="0.01"
                value={amountInput}
                onChange={(e) => {
                  setAmountInput(e.target.value);
                  setError('');
                }}
                placeholder="0.00"
                className="flex-1 px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono-num text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                autoFocus
              />
              <button
                type="button"
                onClick={() => setAmountInput((currentBalance / 2).toFixed(2))}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold cursor-pointer"
              >
                50%
              </button>
              <button
                type="button"
                onClick={() => setAmountInput(currentBalance.toFixed(2))}
                className="px-3 py-2 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-semibold cursor-pointer"
              >
                Full
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="font-semibold text-slate-700 dark:text-slate-200">Payment Method</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {METHODS.map((m) => {
                const Icon = m.icon;
                const active = method === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMethod(m.id)}
                    className={`flex flex-col items-center justify-center gap-1 py-2.5 px-2 rounded-xl border font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="credit-pay-note" className="block font-semibold text-slate-700 dark:text-slate-200">
              Reference / Note (optional)
            </label>
            <input
              id="credit-pay-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={`e.g. ${method.toUpperCase()} ref #, partial payment...`}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="text-[11px] text-slate-500 flex items-center justify-between pt-1">
            <span>Received by: <strong className="text-slate-700 dark:text-slate-200">{currentStaff?.name || 'Staff'}</strong></span>
            <span>{new Date().toLocaleDateString()}</span>
          </div>

          {error && (
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-medium">
              {error}
            </div>
          )}

          <div className="flex gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || currentBalance <= 0 || parsedAmount <= 0 || exceedsBalance}
              className="flex-1 btn-pos-gradient py-2.5 rounded-xl font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              Confirm Payment
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
