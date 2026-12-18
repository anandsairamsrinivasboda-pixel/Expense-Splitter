import { useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Loader2,
  MessageCircle,
  Send,
  Smartphone,
  UserPlus,
  Wallet,
  X,
} from "lucide-react";
import {
  copyToClipboard,
  formatPaise,
  paiseToAmountString,
} from "../utils/format";
import {
  getUpiDeepLinks,
  isMobileDevice,
  launchUpiPayment,
} from "../utils/upi";

export default function SettleUpView({
  group,
  user,
  balances,
  onBack,
  onMarkAsPaid,
  onToast,
}) {
  const [showOthers, setShowOthers] = useState(false);
  const [payModal, setPayModal] = useState(null);
  const [requestModal, setRequestModal] = useState(null);
  const [confirmTransfer, setConfirmTransfer] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [copiedField, setCopiedField] = useState("");

  const currency = group.currency || "INR";
  const myNet = balances.my_net_balance_paise;
  const myTransfers = balances.my_transfers || [];
  const otherTransfers = balances.other_transfers || [];

  const heroColor =
    myNet > 0
      ? "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900"
      : myNet < 0
        ? "bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-900"
        : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700";

  function labelForMember(memberUserId, displayName) {
    if (memberUserId != null && memberUserId === user.user_id) {
      return `${displayName} (Me)`;
    }
    return displayName;
  }

  async function handleCopy(label, text) {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedField(label);
      onToast?.(`${label} copied!`);
      setTimeout(() => setCopiedField(""), 2000);
    } else {
      onToast?.(`Could not copy ${label.toLowerCase()}.`);
    }
  }

  async function handleInviteMember(personName) {
    const joinUrl = `${window.location.origin}/?join=${group.invite_code}`;
    const shareText = `Hey ${personName}, join "${group.name}" on Expense Splitter using code ${group.invite_code}: ${joinUrl}`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: group.name,
          text: shareText,
          url: joinUrl,
        });
        return;
      } catch {
        // User dismissed share sheet — fall through to clipboard
      }
    }

    const ok = await copyToClipboard(shareText);
    if (ok) {
      onToast?.(
        `Invite code ${group.invite_code} copied! Share it with ${personName}.`
      );
    } else {
      onToast?.(`Share invite code: ${group.invite_code}`);
    }
  }

  function handlePayNowClick(transfer) {
    const receiverUpi = (transfer.to_upi_id || "").trim();
    setPayModal(transfer);

    if (!receiverUpi) {
      return;
    }

    launchUpiPayment({
      upiId: receiverUpi,
      name: transfer.to_display_name,
      amountPaise: transfer.amount_paise,
      preferredApp: user.preferred_upi_app,
      note: `${group.name} settlement`,
      onDesktopFallback: (copiedUpi, rupees) => {
        onToast?.(
          `Copied ${copiedUpi} (₹${rupees}) — pay via ${
            user.preferred_upi_app || "your UPI app"
          } on mobile.`
        );
      },
    });
  }

  function buildReminderText(transfer) {
    const amountStr = formatPaise(transfer.amount_paise, currency);
    const receiverIsMe =
      transfer.to_user_id != null && transfer.to_user_id === user.user_id;
    const upiLine =
      receiverIsMe && user.upi_id
        ? `\nYou can pay via UPI: ${user.upi_id}`
        : "";
    return `Hi ${transfer.from_display_name}, reminder to settle ${amountStr} to ${transfer.to_display_name} for "${group.name}".${upiLine}`;
  }

  async function handleConfirmMarkPaid() {
    if (!confirmTransfer || submitting) return;
    setSubmitting(true);
    try {
      await onMarkAsPaid(confirmTransfer);
      setConfirmTransfer(null);
      setPayModal(null);
    } finally {
      setSubmitting(false);
    }
  }

  function renderTransferCard(transfer, index, isOther = false) {
    const iOwe =
      !isOther &&
      transfer.from_user_id != null &&
      transfer.from_user_id === user.user_id;
    const isReceiverMember = transfer.to_user_id != null;
    const isPayerMember = transfer.from_user_id != null;
    const hasReceiverUpi = Boolean((transfer.to_upi_id || "").trim());

    const fromLabel = labelForMember(
      transfer.from_user_id,
      transfer.from_display_name
    );
    const toLabel = labelForMember(
      transfer.to_user_id,
      transfer.to_display_name
    );

    return (
      <div
        key={`${transfer.from_member_id}-${transfer.to_member_id}-${index}`}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm"
      >
        <p className="text-center text-sm font-medium text-slate-700 dark:text-slate-200">
          <span className="font-semibold text-slate-900 dark:text-white">
            {fromLabel}
          </span>{" "}
          owes{" "}
          <span className="font-semibold text-slate-900 dark:text-white">
            {toLabel}
          </span>
        </p>

        <p
          className={`mt-1 text-center text-xl font-bold ${
            iOwe
              ? "text-rose-600 dark:text-rose-400"
              : isOther
                ? "text-slate-900 dark:text-white"
                : "text-emerald-600 dark:text-emerald-400"
          }`}
        >
          {formatPaise(transfer.amount_paise, currency)}
        </p>

        {/* Left: Mark as paid | Right: Invite / Pay now / Request */}
        <div className="mt-3.5 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setConfirmTransfer(transfer)}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800 py-2.5 px-3 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors"
          >
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            Mark as paid
          </button>

          {iOwe ? (
            !isReceiverMember ? (
              <button
                type="button"
                onClick={() => handleInviteMember(transfer.to_display_name)}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800 py-2.5 px-3 text-xs font-semibold text-sky-600 dark:text-sky-400 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Invite
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handlePayNowClick(transfer)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 px-3 text-xs font-semibold transition-colors ${
                  hasReceiverUpi
                    ? "bg-emerald-600 text-white hover:bg-emerald-700"
                    : "border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:border-amber-400"
                }`}
              >
                <Wallet className="h-3.5 w-3.5" />
                Pay now
              </button>
            )
          ) : !isPayerMember ? (
            <button
              type="button"
              onClick={() => handleInviteMember(transfer.from_display_name)}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800 py-2.5 px-3 text-xs font-semibold text-sky-600 dark:text-sky-400 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Invite
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setRequestModal(transfer)}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800 py-2.5 px-3 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-emerald-400 transition-colors"
            >
              <Send className="h-3.5 w-3.5" />
              Request
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-10">
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur px-3 py-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1 rounded-xl px-2 py-1.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800"
        >
          <ArrowLeft className="h-5 w-5" />
          <span>Balances</span>
        </button>
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate max-w-[180px] pr-2">
          {group.name}
        </span>
      </header>

      <main className="px-4 pt-5 space-y-4">
        {/* Hero Net Balance */}
        <div className="text-center pb-1">
          <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
            {myNet > 0
              ? "You are owed"
              : myNet < 0
                ? "You owe"
                : "You are all settled up"}
          </p>
          <span
            className={`mt-2 inline-block rounded-full border px-5 py-2 text-2xl font-bold ${heroColor}`}
          >
            {myNet === 0
              ? formatPaise(0, currency)
              : formatPaise(Math.abs(myNet), currency)}
          </span>
        </div>

        {/* Personal Transfers */}
        <section className="space-y-3">
          {myTransfers.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-6 text-center">
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                You have no pending transfers
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Everything involving your balance is settled.
              </p>
            </div>
          ) : (
            myTransfers.map((t, idx) => renderTransferCard(t, idx, false))
          )}
        </section>

        {/* Expandable See others */}
        {otherTransfers.length > 0 && (
          <section className="pt-2 space-y-3">
            <button
              type="button"
              onClick={() => setShowOthers((prev) => !prev)}
              className="mx-auto flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 shadow-sm hover:border-emerald-400 transition-colors"
            >
              {showOthers ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
              <span>
                {showOthers
                  ? "Hide others"
                  : `See others (${otherTransfers.length})`}
              </span>
            </button>

            {showOthers && (
              <div className="space-y-3 pt-1">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 px-1">
                  Others
                </h3>
                {otherTransfers.map((t, idx) =>
                  renderTransferCard(t, idx, true)
                )}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Pay Now / UPI Modal */}
      {payModal && (() => {
        const receiverUpi = (payModal.to_upi_id || "").trim();
        const upiLinks = receiverUpi
          ? getUpiDeepLinks({
              upiId: receiverUpi,
              name: payModal.to_display_name,
              amountPaise: payModal.amount_paise,
              preferredApp: user.preferred_upi_app,
              note: `${group.name} settlement`,
            })
          : null;
        const appName =
          user.preferred_upi_app && user.preferred_upi_app !== "Ask every time"
            ? user.preferred_upi_app
            : "UPI App";

        return (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4">
            <div className="absolute inset-0" onClick={() => setPayModal(null)} />
            <div className="relative z-10 w-full max-w-sm rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Pay {payModal.to_display_name}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Amount: {formatPaise(payModal.amount_paise, currency)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPayModal(null)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="Close"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {!receiverUpi ? (
                <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 p-3.5 text-xs text-amber-800 dark:text-amber-200">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    <strong>{payModal.to_display_name}</strong> hasn&apos;t added a
                    UPI ID on their Profile yet. Pay them cash or directly and
                    tap <strong>Mark as paid</strong> below.
                  </span>
                </div>
              ) : (
                <div className="space-y-3">
                  {currency !== "INR" && (
                    <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
                      UPI supports INR only — verify the converted rupee amount
                      inside your payment app before sending.
                    </div>
                  )}

                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Receiver UPI ID
                        </p>
                        <p className="truncate font-mono text-sm font-semibold text-slate-900 dark:text-white">
                          {receiverUpi}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy("UPI ID", receiverUpi)}
                        className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-slate-900 dark:bg-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-white"
                      >
                        {copiedField === "UPI ID" ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copiedField === "UPI ID" ? "Copied" : "Copy"}
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-700 pt-2">
                      <div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Exact Amount
                        </p>
                        <p className="font-mono text-sm font-semibold text-slate-900 dark:text-white">
                          {paiseToAmountString(payModal.amount_paise)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopy(
                            "Amount",
                            paiseToAmountString(payModal.amount_paise)
                          )
                        }
                        className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-600 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                      >
                        {copiedField === "Amount" ? (
                          <Check className="h-3 w-3 text-emerald-600" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copiedField === "Amount" ? "Copied" : "Copy"}
                      </button>
                    </div>
                  </div>

                  {isMobileDevice() ? (
                    <div className="space-y-2">
                      <a
                        href={upiLinks.preferredUrl}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        <Smartphone className="h-4 w-4" />
                        Open {appName}
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                      {upiLinks.preferredUrl !== upiLinks.genericUrl && (
                        <a
                          href={upiLinks.genericUrl}
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
                        >
                          Open any UPI app
                        </a>
                      )}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
                      Opening UPI apps works on phones. Copy the UPI ID and
                      amount above to pay from your phone, then mark it paid.
                    </p>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  const target = payModal;
                  setPayModal(null);
                  setConfirmTransfer(target);
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
              >
                <CheckCircle2 className="h-4 w-4" />
                I&apos;ve paid — Mark as paid
              </button>
            </div>
          </div>
        );
      })()}

      {/* Request Reminder Modal */}
      {requestModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div
            className="absolute inset-0"
            onClick={() => setRequestModal(null)}
          />
          <div className="relative z-10 w-full max-w-sm rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Request Payment
              </h3>
              <button
                type="button"
                onClick={() => setRequestModal(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3.5 text-xs text-slate-700 dark:text-slate-200 whitespace-pre-line">
              {buildReminderText(requestModal)}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const url = `https://wa.me/?text=${encodeURIComponent(
                    buildReminderText(requestModal)
                  )}`;
                  window.open(url, "_blank", "noopener,noreferrer");
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <MessageCircle className="h-4 w-4" />
                WhatsApp
              </button>
              <button
                type="button"
                onClick={() =>
                  handleCopy("Reminder", buildReminderText(requestModal))
                }
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                {copiedField === "Reminder" ? (
                  <Check className="h-4 w-4 text-emerald-600" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                {copiedField === "Reminder" ? "Copied" : "Copy text"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Mark as Paid Modal */}
      {confirmTransfer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div
            className="absolute inset-0"
            onClick={() => {
              if (!submitting) setConfirmTransfer(null);
            }}
          />
          <div className="relative z-10 w-full max-w-xs rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Record Settlement?
              </h3>
              <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Mark{" "}
                <strong>
                  {labelForMember(
                    confirmTransfer.from_user_id,
                    confirmTransfer.from_display_name
                  )}
                </strong>{" "}
                →{" "}
                <strong>
                  {labelForMember(
                    confirmTransfer.to_user_id,
                    confirmTransfer.to_display_name
                  )}
                </strong>{" "}
                for{" "}
                <strong>
                  {formatPaise(confirmTransfer.amount_paise, currency)}
                </strong>{" "}
                as paid? This adds a Transfer entry without changing spending
                totals.
              </p>
            </div>

            <div className="flex gap-2.5">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmTransfer(null)}
                className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleConfirmMarkPaid}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}