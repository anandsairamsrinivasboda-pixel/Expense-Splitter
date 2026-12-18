import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  MoreVertical,
  Pencil,
  Trash2,
} from "lucide-react";
import { formatDate, formatPaise } from "../utils/format";

export default function EntryDetailView({
  entries,
  currentIndex,
  myMemberId,
  currency = "INR",
  onClose,
  onNavigate,
  onEdit,
  onDelete,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const menuRef = useRef(null);

  const entry = entries[currentIndex];
  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex < entries.length - 1;

  useEffect(() => {
    function handleOutside(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    }
    if (menuOpen) document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [menuOpen]);

  if (!entry) return null;

  async function handleDeleteClick() {
    setMenuOpen(false);
    if (!window.confirm(`Delete "${entry.title}"?`)) return;
    setDeleting(true);
    try {
      await onDelete(entry);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-10">
      {/* Top Bar: Back + < > Entry Switcher + 3-Dots (Edit / Delete) */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur px-3 py-3">
        <button
          type="button"
          onClick={onClose}
          className="rounded-xl p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800"
          aria-label="Back to expenses"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={!hasPrev}
            onClick={() => hasPrev && onNavigate(currentIndex - 1)}
            className="rounded-xl p-2 text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none"
            aria-label="Previous expense"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>

          <button
            type="button"
            disabled={!hasNext}
            onClick={() => hasNext && onNavigate(currentIndex + 1)}
            className="rounded-xl p-2 text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none"
            aria-label="Next expense"
          >
            <ChevronRight className="h-5 w-5" />
          </button>

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              disabled={deleting}
              onClick={() => setMenuOpen((prev) => !prev)}
              className="rounded-xl p-2 text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800"
              aria-label="Entry options"
            >
              <MoreVertical className="h-5 w-5" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 mt-1 w-40 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-1.5 shadow-xl z-50">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onEdit(entry);
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Pencil className="h-4 w-4 text-slate-500" />
                  <span>Edit</span>
                </button>
                <button
                  type="button"
                  onClick={handleDeleteClick}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-sm text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>Delete</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Title & Date Header */}
      <div className="px-4 pt-6 pb-5 text-center">
        <span className="inline-block rounded-full bg-slate-200/70 dark:bg-slate-800 px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-2">
          {entry.entry_type === "INCOME"
            ? "Income / Reimbursement"
            : entry.entry_type === "TRANSFER"
              ? "Transfer"
              : "Expense"}
        </span>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
          {entry.title}
        </h1>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          {formatDate(entry.entry_date)}
        </p>
      </div>

      {/* Paid By Section */}
      <main className="px-4 space-y-5">
        <section>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
            {entry.entry_type === "INCOME"
              ? "Received by"
              : entry.entry_type === "TRANSFER"
                ? "From"
                : "Paid by"}
          </h2>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
            {(entry.payers || []).map((payer) => {
              const isMe = payer.member_id === myMemberId;
              return (
                <div
                  key={payer.payer_id || payer.member_id}
                  className="flex items-center justify-between px-4 py-3.5"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-200 dark:bg-slate-800 text-sm font-bold text-slate-700 dark:text-slate-200">
                      {(payer.display_name || "?")[0].toUpperCase()}
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        {payer.display_name}
                      </p>
                      {isMe && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Me
                        </p>
                      )}
                    </div>
                  </div>
                  <span className="text-sm font-bold text-amber-500">
                    {formatPaise(payer.paid_amount_paise, currency)}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Participants / Splits Section */}
        <section>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
            {entry.entry_type === "TRANSFER" ? "Transferred to" : "Participants"}
          </h2>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
            {(entry.splits || []).map((split) => {
              const isMe = split.member_id === myMemberId;
              return (
                <div
                  key={split.split_id || split.member_id}
                  className="flex items-center justify-between px-4 py-3.5"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-200 dark:bg-slate-800 text-sm font-bold text-slate-700 dark:text-slate-200">
                      {(split.display_name || "?")[0].toUpperCase()}
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        {split.display_name}
                      </p>
                      {isMe && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Me
                        </p>
                      )}
                    </div>
                  </div>
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    {formatPaise(split.owed_amount_paise, currency)}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}