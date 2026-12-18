import { useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { formatPaise } from "../utils/format";

export default function BalancesView({
  balancesData,
  currency = "INR",
  onMarkAsPaid,
  onRequestOrPay,
}) {
  const [drillDownOpen, setDrillDownOpen] = useState(false);
  const [showOthers, setShowOthers] = useState(false);
  const [busyIndex, setBusyIndex] = useState(null);

  const {
    my_member_id: myMemberId,
    my_net_balance_paise: myNet = 0,
    member_balances: members = [],
    my_transfers: myTransfers = [],
    other_transfers: otherTransfers = [],
  } = balancesData || {};

  // Build subtitle like "See how Monica and Rachel need to pay you back"
  function buildBannerSubtitle() {
    if (myNet > 0 && myTransfers.length > 0) {
      const names = myTransfers.map((t) => t.from_display_name);
      const joined =
        names.length === 1
          ? names[0]
          : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
      return `See how ${joined} need to pay you back`;
    }
    if (myNet < 0 && myTransfers.length > 0) {
      const names = myTransfers.map((t) => t.to_display_name);
      const joined =
        names.length === 1
          ? names[0]
          : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
      return `See how to pay ${joined} back`;
    }
    return "Tap to view group settlements";
  }

  async function handleSettleClick(transfer, key) {
    setBusyIndex(key);
    try {
      await onMarkAsPaid(transfer);
    } finally {
      setBusyIndex(null);
    }
  }

  function renderTransferCard(transfer, key) {
    const iOweThem = transfer.from_member_id === myMemberId;
    const fromLabel =
      transfer.from_member_id === myMemberId
        ? `${transfer.from_display_name} (Me)`
        : transfer.from_display_name;
    const toLabel =
      transfer.to_member_id === myMemberId
        ? `${transfer.to_display_name} (Me)`
        : transfer.to_display_name;

    return (
      <div
        key={key}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm text-center space-y-3"
      >
        <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
          <span className="font-bold text-slate-900 dark:text-white">
            {fromLabel}
          </span>{" "}
          owes{" "}
          <span className="font-bold text-slate-900 dark:text-white">
            {toLabel}
          </span>
        </p>

        <p className="text-2xl font-bold text-slate-900 dark:text-white">
          {formatPaise(transfer.amount_paise, currency)}
        </p>

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => onRequestOrPay?.(transfer, iOweThem)}
            className="rounded-xl bg-slate-100 dark:bg-slate-800 py-2.5 text-xs font-semibold text-sky-600 dark:text-sky-400 hover:bg-slate-200/70 dark:hover:bg-slate-700"
          >
            {iOweThem ? "Pay to him" : "Request"}
          </button>

          <button
            type="button"
            disabled={busyIndex === key}
            onClick={() => handleSettleClick(transfer, key)}
            className="rounded-xl bg-slate-100 dark:bg-slate-800 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-700 disabled:opacity-50"
          >
            {busyIndex === key ? "Saving..." : "Mark as paid"}
          </button>
        </div>
      </div>
    );
  }

  // DRILL-DOWN VIEW (Opens only when the top "You are owed" box is pressed)
  if (drillDownOpen) {
    const pillClass =
      myNet > 0
        ? "bg-emerald-500 text-white"
        : myNet < 0
          ? "bg-rose-500 text-white"
          : "bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200";

    return (
      <div className="space-y-5 pb-10">
        <div className="flex items-center">
          <button
            type="button"
            onClick={() => {
              setDrillDownOpen(false);
              setShowOthers(false);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl px-2 py-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Balances
          </button>
        </div>

        {/* Top Summary Pill */}
        <div className="text-center space-y-2 py-2">
          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
            {myNet > 0
              ? "You are owed"
              : myNet < 0
                ? "You owe"
                : "You are all settled up"}
          </p>
          <span
            className={`inline-block rounded-full px-5 py-1.5 text-lg font-bold ${pillClass}`}
          >
            {formatPaise(Math.abs(myNet), currency)}
          </span>
        </div>

        {/* Your Transfers First */}
        <section className="space-y-3">
          {myTransfers.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 text-center text-xs text-slate-500 dark:text-slate-400">
              You have no pending transfers in this group.
            </div>
          ) : (
            myTransfers.map((t, idx) => renderTransferCard(t, `mine-${idx}`))
          )}
        </section>

        {/* Bottom Toggle: "View other's settlements" */}
        <div className="pt-2">
          <button
            type="button"
            onClick={() => setShowOthers((prev) => !prev)}
            className="w-full flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-3 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <span>
              {showOthers
                ? "Hide other's settlements"
                : "View other's settlements"}
            </span>
            {showOthers ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>

          {showOthers && (
            <div className="mt-3 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Other Members' Settlements
              </p>
              {otherTransfers.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                  No transfers needed between other members.
                </div>
              ) : (
                otherTransfers.map((t, idx) =>
                  renderTransferCard(t, `other-${idx}`)
                )
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // MAIN BALANCES TAB VIEW (Matches Tricount Balances Screen)
  return (
    <div className="space-y-5 pb-10">
      {/* Tappable Top Status Card (Green Up / Red Down Icon — No Money-Mouth Emoji) */}
      <button
        type="button"
        onClick={() => setDrillDownOpen(true)}
        className="w-full flex items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-left shadow-sm hover:border-emerald-500/60 transition-colors"
      >
        <div className="flex items-center gap-3.5 min-w-0">
          {myNet > 0 ? (
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-500">
              <TrendingUp className="h-6 w-6" />
            </div>
          ) : myNet < 0 ? (
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-rose-500/15 text-rose-500">
              <TrendingDown className="h-6 w-6" />
            </div>
          ) : (
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
              <CheckCircle2 className="h-6 w-6" />
            </div>
          )}

          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              {myNet > 0
                ? `You are owed ${formatPaise(myNet, currency)}`
                : myNet < 0
                  ? `You owe ${formatPaise(Math.abs(myNet), currency)}`
                  : "You are all settled up"}
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
              {buildBannerSubtitle()}
            </p>
          </div>
        </div>

        <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" />
      </button>

      {/* Member Balances List */}
      <section className="space-y-2.5">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          Balances
        </h3>

        <div className="space-y-2">
          {members.map((m) => {
            const isMe = m.member_id === myMemberId;
            const net = m.net_balance_paise;
            const netColor =
              net > 0
                ? "text-emerald-500"
                : net < 0
                  ? "text-rose-500"
                  : "text-slate-500 dark:text-slate-400";

            return (
              <div
                key={m.member_id}
                className="flex items-center justify-between rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3.5 shadow-sm"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-200 dark:bg-slate-800 text-sm font-bold text-slate-700 dark:text-slate-200">
                    {(m.display_name || "?")[0].toUpperCase()}
                  </div>
                  <div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      {m.display_name}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {isMe
                        ? `Me · Paid ${formatPaise(m.paid_paise, currency)} · Share ${formatPaise(m.share_paise, currency)}`
                        : `Paid ${formatPaise(m.paid_paise, currency)} · Share ${formatPaise(m.share_paise, currency)}`}
                    </p>
                  </div>
                </div>

                <span className={`text-sm font-bold ${netColor}`}>
                  {net === 0
                    ? formatPaise(0, currency)
                    : formatPaise(net, currency, { showSign: true })}
                </span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}