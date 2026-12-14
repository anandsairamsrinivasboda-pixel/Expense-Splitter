import { useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Loader2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { api } from "../api";

export default function GroupSheet({ user, onClose, onSuccess }) {
  const [step, setStep] = useState("menu"); // "menu" | "create" | "join"
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Create Group state
  const [groupName, setGroupName] = useState("");
  const [currency, setCurrency] = useState("INR");
  const [creatorName, setCreatorName] = useState("");
  const [participantInput, setParticipantInput] = useState("");
  const [participants, setParticipants] = useState([]);

  // Join Group state
  const [inviteCode, setInviteCode] = useState("");
  const [preview, setPreview] = useState(null);
  const [joinChoice, setJoinChoice] = useState(null); // member_id | "NEW" | null
  const [customJoinName, setCustomJoinName] = useState("");

  function goToStep(next) {
    setError("");
    setStep(next);
  }

  function handleAddParticipant() {
    setError("");
    const cleaned = participantInput.trim();
    if (!cleaned) return;

    const effectiveCreator = (creatorName.trim() || user.nickname).toLowerCase();
    if (cleaned.toLowerCase() === effectiveCreator) {
      setError(`"${cleaned}" matches your own name in this group.`);
      return;
    }
    if (participants.some((p) => p.toLowerCase() === cleaned.toLowerCase())) {
      setError(`"${cleaned}" is already in the participant list.`);
      return;
    }

    setParticipants((prev) => [...prev, cleaned]);
    setParticipantInput("");
  }

  function handleRemoveParticipant(name) {
    setParticipants((prev) => prev.filter((item) => item !== name));
  }

  async function handleCreateGroup(e) {
    e.preventDefault();
    setError("");

    const finalParticipants = [...participants];
    const pendingName = participantInput.trim();
    if (pendingName) {
      const effectiveCreator = (creatorName.trim() || user.nickname).toLowerCase();
      if (pendingName.toLowerCase() === effectiveCreator) {
        setError(`"${pendingName}" matches your own name in this group.`);
        return;
      }
      if (
        finalParticipants.some(
          (p) => p.toLowerCase() === pendingName.toLowerCase()
        )
      ) {
        setError(`"${pendingName}" is already in the participant list.`);
        return;
      }
      finalParticipants.push(pendingName);
    }

    setLoading(true);
    try {
      const created = await api.createGroup({
        name: groupName,
        currency,
        created_by: user.user_id,
        creator_display_name: creatorName.trim() || null,
        participants: finalParticipants,
      });
      onSuccess(created, `Created "${created.name}" (${created.invite_code})`);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handlePreviewJoin(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await api.previewJoin(inviteCode.trim(), user.user_id);
      setPreview(res);
      setCustomJoinName("");
      if (res.unclaimed_members.length === 0) {
        setJoinChoice("NEW");
      } else {
        setJoinChoice(null);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmJoin() {
    if (!preview || !joinChoice) return;
    setError("");
    setLoading(true);
    try {
      const payload =
        joinChoice === "NEW"
          ? {
              invite_code: preview.invite_code,
              user_id: user.user_id,
              display_name: customJoinName.trim() || null,
            }
          : {
              invite_code: preview.invite_code,
              user_id: user.user_id,
              claim_member_id: joinChoice,
            };

      const joined = await api.joinGroup(payload);
      onSuccess(joined, `Joined "${joined.name}"!`);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  const inputClass =
    "w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-60";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45">
      <div
        className="absolute inset-0"
        onClick={() => {
          if (!loading) onClose();
        }}
      />

      <div className="relative z-10 w-full max-w-md max-h-[88vh] overflow-y-auto rounded-t-3xl bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-5 pt-4 pb-6 shadow-xl">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700" />

        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            {step !== "menu" && (
              <button
                type="button"
                onClick={() => {
                  setPreview(null);
                  goToStep("menu");
                }}
                disabled={loading}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Back"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
            )}
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {step === "menu"
                ? "Add a Group"
                : step === "create"
                  ? "Start a New Group"
                  : "Join via 6-Digit Code"}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {step === "menu" && (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => goToStep("create")}
              className="w-full flex items-center gap-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-4 text-left hover:border-emerald-400 transition-colors"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                <Users className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  Start a new group
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Create a trip, mess, or room group and pre-add friends
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => goToStep("join")}
              className="w-full flex items-center gap-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-4 text-left hover:border-emerald-400 transition-colors"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300">
                <KeyRound className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  Join via 6-digit code
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Enter an invite code or link and claim your name
                </p>
              </div>
            </button>
          </div>
        )}

        {step === "create" && (
          <form onSubmit={handleCreateGroup} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Group Name
              </label>
              <input
                type="text"
                required
                placeholder="Campus to home"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                disabled={loading}
                className={inputClass}
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Currency
                </label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  disabled={loading}
                  className={inputClass}
                >
                  <option value="INR">INR (₹)</option>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                </select>
              </div>

              <div className="col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  My Name in Group (optional)
                </label>
                <input
                  type="text"
                  maxLength={25}
                  placeholder={user.nickname}
                  value={creatorName}
                  onChange={(e) => setCreatorName(e.target.value)}
                  disabled={loading}
                  className={inputClass}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Add Friends (Tricount-style)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={25}
                  placeholder="Friend's name (e.g., Gemini)"
                  value={participantInput}
                  onChange={(e) => setParticipantInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddParticipant();
                    }
                  }}
                  disabled={loading}
                  className={inputClass}
                />
                <button
                  type="button"
                  onClick={handleAddParticipant}
                  disabled={loading || !participantInput.trim()}
                  className="shrink-0 rounded-xl bg-slate-900 dark:bg-slate-700 px-3.5 py-2.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Add
                </button>
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                You can log bills for friends now — they can claim their name
                later with the 6-digit code.
              </p>

              {participants.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {participants.map((name) => (
                    <span
                      key={name}
                      className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 px-3 py-1 text-xs font-medium text-emerald-800 dark:text-emerald-200"
                    >
                      {name}
                      <button
                        type="button"
                        onClick={() => handleRemoveParticipant(name)}
                        className="hover:text-rose-600"
                        aria-label={`Remove ${name}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={loading || !groupName.trim()}
              className="w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              Create Group
            </button>
          </form>
        )}

        {step === "join" && !preview && (
          <form onSubmit={handlePreviewJoin} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                6-Digit Invite Code or Link
              </label>
              <input
                type="text"
                required
                placeholder="482910"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                disabled={loading}
                className={`${inputClass} font-mono`}
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Paste either the 6-digit code or the full invite link shared by
                your friend.
              </p>
            </div>

            <button
              type="submit"
              disabled={loading || !inviteCode.trim()}
              className="w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              Find Group
            </button>
          </form>
        )}

        {step === "join" && preview && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3.5">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    {preview.name}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {preview.currency} • Code:{" "}
                    <span className="font-mono font-semibold">
                      {preview.invite_code}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPreview(null);
                    setError("");
                  }}
                  className="text-xs font-medium text-emerald-600 dark:text-emerald-400"
                >
                  Change
                </button>
              </div>
            </div>

            {preview.already_joined ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 px-3 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>You have already joined this group.</span>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full rounded-xl bg-slate-900 dark:bg-slate-700 py-2.5 text-sm font-semibold text-white"
                >
                  Done
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {preview.unclaimed_members.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Who are you in this group?
                    </p>
                    <div className="space-y-2">
                      {preview.unclaimed_members.map((member) => {
                        const selected = joinChoice === member.member_id;
                        return (
                          <button
                            key={member.member_id}
                            type="button"
                            onClick={() => setJoinChoice(member.member_id)}
                            className={`w-full flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-sm transition-colors ${
                              selected
                                ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-100 font-semibold"
                                : "border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                            }`}
                          >
                            <span>{member.display_name}</span>
                            {selected && (
                              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setJoinChoice("NEW")}
                  className={`w-full flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-sm transition-colors ${
                    joinChoice === "NEW"
                      ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-100 font-semibold"
                      : "border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                  }`}
                >
                  <span>
                    {preview.unclaimed_members.length > 0
                      ? "I'm not listed — join as new"
                      : "Join as new member"}
                  </span>
                  {joinChoice === "NEW" && (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  )}
                </button>

                {joinChoice === "NEW" && (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Your Name in This Group (optional)
                    </label>
                    <input
                      type="text"
                      maxLength={25}
                      placeholder={user.nickname}
                      value={customJoinName}
                      onChange={(e) => setCustomJoinName(e.target.value)}
                      disabled={loading}
                      className={inputClass}
                    />
                    <p className="mt-1 text-[11px] text-slate-400">
                      Leave blank to use your nickname ({user.nickname}).
                    </p>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleConfirmJoin}
                  disabled={loading || !joinChoice}
                  className="w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                  Join Group
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}