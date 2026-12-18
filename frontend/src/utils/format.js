const CURRENCY_SYMBOLS = {
  INR: "₹",
  USD: "$",
  EUR: "€",
  GBP: "£",
};

export function formatPaise(paise, currency = "INR", { showSign = false } = {}) {
  const value = Number.isFinite(paise) ? Math.trunc(paise) : 0;
  const abs = Math.abs(value);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  const locale = currency === "INR" ? "en-IN" : "en-US";
  const symbol = CURRENCY_SYMBOLS[currency] || `${currency} `;
  const sign = value < 0 ? "-" : showSign && value > 0 ? "+" : "";
  return `${sign}${symbol}${whole.toLocaleString(locale)}.${frac}`;
}

export function paiseToAmountString(paise) {
  const value = Number.isFinite(paise) ? Math.abs(Math.trunc(paise)) : 0;
  const whole = Math.floor(value / 100);
  const frac = String(value % 100).padStart(2, "0");
  return `${whole}.${frac}`;
}

export function parseUtcDate(isoString) {
  if (!isoString) return null;
  const hasTimezone = /Z$|[+-]\d{2}:\d{2}$/i.test(isoString);
  const date = new Date(hasTimezone ? isoString : `${isoString}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(isoString) {
  const date = parseUtcDate(isoString);
  if (!date) return "";
  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function getLocalDateKey(isoString) {
  const date = parseUtcDate(isoString);
  if (!date) return "unknown";
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatDateHeading(dateKey) {
  if (!dateKey || dateKey === "unknown") return "Other";
  const [y, m, d] = dateKey.split("-").map(Number);
  const target = new Date(y, m - 1, d);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);

  if (target.getTime() === today.getTime()) return "Today";
  if (target.getTime() === yesterday.getTime()) return "Yesterday";
  return target.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export async function copyToClipboard(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy textarea copy
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}