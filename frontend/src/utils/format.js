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

export function formatDate(isoString) {
  if (!isoString) return "";
  // Treat naive UTC timestamps from SQLite as UTC before converting to local IST
  const hasTimezone = /Z$|[+-]\d{2}:\d{2}$/i.test(isoString);
  const date = new Date(hasTimezone ? isoString : `${isoString}Z`);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}