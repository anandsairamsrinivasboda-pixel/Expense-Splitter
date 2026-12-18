import { useState } from "react";
import {
  Check,
  ChevronRight,
  Copy,
  Link2,
  MessageCircle,
  Share2,
  X,
} from "lucide-react";
import { copyToClipboard } from "../utils/format";

export default function ShareModal({ group, onClose, onToast }) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const inviteLink = `${window.location.origin}/join/${group.invite_code}`;
  const shareMessage = `Join my Expense Splitter group "${group.name}"!\nGroup ID / Code: ${group.invite_code}\nInvite link: ${inviteLink}`;

  async function handleCopyCode() {
    const ok = await copyToClipboard(group.invite_code);
    if (ok) {
      setCopiedCode(true);
      onToast?.("Group ID copied!");
      setTimeout(() => setCopiedCode(false), 2000);
    } else {
      onToast?.("Could not copy automatically. Please select the code.");
    }
  }

  async function handleCopyLink() {
    const ok = await copyToClipboard(inviteLink);
    if (ok) {
      setCopiedLink(true);
      onToast?.("Invite link copied!");
      setTimeout(() => setCopiedLink(false), 2000);
    } else {
      onToast?.("Could not copy link. Please share via WhatsApp.");
    }
  }

  function handleWhatsApp() {
    const url = `https://wa.me/?text=${encodeURIComponent(shareMessage)}`;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="absolute inset-0" onClick={onClose} />

      <div className="relative z-10 w-full max-w-sm rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200"
          aria-label="Close"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="text-center pt-1 pb-4">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
            <Share2 className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white leading-snug">
            Share &ldquo;{group.name}&rdquo;
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Invite friends to join and track expenses together
          </p>
        </div>

        {/* Group ID / 6-Digit Code */}
        <div className="mb-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-4 py-3.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400 text-center">
            Group ID (6-Digit Code)
          </p>
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="font-mono text-2xl font-bold tracking-[0.2em] text-slate-900 dark:text-white pl-1">
              {group.invite_code}
            </span>
            <button
              type="button"
              onClick={handleCopyCode}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
                copiedCode
                  ? "bg-emerald-600 text-white"
                  : "bg-slate-900 dark:bg-slate-700 text-white hover:opacity-90"
              }`}
            >
              {copiedCode ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </>
              )}
            </button>
          </div>
        </div>

        {/* Share Options: WhatsApp & Copy Link only */}
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={handleWhatsApp}
            className="w-full flex items-center justify-between rounded-2xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3.5 text-left hover:border-emerald-400 transition-colors"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white">
                <MessageCircle className="h-4.5 w-4.5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-emerald-950 dark:text-emerald-100">
                  Via WhatsApp
                </p>
                <p className="text-[11px] text-emerald-700/80 dark:text-emerald-300/80">
                  Send link &amp; 6-digit code
                </p>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </button>

          <button
            type="button"
            onClick={handleCopyLink}
            className="w-full flex items-center justify-between rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 px-4 py-3.5 text-left hover:border-emerald-400 transition-colors"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                {copiedLink ? (
                  <Check className="h-4.5 w-4.5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Link2 className="h-4.5 w-4.5" />
                )}
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  {copiedLink ? "Link Copied!" : "Copy Link"}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
                  {inviteLink}
                </p>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 text-slate-400" />
          </button>
        </div>
      </div>
    </div>
  );
}