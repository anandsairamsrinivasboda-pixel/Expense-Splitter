import { copyToClipboard, paiseToAmountString } from "./format";

export function buildUpiQuery({ upiId, name, amountPaise, note }) {
  const params = new URLSearchParams({
    pa: (upiId || "").trim(),
    pn: (name || "").trim(),
    am: paiseToAmountString(amountPaise),
    cu: "INR",
  });

  if (note && note.trim()) {
    params.set("tn", note.trim());
  }

  return params.toString();
}

export function getUpiDeepLinks({
  upiId,
  name,
  amountPaise,
  preferredApp,
  note,
}) {
  const query = buildUpiQuery({ upiId, name, amountPaise, note });
  const genericUrl = `upi://pay?${query}`;
  const isAndroid = /Android/i.test(navigator.userAgent || "");

  switch (preferredApp) {
    case "PhonePe":
      return { preferredUrl: `phonepe://pay?${query}`, genericUrl };
    case "Google Pay":
    case "GPay":
      return { preferredUrl: `tez://upi/pay?${query}`, genericUrl };
    case "Paytm":
      return { preferredUrl: `paytmmp://pay?${query}`, genericUrl };
    case "FamPay":
      return {
        preferredUrl: isAndroid
          ? `intent://pay?${query}#Intent;scheme=upi;package=com.fampay.in;end`
          : genericUrl,
        genericUrl,
      };
    default:
      return { preferredUrl: genericUrl, genericUrl };
  }
}

export function isMobileDevice() {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
}

export async function launchUpiPayment({
  upiId,
  name,
  amountPaise,
  preferredApp,
  note,
  onDesktopFallback,
}) {
  const cleanUpi = (upiId || "").trim();
  const amountText = paiseToAmountString(amountPaise);

  if (!isMobileDevice()) {
    await copyToClipboard(cleanUpi);
    onDesktopFallback?.(cleanUpi, amountText);
    return;
  }

  const { preferredUrl, genericUrl } = getUpiDeepLinks({
    upiId: cleanUpi,
    name,
    amountPaise,
    preferredApp,
    note,
  });

  if (preferredUrl === genericUrl) {
    window.location.href = genericUrl;
    return;
  }

  let appOpened = false;
  const handleVisibility = () => {
    if (document.hidden) {
      appOpened = true;
    }
  };
  document.addEventListener("visibilitychange", handleVisibility, {
    once: true,
  });

  window.location.href = preferredUrl;

  setTimeout(() => {
    document.removeEventListener("visibilitychange", handleVisibility);
    if (!appOpened && !document.hidden) {
      window.location.href = genericUrl;
    }
  }, 1200);
}