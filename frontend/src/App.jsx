import { useEffect, useState } from "react";
import {
  AlertCircle,
  Bell,
  Check,
  Home,
  Loader2,
  LogOut,
  Pencil,
  Smartphone,
  Star,
  Trash2,
  User,
  Wallet,
  X,
} from "lucide-react";
import { api } from "./api";
import AuthPage from "./components/AuthPage";
import GroupLedgerPage from "./components/GroupLedgerPage";
import GroupSheet from "./components/GroupSheet";
import HomePage from "./components/HomePage";
import { formatPaise } from "./utils/format";

const USER_KEY = "expense_splitter_user";
const THEME_KEY = "expense_splitter_theme";

const RATING_LABELS = {
  1: "Poor",
  2: "Fair",
  3: "Good",
  4: "Very Good",
  5: "Excellent",
};

function loadSavedUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function toPaise(amountStr) {
  const num = Number.parseFloat(amountStr);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * 100);
}

function paiseToInput(paise) {
  if (!paise) return "";
  return (paise / 100).toFixed(2);
}

function toDateInputValue(isoString) {
  const parsed = isoString
    ? new Date(
        /Z$|[+-]\d{2}:\d{2}$/i.test(isoString) ? isoString : `${isoString}Z`
      )
    : new Date();
  const d = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function normalizePreferredApp(app) {
  if (!app || app === "Ask every time") return "";
  if (app === "Google Pay") return "GPay";
  return app;
}

function EntryModal({ group, user, editingEntry, onClose, onSaved }) {
  const [members, setMembers] = useState(group.members || []);
  const [loadingMembers, setLoadingMembers] = useState(!group.members?.length);

  const isEdit = Boolean(editingEntry);
  const [entryType, setEntryType] = useState(
    editingEntry?.entry_type || "EXPENSE"
  );
  const [title, setTitle] = useState(editingEntry?.title || "");
  const [amountStr, setAmountStr] = useState(
    editingEntry ? paiseToInput(editingEntry.total_amount_paise) : ""
  );
  const [entryDate, setEntryDate] = useState(
    toDateInputValue(editingEntry?.entry_date)
  );

  // Payers state
  const [multiPayer, setMultiPayer] = useState(
    (editingEntry?.payers?.length || 0) > 1
  );
  const [singlePayerId, setSinglePayerId] = useState("");
  const [payerAmounts, setPayerAmounts] = useState({});

  // Splits state
  const [splitType, setSplitType] = useState(
    editingEntry?.split_type || "EQUALLY"
  );
  const [selectedMemberIds, setSelectedMemberIds] = useState([]);
  const [splitPercentages, setSplitPercentages] = useState({});
  const [splitAmounts, setSplitAmounts] = useState({});
  const [transferToId, setTransferToId] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  useEffect(() => {
    if (group.members?.length) {
      setMembers(group.members);
      setLoadingMembers(false);
      return;
    }
    let cancelled = false;
    api
      .getGroup(group.group_id, user.user_id)
      .then((detail) => {
        if (!cancelled) {
          setMembers(detail.members || []);
          setLoadingMembers(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setFormError(err.message);
          setLoadingMembers(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [group.group_id, group.members, user.user_id]);

  // Initialize payer & split selections once members are ready
  useEffect(() => {
    if (members.length === 0) return;
    const myMember = members.find((m) => m.user_id === user.user_id);
    const defaultFromId = String(
      editingEntry?.payers?.[0]?.member_id ??
        myMember?.member_id ??
        members[0].member_id
    );
    setSinglePayerId(defaultFromId);

    const initialPayerMap = {};
    for (const p of editingEntry?.payers || []) {
      initialPayerMap[p.member_id] = paiseToInput(p.paid_amount_paise);
    }
    setPayerAmounts(initialPayerMap);

    const fallbackToMember =
      members.find((m) => String(m.member_id) !== defaultFromId) || members[0];

    if (editingEntry) {
      setSelectedMemberIds(
        editingEntry.splits.map((s) => String(s.member_id))
      );
      const pctMap = {};
      const amtMap = {};
      for (const s of editingEntry.splits) {
        if (s.percentage_value != null) {
          pctMap[s.member_id] = String(s.percentage_value);
        }
        amtMap[s.member_id] = paiseToInput(s.owed_amount_paise);
      }
      setSplitPercentages(pctMap);
      setSplitAmounts(amtMap);

      if (editingEntry.entry_type === "TRANSFER" && editingEntry.splits?.[0]) {
        setTransferToId(String(editingEntry.splits[0].member_id));
      } else {
        setTransferToId(String(fallbackToMember.member_id));
      }
    } else {
      setSelectedMemberIds(members.map((m) => String(m.member_id)));
      setTransferToId(String(fallbackToMember.member_id));
    }
  }, [members, editingEntry, user.user_id]);

  const currency = group.currency || "INR";
  const totalPaise = toPaise(amountStr);

  // Exact equal split preview matching backend integer paise remainder order
  const equalShareByMember = {};
  if (
    splitType === "EQUALLY" &&
    selectedMemberIds.length > 0 &&
    totalPaise > 0
  ) {
    const sortedIds = [...selectedMemberIds]
      .map(Number)
      .sort((a, b) => a - b);
    const base = Math.floor(totalPaise / sortedIds.length);
    const rem = totalPaise % sortedIds.length;
    sortedIds.forEach((id, idx) => {
      equalShareByMember[id] = base + (idx < rem ? 1 : 0);
    });
  }

  function toggleEqualMember(memberIdStr) {
    setSelectedMemberIds((prev) =>
      prev.includes(memberIdStr)
        ? prev.filter((id) => id !== memberIdStr)
        : [...prev, memberIdStr]
    );
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setFormError("");

    if (totalPaise <= 0) {
      setFormError("Please enter an amount greater than 0.");
      return;
    }

    const cleanedTitle = title.trim();
    if (entryType !== "TRANSFER" && !cleanedTitle) {
      setFormError("Please enter a title for this entry.");
      return;
    }

    const isoDate = entryDate ? `${entryDate}T12:00:00Z` : undefined;

    if (entryType === "TRANSFER") {
      if (!singlePayerId || !transferToId || singlePayerId === transferToId) {
        setFormError("Sender and receiver must be two different members.");
        return;
      }
      const payload = {
        group_id: group.group_id,
        entry_type: "TRANSFER",
        title: cleanedTitle || undefined,
        total_amount_paise: totalPaise,
        entry_date: isoDate,
        payers: [
          {
            member_id: Number(singlePayerId),
            paid_amount_paise: totalPaise,
          },
        ],
        splits: [{ member_id: Number(transferToId) }],
      };

      setSubmitting(true);
      try {
        if (isEdit) {
          await api.updateEntry(editingEntry.entry_id, user.user_id, payload);
        } else {
          await api.createEntry(user.user_id, payload);
        }
        onSaved(isEdit ? "Settlement updated!" : "Settlement recorded!");
      } catch (err) {
        setFormError(err.message);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Build payers array
    let payers = [];
    if (!multiPayer) {
      payers = [
        {
          member_id: Number(singlePayerId),
          paid_amount_paise: totalPaise,
        },
      ];
    } else {
      for (const m of members) {
        const p = toPaise(payerAmounts[m.member_id] || "");
        if (p > 0) {
          payers.push({ member_id: m.member_id, paid_amount_paise: p });
        }
      }
      const paidSum = payers.reduce((acc, p) => acc + p.paid_amount_paise, 0);
      if (payers.length === 0 || paidSum !== totalPaise) {
        setFormError(
          `Payer amounts (${formatPaise(
            paidSum,
            currency
          )}) must equal total (${formatPaise(totalPaise, currency)}).`
        );
        return;
      }
    }

    // Build splits array
    let splits = [];
    if (splitType === "EQUALLY") {
      if (selectedMemberIds.length === 0) {
        setFormError("Select at least one person to split with.");
        return;
      }
      splits = selectedMemberIds.map((id) => ({ member_id: Number(id) }));
    } else if (splitType === "PERCENTAGE") {
      let pctSum = 0;
      for (const m of members) {
        const pct = Number.parseFloat(splitPercentages[m.member_id] || "");
        if (Number.isFinite(pct) && pct > 0) {
          pctSum += pct;
          splits.push({ member_id: m.member_id, percentage_value: pct });
        }
      }
      if (splits.length === 0 || Math.abs(pctSum - 100) > 0.01) {
        setFormError(
          `Percentages must add up to 100% (currently ${pctSum.toFixed(1)}%).`
        );
        return;
      }
    } else {
      let owedSum = 0;
      for (const m of members) {
        const owed = toPaise(splitAmounts[m.member_id] || "");
        if (owed > 0) {
          owedSum += owed;
          splits.push({ member_id: m.member_id, owed_amount_paise: owed });
        }
      }
      if (splits.length === 0 || owedSum !== totalPaise) {
        setFormError(
          `Split amounts (${formatPaise(
            owedSum,
            currency
          )}) must equal total (${formatPaise(totalPaise, currency)}).`
        );
        return;
      }
    }

    const payload = {
      group_id: group.group_id,
      entry_type: entryType,
      title: cleanedTitle,
      total_amount_paise: totalPaise,
      split_type: splitType,
      entry_date: isoDate,
      payers,
      splits,
    };

    setSubmitting(true);
    try {
      if (isEdit) {
        await api.updateEntry(editingEntry.entry_id, user.user_id, payload);
      } else {
        await api.createEntry(user.user_id, payload);
      }
      onSaved(isEdit ? "Entry updated!" : "Entry added!");
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 p-0 sm:p-4">
      <div
        className="absolute inset-0"
        onClick={() => {
          if (!submitting) onClose();
        }}
      />
      <div className="relative z-10 w-full max-w-md max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {isEdit ? "Edit Entry" : "Add Entry"}
          </h2>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close entry modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Entry Type Selector */}
        <div className="grid grid-cols-3 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
          {[
            { id: "EXPENSE", label: "Expense" },
            { id: "INCOME", label: "Income" },
            { id: "TRANSFER", label: "Transfer" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              disabled={submitting}
              onClick={() => setEntryType(t.id)}
              className={`rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                entryType === t.id
                  ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-400"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {formError && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{formError}</span>
          </div>
        )}

        {loadingMembers ? (
          <div className="flex items-center justify-center py-10 text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin mr-2" />
            <span className="text-xs">Loading members...</span>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Title */}
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {entryType === "TRANSFER" ? "Note (optional)" : "Title"}
              </label>
              <input
                type="text"
                placeholder={
                  entryType === "TRANSFER"
                    ? "Auto-filled as Settlement if blank"
                    : "e.g., Mess dinner, Auto fare"
                }
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={submitting}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            {/* Amount & Date */}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Amount ({currency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  placeholder="0.00"
                  value={amountStr}
                  onChange={(e) => setAmountStr(e.target.value)}
                  disabled={submitting}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  When
                </label>
                <input
                  type="date"
                  value={entryDate}
                  onChange={(e) => setEntryDate(e.target.value)}
                  disabled={submitting}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            {entryType === "TRANSFER" ? (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    From
                  </label>
                  <select
                    value={singlePayerId}
                    onChange={(e) => setSinglePayerId(e.target.value)}
                    disabled={submitting}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100"
                  >
                    {members.map((m) => (
                      <option key={m.member_id} value={m.member_id}>
                        {m.display_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    To
                  </label>
                  <select
                    value={transferToId}
                    onChange={(e) => setTransferToId(e.target.value)}
                    disabled={submitting}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100"
                  >
                    {members.map((m) => (
                      <option key={m.member_id} value={m.member_id}>
                        {m.display_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
              <>
                {/* Payer Section */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      {entryType === "INCOME" ? "Received by" : "Paid by"}
                    </label>
                    {members.length > 1 && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => setMultiPayer((prev) => !prev)}
                        className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400"
                      >
                        {multiPayer ? "Single payer" : "Multiple payers"}
                      </button>
                    )}
                  </div>

                  {!multiPayer ? (
                    <select
                      value={singlePayerId}
                      onChange={(e) => setSinglePayerId(e.target.value)}
                      disabled={submitting}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100"
                    >
                      {members.map((m) => (
                        <option key={m.member_id} value={m.member_id}>
                          {m.display_name}
                          {m.user_id === user.user_id ? " (Me)" : ""}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="space-y-2 rounded-2xl border border-slate-200 dark:border-slate-800 p-3">
                      {members.map((m) => (
                        <div
                          key={m.member_id}
                          className="flex items-center justify-between gap-2"
                        >
                          <span className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate">
                            {m.display_name}
                          </span>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder="0.00"
                            disabled={submitting}
                            value={payerAmounts[m.member_id] || ""}
                            onChange={(e) =>
                              setPayerAmounts((prev) => ({
                                ...prev,
                                [m.member_id]: e.target.value,
                              }))
                            }
                            className="w-28 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-right text-xs"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Split Section */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      Split
                    </label>
                    <div className="flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-[11px] font-semibold">
                      {[
                        { id: "EQUALLY", label: "Equally" },
                        { id: "PERCENTAGE", label: "By %" },
                        { id: "AMOUNT", label: "By amount" },
                      ].map((mode) => (
                        <button
                          key={mode.id}
                          type="button"
                          disabled={submitting}
                          onClick={() => setSplitType(mode.id)}
                          className={`rounded-md px-2 py-1 ${
                            splitType === mode.id
                              ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs"
                              : "text-slate-500 dark:text-slate-400"
                          }`}
                        >
                          {mode.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5 rounded-2xl border border-slate-200 dark:border-slate-800 p-3">
                    {members.map((m) => {
                      const idStr = String(m.member_id);
                      const checked = selectedMemberIds.includes(idStr);
                      const equalShare = equalShareByMember[m.member_id] || 0;

                      return (
                        <div
                          key={m.member_id}
                          className="flex items-center justify-between gap-2 py-1"
                        >
                          {splitType === "EQUALLY" ? (
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => toggleEqualMember(idStr)}
                              className="flex items-center gap-2.5 text-left min-w-0 flex-1"
                            >
                              <span
                                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                  checked
                                    ? "border-emerald-600 bg-emerald-600 text-white"
                                    : "border-slate-300 dark:border-slate-600"
                                }`}
                              >
                                {checked && <Check className="h-3 w-3" />}
                              </span>
                              <span className="truncate text-xs font-medium text-slate-800 dark:text-slate-200">
                                {m.display_name}
                              </span>
                            </button>
                          ) : (
                            <span className="truncate text-xs font-medium text-slate-800 dark:text-slate-200">
                              {m.display_name}
                            </span>
                          )}

                          {splitType === "EQUALLY" ? (
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              {checked
                                ? formatPaise(equalShare, currency)
                                : formatPaise(0, currency)}
                            </span>
                          ) : splitType === "PERCENTAGE" ? (
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                max="100"
                                placeholder="0"
                                disabled={submitting}
                                value={splitPercentages[m.member_id] || ""}
                                onChange={(e) =>
                                  setSplitPercentages((prev) => ({
                                    ...prev,
                                    [m.member_id]: e.target.value,
                                  }))
                                }
                                className="w-20 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-right text-xs"
                              />
                              <span className="text-xs text-slate-400">%</span>
                            </div>
                          ) : (
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              placeholder="0.00"
                              disabled={submitting}
                              value={splitAmounts[m.member_id] || ""}
                              onChange={(e) =>
                                setSplitAmounts((prev) => ({
                                  ...prev,
                                  [m.member_id]: e.target.value,
                                }))
                              }
                              className="w-24 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-right text-xs"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {isEdit ? "Save Changes" : "Save Entry"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

function ProfileView({ user, onUserUpdated, onLogout, onOpenHome, onToast }) {
  const [isEditing, setIsEditing] = useState(false);
  const [fullName, setFullName] = useState(user.full_name || "");
  const [nickname, setNickname] = useState(user.nickname || "");
  const [upiId, setUpiId] = useState(user.upi_id || "");
  const [preferredApp, setPreferredApp] = useState(
    normalizePreferredApp(user.preferred_upi_app)
  );
  const [notificationsEnabled, setNotificationsEnabled] = useState(
    user.notifications_enabled ?? true
  );
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");

  // Keep local form fields in sync when background profile refresh arrives
  useEffect(() => {
    if (isEditing) return;
    setFullName(user.full_name || "");
    setNickname(user.nickname || "");
    setUpiId(user.upi_id || "");
    setPreferredApp(normalizePreferredApp(user.preferred_upi_app));
    setNotificationsEnabled(user.notifications_enabled ?? true);
  }, [user, isEditing]);

  function startEditing() {
    setFullName(user.full_name || "");
    setNickname(user.nickname || "");
    setUpiId(user.upi_id || "");
    setPreferredApp(normalizePreferredApp(user.preferred_upi_app));
    setNotificationsEnabled(user.notifications_enabled ?? true);
    setError("");
    setIsEditing(true);
  }

  function cancelEditing() {
    setFullName(user.full_name || "");
    setNickname(user.nickname || "");
    setUpiId(user.upi_id || "");
    setPreferredApp(normalizePreferredApp(user.preferred_upi_app));
    setNotificationsEnabled(user.notifications_enabled ?? true);
    setError("");
    setIsEditing(false);
  }

  async function handleSave(e) {
    e.preventDefault();
    const trimmedName = fullName.trim();
    const trimmedNick = nickname.trim();
    if (!trimmedName || !trimmedNick) {
      setError("Full name and public nickname cannot be empty.");
      return;
    }

    setError("");
    setSaving(true);
    try {
      const updated = await api.updateProfile(user.user_id, {
        full_name: trimmedName,
        nickname: trimmedNick,
        upi_id: upiId.trim() || null,
        preferred_upi_app: preferredApp || null,
        notifications_enabled: notificationsEnabled,
      });
      onUserUpdated(updated);
      setIsEditing(false);
      onToast("Profile saved!");
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteProfile() {
    setDeleting(true);
    setError("");
    try {
      await api.deleteProfile(user.user_id);
      onLogout("Account deactivated.");
    } catch (err) {
      setError(err.message);
      setDeleting(false);
      setConfirmDelete(false);
    }
  }

  const displayPreferredApp =
    normalizePreferredApp(user.preferred_upi_app) || "Any UPI App";

  return (
    <div className="min-h-screen pb-24 p-4 space-y-4">
      <div className="pt-2 text-center space-y-1.5">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-600 text-lg font-bold text-white">
          {(user.full_name || "?").charAt(0).toUpperCase()}
        </div>
        <h1 className="text-lg font-bold text-slate-900 dark:text-white">
          {user.full_name}
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {user.email}
        </p>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-300">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {!isEditing ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm space-y-3.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Profile Details
            </h2>
            <button
              type="button"
              onClick={startEditing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
            >
              <Pencil className="h-3.5 w-3.5" />
              Edit
            </button>
          </div>

          <div className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Full Name
              </span>
              <span className="font-medium text-slate-900 dark:text-slate-100 text-right truncate">
                {user.full_name || "—"}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Public Nickname
              </span>
              <span className="font-medium text-slate-900 dark:text-slate-100 text-right truncate">
                {user.nickname || "—"}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Email
              </span>
              <span className="font-medium text-slate-900 dark:text-slate-100 text-right truncate">
                {user.email || "—"}
              </span>
            </div>
          </div>

          <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-3">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Wallet className="h-3.5 w-3.5 text-emerald-600" />
              UPI & Payments
            </p>

            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                My UPI ID
              </span>
              <span
                className={`text-right truncate ${
                  user.upi_id
                    ? "font-medium text-slate-900 dark:text-slate-100"
                    : "text-xs italic text-slate-400 dark:text-slate-500"
                }`}
              >
                {user.upi_id || "Not added yet"}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                <Smartphone className="h-3.5 w-3.5 text-slate-400" />
                Preferred UPI App
              </span>
              <span className="font-medium text-slate-900 dark:text-slate-100">
                {displayPreferredApp}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-3">
            <span className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
              <Bell className="h-4 w-4 text-slate-400" />
              Notifications
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                user.notifications_enabled ?? true
                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                  : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
              }`}
            >
              {user.notifications_enabled ?? true ? "On" : "Off"}
            </span>
          </div>
        </div>
      ) : (
        <form
          onSubmit={handleSave}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm space-y-3.5"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Edit Profile
            </h2>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Full Name
            </label>
            <input
              type="text"
              required
              disabled={saving}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Public Nickname
            </label>
            <input
              type="text"
              required
              disabled={saving}
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-3">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Wallet className="h-3.5 w-3.5 text-emerald-600" />
              UPI & Payments
            </p>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                My UPI ID (to receive money)
              </label>
              <input
                type="text"
                placeholder="e.g., anand@ybl"
                disabled={saving}
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Preferred UPI App
              </label>
              <div className="relative">
                <Smartphone className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <select
                  disabled={saving}
                  value={preferredApp}
                  onChange={(e) => setPreferredApp(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-9 pr-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="">Any UPI App</option>
                  <option value="PhonePe">PhonePe</option>
                  <option value="GPay">GPay</option>
                  <option value="Paytm">Paytm</option>
                  <option value="FamPay">FamPay</option>
                  <option value="BHIM">BHIM</option>
                </select>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-3">
            <span className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
              <Bell className="h-4 w-4 text-slate-400" />
              Notifications
            </span>
            <input
              type="checkbox"
              disabled={saving}
              checked={notificationsEnabled}
              onChange={(e) => setNotificationsEnabled(e.target.checked)}
              className="h-4 w-4 accent-emerald-600"
            />
          </div>

          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={cancelEditing}
              className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Save
            </button>
          </div>
        </form>
      )}

      <button
        type="button"
        disabled={deleting}
        onClick={() => onLogout("Logged out.")}
        className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50"
      >
        <LogOut className="h-4 w-4" />
        Log Out
      </button>

      {!confirmDelete ? (
        <button
          type="button"
          onClick={() => setConfirmDelete(true)}
          className="w-full py-2 text-center text-xs font-semibold text-rose-600 dark:text-rose-400"
        >
          Delete Profile
        </button>
      ) : (
        <div className="rounded-2xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 p-3.5 space-y-2.5">
          <p className="text-xs text-rose-800 dark:text-rose-200">
            Deactivate your profile? Past group bill math remains intact for
            your friends.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={deleting}
              onClick={() => setConfirmDelete(false)}
              className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-2 text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={handleDeleteProfile}
              className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl bg-rose-600 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              {deleting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
              Confirm Delete
            </button>
          </div>
        </div>
      )}

      <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-md border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 grid grid-cols-2">
        <button
          type="button"
          onClick={onOpenHome}
          className="flex flex-col items-center gap-1 py-2.5 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
        >
          <Home className="h-5 w-5" />
          <span className="text-[11px] font-medium">Home</span>
        </button>
        <button
          type="button"
          className="flex flex-col items-center gap-1 py-2.5 text-emerald-600 dark:text-emerald-400"
        >
          <User className="h-5 w-5" />
          <span className="text-[11px] font-semibold">Profile</span>
        </button>
      </nav>
    </div>
  );
}

function FeedbackModal({ user, onClose, onSubmitted }) {
  const [rating, setRating] = useState(0);
  const [hoveredRating, setHoveredRating] = useState(0);
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const activeStar = hoveredRating || rating;

  async function handleSubmit(e) {
    e.preventDefault();
    const trimmed = message.trim();
    if (!trimmed) {
      setError("Please write your feedback before submitting.");
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      await api.submitFeedback({
        user_id: user.user_id,
        rating: rating > 0 ? rating : null,
        message: trimmed,
      });
      onSubmitted();
    } catch (err) {
      setError(err.message || "Could not send feedback.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 p-0 sm:p-4">
      <div
        className="absolute inset-0"
        onClick={() => {
          if (!submitting) onClose();
        }}
      />
      <div className="relative z-10 w-full max-w-md rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Review / Feedback
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Rate your experience and send feedback directly to the developer.
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close feedback modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* 5-Star Rating Picker */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Rating (out of 5)
              </label>
              {activeStar > 0 && (
                <span className="text-xs font-semibold text-amber-500">
                  {activeStar}/5 · {RATING_LABELS[activeStar]}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((num) => {
                const filled = num <= activeStar;
                return (
                  <button
                    key={num}
                    type="button"
                    disabled={submitting}
                    onMouseEnter={() => setHoveredRating(num)}
                    onMouseLeave={() => setHoveredRating(0)}
                    onClick={() =>
                      setRating((prev) => (prev === num ? 0 : num))
                    }
                    aria-label={`Rate ${num} out of 5 stars`}
                    className="rounded-xl p-2 hover:bg-slate-100 dark:hover:bg-slate-800 transition-transform active:scale-95"
                  >
                    <Star
                      className={`h-7 w-7 transition-colors ${
                        filled
                          ? "fill-amber-400 text-amber-400"
                          : "text-slate-300 dark:text-slate-600"
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Feedback Message */}
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Your feedback
            </label>
            <textarea
              rows={4}
              maxLength={1000}
              required
              placeholder="What do you like? Any bugs or suggestions?"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              disabled={submitting}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="flex gap-2.5">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !message.trim()}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Send Feedback
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState(loadSavedUser);
  const [darkMode, setDarkMode] = useState(
    () => localStorage.getItem(THEME_KEY) === "dark"
  );
  const [tab, setTab] = useState("home"); // "home" | "profile"
  const [selectedGroup, setSelectedGroup] = useState(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [ledgerRefreshKey, setLedgerRefreshKey] = useState(0);
  const [entryModal, setEntryModal] = useState(null); // { group, editingEntry }
  const [toast, setToast] = useState("");

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add("dark");
      localStorage.setItem(THEME_KEY, "dark");
    } else {
      root.classList.remove("dark");
      localStorage.setItem(THEME_KEY, "light");
    }
  }, [darkMode]);

  // Confirm saved session still exists & isn't soft-deleted
  useEffect(() => {
    if (!user?.user_id) return;
    let cancelled = false;
    api
      .getProfile(user.user_id)
      .then((fresh) => {
        if (!cancelled) {
          setUser(fresh);
          localStorage.setItem(USER_KEY, JSON.stringify(fresh));
        }
      })
      .catch((err) => {
        if (!cancelled && [400, 401, 404].includes(err.status)) {
          localStorage.removeItem(USER_KEY);
          setUser(null);
          setTab("home");
          setSelectedGroup(null);
          setSheetOpen(false);
          setEntryModal(null);
          setFeedbackOpen(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [user?.user_id]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 3000);
    return () => clearTimeout(timer);
  }, [toast]);

  function handleAuthSuccess(loggedInUser) {
    localStorage.setItem(USER_KEY, JSON.stringify(loggedInUser));
    setUser(loggedInUser);
    setTab("home");
    setSelectedGroup(null);
  }

  function handleLogout(message = "") {
    localStorage.removeItem(USER_KEY);
    setUser(null);
    setTab("home");
    setSelectedGroup(null);
    setSheetOpen(false);
    setEntryModal(null);
    setFeedbackOpen(false);
    if (message) setToast(message);
  }

  return (
    <div className="min-h-screen bg-slate-200 dark:bg-slate-950 transition-colors">
      <div className="mx-auto min-h-screen max-w-md bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-sm relative">
        {toast && (
          <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 rounded-full bg-slate-900 dark:bg-emerald-600 px-4 py-2 text-xs font-medium text-white shadow-lg">
            {toast}
          </div>
        )}

        {!user ? (
          <AuthPage onAuthSuccess={handleAuthSuccess} />
        ) : selectedGroup ? (
          <GroupLedgerPage
            key={`${selectedGroup.group_id}-${ledgerRefreshKey}`}
            group={selectedGroup}
            user={user}
            onBack={() => {
              setSelectedGroup(null);
              setRefreshKey((k) => k + 1);
            }}
            onGroupChanged={() => setRefreshKey((k) => k + 1)}
            onGroupDeleted={(msg) => {
              setSelectedGroup(null);
              setRefreshKey((k) => k + 1);
              if (msg) setToast(msg);
            }}
            onAddEntry={(grp) =>
              setEntryModal({ group: grp, editingEntry: null })
            }
            onEditEntry={(entry, grp) =>
              setEntryModal({ group: grp, editingEntry: entry })
            }
            onToast={(msg) => setToast(msg)}
          />
        ) : tab === "profile" ? (
          <ProfileView
            user={user}
            onUserUpdated={(updated) => {
              setUser(updated);
              localStorage.setItem(USER_KEY, JSON.stringify(updated));
            }}
            onLogout={handleLogout}
            onOpenHome={() => setTab("home")}
            onToast={(msg) => setToast(msg)}
          />
        ) : (
          <HomePage
            user={user}
            refreshKey={refreshKey}
            darkMode={darkMode}
            onToggleDarkMode={() => setDarkMode((prev) => !prev)}
            onOpenFeedback={() => setFeedbackOpen(true)}
            onOpenGroup={(group) => setSelectedGroup(group)}
            onOpenNewGroup={() => setSheetOpen(true)}
            onOpenProfile={() => setTab("profile")}
          />
        )}

        {sheetOpen && user && (
          <GroupSheet
            user={user}
            onClose={() => setSheetOpen(false)}
            onSuccess={(_group, message) => {
              setSheetOpen(false);
              setRefreshKey((k) => k + 1);
              setToast(message);
            }}
          />
        )}

        {feedbackOpen && user && (
          <FeedbackModal
            user={user}
            onClose={() => setFeedbackOpen(false)}
            onSubmitted={() => {
              setFeedbackOpen(false);
              setToast("Thanks! Your feedback was sent.");
            }}
          />
        )}

        {entryModal && user && (
          <EntryModal
            group={entryModal.group}
            user={user}
            editingEntry={entryModal.editingEntry}
            onClose={() => setEntryModal(null)}
            onSaved={(message) => {
              setEntryModal(null);
              setLedgerRefreshKey((k) => k + 1);
              setRefreshKey((k) => k + 1);
              setToast(message);
            }}
          />
        )}
      </div>
    </div>
  );
}