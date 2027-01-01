import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, ClipboardList, Upload, X } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import api from "../../services/api";
import { getISTParts, todayISTISO } from "../../utils/dateTimeIST";
import { ROUTES } from "../../routes/paths";
import { ROLE_AGENT } from "../../utils/roles";

const USE_TEST_SLOTS = false;
const PING_MINUTES = USE_TEST_SLOTS
  ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]
  : [0, 5, 10, 15];
const LIVE_FILE_SLOTS = [
  { id: "12", hour: 12, minute: 0, label: "12:00 PM", need: 1, fileLabel: "1st file (12 PM)", kind: "file" },
  { id: "16", hour: 16, minute: 0, label: "4:00 PM", need: 2, fileLabel: "2nd file (4 PM)", kind: "file" },
  { id: "18", hour: 18, minute: 0, label: "6:00 PM", need: 3, fileLabel: "3rd file (6 PM)", kind: "file" },
];
const TEST_FILE_SLOTS = [
  { id: "test-10", hour: 10, minute: 0, label: "10:00 AM (test)", need: 1, fileLabel: "1st file", kind: "file" },
  { id: "test-1030", hour: 10, minute: 30, label: "10:30 AM (test)", need: 2, fileLabel: "2nd file", kind: "file" },
  { id: "test-11", hour: 11, minute: 0, label: "11:00 AM (test)", need: 3, fileLabel: "3rd file", kind: "file" },
];

function hourLabel(hour) {
  const h12 = ((hour + 11) % 12) + 1;
  const ampm = hour >= 12 ? "PM" : "AM";
  return `${h12}:00 ${ampm}`;
}

/** Hourly production reminders from 10 AM through 6 PM IST. */
const LIVE_PRODUCTION_SLOTS = [10, 11, 12, 13, 14, 15, 16, 17, 18].map((hour) => ({
  id: `prod-${hour}`,
  hour,
  minute: 0,
  label: hourLabel(hour),
  kind: "production",
}));
const TEST_PRODUCTION_SLOTS = [10, 10.5, 11].map((raw) => {
  const hour = Math.floor(raw);
  const minute = raw % 1 ? 30 : 0;
  return {
    id: `prod-test-${hour}-${minute}`,
    hour,
    minute,
    label: `${hourLabel(hour).replace(":00", minute ? ":30" : ":00")} (test)`,
    kind: "production",
  };
});

const FILE_SLOTS = USE_TEST_SLOTS ? TEST_FILE_SLOTS : LIVE_FILE_SLOTS;
const PRODUCTION_SLOTS = USE_TEST_SLOTS ? TEST_PRODUCTION_SLOTS : LIVE_PRODUCTION_SLOTS;
const POPUP_MS = 8000;
const POLL_MS = USE_TEST_SLOTS ? 5000 : 15000;

function pingKey(kind, userId, date, slotId, minute) {
  return `hrms_${kind}_ping:${userId}:${date}:${slotId}:${minute}`;
}

function minutesNow(parts) {
  return parts.hours * 60 + parts.minutes;
}

/** File alerts: same as before — repeat at 0/5/10/15 min into the slot window. */
function activeFilePing(parts, slots) {
  if (!parts) return null;
  for (const slot of slots) {
    const start = slot.hour * 60 + (slot.minute || 0);
    const elapsed = minutesNow(parts) - start;
    if (elapsed < 0 || elapsed > 15) continue;
    const minute = PING_MINUTES.reduce((best, m) => (elapsed >= m ? m : best), 0);
    return { slot, minute };
  }
  return null;
}

/**
 * Production alerts: once only at each hour (10, 11, 12…).
 * Small 0–1 min window so the 15s poll can catch it; never 5-min repeats.
 */
function activeProductionPing(parts, slots) {
  if (!parts) return null;
  for (const slot of slots) {
    const start = slot.hour * 60 + (slot.minute || 0);
    const elapsed = minutesNow(parts) - start;
    if (elapsed < 0 || elapsed > 1) continue;
    return { slot, minute: 0 };
  }
  return null;
}

function todaysFileCount(fileAt, date) {
  return (fileAt || []).filter((raw) => {
    const p = getISTParts(raw);
    if (!p) return true;
    const day = `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
    return day === date;
  }).length;
}

function hasProductionInSlot(productionAt, date, slot) {
  return (productionAt || []).some((raw) => {
    const p = getISTParts(raw);
    if (!p) return false;
    const day = `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
    if (day !== date) return false;
    const stampMins = p.hours * 60 + p.minutes;
    const slotStart = slot.hour * 60 + (slot.minute || 0);
    const slotEnd = slotStart + 60;
    return stampMins >= slotStart && stampMins < slotEnd;
  });
}

export function requestDesktopReminderPermission() {
  if (typeof Notification === "undefined") return Promise.resolve("denied");
  if (Notification.permission !== "default") return Promise.resolve(Notification.permission);
  return Notification.requestPermission().catch(() => "denied");
}

function isFieldAgent(user) {
  const roleId = Number(user?.role_id);
  const role = String(user?.role_name || user?.role || user?.user_role || "").toLowerCase();
  return roleId === ROLE_AGENT || (role.includes("agent") && !role.includes("qa"));
}

const ClockFileReminder = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [toasts, setToasts] = useState([]);
  const [notifyPermission, setNotifyPermission] = useState(() =>
    typeof Notification === "undefined" ? "unsupported" : Notification.permission
  );
  const hideTimersRef = useRef({});
  const lastPingRef = useRef({});

  const goToTracker = useCallback(() => {
    setToasts([]);
    navigate(ROUTES.AGENT);
  }, [navigate]);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    if (hideTimersRef.current[id]) {
      clearTimeout(hideTimersRef.current[id]);
      delete hideTimersRef.current[id];
    }
  }, []);

  const desktopNotify = useCallback((slot, minute) => {
    if (typeof Notification === "undefined") return;
    if (Notification.permission !== "granted") return;
    const isProd = slot.kind === "production";
    try {
      const n = new Notification(
        isProd ? "Please add your production" : "Please submit your tracker file",
        {
          body: isProd
            ? `${slot.label}: please add production in Tracker.`
            : `${slot.label}: please submit your file in Tracker.`,
          tag: `hrms-${slot.kind}-${todayISTISO()}-${slot.id}-${minute}`,
        }
      );
      n.onclick = () => {
        window.focus();
        goToTracker();
        n.close();
      };
      setTimeout(() => {
        try {
          n.close();
        } catch {
          /* already closed */
        }
      }, POPUP_MS);
    } catch {
      /* blocked */
    }
  }, [goToTracker]);

  const showToast = useCallback((slot, minute) => {
    const id = `${slot.kind}:${slot.id}:${minute}`;
    if (hideTimersRef.current[id]) clearTimeout(hideTimersRef.current[id]);
    setToasts((prev) => {
      const next = prev.filter((t) => t.id !== id);
      return [...next, { id, slot, minute }];
    });
    hideTimersRef.current[id] = setTimeout(() => dismissToast(id), POPUP_MS);
    desktopNotify(slot, minute);
  }, [desktopNotify, dismissToast]);

  const maybeFirePing = useCallback((kind, slots, date, userId, skipCheck, findPing) => {
    const parts = getISTParts(new Date());
    const ping = findPing(parts, slots);
    if (!ping) return;

    const id = `${date}:${ping.slot.id}:${ping.minute}`;
    if (lastPingRef.current[kind] === id) return;
    if (localStorage.getItem(pingKey(kind, userId, date, ping.slot.id, ping.minute))) return;

    if (skipCheck(ping.slot)) {
      // Mark this slot done so it does not fire again today.
      localStorage.setItem(pingKey(kind, userId, date, ping.slot.id, ping.minute), "skip");
      if (kind === "file") {
        PING_MINUTES.forEach((m) => {
          localStorage.setItem(pingKey(kind, userId, date, ping.slot.id, m), "skip");
        });
      }
      lastPingRef.current[kind] = id;
      return;
    }
    lastPingRef.current[kind] = id;
    localStorage.setItem(pingKey(kind, userId, date, ping.slot.id, ping.minute), "1");
    showToast(ping.slot, ping.minute);
  }, [showToast]);

  const checkReminders = useCallback(async () => {
    if (!user?.user_id || !isFieldAgent(user)) return;
    try {
      const res = await api.post("/tracker/clock/status", { logged_in_user_id: user.user_id });
      const session = res.data?.data?.session;
      const date = todayISTISO();
      const fileCount = todaysFileCount(res.data?.data?.file_at, date);
      const productionAt = res.data?.data?.production_at || [];
      const clocked = Boolean(session?.is_clocked_in || (session?.clock_in_at && !session?.clock_out_at));
      if (!clocked) {
        setToasts([]);
        return;
      }

      maybeFirePing(
        "file",
        FILE_SLOTS,
        date,
        user.user_id,
        (slot) => fileCount >= slot.need,
        activeFilePing
      );
      // Production: only while clocked in, once per hour (10, 11, 12…) — no 5-min repeats.
      maybeFirePing(
        "production",
        PRODUCTION_SLOTS,
        date,
        user.user_id,
        (slot) => hasProductionInSlot(productionAt, date, slot),
        activeProductionPing
      );
    } catch {
      /* skip this tick */
    }
  }, [user, maybeFirePing]);

  useEffect(() => {
    checkReminders();
    const timer = setInterval(checkReminders, POLL_MS);
    document.addEventListener("visibilitychange", checkReminders);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", checkReminders);
      Object.values(hideTimersRef.current).forEach((t) => clearTimeout(t));
    };
  }, [checkReminders]);

  const askNotify = async () => {
    const result = await requestDesktopReminderPermission();
    setNotifyPermission(result || (typeof Notification !== "undefined" ? Notification.permission : "unsupported"));
  };

  if (!isFieldAgent(user)) return null;

  const notifyReady = notifyPermission === "granted";
  const notifyDenied = notifyPermission === "denied" || notifyPermission === "unsupported";

  return (
    <>
      {!notifyReady && !notifyDenied && (
        <div className="mx-auto max-w-7xl mb-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 flex flex-wrap items-center gap-3">
          <Bell className="w-5 h-5 text-amber-700 flex-shrink-0" />
          <span className="text-sm text-amber-950 flex-1">
            Click <strong>Allow</strong> so production and file reminders also appear as Windows notifications when you are in Excel.
          </span>
          <button
            type="button"
            onClick={askNotify}
            className="px-4 py-2 rounded-md bg-amber-700 text-white text-sm font-semibold"
          >
            Allow desktop alerts
          </button>
        </div>
      )}

      <div className="fixed top-4 right-4 z-[90] flex flex-col gap-3 w-full max-w-sm pointer-events-none">
        {toasts.map((toast) => {
          const isProd = toast.slot.kind === "production";
          return (
            <div
              key={toast.id}
              className={`pointer-events-auto rounded-xl border bg-white shadow-lg p-4 ${
                isProd ? "border-blue-300" : "border-amber-300"
              }`}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`rounded-full p-2 ${
                    isProd ? "bg-blue-100 text-blue-800" : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {isProd ? <ClipboardList className="w-4 h-4" /> : <Upload className="w-4 h-4" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-900">
                    {isProd ? "Add your production" : "Submit your file"}
                  </p>
                  <p className="text-xs text-slate-600 mt-1">
                    {isProd
                      ? `${toast.slot.label}: please add production in Tracker.`
                      : `${toast.slot.label} reminder${toast.minute ? ` · ${toast.minute} min later` : ""}. Please submit your file.`}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={goToTracker}
                      className="text-xs font-semibold text-blue-700"
                    >
                      Open Tracker
                    </button>
                    {!notifyReady && !notifyDenied && (
                      <button
                        type="button"
                        onClick={askNotify}
                        className="text-xs font-semibold text-amber-800"
                      >
                        Allow desktop alerts
                      </button>
                    )}
                  </div>
                </div>
                <button type="button" onClick={() => dismissToast(toast.id)} className="text-slate-400">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
};

export default ClockFileReminder;
