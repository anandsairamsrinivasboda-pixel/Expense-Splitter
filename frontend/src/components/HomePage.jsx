import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Calendar,
  Home,
  Loader2,
  MessageSquare,
  Moon,
  MoreVertical,
  Plus,
  Search,
  Star,
  Sun,
  User,
  Users,
  X,
} from "lucide-react";
import { api } from "../api";
import { formatDate, formatPaise } from "../utils/format";

export default function HomePage({
  user,
  refreshKey,
  darkMode,
  onToggleDarkMode,
  onOpenFeedback,
  onOpenGroup,
  onOpenNewGroup,
  onOpenProfile,
}) {
  const [search, setSearch] = useState("");
  const [homeData, setHomeData] = useState({
    overall_balance_paise: 0,
    groups: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [pinningId, setPinningId] = useState(null);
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

  useEffect(() => {
    let cancelled = false;
    const delay = search ? 200 : 0;

    const timer = setTimeout(async () => {
      setError("");
      try {
        const data = await api.getHome(user.user_id, search);
        if (!cancelled) {
          setHomeData(data);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.message);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }, delay);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [user.user_id, search, refreshKey]);

  async function handleTogglePin(e, group) {
    e.stopPropagation();
    setPinningId(group.group_id);
    setError("");
    try {
      await api.toggleImportant(
        group.group_id,
        user.user_id,
        !group.is_important
      );
      const data = await api.getHome(user.user_id, search);
      setHomeData(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setPinningId(null);
    }
  }

  const overall = homeData.overall_balance_paise;
  const overallColor =
    overall > 0
      ? "text-emerald-600 dark:text-emerald-400"
      : overall < 0
        ? "text-rose-600 dark:text-rose-400"
        : "text-slate-600 dark:text-slate-300";

  return (
    <div className="min-h-screen pb-28">
      {/* Top Search + Menu Bar */}
      <header className="sticky top-0 z-20 bg-slate-50/90 dark:bg-slate-950/90 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 pt-4 pb-3">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-white leading-tight">
              Expense Splitter
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Hi, {user.nickname}
            </p>
          </div>

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              className="rounded-xl p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800"
              aria-label="Menu"
            >
              <MoreVertical className="h-5 w-5" />
            </button>

            {menuOpen && (
        <div className="absolute right-0 z-50 mt-1 w-48 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-1.5 shadow-lg">
                <button
                  type="button"
                  onClick={() => {
                    onToggleDarkMode();
                    setMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  {darkMode ? (
                    <Sun className="h-4 w-4 text-amber-500" />
                  ) : (
                    <Moon className="h-4 w-4 text-slate-500" />
                  )}
                  <span>{darkMode ? "Light Mode" : "Dark Mode"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenFeedback();
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <MessageSquare className="h-4 w-4 text-slate-500" />
                  <span>Review / Feedback</span>
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="relative">
          <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search groups..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-10 pr-9 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              aria-label="Clear search"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      <main className="px-4 pt-4 space-y-4">
        {/* Overall Balance Strip */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3.5 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Overall balance
            </p>
            <p className={`text-xl font-bold mt-0.5 ${overallColor}`}>
              {overall === 0
                ? "Settled"
                : formatPaise(overall, "INR", { showSign: true })}
            </p>
          </div>
          <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-3 py-1 text-xs font-medium text-slate-600 dark:text-slate-300">
            {overall > 0
              ? "You are owed"
              : overall < 0
                ? "You owe"
                : "All square"}
          </span>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Group Cards */}
        <section className="space-y-3">
          {loading ? (
            <div className="flex items-center justify-center py-12 text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin mr-2" />
              <span className="text-sm">Loading groups...</span>
            </div>
          ) : homeData.groups.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 py-10 px-4 text-center">
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                {search.trim()
                  ? `No groups match "${search.trim()}"`
                  : "No groups yet"}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {search.trim()
                  ? "Try a different group name."
                  : "Start a new group or join a friend using a 6-digit code."}
              </p>
              {!search.trim() && (
                <button
                  type="button"
                  onClick={onOpenNewGroup}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <Plus className="h-4 w-4" />
                  New Group
                </button>
              )}
            </div>
          ) : (
            homeData.groups.map((group) => {
              const net = group.my_net_balance_paise;
              const badgeClass =
                net > 0
                  ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                  : net < 0
                    ? "bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400";

              return (
                <div
                  key={group.group_id}
                  onClick={() => onOpenGroup(group)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onOpenGroup(group);
                    }
                  }}
                  className="w-full cursor-pointer rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm hover:border-emerald-400/70 transition-colors"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <h3 className="truncate text-sm font-bold text-slate-900 dark:text-white">
                          {group.name}
                        </h3>
                        {group.is_important && (
                          <span className="text-[11px] font-medium text-amber-500">
                            Pinned
                          </span>
                        )}
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3.5 w-3.5" />
                          {group.member_count}{" "}
                          {group.member_count === 1 ? "member" : "members"}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="h-3.5 w-3.5" />
                          {formatDate(group.created_at)}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => handleTogglePin(e, group)}
                      disabled={pinningId === group.group_id}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                      aria-label={
                        group.is_important ? "Unpin group" : "Mark as important"
                      }
                    >
                      <Star
                        className={`h-4 w-4 ${
                          group.is_important
                            ? "fill-amber-400 text-amber-400"
                            : ""
                        }`}
                      />
                    </button>
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-2.5">
                    <span className="text-[11px] font-mono text-slate-400">
                      Code: {group.invite_code}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${badgeClass}`}
                    >
                      {net === 0
                        ? "Settled"
                        : formatPaise(net, group.currency, { showSign: true })}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </section>
      </main>

      {/* Floating + New Group Pill */}
      <div className="fixed bottom-20 left-1/2 -translate-x-1/2 w-full max-w-md px-4 flex justify-end pointer-events-none">
        <button
          type="button"
          onClick={onOpenNewGroup}
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white shadow-lg hover:bg-emerald-700 active:scale-95 transition"
        >
          <Plus className="h-4 w-4" />
          New Group
        </button>
      </div>

      {/* Bottom Navigation: Home | Profile */}
      <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-md border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 grid grid-cols-2">
        <button
          type="button"
          className="flex flex-col items-center gap-1 py-2.5 text-emerald-600 dark:text-emerald-400"
        >
          <Home className="h-5 w-5" />
          <span className="text-[11px] font-semibold">Home</span>
        </button>
        <button
          type="button"
          onClick={onOpenProfile}
          className="flex flex-col items-center gap-1 py-2.5 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
        >
          <User className="h-5 w-5" />
          <span className="text-[11px] font-medium">Profile</span>
        </button>
      </nav>
    </div>
  );
}