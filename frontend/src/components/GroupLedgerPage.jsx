import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRightLeft,
  ChevronRight,
  Loader2,
  MoreVertical,
  Pencil,
  Plus,
  Receipt,
  Search,
  Share2,
  Star,
  Trash2,
  TrendingDown,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { api } from "../api";
import {
  formatDate,
  formatDateHeading,
  formatPaise,
  getLocalDateKey,
} from "../utils/format";
import PhotosBillsTab from "./PhotosBillsTab";
import SettleUpView from "./SettleUpView";
import ShareModal from "./ShareModal";

export default function GroupLedgerPage({
  group: initialGroup,
  user,
  onBack,
  onGroupChanged,
  onGroupDeleted,
  onAddEntry,
  onEditEntry,
  onToast,
}) {
  const [group, setGroup] = useState(initialGroup);
  const [activeTab, setActiveTab] = useState("expenses"); // "expenses" | "balances" | "photos"
  const [showSettleUp, setShowSettleUp] = useState(false);

  const [expensesData, setExpensesData] = useState({
    paid_by_me_paise: 0,
    my_expenses_paise: 0,
    total_expenses_paise: 0,
    entries: [],
  });
  const [balancesData, setBalancesData] = useState({
    my_net_balance_paise: 0,
    member_balances: [],
    my_transfers: [],
    other_transfers: [],
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState("");

  // Menus & Modals
  const [menuOpen, setMenuOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState(null);
  const [confirmDeleteEntry, setConfirmDeleteEntry] = useState(null);
  const [busy, setBusy] = useState(false);

  // Edit Group form + Add Participant
  const [editName, setEditName] = useState(initialGroup.name || "");
  const [editCurrency, setEditCurrency] = useState(
    initialGroup.currency || "INR"
  );
  const [newParticipant, setNewParticipant] = useState("");
  const [editError, setEditError] = useState("");

  const menuRef = useRef(null);

  useEffect(() => {
    function handleOutside(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    }
    if (menuOpen) {
      document.addEventListener("mousedown", handleOutside);
    }
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [menuOpen]);

  const loadAll = useCallback(
    async (searchQuery = "") => {
      setError("");
      try {
        const [detail, entriesRes, balancesRes] = await Promise.all([
          api.getGroup(initialGroup.group_id, user.user_id),
          api.getGroupEntries(initialGroup.group_id, user.user_id, searchQuery),
          api.getGroupBalances(initialGroup.group_id, user.user_id),
        ]);
        setGroup(detail);
        setEditName(detail.name);
        setEditCurrency(detail.currency);
        setExpensesData(entriesRes);
        setBalancesData(balancesRes);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    },
    [initialGroup.group_id, user.user_id]
  );

  // Initial load
  useEffect(() => {
    loadAll("");
  }, [loadAll]);

  // Live title-only search on Expenses tab
  useEffect(() => {
    if (loading) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const entriesRes = await api.getGroupEntries(
          initialGroup.group_id,
          user.user_id,
          searchText
        );
        if (!cancelled) {
          setExpensesData(entriesRes);
        }
      } catch (err) {
        if (!cancelled) setError(err.message);
      }
    }, searchText ? 200 : 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [initialGroup.group_id, user.user_id, searchText, loading]);

  const currency = group.currency || "INR";

  const groupedEntries = useMemo(() => {
    const groups = [];
    const indexMap = new Map();
    for (const entry of expensesData.entries || []) {
      const key = getLocalDateKey(entry.entry_date);
      if (!indexMap.has(key)) {
        indexMap.set(key, groups.length);
        groups.push({ key, heading: formatDateHeading(key), items: [] });
      }
      groups[indexMap.get(key)].items.push(entry);
    }
    return groups;
  }, [expensesData.entries]);

  function formatPayerLabel(entry) {
    const payers = entry.payers || [];
    if (payers.length === 0) return "";
    if (entry.entry_type === "TRANSFER") {
      const from = payers[0];
      const to = entry.splits?.[0];
      const fromText =
        from.user_id != null && from.user_id === user.user_id
          ? `${from.display_name} (Me)`
          : from.display_name;
      const toText = to
        ? to.user_id != null && to.user_id === user.user_id
          ? `${to.display_name} (Me)`
          : to.display_name
        : "";
      return `${fromText} → ${toText}`;
    }
    const prefix =
      entry.entry_type === "INCOME" ? "Received by" : "Paid by";
    const first = payers[0];
    const firstName =
      first.user_id != null && first.user_id === user.user_id
        ? `${first.display_name} (Me)`
        : first.display_name;
    if (payers.length === 1) return `${prefix} ${firstName}`;
    return `${prefix} ${firstName} + ${payers.length - 1} more`;
  }

  async function handleToggleImportant() {
    setMenuOpen(false);
    setBusy(true);
    setError("");
    try {
      const next = !group.is_important;
      await api.toggleImportant(group.group_id, user.user_id, next);
      setGroup((prev) => ({ ...prev, is_important: next }));
      onGroupChanged?.();
      onToast?.(next ? "Marked as important ⭐" : "Removed from pinned groups");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveEdit(e) {
    e.preventDefault();
    setEditError("");
    const cleaned = editName.trim();
    if (!cleaned) {
      setEditError("Group name cannot be empty.");
      return;
    }
    setBusy(true);
    try {
      const updated = await api.updateGroup(group.group_id, user.user_id, {
        name: cleaned,
        currency: editCurrency,
      });
      setGroup(updated);
      setEditOpen(false);
      onGroupChanged?.();
      onToast?.("Group updated!");
    } catch (err) {
      setEditError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleAddParticipant() {
    setEditError("");
    const cleaned = newParticipant.trim();
    if (!cleaned) return;
    setBusy(true);
    try {
      await api.addParticipant(group.group_id, user.user_id, cleaned);
      setNewParticipant("");
      await loadAll(searchText);
      onGroupChanged?.();
      onToast?.(`Added "${cleaned}" to the group!`);
    } catch (err) {
      setEditError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteGroup() {
    setBusy(true);
    setError("");
    try {
      await api.deleteGroup(group.group_id, user.user_id);
      setDeleteOpen(false);
      onGroupDeleted?.(`Deleted "${group.name}"`);
    } catch (err) {
      setError(err.message);
      setDeleteOpen(false);
    } finally {
      setBusy(false);
    }
  }

  async function handleMarkAsPaid(transfer) {
    try {
      await api.createEntry(user.user_id, {
        group_id: group.group_id,
        entry_type: "TRANSFER",
        total_amount_paise: transfer.amount_paise,
        payers: [
          {
            member_id: transfer.from_member_id,
            paid_amount_paise: transfer.amount_paise,
          },
        ],
        splits: [{ member_id: transfer.to_member_id }],
      });
      await loadAll(searchText);
      onGroupChanged?.();
      onToast?.(
        `Settled ${formatPaise(transfer.amount_paise, currency)}!`
      );
    } catch (err) {
      setError(err.message);
      onToast?.(err.message);
    }
  }

  async function handleDeleteEntryConfirmed() {
    if (!confirmDeleteEntry || busy) return;
    setBusy(true);
    setError("");
    try {
      await api.deleteEntry(confirmDeleteEntry.entry_id, user.user_id);
      setConfirmDeleteEntry(null);
      setSelectedEntry(null);
      await loadAll(searchText);
      onGroupChanged?.();
      onToast?.("Entry deleted.");
    } catch (err) {
      setError(err.message);
      setConfirmDeleteEntry(null);
    } finally {
      setBusy(false);
    }
  }

  if (showSettleUp) {
    return (
      <SettleUpView
        group={group}
        user={user}
        balances={balancesData}
        onBack={() => setShowSettleUp(false)}
        onMarkAsPaid={handleMarkAsPaid}
        onToast={onToast}
      />
    );
  }

  const myNet = balancesData.my_net_balance_paise;
  const bannerStyle =
    myNet > 0
      ? "border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-100"
      : myNet < 0
        ? "border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/50 text-rose-900 dark:text-rose-100"
        : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100";

  return (
    <div className="min-h-screen pb-28">
      {/* Sticky Header + Tabs */}
      <header className="sticky top-0 z-30 bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 pt-3 pb-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="rounded-xl p-2 -ml-2 text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800"
            aria-label="Back to Home"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div className="flex items-center gap-1">
            {activeTab === "expenses" && (
              <button
                type="button"
                onClick={() => {
                  setSearchOpen((prev) => {
                    if (prev) setSearchText("");
                    return !prev;
                  });
                }}
                className={`rounded-xl p-2 transition-colors ${
                  searchOpen
                    ? "bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300"
                    : "text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                }`}
                aria-label="Search entries"
              >
                <Search className="h-5 w-5" />
              </button>
            )}

            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                className="rounded-xl p-2 -mr-2 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                aria-label="Group menu"
              >
                <MoreVertical className="h-5 w-5" />
              </button>

              {menuOpen && (
                <div className="absolute right-0 mt-1 w-52 z-50 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-1.5 shadow-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setShareOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Share2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Share</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setEditError("");
                      setEditName(group.name);
                      setEditCurrency(group.currency);
                      setEditOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Pencil className="h-4 w-4 text-slate-500" />
                    <span>Edit</span>
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleToggleImportant}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Star
                      className={`h-4 w-4 ${
                        group.is_important
                          ? "fill-amber-400 text-amber-400"
                          : "text-slate-500"
                      }`}
                    />
                    <span>
                      {group.is_important
                        ? "Unmark important"
                        : "Mark as important"}
                    </span>
                  </button>

                  <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setDeleteOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-sm text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>Delete</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="text-center mt-1 mb-3">
          <div className="inline-flex items-center justify-center gap-1.5">
            <h1 className="text-lg font-bold text-slate-900 dark:text-white truncate max-w-[260px]">
              {group.name}
            </h1>
            {group.is_important && (
              <Star className="h-4 w-4 fill-amber-400 text-amber-400 shrink-0" />
            )}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 inline-flex items-center justify-center gap-1.5 w-full">
            <Users className="h-3 w-3" />
            <span>
              {group.members?.length ?? group.member_count ?? 0} members
            </span>
            <span>·</span>
            <span className="font-mono">Code: {group.invite_code}</span>
          </p>
        </div>

        {/* Title-only Search Input */}
        {searchOpen && activeTab === "expenses" && (
          <div className="relative mb-3">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              autoFocus
              placeholder="Search expense titles..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-8 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
            {searchText && (
              <button
                type="button"
                onClick={() => setSearchText("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                aria-label="Clear search"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        )}

        {/* 3-Segment Tab Bar */}
        <div className="grid grid-cols-3 rounded-xl bg-slate-200/80 dark:bg-slate-800/80 p-1">
          {[
            { id: "expenses", label: "Expenses" },
            { id: "balances", label: "Balances" },
            { id: "photos", label: "Photos / Bills" },
          ].map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </header>

      <main className="px-4 pt-4 space-y-4">
        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-16 text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin mr-2" />
            <span className="text-sm">Loading ledger...</span>
          </div>
        ) : activeTab === "expenses" ? (
          <>
            {/* 3-Stat Summary Strip */}
            <div className="grid grid-cols-3 divide-x divide-slate-200 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-3.5 shadow-sm">
              <div className="px-2 text-center">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Paid by me
                </p>
                <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white truncate">
                  {formatPaise(expensesData.paid_by_me_paise, currency)}
                </p>
              </div>
              <div className="px-2 text-center">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  My expenses
                </p>
                <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white truncate">
                  {formatPaise(expensesData.my_expenses_paise, currency)}
                </p>
              </div>
              <div className="px-2 text-center">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Total expenses
                </p>
                <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white truncate">
                  {formatPaise(expensesData.total_expenses_paise, currency)}
                </p>
              </div>
            </div>

            {/* Date-Grouped Expense Feed */}
            {groupedEntries.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 py-10 px-4 text-center">
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  {searchText.trim()
                    ? `No entries match "${searchText.trim()}"`
                    : "No expenses yet"}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {searchText.trim()
                    ? "Try a different title keyword."
                    : "Tap + Add expense to log your first bill in this group."}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {groupedEntries.map((section) => (
                  <section key={section.key} className="space-y-2">
                    <h2 className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">
                      {section.heading}
                    </h2>

                    <div className="space-y-2">
                      {section.items.map((entry) => {
                        const isTransfer = entry.entry_type === "TRANSFER";
                        const isIncome = entry.entry_type === "INCOME";

                        return (
                          <button
                            key={entry.entry_id}
                            type="button"
                            onClick={() => setSelectedEntry(entry)}
                            className={`w-full flex items-center gap-3 rounded-2xl border p-3.5 text-left transition-colors shadow-sm ${
                              isTransfer
                                ? "border-dashed border-slate-300 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-900/60"
                                : isIncome
                                  ? "border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/40 dark:bg-emerald-950/25"
                                  : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-emerald-400/70"
                            }`}
                          >
                            <div
                              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                                isTransfer
                                  ? "bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                                  : isIncome
                                    ? "bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300"
                                    : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                              }`}
                            >
                              {isTransfer ? (
                                <ArrowRightLeft className="h-4.5 w-4.5" />
                              ) : isIncome ? (
                                <TrendingDown className="h-4.5 w-4.5" />
                              ) : (
                                <Receipt className="h-4.5 w-4.5" />
                              )}
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                                  {entry.title}
                                </p>
                                {isTransfer && (
                                  <span className="shrink-0 rounded-full bg-slate-200 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                                    Settlement
                                  </span>
                                )}
                                {isIncome && (
                                  <span className="shrink-0 rounded-full bg-emerald-100 dark:bg-emerald-950 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                    Income
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                                {formatPayerLabel(entry)}
                              </p>
                            </div>

                            <span
                              className={`shrink-0 text-sm font-bold ${
                                isTransfer
                                  ? "text-slate-600 dark:text-slate-300"
                                  : isIncome
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : "text-slate-900 dark:text-white"
                              }`}
                            >
                              {isIncome ? "+" : ""}
                              {formatPaise(entry.total_amount_paise, currency)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </>
        ) : activeTab === "balances" ? (
          <>
            {/* Tappable Net Balance Banner */}
            <button
              type="button"
              onClick={() => setShowSettleUp(true)}
              className={`w-full flex items-center justify-between gap-3 rounded-2xl border p-4 text-left shadow-sm transition-transform active:scale-[0.99] ${bannerStyle}`}
            >
              <div>
                <p className="text-base font-bold">
                  {myNet > 0
                    ? `You are owed ${formatPaise(myNet, currency)}`
                    : myNet < 0
                      ? `You owe ${formatPaise(Math.abs(myNet), currency)}`
                      : "You are all settled up"}
                </p>
                <p className="mt-0.5 text-xs opacity-80">
                  {balancesData.my_transfers?.length > 0
                    ? `Tap to settle (${balancesData.my_transfers.length} pending)`
                    : balancesData.other_transfers?.length > 0
                      ? `Tap to see ${balancesData.other_transfers.length} other settlement(s)`
                      : "All balances in this group are square"}
                </p>
              </div>
              <ChevronRight className="h-5 w-5 shrink-0 opacity-70" />
            </button>

            {/* Member Balance Cards */}
            <section className="space-y-2.5">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 px-1">
                Balances
              </h2>

              {balancesData.member_balances.map((m) => {
                const isMe = m.user_id != null && m.user_id === user.user_id;
                const netColor =
                  m.net_balance_paise > 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : m.net_balance_paise < 0
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-slate-500 dark:text-slate-400";
                const initial = (m.display_name || "?").charAt(0).toUpperCase();

                return (
                  <div
                    key={m.member_id}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-sm"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                          isMe
                            ? "bg-emerald-600 text-white"
                            : "bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                        }`}
                      >
                        {initial}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                            {m.display_name}
                            {isMe ? " (Me)" : ""}
                          </p>
                          {!m.is_claimed && (
                            <span className="shrink-0 rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                              Unclaimed
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Paid {formatPaise(m.paid_paise, currency)} · Share{" "}
                          {formatPaise(m.share_paise, currency)}
                        </p>
                      </div>
                    </div>

                    <span className={`shrink-0 text-sm font-bold ${netColor}`}>
                      {m.net_balance_paise === 0
                        ? "Settled"
                        : formatPaise(m.net_balance_paise, currency, {
                            showSign: true,
                          })}
                    </span>
                  </div>
                );
              })}
            </section>
          </>
        ) : (
          <PhotosBillsTab groupId={group.group_id} userId={user.user_id} />
        )}
      </main>

      {/* Floating + Add expense Button on Expenses Tab */}
      {activeTab === "expenses" && !loading && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 w-full max-w-md px-4 flex justify-end pointer-events-none z-20">
          <button
            type="button"
            onClick={() => onAddEntry?.(group)}
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white shadow-lg hover:bg-emerald-700 active:scale-95 transition"
          >
            <Plus className="h-4 w-4" />
            Add expense
          </button>
        </div>
      )}

      {/* Share Modal (Group ID + WhatsApp + Copy Link ONLY) */}
      {shareOpen && (
        <ShareModal
          group={group}
          onClose={() => setShareOpen(false)}
          onToast={onToast}
        />
      )}

      {/* Edit Group & Add Participant Modal */}
      {editOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div
            className="absolute inset-0"
            onClick={() => {
              if (!busy) setEditOpen(false);
            }}
          />
          <div className="relative z-10 w-full max-w-sm rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Edit Group
              </h3>
              <button
                type="button"
                disabled={busy}
                onClick={() => setEditOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {editError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{editError}</span>
              </div>
            )}

            <form onSubmit={handleSaveEdit} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Group Name
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  disabled={busy}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Currency
                </label>
                <select
                  value={editCurrency}
                  onChange={(e) => setEditCurrency(e.target.value)}
                  disabled={busy}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="INR">INR (₹)</option>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                </select>
              </div>

              <button
                type="submit"
                disabled={busy || !editName.trim()}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Save Changes
              </button>
            </form>

            <div className="border-t border-slate-200 dark:border-slate-800 pt-3.5 space-y-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Add Friend to Group
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={25}
                  placeholder="Friend's name"
                  value={newParticipant}
                  onChange={(e) => setNewParticipant(e.target.value)}
                  disabled={busy}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={busy || !newParticipant.trim()}
                  onClick={handleAddParticipant}
                  className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-slate-900 dark:bg-slate-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Add
                </button>
              </div>
              <p className="text-[11px] text-slate-400">
                Pre-added friends can join later using code {group.invite_code}.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Delete Group Confirmation Modal */}
      {deleteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div
            className="absolute inset-0"
            onClick={() => {
              if (!busy) setDeleteOpen(false);
            }}
          />
          <div className="relative z-10 w-full max-w-xs rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Delete &ldquo;{group.name}&rdquo;?
              </h3>
              <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                This permanently removes the group along with all its expenses,
                transfers, and member balances.
              </p>
            </div>
            <div className="flex gap-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => setDeleteOpen(false)}
                className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleDeleteGroup}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 py-2.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Entry Detail Bottom Sheet */}
      {selectedEntry && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45">
          <div
            className="absolute inset-0"
            onClick={() => setSelectedEntry(null)}
          />
          <div className="relative z-10 w-full max-w-md max-h-[82vh] overflow-y-auto rounded-t-3xl border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 pt-4 pb-6 shadow-xl space-y-4">
            <div className="mx-auto h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700" />

            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="inline-block rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                  {selectedEntry.entry_type === "TRANSFER"
                    ? "Settlement"
                    : selectedEntry.entry_type === "INCOME"
                      ? "Income / Reimbursement"
                      : `Expense · ${selectedEntry.split_type}`}
                </span>
                <h3 className="mt-1.5 text-lg font-bold text-slate-900 dark:text-white">
                  {selectedEntry.title}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {formatDate(selectedEntry.entry_date)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEntry(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 p-3.5 flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Total amount
              </span>
              <span className="text-lg font-bold text-slate-900 dark:text-white">
                {formatPaise(selectedEntry.total_amount_paise, currency)}
              </span>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {selectedEntry.entry_type === "TRANSFER"
                  ? "From"
                  : selectedEntry.entry_type === "INCOME"
                    ? "Received by"
                    : "Paid by"}
              </p>
              {selectedEntry.payers.map((p) => (
                <div
                  key={p.payer_id}
                  className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 px-3.5 py-2 text-sm"
                >
                  <span className="text-slate-800 dark:text-slate-200">
                    {p.display_name}
                    {p.user_id != null && p.user_id === user.user_id
                      ? " (Me)"
                      : ""}
                  </span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {formatPaise(p.paid_amount_paise, currency)}
                  </span>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {selectedEntry.entry_type === "TRANSFER"
                  ? "Transferred to"
                  : "Split between"}
              </p>
              {selectedEntry.splits.map((s) => (
                <div
                  key={s.split_id}
                  className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 px-3.5 py-2 text-sm"
                >
                  <span className="text-slate-800 dark:text-slate-200">
                    {s.display_name}
                    {s.user_id != null && s.user_id === user.user_id
                      ? " (Me)"
                      : ""}
                    {s.percentage_value != null && (
                      <span className="ml-1.5 text-xs text-slate-400">
                        ({s.percentage_value}%)
                      </span>
                    )}
                  </span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {formatPaise(s.owed_amount_paise, currency)}
                  </span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => onEditEntry?.(selectedEntry, group)}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteEntry(selectedEntry)}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/70"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Entry Modal */}
      {confirmDeleteEntry && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div
            className="absolute inset-0"
            onClick={() => {
              if (!busy) setConfirmDeleteEntry(null);
            }}
          />
          <div className="relative z-10 w-full max-w-xs rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Delete this entry?
              </h3>
              <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
                &ldquo;{confirmDeleteEntry.title}&rdquo; (
                {formatPaise(confirmDeleteEntry.total_amount_paise, currency)})
                will be removed and balances recalculated.
              </p>
            </div>
            <div className="flex gap-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmDeleteEntry(null)}
                className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleDeleteEntryConfirmed}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 py-2.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}