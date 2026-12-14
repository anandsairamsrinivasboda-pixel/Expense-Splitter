import { useEffect, useState } from "react";
import { ArrowLeft, Home, LogOut, User } from "lucide-react";
import { api } from "./api";
import AuthPage from "./components/AuthPage";
import GroupSheet from "./components/GroupSheet";
import HomePage from "./components/HomePage";

const USER_KEY = "expense_splitter_user";
const THEME_KEY = "expense_splitter_theme";

function loadSavedUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export default function App() {
  const [user, setUser] = useState(loadSavedUser);
  const [darkMode, setDarkMode] = useState(
    () => localStorage.getItem(THEME_KEY) === "dark"
  );
  const [tab, setTab] = useState("home"); // "home" | "profile"
  const [selectedGroup, setSelectedGroup] = useState(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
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

  function handleLogout() {
    localStorage.removeItem(USER_KEY);
    setUser(null);
    setTab("home");
    setSelectedGroup(null);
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
          <div className="min-h-screen p-4">
            <button
              type="button"
              onClick={() => setSelectedGroup(null)}
              className="inline-flex items-center gap-1.5 rounded-xl px-2 py-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Home
            </button>

            <div className="mt-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-2">
              <h2 className="text-lg font-bold">{selectedGroup.name}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Invite Code:{" "}
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {selectedGroup.invite_code}
                </span>
              </p>
              <p className="text-sm text-slate-600 dark:text-slate-300 pt-2">
                Full group ledger (Expenses, Balances, Settle-Up, and Share
                modal) lands in <strong>Slice 2</strong>.
              </p>
            </div>
          </div>
        ) : tab === "profile" ? (
          <div className="min-h-screen pb-24 p-4 space-y-4">
            <h1 className="text-lg font-bold pt-2">Profile</h1>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5 shadow-sm">
              <p className="text-sm font-bold">{user.full_name}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Nickname: {user.nickname}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {user.email}
              </p>
              <p className="text-[11px] text-slate-400 pt-2">
                Full UPI ID, Preferred App, Edit Profile, and Delete Profile
                controls land in <strong>Slice 4</strong>.
              </p>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center justify-center gap-2 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 py-2.5 text-sm font-semibold text-rose-700 dark:text-rose-300"
            >
              <LogOut className="h-4 w-4" />
              Log Out
            </button>

            <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-md border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 grid grid-cols-2">
              <button
                type="button"
                onClick={() => setTab("home")}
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
        ) : (
          <HomePage
            user={user}
            refreshKey={refreshKey}
            darkMode={darkMode}
            onToggleDarkMode={() => setDarkMode((prev) => !prev)}
            onOpenFeedback={() =>
              setToast("Feedback form will be added in Week 4 polish.")
            }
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
      </div>
    </div>
  );
}