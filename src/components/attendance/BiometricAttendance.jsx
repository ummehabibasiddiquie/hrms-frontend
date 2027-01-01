import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { createPortal } from "react-dom";
import { ArrowUpRight, Check, Clock, X } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import {
  fetchAttendanceSettings,
  fetchBiometricAttendance,
  fetchBiometricEmployees,
  fetchBiometricStatus,
  fetchBiometricTeamStats,
  saveAttendanceGrace,
} from "../../services/biometricService";
import SearchableSelect from "../common/SearchableSelect";
import BiometricCosecMapping from "./BiometricCosecMapping";
import { todayISTISO } from "../../utils/dateTimeIST";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const DAY_START_MINUTES = 8 * 60;
const DAY_END_MINUTES = 20 * 60;

const parseISODate = (iso) => {
  const [year, month, day] = String(iso || "").split("-").map(Number);
  return new Date(year, (month || 1) - 1, day || 1);
};

const toISODate = (value) => {
  const date = value instanceof Date ? value : parseISODate(value);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const addDays = (iso, amount) => {
  const date = parseISODate(iso);
  date.setDate(date.getDate() + amount);
  return toISODate(date);
};

const last30Range = () => {
  const today = todayISTISO() || toISODate(new Date());
  return { from: addDays(today, -29), to: today };
};

const monthRange = (year, monthIndex) => {
  const from = toISODate(new Date(year, monthIndex, 1));
  const lastDay = toISODate(new Date(year, monthIndex + 1, 0));
  const today = todayISTISO() || toISODate(new Date());
  return { from, to: lastDay > today ? today : lastDay };
};

const recentMonthOptions = () => {
  const today = parseISODate(todayISTISO() || toISODate(new Date()));
  return Array.from({ length: 6 }, (_, index) => {
    const date = new Date(today.getFullYear(), today.getMonth() - index, 1);
    return {
      key: `${date.getFullYear()}-${date.getMonth()}`,
      label: MONTHS[date.getMonth()],
      year: date.getFullYear(),
      monthIndex: date.getMonth(),
    };
  });
};

const hoursLabel = (mins) => {
  if (mins == null) return "–";
  const hours = Math.floor(mins / 60);
  const minutes = Math.round(mins % 60);
  return `${hours}h ${String(minutes).padStart(2, "0")}m`;
};

const clockLabel = (value, withSeconds = false) => {
  if (!value) return "–";
  const raw = String(value);
  const timePart = raw.includes("T") ? raw.split("T")[1] : raw.slice(11);
  const [hourText, minute, secondText] = String(timePart || "").split(":");
  const hour = Number(hourText);
  if (Number.isNaN(hour)) return raw;
  const suffix = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 || 12;
  if (withSeconds) {
    const seconds = String(secondText || "00").slice(0, 2).padStart(2, "0");
    return `${hour12}:${minute}:${seconds} ${suffix}`;
  }
  return `${hour12}:${minute} ${suffix}`;
};

const minutesOf = (value) => {
  if (!value) return null;
  const [hour, minute] = String(value).slice(11, 16).split(":").map(Number);
  if (Number.isNaN(hour) || Number.isNaN(minute)) return null;
  return hour * 60 + minute;
};

const dayLabel = (iso) => {
  const date = parseISODate(iso);
  return `${WEEKDAYS[date.getDay()]}, ${String(date.getDate()).padStart(2, "0")} ${MONTHS[date.getMonth()].slice(0, 1)}${MONTHS[date.getMonth()].slice(1).toLowerCase()}`;
};

const cosecNameLabel = (name) => String(name || "").trim();

const rosterStatusText = (row) => {
  if (row?.roster_label === "Leave") return "Leave";
  if (row?.roster_label === "Week Off") return "Full day Weekly-off";
  return "";
};

const emptyDayLabel = (row) => rosterStatusText(row) || "No punches";

const RosterBadge = ({ row, className = "ml-2" }) => {
  if (!row?.roster_label) return null;
  const leave = row.roster_label === "Leave";
  return (
    <span className={`${className} inline-flex rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${leave ? "bg-violet-100 text-violet-700" : "bg-amber-100 text-amber-800"}`}>
      {leave ? "Leave" : "W-Off"}
    </span>
  );
};

const lateLabel = (row) => {
  if (!row?.first_in) return "–";
  if (row.arrival === "ON_TIME") return "On time";
  const lateBy = Number(row.late_minutes);
  if (!Number.isFinite(lateBy)) return row.arrival === "LATE" ? "Late" : "–";
  const hours = Math.floor(Math.max(0, lateBy) / 60);
  const minutes = Math.max(0, lateBy) % 60;
  return `${hours}:${String(minutes).padStart(2, "0")} late`;
};

const logEvents = (row) => {
  if (Array.isArray(row?.punches) && row.punches.length) return row.punches;
  return (row?.punch_times || []).map((time, index) => ({
    time,
    direction: index % 2 === 0 ? "IN" : "OUT",
  }));
};

const logPairs = (row) => {
  const events = logEvents(row);
  const pairs = [];
  let pendingIn = null;
  events.forEach((event) => {
    if (event.direction === "IN") {
      if (pendingIn) pairs.push({ inPunch: pendingIn, outPunch: null });
      pendingIn = event;
      return;
    }
    if (pendingIn) {
      pairs.push({ inPunch: pendingIn, outPunch: event });
      pendingIn = null;
      return;
    }
    pairs.push({ inPunch: null, outPunch: event });
  });
  if (pendingIn) pairs.push({ inPunch: pendingIn, outPunch: null });
  return pairs;
};

const shiftLabel = (shiftStart, shiftEnd) => {
  const start = clockLabel(`2000-01-01 ${shiftStart || "09:00"}:00`);
  const end = clockLabel(`2000-01-01 ${shiftEnd || "18:30"}:00`);
  return `${start} – ${end}`;
};

const PunchMark = ({ event, kind }) => {
  if (!event) return <span className="text-slate-300">–</span>;
  const isIn = kind === "IN";
  return (
    <span className="inline-flex items-center gap-2 text-sm text-slate-700">
      <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full ${isIn ? "bg-emerald-500 text-white" : "bg-rose-500 text-white"}`}>
        {isIn ? <Check className="h-3 w-3" /> : <ArrowUpRight className="h-3 w-3" />}
      </span>
      {clockLabel(event.time, true)}
    </span>
  );
};

const AttendanceLogPanel = ({ row, anchorEl, onClose, onVisualize }) => {
  const panelRef = useRef(null);
  const [position, setPosition] = useState(null);

  useLayoutEffect(() => {
    if (!row || !anchorEl) {
      setPosition(null);
      return undefined;
    }

    const updatePosition = () => {
      const panel = panelRef.current;
      if (!panel || !anchorEl.isConnected) return;
      const rect = anchorEl.getBoundingClientRect();
      const width = panel.offsetWidth;
      const height = panel.offsetHeight;
      const gap = 14;
      const scrollX = window.pageXOffset || document.documentElement.scrollLeft || 0;
      const scrollY = window.pageYOffset || document.documentElement.scrollTop || 0;
      let placeLeft = true;
      let left = rect.left + scrollX - width - gap;
      if (left < scrollX + 8) {
        placeLeft = false;
        left = rect.right + scrollX + gap;
      }
      const top = rect.top + scrollY + rect.height / 2 - 28;
      setPosition({
        top,
        left,
        placeLeft,
        arrowTop: Math.max(16, Math.min(rect.top + scrollY + rect.height / 2 - top, height - 16)),
      });
    };

    updatePosition();
    window.addEventListener("scroll", updatePosition, true);
    window.addEventListener("resize", updatePosition);
    return () => {
      window.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("resize", updatePosition);
    };
  }, [row, anchorEl]);

  useEffect(() => {
    if (!row) return undefined;
    const handlePointerDown = (event) => {
      if (panelRef.current?.contains(event.target)) return;
      if (event.target.closest?.("[data-log-date]")) return;
      onClose();
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [row, onClose]);

  if (!row) return null;
  const pairs = logPairs(row);
  const statusLabel = row.status === "PRESENT" ? "Present" : row.status === "IN_PROGRESS" ? "In progress" : row.status === "NO_PUNCHES" ? "No punches" : String(row.status || "").replace("_", " ");
  return createPortal(
    <div
      ref={panelRef}
      className="absolute z-40 w-[min(100%-2rem,22rem)] rounded-xl border border-slate-200 bg-white shadow-2xl"
      style={{
        top: position?.top ?? -9999,
        left: position?.left ?? -9999,
        visibility: position ? "visible" : "hidden",
      }}
    >
      {position && (
        <span
          className={`absolute h-3.5 w-3.5 rotate-45 border-slate-200 bg-white shadow-sm ${
            position.placeLeft ? "right-[-8px] border-r border-t" : "left-[-8px] border-b border-l"
          }`}
          style={{ top: position.arrowTop - 7 }}
        />
      )}
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <div>
          <p className="text-sm font-semibold text-slate-800">
            {row.shift_name || "General Shift"} <span className="font-normal text-slate-500">({dayLabel(row.attendance_date)})</span>
          </p>
          <p className="mt-1 text-xs text-slate-500">{shiftLabel(row.shift_start, row.shift_end)}</p>
        </div>
        <button type="button" onClick={onClose} className="rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close log">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="px-4 py-3">
        <button type="button" onClick={onVisualize} className="text-sm font-semibold text-violet-600 hover:text-violet-700">
          Visualize
        </button>
        <div className="mt-3 max-h-80 space-y-2 overflow-y-auto">
          {pairs.length === 0 ? (
            <p className="text-sm text-slate-500">No punches</p>
          ) : (
            pairs.map((pair, index) => (
              <div key={`${row.attendance_date}-${index}`} className="grid grid-cols-2 gap-3">
                <PunchMark event={pair.inPunch} kind="IN" />
                <PunchMark event={pair.outPunch} kind="OUT" />
              </div>
            ))
          )}
        </div>
      </div>
      <div className="flex items-center gap-2 border-t border-slate-100 px-4 py-3">
        <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full ${row.status === "PRESENT" ? "bg-emerald-500 text-white" : "bg-slate-300 text-white"}`}>
          <Check className="h-3 w-3" />
        </span>
        <span className="text-sm font-semibold text-slate-700">{statusLabel}</span>
      </div>
    </div>,
    document.body
  );
};

const AttendanceVisual = ({ row }) => {
  const start = minutesOf(row.first_in);
  const end = minutesOf(row.last_out) || minutesOf(row.punch_times?.[row.punch_times.length - 1]);
  if (start == null) {
    return <div className="h-2 rounded-full bg-slate-100" />;
  }
  const span = DAY_END_MINUTES - DAY_START_MINUTES;
  const left = Math.max(0, Math.min(100, ((start - DAY_START_MINUTES) / span) * 100));
  const rightValue = end == null ? start + 15 : end;
  const width = Math.max(4, Math.min(100 - left, ((rightValue - start) / span) * 100));
  return (
    <div className="relative h-2 rounded-full bg-slate-100 overflow-hidden min-w-[140px]">
      <div
        className={`absolute top-0 h-2 rounded-full ${row.status === "PRESENT" || row.status === "IN_PROGRESS" ? "bg-cyan-400" : "bg-amber-400"}`}
        style={{ left: `${left}%`, width: `${width}%` }}
      />
    </div>
  );
};

const BiometricAttendance = () => {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const roleId = Number(user?.role_id || 0);
  const roleName = String(user?.role_name || user?.role || user?.user_role || "").toLowerCase();
  const isAdminOrSuperAdmin =
    roleId === 1 ||
    roleId === 2 ||
    roleName === "admin" ||
    roleName === "super admin";
  const isAdminHr =
    isAdminOrSuperAdmin ||
    roleName === "hr" ||
    roleName.includes(" hr");
  const canViewTeam =
    isAdminHr ||
    roleId === 3 ||
    roleId === 4 ||
    roleId === 7 ||
    roleId === 8 ||
    roleName.includes("project manager") ||
    roleName.includes("assistant manager") ||
    roleName.includes("team leader") ||
    roleName === "operations";

  const initialRange = last30Range();
  const [fromDate, setFromDate] = useState(initialRange.from);
  const [toDate, setToDate] = useState(initialRange.to);
  const [rangeMode, setRangeMode] = useState("30");
  const [selectedUserId, setSelectedUserId] = useState("");
  const [employees, setEmployees] = useState([]);
  const [status, setStatus] = useState(null);
  const [attendance, setAttendance] = useState(null);
  const [myAttendance, setMyAttendance] = useState(null);
  const [teamStats, setTeamStats] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [attendanceSection, setAttendanceSection] = useState(() => (searchParams.get("section") === "mapping" ? "mapping" : "attendance"));
  const [logTab, setLogTab] = useState("log");
  const [openLogDate, setOpenLogDate] = useState("");
  const [logAnchor, setLogAnchor] = useState(null);
  const [timingDate, setTimingDate] = useState(todayISTISO() || toISODate(new Date()));
  const [graceMinutes, setGraceMinutes] = useState(15);
  const [graceDraft, setGraceDraft] = useState("15");
  const [graceSaving, setGraceSaving] = useState(false);
  const [graceNote, setGraceNote] = useState("");

  const loadEmployees = useCallback(async () => {
    if (!canViewTeam || !user?.user_id) return;
    try {
      const res = await fetchBiometricEmployees();
      setEmployees(Array.isArray(res?.employees) ? res.employees : []);
    } catch {
      setEmployees([]);
    }
  }, [canViewTeam, user?.user_id]);

  const loadStatus = useCallback(async () => {
    if (!isAdminOrSuperAdmin) {
      setStatus(null);
      return;
    }
    try {
      setStatus(await fetchBiometricStatus());
    } catch {
      setStatus(null);
    }
  }, [isAdminOrSuperAdmin]);

  const loadGrace = useCallback(async () => {
    if (!isAdminOrSuperAdmin) return;
    try {
      const data = await fetchAttendanceSettings();
      const minutes = Number(data?.grace_minutes);
      const next = Number.isFinite(minutes) ? minutes : 15;
      setGraceMinutes(next);
      setGraceDraft(String(next));
    } catch {
      setGraceNote("");
    }
  }, [isAdminOrSuperAdmin]);

  const loadEmployee = useCallback(async () => {
    setLoading(true);
    setError("");
    setAttendance(null);
    try {
      const data = await fetchBiometricAttendance({
        from: fromDate,
        to: toDate,
        userId: canViewTeam && selectedUserId ? selectedUserId : undefined,
      });
      setAttendance(data);
      if (!selectedUserId) setMyAttendance(data);
    } catch (err) {
      setAttendance(null);
      setError(err.response?.data?.error || err.response?.data?.message || err.message || "Failed to load attendance");
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, canViewTeam, selectedUserId]);

  const loadMyAttendance = useCallback(async () => {
    if (!selectedUserId) return;
    try {
      setMyAttendance(await fetchBiometricAttendance({ from: fromDate, to: toDate }));
    } catch {
      setMyAttendance(null);
    }
  }, [fromDate, toDate, selectedUserId]);

  const loadTeamStats = useCallback(async () => {
    if (!canViewTeam) {
      setTeamStats(null);
      return;
    }
    try {
      setTeamStats(await fetchBiometricTeamStats({ from: fromDate, to: toDate }));
    } catch {
      setTeamStats(null);
    }
  }, [canViewTeam, fromDate, toDate]);

  const refresh = useCallback(() => {
    loadStatus();
    loadGrace();
    loadEmployee();
    loadMyAttendance();
    loadTeamStats();
  }, [loadEmployee, loadGrace, loadMyAttendance, loadStatus, loadTeamStats]);

  const saveGrace = async () => {
    const value = Number(graceDraft);
    if (!Number.isInteger(value) || value < 0 || value > 120) {
      setError("Grace must be a whole number from 0 to 120 minutes");
      return;
    }
    setGraceSaving(true);
    setGraceNote("");
    try {
      const saved = await saveAttendanceGrace(value);
      const minutes = Number(saved?.grace_minutes);
      const next = Number.isFinite(minutes) ? minutes : value;
      setGraceMinutes(next);
      setGraceDraft(String(next));
      setGraceNote(`Grace saved: ${next} min`);
      loadEmployee();
      loadMyAttendance();
      loadTeamStats();
    } catch (err) {
      setError(err.response?.data?.error || err.response?.data?.message || err.message || "Failed to save grace");
    } finally {
      setGraceSaving(false);
    }
  };

  useEffect(() => {
    loadEmployees();
  }, [loadEmployees]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const employeeOptions = useMemo(
    () => [
      { value: "", label: "Me" },
      ...employees
        .filter((row) => Number(row.user_id) !== Number(user?.user_id))
        .map((row) => ({
          value: String(row.user_id),
          label: row.user_name || "Employee",
        })),
    ],
    [employees, user?.user_id]
  );

  const logsNewestFirst = useMemo(
    () => [...(attendance?.logs || [])].sort((a, b) => String(b.attendance_date).localeCompare(String(a.attendance_date))),
    [attendance]
  );

  const todayRow = useMemo(
    () => (attendance?.logs || []).find((row) => row.attendance_date === timingDate) || null,
    [attendance, timingDate]
  );
  const timingHeading =
    timingDate === (todayISTISO() || toISODate(new Date()))
      ? "Today"
      : WEEKDAY_NAMES[parseISODate(timingDate).getDay()];

  const weekDays = useMemo(() => {
    const current = parseISODate(timingDate);
    const mondayOffset = (current.getDay() + 6) % 7;
    const monday = addDays(timingDate, -mondayOffset);
    return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
  }, [timingDate]);

  const monthOptions = useMemo(() => recentMonthOptions(), []);

  const applyLast30 = () => {
    const range = last30Range();
    setRangeMode("30");
    setFromDate(range.from);
    setToDate(range.to);
  };

  const applyMonth = (year, monthIndex) => {
    const range = monthRange(year, monthIndex);
    setRangeMode(`${year}-${monthIndex}`);
    setFromDate(range.from);
    setToDate(range.to);
  };

  const selectedEmployeeName =
    selectedUserId
      ? employees.find((row) => String(row.user_id) === String(selectedUserId))?.user_name
      : user?.user_name || user?.name || "Me";

  const openLogRow = logsNewestFirst.find((row) => row.attendance_date === openLogDate) || null;
  const closeLog = useCallback(() => {
    setOpenLogDate("");
    setLogAnchor(null);
  }, []);

  useLayoutEffect(() => {
    if (!openLogDate || logTab !== "log") {
      setLogAnchor(null);
      return;
    }
    setLogAnchor(document.querySelector(`[data-log-date="${openLogDate}"]`));
  }, [openLogDate, logTab, logsNewestFirst]);

  useEffect(() => {
    closeLog();
  }, [selectedUserId, fromDate, toDate, closeLog]);

  useEffect(() => {
    if (!isAdminOrSuperAdmin && attendanceSection === "mapping") setAttendanceSection("attendance");
  }, [attendanceSection, isAdminOrSuperAdmin]);

  const syncLabel = !status?.last_sync_at
    ? "No sync received yet"
    : `Last sync: ${status.last_sync_at}`;

  return (
    <div className="max-w-7xl mx-auto space-y-5 pb-10">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Attendance</h1>
          <p className="text-sm text-slate-500">
            {selectedEmployeeName}
            {attendance?.shift_name ? ` · ${attendance.shift_name}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {canViewTeam && attendanceSection === "attendance" && (
            <div className="min-w-[240px]">
              <label className="block text-xs font-semibold text-slate-500 mb-1">Employee</label>
              <SearchableSelect
                value={selectedUserId}
                onChange={(val) => { setSelectedUserId(val); applyLast30(); }}
                options={employeeOptions}
                placeholder="Select employee"
              />
            </div>
          )}
          {isAdminOrSuperAdmin && (
            <div className="flex flex-col items-stretch gap-2 sm:items-end">
              <span className="inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium bg-indigo-50 text-indigo-700">
                <Clock className="w-4 h-4" />
                {syncLabel}
              </span>
              <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                <label className="block text-xs font-semibold text-slate-500 mb-1" htmlFor="attendance-grace">
                  Grace (minutes)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="attendance-grace"
                    type="number"
                    min="0"
                    max="120"
                    step="1"
                    value={graceDraft}
                    onChange={(e) => setGraceDraft(e.target.value)}
                    className="w-20 rounded-md border border-slate-300 px-2 py-1 text-sm"
                  />
                  <button
                    type="button"
                    onClick={saveGrace}
                    disabled={graceSaving || String(graceDraft) === String(graceMinutes)}
                    className="rounded-md bg-violet-600 px-3 py-1 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {graceSaving ? "Saving" : "Save"}
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  On time until shift start plus this grace.
                </p>
                {graceNote && <p className="mt-1 text-[11px] text-emerald-700">{graceNote}</p>}
              </div>
            </div>
          )}
        </div>
      </div>

      {isAdminOrSuperAdmin && (
        <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden">
          <button
            type="button"
            onClick={() => setAttendanceSection("attendance")}
            className={`px-3 py-2 text-sm font-semibold ${attendanceSection === "attendance" ? "bg-violet-600 text-white" : "bg-white text-slate-600"}`}
          >
            Attendance
          </button>
          <button
            type="button"
            onClick={() => setAttendanceSection("mapping")}
            className={`px-3 py-2 text-sm font-semibold ${attendanceSection === "mapping" ? "bg-violet-600 text-white" : "bg-white text-slate-600"}`}
          >
            Biometric mapping
          </button>
        </div>
      )}

      {attendanceSection === "mapping" && isAdminOrSuperAdmin ? (
        <BiometricCosecMapping embedded />
      ) : (
      <>
      {error && <div className="rounded-lg bg-red-50 text-red-700 px-4 py-3 text-sm">{error}</div>}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-sm font-semibold text-slate-700 mb-3">Attendance Stats</p>
          <div className="grid grid-cols-3 text-xs font-semibold text-slate-400 mb-2">
            <span />
            <span>Avg hrs / day</span>
            <span>On time arrival</span>
          </div>
          <div className="grid grid-cols-3 items-center py-2 border-t border-slate-100">
            <span className="text-sm font-semibold text-slate-700">Me</span>
            <span className="text-sm font-bold text-slate-800">{hoursLabel(myAttendance?.stats?.average_effective_minutes)}</span>
            <span className="text-sm font-bold text-slate-800">
              {myAttendance?.stats?.on_time_percentage == null ? "–" : `${myAttendance.stats.on_time_percentage}%`}
            </span>
          </div>
          {canViewTeam && (
            <div className="grid grid-cols-3 items-center py-2 border-t border-slate-100">
              <span className="text-sm font-semibold text-slate-700">My Team</span>
              <span className="text-sm font-bold text-slate-800">{hoursLabel(teamStats?.average_effective_minutes)}</span>
              <span className="text-sm font-bold text-slate-800">
                {teamStats?.on_time_percentage == null ? "–" : `${teamStats.on_time_percentage}%`}
              </span>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <p className="text-sm font-semibold text-slate-700">Timings</p>
            <div className="flex gap-1">
              {weekDays.map((day) => (
                <button
                  key={day}
                  type="button"
                  onClick={() => setTimingDate(day)}
                  className={`w-7 h-7 rounded-full text-[11px] font-semibold ${
                    day === timingDate ? "bg-cyan-500 text-white" : "text-slate-500 hover:bg-slate-100"
                  }`}
                >
                  {WEEKDAYS[parseISODate(day).getDay()].slice(0, 1)}
                </button>
              ))}
            </div>
          </div>
          <p className="text-xs text-slate-500 mb-2">
            {todayRow?.first_in ? `In ${clockLabel(todayRow.first_in)}` : emptyDayLabel(todayRow)}
            {todayRow?.last_out ? ` · Out ${clockLabel(todayRow.last_out)}` : ""}
          </p>
          <AttendanceVisual row={todayRow || {}} />
          <p className="text-xs text-slate-500 mt-2">Duration: {hoursLabel(todayRow?.effective_minutes)}</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-sm font-semibold text-slate-700 mb-3">{timingHeading}</p>
          <p className="text-2xl font-bold text-slate-800">{clockLabel(todayRow?.first_in)}</p>
          <p className="text-sm text-slate-500 mt-1">{dayLabel(timingDate)}</p>
          <p className="text-sm text-slate-600 mt-3">
            {todayRow?.punch_count ? (todayRow.status === "IN_PROGRESS" ? "In progress" : String(todayRow.status).replace("_", " ")) : emptyDayLabel(todayRow)}
            {todayRow?.arrival ? ` · ${lateLabel(todayRow)}` : ""}
          </p>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-slate-700 mb-2">
              {rangeMode === "30" ? "Last 30 Days" : `${fromDate} to ${toDate}`}
            </p>
            <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden">
            <button
              type="button"
              onClick={() => setLogTab("log")}
              className={`px-3 py-2 text-sm font-semibold ${logTab === "log" ? "bg-violet-600 text-white" : "bg-white text-slate-600"}`}
            >
              Attendance Log
            </button>
            <button
              type="button"
              onClick={() => setLogTab("calendar")}
              className={`px-3 py-2 text-sm font-semibold ${logTab === "calendar" ? "bg-violet-600 text-white" : "bg-white text-slate-600"}`}
            >
              Calendar
            </button>
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <button
              type="button"
              onClick={applyLast30}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${rangeMode === "30" ? "bg-violet-600 text-white" : "bg-slate-100 text-slate-600"}`}
            >
              30 DAYS
            </button>
            {monthOptions.map((month) => (
              <button
                key={month.key}
                type="button"
                onClick={() => applyMonth(month.year, month.monthIndex)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  rangeMode === month.key ? "bg-violet-600 text-white" : "bg-slate-100 text-slate-600"
                }`}
              >
                {month.label}
              </button>
            ))}
            <label className="flex flex-col text-[11px] font-semibold text-slate-500 gap-1">
              From
              <input
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setRangeMode("custom");
                  setFromDate(e.target.value);
                }}
                className="px-2 py-1.5 border border-slate-300 rounded-lg text-sm text-slate-800"
              />
            </label>
            <label className="flex flex-col text-[11px] font-semibold text-slate-500 gap-1">
              To
              <input
                type="date"
                value={toDate}
                onChange={(e) => {
                  setRangeMode("custom");
                  setToDate(e.target.value);
                }}
                className="px-2 py-1.5 border border-slate-300 rounded-lg text-sm text-slate-800"
              />
            </label>
          </div>
        </div>

        {logTab === "log" ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-500 text-xs uppercase">
                <tr>
                  {["Date", "Attendance Visual", "Effective Hours", "Break Taken", "Gross Hours", "Arrival", "Log"].map((label) => (
                    <th key={label} className="text-left px-4 py-3 font-semibold">{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-500">Loading…</td></tr>
                ) : logsNewestFirst.length === 0 ? (
                  <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-500">No attendance found for this range.</td></tr>
                ) : (
                  logsNewestFirst.map((row) => {
                    const rosterDay = !row.punch_count && Boolean(row.roster_label);
                    return (
                    <tr
                      key={row.attendance_date}
                      className={`border-t border-slate-100 ${
                        openLogDate === row.attendance_date ? "bg-violet-50" : rosterDay ? "bg-slate-50" : row.punch_count ? "" : "bg-slate-50"
                      }`}
                    >
                      <td className={`px-4 py-3 whitespace-nowrap ${openLogDate === row.attendance_date ? "font-semibold text-violet-700" : ""}`}>
                        {dayLabel(row.attendance_date)}
                        <RosterBadge row={row} />
                      </td>
                      {rosterDay ? (
                        <td colSpan={6} className="px-4 py-3 text-center text-sm text-slate-600">
                          {rosterStatusText(row)}
                        </td>
                      ) : (
                        <>
                      <td className="px-4 py-3">
                        {row.punch_count ? <AttendanceVisual row={row} /> : <span className="text-slate-500">{emptyDayLabel(row)}</span>}
                      </td>
                      <td className="px-4 py-3">{hoursLabel(row.effective_minutes)}</td>
                      <td className="px-4 py-3">{hoursLabel(row.break_minutes)}</td>
                      <td className="px-4 py-3">{hoursLabel(row.gross_minutes)}</td>
                      <td className="px-4 py-3">
                        <span className={row.arrival === "LATE" ? "text-amber-600 font-semibold" : "text-slate-600"}>
                          {lateLabel(row)}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {row.punch_count ? (
                          <button
                            type="button"
                            data-log-date={row.attendance_date}
                            onClick={() => setOpenLogDate((current) => (current === row.attendance_date ? "" : row.attendance_date))}
                            className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-white ${
                              openLogDate === row.attendance_date ? "bg-violet-600" : "bg-emerald-500"
                            }`}
                            aria-label={`Open log for ${dayLabel(row.attendance_date)}`}
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                        ) : (
                          "–"
                        )}
                      </td>
                        </>
                      )}
                    </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-4 grid grid-cols-7 gap-2">
            {WEEKDAYS.map((day) => (
              <div key={day} className="text-center text-xs font-semibold text-slate-400">{day}</div>
            ))}
            {(() => {
              const first = parseISODate(fromDate);
              const blanks = first.getDay();
              return Array.from({ length: blanks }, (_, index) => <div key={`blank-${index}`} />);
            })()}
            {(attendance?.logs || []).map((row) => (
              <button
                key={row.attendance_date}
                type="button"
                onClick={() => {
                  setTimingDate(row.attendance_date);
                  setLogTab("log");
                  setOpenLogDate(row.attendance_date);
                }}
                className={`rounded-lg border px-2 py-3 text-left ${
                  row.punch_count
                    ? "border-cyan-200 bg-cyan-50"
                    : row.roster_label === "Leave"
                      ? "border-violet-200 bg-violet-50"
                      : row.roster_label === "Week Off"
                        ? "border-amber-200 bg-amber-50"
                        : "border-slate-100 bg-slate-50"
                }`}
              >
                <p className="text-xs font-semibold text-slate-700">{parseISODate(row.attendance_date).getDate()}</p>
                <p className="text-[11px] text-slate-500 mt-1">{row.punch_count ? hoursLabel(row.effective_minutes) : emptyDayLabel(row)}</p>
              </button>
            ))}
          </div>
        )}
      </div>

      <AttendanceLogPanel
        row={openLogRow}
        anchorEl={logAnchor}
        onClose={closeLog}
        onVisualize={() => {
          if (!openLogRow) return;
          setTimingDate(openLogRow.attendance_date);
          closeLog();
        }}
      />
      </>
      )}
    </div>
  );
};

export default BiometricAttendance;
