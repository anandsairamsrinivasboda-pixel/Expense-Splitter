import { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Wallet,
} from "lucide-react";
import { api } from "../api";

export default function AuthPage({ onAuthSuccess }) {
  const [mode, setMode] = useState("signup"); // "signup" | "login"

  // Sign-Up Step 1
  const [fullName, setFullName] = useState("");
  const [nickname, setNickname] = useState("");
  const [email, setEmail] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [debugOtp, setDebugOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);

  // Password fields (shared across Sign-Up Step 2 and Log In)
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  // Status
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  function switchMode(nextMode) {
    setMode(nextMode);
    setError("");
    setNotice("");
    setPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setShowConfirm(false);
  }

  function resetStepOne() {
    setOtpSent(false);
    setOtpVerified(false);
    setOtpCode("");
    setDebugOtp("");
    setPassword("");
    setConfirmPassword("");
    setError("");
    setNotice("");
  }

  async function handleSendOtp() {
    setError("");
    setNotice("");
    setLoading(true);
    try {
      const res = await api.sendOtp({
        full_name: fullName,
        nickname,
        email,
      });
      setOtpSent(true);
      setOtpVerified(false);
      setDebugOtp(res.debug_otp || "");
      setNotice("OTP sent! Enter the 6-digit code below.");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyOtp() {
    setError("");
    setNotice("");
    setLoading(true);
    try {
      await api.verifyOtp({
        email,
        otp_code: otpCode,
      });
      setOtpVerified(true);
      setDebugOtp("");
      setNotice("Email verified! Now set your password below.");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleCreateAccount(e) {
    e.preventDefault();
    setError("");
    setNotice("");

    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      const user = await api.setPassword({
        email,
        password,
        confirm_password: confirmPassword,
      });
      onAuthSuccess(user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleLogin(e) {
    e.preventDefault();
    setError("");
    setNotice("");
    setLoading(true);
    try {
      const user = await api.login({
        email,
        password,
      });
      onAuthSuccess(user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  const inputClass =
    "w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-60";

  return (
    <div className="min-h-screen flex flex-col justify-center px-5 py-8">
      <div className="text-center mb-6">
        <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-sm mb-3">
          <Wallet className="h-6 w-6" />
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Expense Splitter
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          {mode === "signup"
            ? "Create your hostel & trip account"
            : "Log in to view your groups & balances"}
        </p>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
        )}

        {mode === "signup" ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                1. Verify Your Email
              </h2>
              {otpVerified ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 dark:bg-emerald-950 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Verified
                </span>
              ) : otpSent ? (
                <button
                  type="button"
                  onClick={resetStepOne}
                  className="text-xs font-medium text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                >
                  Change details
                </button>
              ) : null}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Full Name
              </label>
              <input
                type="text"
                placeholder="Anand Boda"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                disabled={otpVerified || loading}
                className={inputClass}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Public Nickname
              </label>
              <input
                type="text"
                placeholder="Anand"
                maxLength={20}
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                disabled={otpVerified || loading}
                className={inputClass}
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Shown to friends in future groups and splits (2–20 characters).
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Email
              </label>
              <div className="flex gap-2">
                <input
                  type="email"
                  placeholder="anand@iitr.ac.in"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={otpVerified || loading}
                  className={inputClass}
                />
                {!otpVerified && (
                  <button
                    type="button"
                    onClick={handleSendOtp}
                    disabled={loading}
                    className="shrink-0 rounded-xl bg-slate-900 dark:bg-emerald-600 px-3.5 py-2.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                  >
                    {loading && !otpSent ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : otpSent ? (
                      "Resend"
                    ) : (
                      "Send OTP"
                    )}
                  </button>
                )}
              </div>
            </div>

            {otpSent && !otpVerified && (
              <div className="space-y-2.5 pt-1">
                {debugOtp && (
                  <div className="flex items-center justify-between rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                    <span>
                      Test mode OTP:{" "}
                      <strong className="font-mono tracking-widest">
                        {debugOtp}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setOtpCode(debugOtp)}
                      className="font-semibold underline"
                    >
                      Auto-fill
                    </button>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Verification OTP
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="123456"
                      value={otpCode}
                      onChange={(e) =>
                        setOtpCode(e.target.value.replace(/\D/g, ""))
                      }
                      disabled={loading}
                      className={`${inputClass} font-mono tracking-[0.25em]`}
                    />
                    <button
                      type="button"
                      onClick={handleVerifyOtp}
                      disabled={loading || otpCode.length !== 6}
                      className="shrink-0 rounded-xl bg-emerald-600 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      {loading ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        "Verify OTP"
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {otpVerified && (
              <form
                onSubmit={handleCreateAccount}
                className="space-y-3.5 border-t border-slate-200 dark:border-slate-800 pt-4"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    2. Set Your Password
                  </h2>
                  <button
                    type="button"
                    onClick={resetStepOne}
                    className="text-xs font-medium text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                  >
                    Change email
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Set Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? "text" : "password"}
                      placeholder="Minimum 6 characters"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      disabled={loading}
                      className={`${inputClass} pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      aria-label={
                        showPassword ? "Hide password" : "Show password"
                      }
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Confirm Password
                  </label>
                  <div className="relative">
                    <input
                      type={showConfirm ? "text" : "password"}
                      placeholder="Re-enter password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      disabled={loading}
                      className={`${inputClass} pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirm((prev) => !prev)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      aria-label={
                        showConfirm ? "Hide password" : "Show password"
                      }
                    >
                      {showConfirm ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                  Create Account
                </button>
              </form>
            )}
          </div>
        ) : (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Email
              </label>
              <input
                type="email"
                required
                placeholder="anand@iitr.ac.in"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={loading}
                className={inputClass}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Password
              </label>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={loading}
                  className={`${inputClass} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              Log In
            </button>
          </form>
        )}
      </div>

      <div className="mt-5 text-center">
        {mode === "signup" ? (
          <button
            type="button"
            onClick={() => switchMode("login")}
            className="text-sm text-slate-600 dark:text-slate-400"
          >
            Already have an account?{" "}
            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
              Log In
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => switchMode("signup")}
            className="text-sm text-slate-600 dark:text-slate-400"
          >
            New here?{" "}
            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
              Create an account
            </span>
          </button>
        )}
      </div>
    </div>
  );
}