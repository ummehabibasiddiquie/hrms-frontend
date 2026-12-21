// Filter backend error messages for user-friendly frontend display
function filterApiErrorMessage(msg) {
  if (!msg) return "Something went wrong. Please try again.";
  const lower = msg.toLowerCase();
  if (lower.includes("file upload failed") || lower.includes("tracker has not been submitted")) {
    return "File upload failed. Your tracker has not been submitted. Please upload the file again and retry.";
  }
  if (lower.includes("file") && lower.includes("type")) return "Uploaded file type is not allowed. Only Excel files are accepted.";
  if (lower.includes("file") && lower.includes("size")) return "Uploaded file is too large. Max allowed size is 10MB.";
  if (lower.includes("required")) return "Some required fields are missing. Please check your input.";
  if (lower.includes("duplicate")) return "Duplicate entry detected. Please check your data.";
  if (lower.includes("validation")) return "Some fields failed validation. Please review your input.";
  if (lower.includes("excel")) return "There was a problem processing your Excel file. Please check the format.";
  if (lower.includes("not authorized") || lower.includes("unauthorized")) return "You are not authorized to perform this action.";
  if (lower.includes("timeout")) return "The request timed out. Please try again later.";
  // Default: show a generic error but append the backend reason in parentheses
  return `Action failed. (${msg})`;
}
import React, { useEffect, useState, useMemo, useRef } from "react";
import { toast } from "react-hot-toast";
import { Download, Trash2, RotateCcw, RefreshCw, Copy, ChevronDown, Clock, Info } from "lucide-react";
import { exportToCSV } from '../../utils/csvExport';
import AppLayout from "../../layouts/AppLayout";
import api from "../../services/api";
import nodeApi from "../../services/nodeApi";
import { fileToBase64 } from "../../utils/fileToBase64";
import { useAuth } from "../../context/AuthContext";
import { log, logError } from "../../config/environment";
import SearchableSelect from "../common/SearchableSelect";
import TaskSopViewer, { SopNoticeModal } from "../common/TaskSopViewer";
import { requestDesktopReminderPermission } from "./ClockFileReminder";
import { DateRangePicker } from "../common/CustomCalendar";
import { Briefcase, ListChecks } from "lucide-react";
import { formatISTDateTimeParts, getISTParts, formatISTDateMedium, formatISTDateISO, todayISTISO } from "../../utils/dateTimeIST";


// Helper to get today's date in YYYY-MM-DD format (IST)
const getTodayDate = () => todayISTISO() || new Date().toISOString().split('T')[0];

const NOFILE_CLOCK_PROJECT_IDS = [7, 8];

/** Training / Sample: clock-in required, but submit/clock-out allowed without a file. */
function isNoFileClockProject(project) {
  if (!project) return false;
  const id = Number(project.project_id);
  if (NOFILE_CLOCK_PROJECT_IDS.includes(id)) return true;
  const name = String(project.project_name || "").trim().toLowerCase();
  return name === "training" || name === "sample";
}

/** Format clock duration: 10m, 1h, 1h 02m. */
function formatDurationLabel({ minutes, hours, label } = {}) {
  let totalMins = null;
  if (minutes != null && minutes !== "" && !Number.isNaN(Number(minutes))) {
    totalMins = Math.max(0, Math.floor(Number(minutes)));
  } else if (hours != null && hours !== "" && !Number.isNaN(Number(hours))) {
    totalMins = Math.max(0, Math.round(Number(hours) * 60));
  } else if (label && /^\d+h( \d{2}m)?$|^\d+m$/.test(String(label).trim())) {
    return String(label).trim();
  }
  if (totalMins == null) return "—";
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  if (h <= 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

/**
 * 1–30s (first minute) → 1m; 1–30s past a whole minute → keep floor;
 * >30s → +1m only (e.g. 1h 12m 35s → 1h 13m, not 1h 14m).
 */
function roundSecondsToWorkedMinutes(totalSeconds) {
  const secs = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  if (secs <= 0) return 0;
  const whole = Math.floor(secs / 60);
  const rem = secs % 60;
  if (rem === 0) return whole;
  if (rem <= 30) return whole === 0 ? 1 : whole;
  return whole + 1;
}

function durationHoursDecimal({ minutes, hours } = {}) {
  if (minutes != null && !Number.isNaN(Number(minutes))) {
    return Math.max(0, Number(minutes)) / 60;
  }
  if (hours != null && !Number.isNaN(Number(hours))) {
    return Math.max(0, Number(hours));
  }
  return 0;
}

const Tracker = ({ embedded = false }) => {
  // Auth context for user info
  const { user } = useAuth();
  
  // Form states
  const [projects, setProjects] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [selectedProject, setSelectedProject] = useState("");
  const [selectedTask, setSelectedTask] = useState("");
  const [shiftType, setShiftType] = useState("day");
  const rosterShiftRef = useRef("day");
  const shiftChosenByUserRef = useRef(false);
  const [baseTarget, setBaseTarget] = useState("");
  const [baseTargetLoading, setBaseTargetLoading] = useState(false);
  const [productionTarget, setProductionTarget] = useState("");
  const [notes, setNotes] = useState("");
  const [file, setFile] = useState(null);
  const [filePreview, setFilePreview] = useState(null);
  const [fileBase64, setFileBase64] = useState(null);
  const [fileError, setFileError] = useState("");
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [loadingTasks, setLoadingTasks] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // File upload progress states
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadComplete, setUploadComplete] = useState(false);

  // AI Evaluation states
  const [isAIEvaluating, setIsAIEvaluating] = useState(false);
  const [aiEvalProgress, setAiEvalProgress] = useState(0);
  const [aiEvalComplete, setAiEvalComplete] = useState(false);
  const [aiEvalSuccess, setAiEvalSuccess] = useState(null); // true = passed, false = failed, null = not checked
  const [aiEvalError, setAiEvalError] = useState("");
  const [evaluationResult, setEvaluationResult] = useState(null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [aiTextualSuggestion, setAiTextualSuggestion] = useState("");

  // Duplicate Check states
  const [isDuplicateChecking, setIsDuplicateChecking] = useState(false);
  const [duplicateCheckProgress, setDuplicateCheckProgress] = useState(0);
  const [duplicateCheckComplete, setDuplicateCheckComplete] = useState(false);
  const [duplicateCheckSuccess, setDuplicateCheckSuccess] = useState(null); // true = passed, false = failed, null = not checked
  const [duplicateCheckError, setDuplicateCheckError] = useState("");
  const [duplicateCheckResult, setDuplicateCheckResult] = useState(null);
  const [geminiApiKey, setGeminiApiKey] = useState(() => sessionStorage.getItem("gemini_api_key") || "");

  // Validation requirements based on project configuration
  const [requiresAIValidation, setRequiresAIValidation] = useState(false);
  const [requiresDuplicateCheck, setRequiresDuplicateCheck] = useState(false);

  // Sync geminiApiKey with sessionStorage
  useEffect(() => {
    const syncKey = () => setGeminiApiKey(sessionStorage.getItem("gemini_api_key") || "");
    window.addEventListener("storage", syncKey);
    window.addEventListener("gemini-key-updated", syncKey);
    return () => {
      window.removeEventListener("storage", syncKey);
      window.removeEventListener("gemini-key-updated", syncKey);
    };
  }, []);

  // Validation state
  const [errors, setErrors] = useState({});
  const [touched, setTouched] = useState({});
  const [, forceUpdate] = useState(0);

  // Date state for header (default to today)
  const [entryDate] = useState(() => todayISTISO());

  // Table states
  const [trackers, setTrackers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [error, setError] = useState("");

  // Filter states for table
  const [filterProject, setFilterProject] = useState("");
  const [filterTask, setFilterTask] = useState("");
  const [startDate, setStartDate] = useState(getTodayDate());
  const [endDate, setEndDate] = useState(getTodayDate());

  // Tooltip states for dropdown buttons
  const [projectTooltip, setProjectTooltip] = useState(false);
  const [taskTooltip, setTaskTooltip] = useState(false);

  // Modal state
  const [showModal, setShowModal] = useState(false);
  const [clockSession, setClockSession] = useState(null);
  const [clockBusy, setClockBusy] = useState(false);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [dayUtilization, setDayUtilization] = useState(null);
  const [showUtilizationModal, setShowUtilizationModal] = useState(false);
  const [sessionTrackers, setSessionTrackers] = useState([]);
  const [sessionTrackersLoading, setSessionTrackersLoading] = useState(false);
  const [showSessionTrackersModal, setShowSessionTrackersModal] = useState(false);
  const [sopNotice, setSopNotice] = useState(null);
  const [sopFeedback, setSopFeedback] = useState([]);
  const [sopTaskInfo, setSopTaskInfo] = useState(null);
  const sopNoticeForRef = useRef("");
  const [reworkLock, setReworkLock] = useState(null);
  const isClockedIn = Boolean(clockSession?.clock_in_at && !clockSession?.clock_out_at);
  const isClockedOut = Boolean(clockSession?.clock_out_at);
  const reworkLocked = Boolean(reworkLock?.is_clocked_in);
  const trackerLocked = isClockedIn || reworkLocked;
  const sessionMustFinish = isClockedIn || isClockedOut;
  const selectedProjectRow = projects.find((p) => String(p.project_id) === String(selectedProject));
  const noFileClock = isNoFileClockProject(selectedProjectRow);
  const sessionReady = isClockedIn || isClockedOut;
  const hasProduction =
    productionTarget !== "" && !isNaN(Number(productionTarget)) && Number(productionTarget) >= 0;
  const hasFile = Boolean(file) && !fileError;
  // Hourly no-file OK while clocked in; Training/Sample may finish without a file; normal clocked-out needs a file.
  const canSubmitTracker =
    sessionReady &&
    hasProduction &&
    (hasFile || isClockedIn || (noFileClock && isClockedOut));
  const willEndSessionOnSubmit = hasFile || noFileClock;

  const tryCloseTrackerModal = () => {
    if (sessionMustFinish) {
      toast.error(
        noFileClock
          ? "Enter production and Submit to finish this clock session. The popup stays open until then."
          : "While clocked in you can Submit hourly without a file, or upload a file and Submit to clock out."
      );
      setShowModal(true);
      return;
    }
    setShowModal(false);
    resetModalForm();
  };

  // Custom dropdown states
  const [showProjectDropdown, setShowProjectDropdown] = useState(false);
  const [showTaskDropdown, setShowTaskDropdown] = useState(false);


  // Function to reset modal form and all file upload states
  const resetModalForm = () => {
    // Reset basic form fields
    setSelectedProject("");
    setSelectedTask("");
    setShiftType(rosterShiftRef.current || "day");
    shiftChosenByUserRef.current = false;
    setBaseTarget("");
    setProductionTarget("");
    setNotes("");
    
    // Reset file states
    setFile(null);
    setFilePreview(null);
    setFileBase64(null);
    setFileError("");
    
    // Reset upload progress states
    setUploadProgress(0);
    setIsUploading(false);
    setUploadComplete(false);
    
    // Reset AI evaluation states
    setIsAIEvaluating(false);
    setAiEvalProgress(0);
    setAiEvalComplete(false);
    setAiEvalSuccess(null);
    setAiEvalError("");
    setEvaluationResult(null);
    setShowSuggestions(false);
    setSuggestions([]);
    setAiTextualSuggestion("");
    
    // Reset duplicate check states
    setIsDuplicateChecking(false);
    setDuplicateCheckProgress(0);
    setDuplicateCheckComplete(false);
    setDuplicateCheckSuccess(null);
    setDuplicateCheckError("");
    setDuplicateCheckResult(null);
    
    // Reset validation states
    setErrors({});
    setTouched({});
  };

  const applyClockSession = (session) => {
    setClockSession(session || null);
    if (!session) return;
    if (session.project_id) setSelectedProject(String(session.project_id));
    if (session.task_id) setSelectedTask(String(session.task_id));
    if (session.shift) setShiftType(String(session.shift).toLowerCase() === "night" ? "night" : "day");
  };

  // After refresh: keep the clocked project/task locked and restore once dropdown data loads.
  useEffect(() => {
    if (!clockSession?.project_id || !clockSession?.task_id) return;
    const pid = String(clockSession.project_id);
    const tid = String(clockSession.task_id);
    if (selectedProject !== pid) setSelectedProject(pid);
    if (selectedTask !== tid) setSelectedTask(tid);
    if (clockSession.shift) {
      const nextShift = String(clockSession.shift).toLowerCase() === "night" ? "night" : "day";
      if (shiftType !== nextShift) setShiftType(nextShift);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clockSession?.project_id, clockSession?.task_id, clockSession?.shift, projects]);

  const loadClockSession = async () => {
    if (!user?.user_id) return;
    try {
      const res = await api.post("/tracker/clock/status", { logged_in_user_id: user.user_id });
      const session = res.data?.data?.session || null;
      applyClockSession(session);
      if (session?.clock_in_at) setShowModal(true);
    } catch (error) {
      logError("[Tracker] Clock status failed:", error);
    }
  };

  const loadReworkLock = async () => {
    if (!user?.user_id) return;
    try {
      const res = await api.post("/rework/clock/status", { logged_in_user_id: user.user_id });
      setReworkLock(res.data?.data?.session || null);
    } catch (error) {
      logError("[Tracker] Rework clock status failed:", error);
    }
  };

  const loadDayUtilization = async () => {
    if (!user?.user_id) return;
    try {
      const res = await api.post("/tracker/clock/utilization", { logged_in_user_id: user.user_id });
      setDayUtilization(res.data?.data || null);
    } catch (error) {
      logError("[Tracker] Utilization failed:", error);
    }
  };

  const loadRosterShift = async () => {
    if (!user?.user_id) return null;
    try {
      const res = await api.post("/tracker/clock/roster-shift", {
        logged_in_user_id: user.user_id,
      });
      return res.data?.data || null;
    } catch (error) {
      logError("[Tracker] Roster shift failed:", error);
      return null;
    }
  };

  const applyRosterShiftSelection = (roster) => {
    const rosterShift = String(roster?.shift || "").toUpperCase() === "NIGHT" ? "night" : "day";
    rosterShiftRef.current = rosterShift;
    if (shiftChosenByUserRef.current) return;
    if (clockSession?.clock_in_at && clockSession?.shift) return;
    setShiftType(rosterShift);
  };

  const loadSessionTrackers = async () => {
    if (!user?.user_id) {
      setSessionTrackers([]);
      return;
    }
    const today = getTodayDate();
    try {
      setSessionTrackersLoading(true);
      const roster = await loadRosterShift();
      if (roster) applyRosterShiftSelection(roster);
      const previousNightDate =
        roster?.include_previous_night_shift && roster?.previous_night_date
          ? String(roster.previous_night_date).slice(0, 10)
          : "";
      const res = await api.post("/tracker/view", {
        logged_in_user_id: user.user_id,
        user_id: user.user_id,
        date_from: previousNightDate || today,
        date_to: today,
      });
      const rows = (res.data?.data?.trackers || [])
        .filter((t) => Number(t.user_id) === Number(user.user_id))
        .filter((t) => {
          if (!previousNightDate) return true;
          const rowDate = formatISTDateISO(t.date_time, "");
          if (rowDate !== previousNightDate) return true;
          return String(t.shift || "").trim().toUpperCase() === "NIGHT";
        })
        .map((tracker) => ({
          ...tracker,
          project_name: tracker.project_name || getProjectName(tracker.project_id),
          task_name: tracker.task_name || getTaskName(tracker.task_id, tracker.project_id),
          notes: tracker.notes || tracker.tracker_note || "",
        }))
        .sort((a, b) => {
          // Same field as Tracker listing / Tracker Report (not updated_date).
          const am = getISTParts(a.date_time);
          const bm = getISTParts(b.date_time);
          if (!am || !bm) return 0;
          const aMs = Date.UTC(am.year, am.month - 1, am.day, am.hours, am.minutes, am.seconds);
          const bMs = Date.UTC(bm.year, bm.month - 1, bm.day, bm.hours, bm.minutes, bm.seconds);
          return bMs - aMs;
        });
      setSessionTrackers(rows);
    } catch (error) {
      logError("[Tracker] Today trackers failed:", error);
      setSessionTrackers([]);
    } finally {
      setSessionTrackersLoading(false);
    }
  };

  const openSessionTrackersModal = () => {
    loadSessionTrackers();
    setShowSessionTrackersModal(true);
  };

  const clearHourlyFormFields = () => {
    setProductionTarget("");
    setNotes("");
    setFile(null);
    setFilePreview(null);
    setFileBase64(null);
    setFileError("");
    setUploadProgress(0);
    setIsUploading(false);
    setUploadComplete(false);
    setIsAIEvaluating(false);
    setAiEvalProgress(0);
    setAiEvalComplete(false);
    setAiEvalSuccess(null);
    setAiEvalError("");
    setEvaluationResult(null);
    setShowSuggestions(false);
    setSuggestions([]);
    setAiTextualSuggestion("");
    setIsDuplicateChecking(false);
    setDuplicateCheckProgress(0);
    setDuplicateCheckComplete(false);
    setDuplicateCheckSuccess(null);
    setDuplicateCheckError("");
    setDuplicateCheckResult(null);
    setErrors({});
    setTouched({});
  };

  const handleTestElapsed = async (minutes) => {
    if (!isClockedIn) {
      toast.error("Clock in first, then jump the timer");
      return;
    }
    setClockBusy(true);
    try {
      const res = await api.post("/tracker/clock/test_elapsed", {
        logged_in_user_id: user.user_id,
        user_id: user.user_id,
        minutes,
      }, import.meta.env.DEV ? { baseURL: "" } : undefined);
      applyClockSession(res.data?.data?.session);
      toast.success(`Timer set to about ${Math.floor(minutes / 60)}h ${minutes % 60}m`);
    } catch (error) {
      toast.error(filterApiErrorMessage(error?.response?.data?.message || "Could not jump timer"));
    } finally {
      setClockBusy(false);
    }
  };

  const loadSopNotice = async (taskId) => {
    if (!taskId || !user?.user_id) return;
    const key = String(taskId);
    if (sopNoticeForRef.current === key) return;
    try {
      const res = await api.post("/task_sop/get", {
        logged_in_user_id: user.user_id,
        task_id: Number(taskId),
      });
      const notice = res.data?.data?.notice;
      const fbList = res.data?.data?.feedback || [];
      setSopFeedback(fbList);
      setSopTaskInfo(res.data?.data?.task_info || null);
      sopNoticeForRef.current = key;
      if (notice?.show) {
        setSopNotice(notice);
      } else {
        setSopNotice(null);
      }
    } catch (error) {
      logError("[Tracker] SOP notice failed:", error);
    }
  };

  const handleAckSopNotice = () => {
    setSopNotice(null);
  };

  const handleClockIn = async () => {
    if (reworkLocked) {
      toast.error("Finish your rework/correction upload before clocking in on Tracker");
      return;
    }
    if (!selectedProject || !selectedTask) {
      toast.error("Select project and task before clock-in");
      setTouched((prev) => ({ ...prev, selectedProject: true, selectedTask: true }));
      return;
    }
    setClockBusy(true);
    requestDesktopReminderPermission();
    try {
      const res = await api.post("/tracker/clock/in", {
        logged_in_user_id: user.user_id,
        user_id: user.user_id,
        project_id: Number(selectedProject),
        task_id: Number(selectedTask),
        shift: shiftType,
      });
      const nextSession = res.data?.data?.session;
      applyClockSession(nextSession);
      toast.success("Clocked in");
      // SOP notice only after a successful clock-in (not on task select).
      sopNoticeForRef.current = "";
      await loadSopNotice(selectedTask);
      loadDayUtilization();
      loadSessionTrackers();
    } catch (error) {
      toast.error(filterApiErrorMessage(error?.response?.data?.message || "Could not clock in"));
      loadReworkLock();
    } finally {
      setClockBusy(false);
    }
  };

  const handleClockOut = async () => {
    if (!hasProduction) {
      toast.error("Add production before clock-out");
      return;
    }
    if (!noFileClock && !hasFile) {
      toast.error("Upload a file and Submit to clock out on this project");
      return;
    }
    setClockBusy(true);
    try {
      const res = await api.post("/tracker/clock/out", {
        logged_in_user_id: user.user_id,
        user_id: user.user_id,
      });
      applyClockSession(res.data?.data?.session);
      toast.success(
        `Clocked out · ${formatDurationLabel({
          minutes: res.data?.data?.session?.worked_minutes,
          hours: res.data?.data?.session?.worked_hours,
          label: res.data?.data?.session?.duration_label,
        })}`
      );
      loadDayUtilization();
    } catch (error) {
      toast.error(filterApiErrorMessage(error?.response?.data?.message || "Could not clock out"));
    } finally {
      setClockBusy(false);
    }
  };

  const istStampMs = (value) => {
    const p = getISTParts(value);
    if (!p) return NaN;
    return Date.UTC(p.year, p.month - 1, p.day, p.hours, p.minutes, p.seconds) - (5.5 * 60 * 60 * 1000);
  };

  const clockElapsedLabel = () => {
    if (!clockSession?.clock_in_at) return "00:00:00";
    const start = istStampMs(clockSession.clock_in_at);
    const end = clockSession.clock_out_at
      ? istStampMs(clockSession.clock_out_at)
      : clockNow;
    const sec = Math.max(0, Math.floor((end - start) / 1000));
    const hh = String(Math.floor(sec / 3600)).padStart(2, "0");
    const mm = String(Math.floor((sec % 3600) / 60)).padStart(2, "0");
    const ss = String(sec % 60).padStart(2, "0");
    return `${hh}:${mm}:${ss}`;
  };

  const sessionDuration = (() => {
    if (!clockSession?.clock_in_at) {
      return { minutes: 0, hours: 0, label: "0m" };
    }
    // Live / fallback: apply 1–30s → +1m, >30s → +2m rounding from real elapsed seconds.
    const elapsedMinutesFromTimestamps = (endMs) => {
      const start = istStampMs(clockSession.clock_in_at);
      if (Number.isNaN(start) || Number.isNaN(endMs)) return 0;
      return roundSecondsToWorkedMinutes(Math.max(0, Math.floor((endMs - start) / 1000)));
    };

    if (!clockSession.clock_out_at) {
      const minutes = elapsedMinutesFromTimestamps(clockNow);
      return {
        minutes,
        hours: minutes / 60,
        label: formatDurationLabel({ minutes }),
      };
    }
    const minutes =
      clockSession.worked_minutes != null
        ? Number(clockSession.worked_minutes)
        : clockSession.worked_hours != null
          ? Math.round(Number(clockSession.worked_hours) * 60)
          : elapsedMinutesFromTimestamps(istStampMs(clockSession.clock_out_at));
    return {
      minutes,
      hours: durationHoursDecimal({ minutes, hours: clockSession.worked_hours }),
      label: formatDurationLabel({ minutes }),
    };
  })();
  const sessionBilledHours = sessionDuration.hours;
  const hourlyTarget = Number(baseTarget) || 0;
  const sessionExpectedProduction = hourlyTarget && sessionBilledHours
    ? hourlyTarget * sessionBilledHours
    : 0;
  const sessionPreviewBillable =
    hourlyTarget && hasProduction ? Number(productionTarget) / hourlyTarget : 0;

  // Fetch projects with tasks for form (fetch only once on mount or user change)
  useEffect(() => {
    const fetchProjectsWithTasks = async () => {
      try {
        setLoadingProjects(true);
        log('[Tracker] Fetching projects with tasks from dropdown/get API');
        const payload = {
          dropdown_type: "projects with tasks",
          logged_in_user_id: user?.user_id
        };
        const res = await api.post("/dropdown/get", payload);
        const projectsWithTasks = res.data?.data || [];
        
        setProjects(projectsWithTasks);
      } catch (error) {
        logError('[Tracker] Error fetching projects with tasks:', error);
        setProjects([]);
      } finally {
        setLoadingProjects(false);
      }
    };
    if (user?.user_id) {
      fetchProjectsWithTasks();
      loadClockSession();
      loadReworkLock();
      loadDayUtilization();
    }
  }, [user?.user_id]);

  useEffect(() => {
    if (!isClockedIn) return undefined;
    const timer = setInterval(() => setClockNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isClockedIn]);

  useEffect(() => {
    if (!isClockedIn && !showUtilizationModal) return undefined;
    const timer = setInterval(() => loadDayUtilization(), 60000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isClockedIn, showUtilizationModal]);

  useEffect(() => {
    if (user?.user_id) loadSessionTrackers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.user_id]);

  useEffect(() => {
    if (sessionMustFinish) setShowModal(true);
  }, [sessionMustFinish]);

  // Update tasks when project changes (never wipe clocked-in project/task)
  useEffect(() => {
    if (!selectedProject) {
      if (clockSession?.project_id) return;
      setTasks([]);
      setSelectedTask("");
      setBaseTarget("");
      setRequiresAIValidation(false);
      setRequiresDuplicateCheck(false);
      return;
    }
    setLoadingTasks(true);
    const project = projects.find(p => String(p.project_id) === String(selectedProject));
    setTasks(project?.tasks || []);
    
    // Set validation requirements based on project configuration
    const requiresAI = project?.requires_ai_evaluation ?? false;
    const requiresDuplicate = project?.requires_duplicate_check ?? false;
    
    setRequiresAIValidation(requiresAI);
    setRequiresDuplicateCheck(requiresDuplicate);
    
    if (!project?.tasks?.find(t => String(t.task_id) === String(selectedTask))) {
      if (clockSession?.task_id) {
        // Keep / restore the clocked task even if dropdown data is still loading.
        setSelectedTask(String(clockSession.task_id));
      } else {
        setSelectedTask("");
        setBaseTarget("");
      }
    }
    setLoadingTasks(false);
  }, [selectedProject, projects, selectedTask, clockSession]);

  // Base Target = task_target × tenure (if tenure < 1 → use 1)
  useEffect(() => {
    if (!selectedProject || !selectedTask) {
      setBaseTarget("");
      return;
    }
    const project = projects.find((p) => String(p.project_id) === String(selectedProject));
    const task = project?.tasks?.find((t) => String(t.task_id) === String(selectedTask));
    if (!task) {
      setBaseTarget("");
      return;
    }

    let tenure = Number(user?.user_tenure ?? user?.tenure) || 1;
    if (tenure < 1) tenure = 1;
    const taskTarget = Number(task.task_target ?? task.per_hour_target ?? task.target ?? 0) || 0;

    setBaseTargetLoading(true);
    setBaseTarget(taskTarget * tenure);
    setBaseTargetLoading(false);
  }, [selectedProject, selectedTask, projects, user]);

  // Simulate upload progress (local counter — toast must not live inside setState updater;
  // React Strict Mode can invoke updaters twice and showed the success toast twice).
  const simulateUploadProgress = () => {
    setIsUploading(true);
    setUploadProgress(0);
    setUploadComplete(false);
    setAiEvalComplete(false);
    setDuplicateCheckComplete(false);

    let progress = 0;
    const interval = setInterval(() => {
      progress += 10;
      if (progress >= 100) {
        clearInterval(interval);
        setUploadProgress(100);
        setIsUploading(false);
        setUploadComplete(true);
        toast.success("File uploaded successfully!", { id: "tracker_local_file_upload" });
        return;
      }
      setUploadProgress(progress);
    }, 200);
  };

  // Handle AI Evaluation
  const handleAIEvaluation = async () => {
    if (!file) {
      toast.error('Please upload a file first');
      return;
    }

    if (!selectedProject || !selectedTask) {
      toast.error('Please select a project and task first');
      return;
    }

    if (!geminiApiKey) {
      toast.error('Gemini API key required — please add it in your profile settings (Brain icon in header).', { duration: 5000 });
      return;
    }

    setIsAIEvaluating(true);
    setAiEvalProgress(0);
    setAiEvalSuccess(null);
    setAiEvalError("");
    setEvaluationResult(null);
    setShowSuggestions(false);
    setSuggestions([]);
    setAiTextualSuggestion("");

    let progressInterval;
    
    try {
      // Create FormData for API call
      const formData = new FormData();
      formData.append('file', file);
      formData.append('user_id', user?.user_id || 1);
      formData.append('project_id', Number(selectedProject));
      formData.append('task_id', Number(selectedTask));
      if (geminiApiKey) formData.append('gemini_api_key', geminiApiKey);

      // Simulate progress
      progressInterval = setInterval(() => {
        setAiEvalProgress(prev => {
          if (prev >= 90) {
            clearInterval(progressInterval);
            return 90;
          }
          return prev + 5;
        });
      }, 300);

      const res = await nodeApi.post('/ai/evaluate', formData, {
        headers: {
          'Content-Type': 'multipart/form-data'
        },
        timeout: 180000 // 3 minutes
      });

      clearInterval(progressInterval);
      setAiEvalProgress(100);

      if (res.data?.status === 'success' || res.status === 200) {
        setAiEvalSuccess(true);
        setEvaluationResult(res.data?.data || {});
        
        // Handle suggestions if present
        if (res.data?.data?.suggestions && res.data.data.suggestions.length > 0) {
          setSuggestions(res.data.data.suggestions);
          setShowSuggestions(true);
        }
        
        // Handle textual suggestion if present
        if (res.data?.data?.ai_textual_suggestion) {
          setAiTextualSuggestion(res.data.data.ai_textual_suggestion);
        }
        
        setIsAIEvaluating(false);
        setAiEvalComplete(true);
        toast.success('AI Evaluation passed successfully!');
      } else {
        throw new Error(res.data?.message || 'AI Evaluation failed');
      }
    } catch (error) {
      clearInterval(progressInterval);
      setIsAIEvaluating(false);
      setAiEvalComplete(true);
      setAiEvalSuccess(false);
      
      const errorMessage = error?.response?.data?.message || error?.message || 'AI Evaluation failed';
      setAiEvalError(errorMessage);
      
      // Show detailed error if available
      if (error?.response?.data?.data) {
        setEvaluationResult(error.response.data.data);
        setShowSuggestions(true);
      }
      
      toast.error(errorMessage);
    }
  };

  // Handle Duplicate Check
  const handleDuplicateCheck = async () => {
    if (!file) {
      toast.error('Please upload a file first');
      return;
    }

    if (!selectedProject || !selectedTask) {
      toast.error('Please select a project and task first');
      return;
    }

    // Only require AI evaluation to be completed if it's actually required for this project
    if (requiresAIValidation && (!aiEvalComplete || aiEvalSuccess !== true)) {
      toast.error('Please complete AI Evaluation first');
      return;
    }

    setIsDuplicateChecking(true);
    setDuplicateCheckProgress(0);
    setDuplicateCheckSuccess(null);
    setDuplicateCheckError("");
    setDuplicateCheckResult(null);

    let progressInterval;
    
    try {
      // Create FormData for API call
      const formData = new FormData();
      formData.append('file', file);
      formData.append('user_id', user?.user_id || 1);
      formData.append('project_id', Number(selectedProject));
      formData.append('task_id', Number(selectedTask));

      // Simulate progress
      progressInterval = setInterval(() => {
        setDuplicateCheckProgress(prev => {
          if (prev >= 90) {
            clearInterval(progressInterval);
            return 90;
          }
          return prev + 5;
        });
      }, 300);

      const res = await nodeApi.post('/ai/duplicate-check', formData, {
        headers: {
          'Content-Type': 'multipart/form-data'
        },
        timeout: 180000 // 3 minutes
      });

      clearInterval(progressInterval);
      setDuplicateCheckProgress(100);

      if (res.data?.success === true || res.status === 200) {
        // Check if duplicates were found
        if (res.data?.data?.hasDuplicates === true) {
          // Duplicates found - this is a failure
          setDuplicateCheckSuccess(false);
          setDuplicateCheckResult(res.data?.data || {});
          setIsDuplicateChecking(false);
          setDuplicateCheckComplete(true);
          
          const duplicateCount = res.data?.data?.duplicateCount || 0;
          const totalRecords = res.data?.data?.totalRecords || 0;
          const errorMessage = `${duplicateCount} record${duplicateCount === 1 ? '' : 's'} out of ${totalRecords} are duplicates. Please fix your file and reapply.`;
          setDuplicateCheckError(errorMessage);
          toast.error(`Duplicate check failed! ${duplicateCount} duplicate${duplicateCount === 1 ? '' : 's'} found.`);
        } else {
          // No duplicates - success
          setDuplicateCheckSuccess(true);
          setDuplicateCheckResult(res.data?.data || {});
          setIsDuplicateChecking(false);
          setDuplicateCheckComplete(true);
          toast.success('Duplicate check passed successfully!');
        }
      } else {
        throw new Error(res.data?.message || 'Duplicate check failed');
      }
    } catch (error) {
      clearInterval(progressInterval);
      setIsDuplicateChecking(false);
      setDuplicateCheckComplete(true);
      setDuplicateCheckSuccess(false);
      
      const errorMessage = error?.response?.data?.message || error?.message || 'Duplicate check failed';
      setDuplicateCheckError(errorMessage);
      
      // Show detailed error if available
      if (error?.response?.data?.data) {
        setDuplicateCheckResult(error.response.data.data);
      }
      
      toast.error(errorMessage);
    }
  };

  // Handle file upload with 10MB size validation
  const handleFileChange = async (e) => {
    const fileObj = e.target.files[0];
    if (!fileObj) return;
    // Only allow Excel files (xlsx, xls)
    const allowedTypes = [
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.ms-excel"
    ];
    const allowedExtensions = [".xlsx", ".xls"];
    const fileName = fileObj.name.toLowerCase();
    const isExcel = allowedTypes.includes(fileObj.type) || allowedExtensions.some(ext => fileName.endsWith(ext));
    if (!isExcel) {
      setFile(null);
      setFilePreview(null);
      setFileBase64(null);
      setFileError("Only Excel files (.xlsx, .xls) are allowed.");
      toast.error("Only Excel files (.xlsx, .xls) are allowed.", { duration: 4000 });
      e.target.value = null;
      return;
    }
    const maxSize = 10 * 1024 * 1024; // 10MB in bytes
    if (fileObj.size > maxSize) {
      setFileError("File size must not exceed 10MB");
      setFile(null);
      setFilePreview(null);
      setFileBase64(null);
      toast.error("File size exceeds 10MB limit", { duration: 4000 });
      e.target.value = null;
      return;
    }
    setFileError("");
    log('[Tracker] File selected:', fileObj.name);
    setFile(fileObj);
    setFilePreview(URL.createObjectURL(fileObj));
    try {
      const base64 = await fileToBase64(fileObj);
      setFileBase64(base64);
      log('[Tracker] File converted to base64');
      // Start upload progress simulation
      simulateUploadProgress();
    } catch (error) {
      logError('[Tracker] Error converting file:', error);
      setFileBase64(null);
      setFileError("Failed to process file");
      toast.error("Failed to process file");
    }
  };

  // Live validation function
  const validate = () => {
    const newErrors = {};
    if (!selectedProject) newErrors.selectedProject = "Project is required.";
    if (!selectedTask) newErrors.selectedTask = "Task is required.";
    if (!shiftType) newErrors.shiftType = "Shift is required.";
    if (!baseTarget) newErrors.baseTarget = "Base Target is required.";
    if (!productionTarget) newErrors.productionTarget = "Production Target is required.";
    else if (isNaN(Number(productionTarget)) || Number(productionTarget) < 0) newErrors.productionTarget = "Enter a valid number.";
    // 1-hour clock trackers: allow double (and above) production for every project/task.
    // Previously only task 42/49 could exceed 2× hourly target.
    if (fileError) newErrors.file = fileError;
    return newErrors;
  };

  // Live validation on field change
  useEffect(() => {
    const newErrors = {};
    if (!selectedProject) newErrors.selectedProject = "Project is required.";
    if (!selectedTask) newErrors.selectedTask = "Task is required.";
    if (!shiftType) newErrors.shiftType = "Shift is required.";
    if (!baseTarget) newErrors.baseTarget = "Base Target is required.";
    if (!productionTarget) newErrors.productionTarget = "Production Target is required.";
    else if (isNaN(Number(productionTarget)) || Number(productionTarget) < 0) newErrors.productionTarget = "Enter a valid number.";
    // No 2× hourly cap — double production allowed for all projects/tasks.
    if (fileError) newErrors.file = fileError;
    setErrors(newErrors);
  }, [selectedProject, selectedTask, shiftType, baseTarget, productionTarget, fileError]);

  // Handle blur for live validation
  const handleBlur = (field) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
    setErrors(validate());
  };

  // Handle form submit
  const handleSubmit = async (e) => {
    e.preventDefault();
    
    
    setTouched({ 
      selectedProject: true, 
      selectedTask: true, 
      baseTarget: true, 
      productionTarget: true 
    });
    
    setTimeout(async () => {
      const clientErrors = validate();
      setErrors(clientErrors);
      forceUpdate(n => n + 1);
      if (Object.keys(clientErrors).length > 0) return;
      if (!isClockedIn && !isClockedOut) {
        toast.error("Clock in before submitting this tracker", { duration: 4000 });
        return;
      }
      if (!productionTarget || isNaN(Number(productionTarget)) || Number(productionTarget) < 0) {
        toast.error("Enter production before submitting", { duration: 4000 });
        return;
      }
      const endingSession = Boolean(file) || noFileClock;
      if (!file && !isClockedIn && !noFileClock) {
        toast.error("Upload the production file to finish this clocked-out session", { duration: 4000 });
        return;
      }
      if (!file && !isClockedIn && noFileClock) {
        // Training/Sample already clocked out — submit without file is allowed
      } else if (!file && isClockedIn) {
        // Hourly submit while clocked in — allowed for all projects
      }
      if (fileError) {
        toast.error("Please fix file upload errors before submitting", { duration: 4000 });
        return;
      }
      if (requiresAIValidation && file) {
        if (!aiEvalComplete) {
          toast.error("Please complete AI Evaluation before submitting", { duration: 4000 });
          return;
        }
        if (aiEvalSuccess !== true) {
          toast.error("AI Evaluation must pass before submitting", { duration: 4000 });
          return;
        }
      }
      
      // Check if Duplicate Check is required and completed successfully
      if (requiresDuplicateCheck && file) {
        if (!duplicateCheckComplete) {
          toast.error("Please complete Duplicate Check before submitting", { duration: 4000 });
          return;
        }
        if (duplicateCheckSuccess !== true) {
          toast.error("Duplicate Check must pass before submitting", { duration: 4000 });
          return;
        }
      }
      setSubmitting(true);
      if (!selectedProject || !selectedTask || !productionTarget) {
        toast.error("Please fill in all required fields");
        setSubmitting(false);
        return;
      }
      
      const formData = new FormData();
      formData.append('project_id', Number(selectedProject));
      formData.append('task_id', Number(selectedTask));
      formData.append('shift', String(shiftType || "day").toUpperCase());
      formData.append('user_id', user?.user_id);
      formData.append('logged_in_user_id', user?.user_id);
      formData.append('production', Number(productionTarget));
      {
        const project = projects.find((p) => String(p.project_id) === String(selectedProject));
        const task = project?.tasks?.find((t) => String(t.task_id) === String(selectedTask));
        const taskTarget = Number(task?.task_target ?? task?.per_hour_target ?? task?.target ?? 0) || 0;
        let tenure = Number(user?.user_tenure ?? user?.tenure) || 1;
        if (tenure < 1) tenure = 1;
        formData.append('tenure_target', taskTarget * tenure);
      }
      
      if (notes && notes.trim()) {
        formData.append('tracker_note', notes.trim());
      }
      
      if (file) {
        formData.append('tracker_file', file);
      }
      
      try {
        log('[Tracker] Submitting tracker with FormData');
        // Use a single toast id so we don't show "success" and "failed" together
        const fileStageToastId = 'tracker_file_stage';
        const selectedProjectData = projects.find(
          (p) => String(p.project_id) === String(selectedProject)
        );
        const projectRequiresDuplicateCheck = Boolean(
          selectedProjectData?.requires_duplicate_check
        );

        // Hash/duplicate processing only when the project requires it.
        // Otherwise skip — large Excel row-by-row inserts were hanging submit for minutes.
        if (file && projectRequiresDuplicateCheck) {
          try {
            log('[Tracker] Running process-excel for file processing first');
            toast.loading("Processing Excel file…", { id: fileStageToastId });

            const processFormData = new FormData();
            processFormData.append('file', file);
            processFormData.append('user_id', user?.user_id);
            processFormData.append('project_id', Number(selectedProject));
            processFormData.append('task_id', Number(selectedTask));
            processFormData.append('duplicate_check', true);
            if (geminiApiKey) processFormData.append('gemini_api_key', geminiApiKey);
            
            const processRes = await nodeApi.post('/tracker/process-excel', processFormData, {
              headers: {
                'Content-Type': 'multipart/form-data'
              },
              timeout: 300000 // 5 minutes for processing
            });
            
            log('[Tracker] Process-excel response:', processRes.data);
            
            // More lenient success check - accept various success indicators
            const isSuccess = 
              processRes.status === 200 || 
              processRes.status === 201 ||
              processRes.data?.success === true || 
              processRes.data?.success === 1 ||
              processRes.data?.status === 'success' ||
              processRes.data?.status === 200 ||
              processRes.data?.message?.toLowerCase().includes('success');
            
            if (!isSuccess) {
              logError('[Tracker] File processing failed:', processRes.data);
              toast.error("File processing failed. Please check your file and try again.", { id: fileStageToastId });
              setSubmitting(false);
              return;
            }
            
            log('[Tracker] File processed successfully, proceeding to add tracker');
            toast.success("File processed successfully!", { id: fileStageToastId });
          } catch (processError) {
            logError('[Tracker] Error in process-excel:', processError);
            const errorMsg = processError?.response?.data?.message || processError?.message || "File processing failed.";
            toast.error(filterApiErrorMessage(errorMsg), { id: fileStageToastId });
            setSubmitting(false);
            return;
          }
        }

        // Clock-out is done inside /tracker/add when the session should end.
        // Do not clock out here first — a failed add would leave the agent clocked out with no tracker.
        toast.loading(file ? "Saving tracker & uploading file…" : "Saving tracker…", {
          id: fileStageToastId,
        });

        const res = await api.post("/tracker/add", formData, {
          headers: {
            'Content-Type': 'multipart/form-data'
          },
          timeout: 120000,
        });
        
        if (res.data?.status === 201 || res.status === 201 || res.status === 200) {
          log('[Tracker] Tracker added successfully');
          toast.dismiss(fileStageToastId);
          const sessionEnded = Boolean(res.data?.data?.session_ended ?? endingSession);
          if (sessionEnded) {
            toast.success("Tracker saved and clocked out");
            setClockSession(null);
            setShowSessionTrackersModal(false);
            resetModalForm();
            setShowModal(false);
            loadSessionTrackers();
          } else {
            toast.success("Hourly tracker saved — still clocked in");
            const kept = res.data?.data?.session;
            if (kept) applyClockSession(kept);
            clearHourlyFormFields();
            setShowModal(true);
            loadSessionTrackers();
          }
          fetchTrackers();
          loadDayUtilization();
        } else {
          logError('[Tracker] Unexpected response:', res.data);
          toast.error(res.data?.message || "Failed to add tracker.");
        }
      } catch (err) {
        logError('[Tracker] Error submitting tracker:', err);
        const backendMsg = err?.response?.data?.message || err?.message || "Failed to add tracker.";
        // Replace any earlier "file processed successfully" toast with the actual failure reason
        toast.error(filterApiErrorMessage(backendMsg), { id: 'tracker_file_stage' });
      } finally {
        setSubmitting(false);
      }
    }, 0);
  };

  // Get tasks for selected filter project
  const availableFilterTasks = useMemo(() => {
    if (!filterProject) return [];
    const project = projects.find(p => String(p.project_id) === String(filterProject));
    return project?.tasks || [];
  }, [filterProject, projects]);

  const projectSelectOptions = useMemo(() => {
    const opts = projects.map((p) => ({
      value: String(p.project_id),
      label: p.project_name,
    }));
    if (
      clockSession?.project_id &&
      !opts.some((o) => o.value === String(clockSession.project_id))
    ) {
      opts.unshift({
        value: String(clockSession.project_id),
        label: clockSession.project_name || `Project #${clockSession.project_id}`,
      });
    }
    return [{ value: "", label: "Select a project..." }, ...opts];
  }, [projects, clockSession]);

  const taskSelectOptions = useMemo(() => {
    const opts = tasks.map((t) => ({
      value: String(t.task_id),
      label: t.task_name || t.label,
    }));
    if (
      clockSession?.task_id &&
      !opts.some((o) => o.value === String(clockSession.task_id))
    ) {
      opts.unshift({
        value: String(clockSession.task_id),
        label: clockSession.task_name || `Task #${clockSession.task_id}`,
      });
    }
    return [{ value: "", label: "Select a task..." }, ...opts];
  }, [tasks, clockSession]);

  // Lookup helpers
  const getProjectName = (id) => {
    const project = projects.find(p => String(p.project_id) === String(id));
    return project?.project_name || "-";
  };
  
  const getTaskName = (task_id, project_id) => {
    const project = projects.find(p => String(p.project_id) === String(project_id));
    const task = project?.tasks?.find(t => String(t.task_id) === String(task_id));
    return task?.task_name || task?.label || "-";
  };

  const sameISTDay = (a, b) =>
    a.year === b.year && a.month === b.month && a.day === b.day;

  // Agents can delete a tracker on the day it was added. Night trackers added
  // 00:00–09:00 are stored on the previous date, so they also count yesterday.
  const canDeleteTracker = (tracker) => {
    const trackerParts = getISTParts(tracker?.date_time);
    const todayParts = getISTParts(new Date());
    if (!trackerParts || !todayParts) return false;
    if (sameISTDay(trackerParts, todayParts)) return true;

    const isNight = String(tracker?.shift || "").trim().toUpperCase() === "NIGHT";
    if (!isNight || trackerParts.hours >= 9) return false;
    const yesterdayParts = getISTParts(new Date(Date.now() - 24 * 60 * 60 * 1000));
    return Boolean(yesterdayParts) && sameISTDay(trackerParts, yesterdayParts);
  };

  // Fetch tracker data with filters
  const fetchTrackers = async () => {
    if (!user?.user_id) return;

    try {
      setLoading(true);
      setError("");

      let payload = {
        logged_in_user_id: user?.user_id,
        device_id: user.device_id || '',
        device_type: user.device_type || '',
      };

      if (filterProject) payload.project_id = filterProject;
      if (filterTask) payload.task_id = filterTask;
      if (startDate) payload.date_from = startDate;
      if (endDate) payload.date_to = endDate;

      if (!startDate && !endDate) {
        const today = getTodayDate();
        payload.date_from = today;
        payload.date_to = today;
      }

      log('[Tracker] Fetching trackers with filters:', payload);
      const res = await api.post("/tracker/view", payload);
      if (res.status === 200 && res.data?.data) {
        const responseData = res.data.data;
        const fetchedTrackers = responseData.trackers || [];
        const enrichedTrackers = fetchedTrackers.map(tracker => {
          const shiftValue = (tracker.shift || '').toString().toLowerCase();
          return {
            ...tracker,
            project_name: tracker.project_name || getProjectName(tracker.project_id),
            task_name: tracker.task_name || getTaskName(tracker.task_id, tracker.project_id),
            notes: tracker.notes || tracker.tracker_note || '',
            shift: shiftValue || 'day',
          };
        });
        log('[Tracker] Fetched trackers:', enrichedTrackers.length);
        setTrackers(enrichedTrackers);
      } else {
        setTrackers([]);
      }
    } catch (err) {
      const msg = err?.response?.data?.message || err?.message || "Unknown error";
      const errorMsg = "Failed to fetch tracker data: " + msg;
      logError('[Tracker] Error fetching trackers:', errorMsg);
      setError(errorMsg);
      setTrackers([]);
    } finally {
      setLoading(false);
    }
  };

  // Fetch trackers on mount and when filters change
  useEffect(() => {
    if (user?.user_id) {
      fetchTrackers();
    }
    // eslint-disable-next-line
  }, [user?.user_id, startDate, endDate, filterProject, filterTask]);

  // Format date and time
  const formatDateTime = (dateTimeStr) => formatISTDateTimeParts(dateTimeStr);

  // Handle delete
  const handleDelete = (tracker_id) => {
    if (trackerLocked) {
      toast.error("Clock out of your current session before deleting a tracker");
      return;
    }
    setDeleteConfirm(tracker_id);
  };
  
  const confirmDelete = async () => {
    if (!deleteConfirm) return;
    
    try {
      setDeletingId(deleteConfirm);
      setError("");
      
      log('[Tracker] Deleting tracker:', deleteConfirm);
      await api.post("/tracker/delete", {
        tracker_id: deleteConfirm,
        logged_in_user_id: user?.user_id,
      });
      
      setTrackers(trackers.filter(t => t.tracker_id !== deleteConfirm));
      setDeleteConfirm(null);
      toast.success("Tracker deleted successfully!");
      log('[Tracker] Tracker deleted successfully');
      loadDayUtilization();
    } catch (err) {
      const serverMsg = err?.response?.data?.message;
      const errorMsg = serverMsg || "Delete failed. Please try again.";
      logError('[Tracker] Delete error:', err);
      setError(errorMsg);
      toast.error(serverMsg || "Failed to delete tracker.");
    } finally {
      setDeletingId(null);
    }
  };

  // Clear filters
  const handleClearFilters = () => {
    const today = getTodayDate();
    setFilterProject("");
    setFilterTask("");
    setStartDate(today);
    setEndDate(today);
  };

  // Calculate totals
  const totals = useMemo(() => {
    return trackers.reduce((acc, tracker) => {
      acc.tenureTarget += Number(tracker.tenure_target) || 0;
      acc.production += Number(tracker.production) || 0;
      acc.billableHours += Number(tracker.billable_hours) || 0;
      return acc;
    }, { tenureTarget: 0, production: 0, billableHours: 0 });
  }, [trackers]);

  // Export to CSV
  const handleExportToExcel = () => {
    if (trackers.length === 0) {
      toast.error("No data to export");
      return;
    }

    try {
      const exportData = trackers.map((tracker) => ({
        'Date/Time': tracker.date_time ? tracker.date_time : "-",
        'Project': tracker.project_name || getProjectName(tracker.project_id),
        'Task': tracker.task_name || '-',
        'Shift': tracker.shift_type === 'day' ? 'Day' : tracker.shift_type === 'night' ? 'Night' : '-',
        'Per Hour Target': tracker.tenure_target ?? 0,
        'Production': tracker.production || 0,
        'Billable Hours': tracker.billable_hours !== null && tracker.billable_hours !== undefined
          ? Number(tracker.billable_hours).toFixed(2)
          : "0.00",
        'Notes': tracker.tracker_note || '-',
        'Has File': tracker.tracker_file ? 'Yes' : 'No'
      }));

      exportData.push({
        'Date/Time': '',
        'Project': '',
        'Task': 'TOTAL',
        'Shift': '',
        'Per Hour Target': totals.tenureTarget.toFixed(2),
        'Production': totals.production.toFixed(2),
        'Billable Hours': totals.billableHours.toFixed(2),
        'Notes': '',
        'Has File': ''
      });

      const filename = `Trackers_${startDate}_to_${endDate}.csv`;
      exportToCSV(exportData, filename);

      toast.success(`Exported ${trackers.length} records successfully!`);
      log('[Tracker] CSV export successful:', filename);
    } catch (err) {
      logError('[Tracker] Excel export error:', err);
      toast.error("Failed to export data");
    }
  };

  // Format date helpers
  const formatToStorage = (day, month, year) => {
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  };

  
  
  const CustomDropdown = ({ options, value, onChange, placeholder, show, onClose, disabled }) => {
    if (!show || disabled) return null;

    return (
      <div className="absolute z-[60] mt-1 bg-white rounded-lg shadow-xl border-2 border-blue-200 overflow-y-auto" style={{ width: '250px', height: '240px' }}>
        <div
          onClick={() => {
            onChange('');
            onClose();
          }}
          className={`px-4 py-2.5 cursor-pointer transition-all border-b border-slate-100 ${
            !value ? 'bg-blue-50 text-blue-700 font-semibold' : 'hover:bg-blue-50 text-slate-700'
          }`}
        >
          <div className="flex items-center gap-2">
            {!value && (
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-blue-600">
                <polyline points="20 6 9 17 4 12"></polyline>
              </svg>
            )}
            <span className="text-sm">{placeholder}</span>
          </div>
        </div>
        
        {options.map((option) => (
          <div
            key={option.value}
            onClick={() => {
              onChange(option.value);
              onClose();
            }}
            className={`px-4 py-2.5 cursor-pointer transition-all ${
              String(value) === String(option.value)
                ? 'bg-blue-50 text-blue-700 font-semibold'
                : 'hover:bg-blue-50 text-slate-700'
            }`}
          >
            <div className="flex items-center gap-2">
              {String(value) === String(option.value) && (
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-blue-600 flex-shrink-0">
                  <polyline points="20 6 9 17 4 12"></polyline>
                </svg>
              )}
              <span className="text-sm">{option.label}</span>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const content = (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-slate-100 py-6 px-4">
      <div className="max-w-7xl mx-auto w-full space-y-6">
        {/* Tracker Table Section */}
        <div className="bg-white rounded-2xl shadow-xl border border-blue-100 overflow-hidden">
          {/* Table Header */}
          <div className="bg-white border-b border-slate-200 p-6">
            {reworkLocked && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
                <p className="text-sm text-amber-900 font-medium">
                  You are clocked in on {reworkLock?.label || "rework/correction"}
                  {reworkLock?.project_name ? ` · ${reworkLock.project_name}` : ""}.
                  Tracker is locked until you upload the corrected file.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    try {
                      sessionStorage.setItem("agent_billable_active_tab", "qc");
                    } catch {
                      /* ignore */
                    }
                    window.location.href = "/dashboard?tab=billable_report";
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
                >
                  Continue rework
                </button>
              </div>
            )}
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 bg-blue-100 rounded-xl flex items-center justify-center">
                  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-blue-600">
                    <path d="M3 3h18v18H3z"/>
                    <path d="M8 8h8M8 12h8M8 16h5"/>
                  </svg>
                </div>
                <div>
                  <h2 className="text-2xl font-bold text-slate-800 tracking-tight cursor-default">Production Tracker</h2>
                  <p className="text-slate-600 text-sm font-medium mt-1 cursor-default">Logged in as <span className="font-semibold text-blue-600">{user?.user_name || user?.name || "-"}</span></p>
                </div>
              </div>
              <div className="flex items-center gap-3 flex-wrap justify-end">
                <button
                  type="button"
                  onClick={() => {
                    loadDayUtilization();
                    setShowUtilizationModal(true);
                  }}
                  className="inline-flex items-center gap-3 px-4 py-2.5 rounded-xl border-2 border-blue-200 bg-blue-50 hover:bg-blue-100 text-left shadow-sm transition-all"
                  title="Open today’s hours breakdown"
                >
                  <span className="w-9 h-9 rounded-lg bg-white border border-blue-200 flex items-center justify-center shrink-0">
                    <Clock className="w-5 h-5 text-blue-600" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-blue-700">
                      Today’s hours
                    </span>
                    <span className="block text-sm font-extrabold tabular-nums text-slate-900 leading-tight">
                      {formatDurationLabel({
                        minutes: dayUtilization?.used_minutes,
                        hours: dayUtilization?.used_hours,
                        label: dayUtilization?.used_label,
                      })}
                      <span className="text-slate-500 font-semibold">
                        {" "}/ {Number(dayUtilization?.target_hours || 9)}h
                      </span>
                    </span>
                    <span className="block text-[11px] font-semibold text-slate-500">
                      {formatDurationLabel({
                        minutes: dayUtilization?.remaining_minutes,
                        hours: dayUtilization?.remaining_hours,
                        label: dayUtilization?.remaining_label,
                      })}{" "}
                      left · view breakdown
                    </span>
                  </span>
                </button>

                <button
                  onClick={() => {
                    if (reworkLocked) {
                      toast.error("Finish your rework/correction upload before Tracker work");
                      window.location.href = "/dashboard?tab=billable_report";
                      return;
                    }
                    setShowModal(true);
                  }}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl font-bold text-sm shadow-lg hover:shadow-xl transition-all duration-200 bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white transform hover:scale-105 cursor-pointer"
                  title={
                    reworkLocked
                      ? "Finish rework/correction first"
                      : trackerLocked
                        ? "Finish the clocked-in session first"
                        : "Add new tracker"
                  }
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="12" y1="5" x2="12" y2="19"></line>
                    <line x1="5" y1="12" x2="19" y2="12"></line>
                  </svg>
                  {reworkLocked ? "Rework in progress" : trackerLocked ? "Continue session" : "Add Tracker"}
                </button>
                <button
                  onClick={handleExportToExcel}
                  disabled={loading || trackers.length === 0}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-gradient-to-r from-green-600 to-green-700 hover:from-green-700 hover:to-green-800 disabled:from-gray-400 disabled:to-gray-400 disabled:cursor-not-allowed text-white font-bold text-sm shadow-lg hover:shadow-xl transition-all duration-200 transform hover:scale-105"
                  title="Export filtered data to CSV"
                >
                  <Download className="w-4 h-4" />
                  Export
                </button>
              </div>
            </div>

            {/* Filters */}
            <div className="flex flex-wrap items-end gap-3 mb-4">
              {/* Date Range Picker - Adjusted for 2-dropdown layout */}
              <div className="relative">
                <DateRangePicker
                  startDate={startDate}
                  endDate={endDate}
                  onStartDateChange={setStartDate}
                  onEndDateChange={setEndDate}
                  label=""
                  description={null}
                  showClearButton={false}
                  compact={true}
                  fieldWidth="320px"
                  noWrapper={true}
                />
              </div>

              {/* Project Filter */}
              <div style={{ width: '250px' }}>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                  <Briefcase className="w-3.5 h-3.5 text-blue-600" />
                  PROJECT
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setShowProjectDropdown(!showProjectDropdown);
                    setShowTaskDropdown(false);
                  }}
                  onMouseEnter={() => setProjectTooltip(true)}
                  onMouseLeave={() => setProjectTooltip(false)}
                  className={`w-full bg-slate-50 border border-slate-300 rounded-lg px-4 py-2.5 text-sm font-medium hover:bg-white focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition-all text-left flex items-center justify-between relative ${
                    filterProject ? 'text-slate-700' : 'text-slate-500'
                  }`}
                >
                  <span className={`${filterProject ? 'text-slate-700' : 'text-slate-500'} truncate`}>
                    {filterProject 
                      ? projects.find(p => String(p.project_id) === String(filterProject))?.project_name || 'All Projects'
                      : 'All Projects'
                    }
                  </span>
                  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`text-blue-600 transition-transform ${showProjectDropdown ? 'rotate-180' : ''}`}>
                    <polyline points="6 9 12 15 18 9"></polyline>
                  </svg>
                  {projectTooltip && filterProject && (
                    <div 
                      className="absolute z-[9999] left-0 top-full mt-0.5 bg-white rounded-lg shadow-xl border-2 border-blue-200 p-3 min-w-full max-w-md"
                      onMouseEnter={() => setProjectTooltip(true)}
                      onMouseLeave={() => setProjectTooltip(false)}
                    >
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-blue-100 text-blue-700 rounded-md text-xs font-medium border border-blue-200">
                        {projects.find(p => String(p.project_id) === String(filterProject))?.project_name || 'All Projects'}
                      </span>
                    </div>
                  )}
                </button>
                <CustomDropdown
                  options={projects.map(p => ({ value: p.project_id, label: p.project_name }))}
                  value={filterProject}
                  onChange={(val) => {
                    setFilterProject(val);
                    if (!val) setFilterTask('');
                  }}
                  placeholder="All Projects"
                  show={showProjectDropdown}
                  onClose={() => setShowProjectDropdown(false)}
                />
              </div>

              {/* Task Filter */}
              <div style={{ width: '250px' }}>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                  <ListChecks className="w-3.5 h-3.5 text-blue-600" />
                  TASK
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setShowTaskDropdown(!showTaskDropdown);
                    setShowProjectDropdown(false);
                  }}
                  onMouseEnter={() => setTaskTooltip(true)}
                  onMouseLeave={() => setTaskTooltip(false)}
                  disabled={!filterProject}
                  className={`w-full bg-slate-50 border border-slate-300 rounded-lg px-4 py-2.5 text-sm font-medium hover:bg-white focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition-all text-left flex items-center justify-between disabled:opacity-50 disabled:cursor-not-allowed relative ${
                    filterTask ? 'text-slate-700' : 'text-slate-500'
                  }`}
                >
                  <span className={`${filterTask ? 'text-slate-700' : 'text-slate-500'} truncate`}>
                    {filterTask 
                      ? availableFilterTasks.find(t => String(t.task_id) === String(filterTask))?.label || 'All Tasks'
                      : 'All Tasks'
                    }
                  </span>
                  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`text-blue-600 transition-transform ${showTaskDropdown ? 'rotate-180' : ''}`}>
                    <polyline points="6 9 12 15 18 9"></polyline>
                  </svg>
                  {taskTooltip && filterTask && (
                    <div 
                      className="absolute z-[9999] left-0 top-full mt-0.5 bg-white rounded-lg shadow-xl border-2 border-blue-200 p-3 min-w-full max-w-md"
                      onMouseEnter={() => setTaskTooltip(true)}
                      onMouseLeave={() => setTaskTooltip(false)}
                    >
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-blue-100 text-blue-700 rounded-md text-xs font-medium border border-blue-200">
                        {availableFilterTasks.find(t => String(t.task_id) === String(filterTask))?.label || 'All Tasks'}
                      </span>
                    </div>
                  )}
                </button>
                <CustomDropdown
                  options={availableFilterTasks.map(t => ({ value: t.task_id, label: t.label }))}
                  value={filterTask}
                  onChange={(val) => setFilterTask(val)}
                  placeholder="All Tasks"
                  show={showTaskDropdown}
                  onClose={() => setShowTaskDropdown(false)}
                  disabled={!filterProject}
                />
              </div>
            </div>

            {/* Filter Action Buttons */}
            <div className="mt-4 flex justify-end gap-3">
              <button
                onClick={handleClearFilters}
                className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm shadow-sm hover:shadow-md transition-all duration-200 group"
                type="button"
              >
                <RotateCcw className="w-4 h-4 group-hover:rotate-180 transition-transform duration-300" />
                Reset Filters
              </button>
              
              <button
                onClick={fetchTrackers}
                disabled={loading}
                className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:bg-gray-400 disabled:cursor-not-allowed text-white font-bold text-sm shadow-sm hover:shadow-md transition-all duration-200 group"
                type="button"
                title="Refresh data"
              >
                <RefreshCw className="w-4 h-4 group-hover:rotate-180 transition-transform duration-300" />
                Refresh
              </button>
            </div>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 mx-6 mt-4 rounded-lg flex items-center gap-2">
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10"/>
                <line x1="12" y1="8" x2="12" y2="12"/>
                <line x1="12" y1="16" x2="12.01" y2="16"/>
              </svg>
              <span className="font-medium">{error}</span>
            </div>
          )}

          {/* Table */}
          <div className="overflow-x-auto">
            <div className="max-h-[600px] overflow-y-auto">
              <table className="min-w-full text-sm text-slate-700 table-fixed">
                <colgroup>
                  <col style={{ width: '12%' }}/>
                  <col style={{ width: '13%' }}/>
                  <col style={{ width: '13%' }}/>
                  <col style={{ width: '8%' }}/>
                  <col style={{ width: '9%' }}/>
                  <col style={{ width: '9%' }}/>
                  <col style={{ width: '8%' }}/>
                  <col style={{ width: '9%' }}/>
                  <col style={{ width: '6%' }}/>
                  <col style={{ width: '8%' }}/>
                  <col style={{ width: '8%' }}/>
                </colgroup>
                <thead className="bg-gradient-to-r from-blue-600 to-blue-700 sticky top-0 z-10">
                  <tr>
                    <th className="px-5 py-4 font-bold text-white text-xs uppercase tracking-wider text-left">Date/Time</th>
                    <th className="px-5 py-4 font-bold text-white text-xs uppercase tracking-wider text-left">Project</th>
                    <th className="px-5 py-4 font-bold text-white text-xs uppercase tracking-wider text-left">Task</th>
                    <th className="px-5 py-4 font-bold text-white text-xs uppercase tracking-wider text-center">Shift</th>
                    <th className="px-5 py-4 font-bold text-white text-xs uppercase tracking-wider text-left">Per Hour Target</th>
                    <th className="px-5 py-4 font-bold text-white text-xs uppercase tracking-wider text-left">Production</th>
                    <th className="px-5 py-4 font-bold text-white text-xs uppercase tracking-wider text-left">Worked Hours</th>
                    <th className="px-5 py-4 font-bold text-white text-xs uppercase tracking-wider text-left">Billable Hours</th>
                    <th className="px-5 py-4 font-bold text-white text-xs uppercase tracking-wider text-center">Notes</th>
                    <th className="px-5 py-4 font-bold text-white text-xs uppercase tracking-wider text-center">Task File</th>
                    <th className="px-5 py-4 font-bold text-white text-xs uppercase tracking-wider text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {loading ? (
                    <tr>
                      <td colSpan={11} className="text-center py-20">
                        <div className="flex flex-col items-center gap-3">
                          <div className="w-10 h-10 border-4 border-blue-200 border-t-blue-600 rounded-full animate-spin"></div>
                          <span className="font-semibold text-slate-600">Loading trackers...</span>
                        </div>
                      </td>
                    </tr>
                  ) : trackers.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="text-center py-20">
                        <div className="flex flex-col items-center gap-2">
                          <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-slate-300">
                            <circle cx="12" cy="12" r="10"/>
                            <line x1="12" y1="8" x2="12" y2="12"/>
                            <line x1="12" y1="16" x2="12.01" y2="16"/>
                          </svg>
                          <span className="text-slate-400 font-medium">No tracker data found</span>
                        </div>
                      </td>
                    </tr>
                  ) : trackers.map((tracker, index) => (
                    <tr key={tracker.tracker_id} className={`hover:bg-slate-50 transition-colors group ${index % 2 === 0 ? 'bg-white' : 'bg-slate-50/30'}`}>
                      <td className="px-5 py-4 align-middle text-slate-700 font-medium">
                        <div className="flex flex-col">
                          <span className="font-semibold">{formatDateTime(tracker.date_time).date}</span>
                          <span className="text-xs text-slate-500">{formatDateTime(tracker.date_time).time}</span>
                        </div>
                      </td>
                      <td className="px-5 py-4 align-middle text-slate-700 font-medium">{tracker.project_name || getProjectName(tracker.project_id)}</td>
                      <td className="px-5 py-4 align-middle text-slate-700">{tracker.task_name || getTaskName(tracker.task_id, tracker.project_id) || '-'}</td>
                      <td className="px-5 py-4 align-middle text-center">
                        {tracker.shift ? (
                          <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold ${
                            tracker.shift.toLowerCase() === 'day' 
                              ? 'bg-amber-100 text-amber-700 border border-amber-300' 
                              : 'bg-indigo-100 text-indigo-700 border border-indigo-300'
                          }`}>
                            {tracker.shift.toLowerCase() === 'day' ? 'Day' : 'Night'}
                          </span>
                        ) : (
                          <span className="text-slate-300 font-medium">—</span>
                        )}
                      </td>
                      <td className="px-5 py-4 align-middle text-slate-700 font-semibold">
                        {tracker.tenure_target !== null && tracker.tenure_target !== undefined 
                          ? Number(tracker.tenure_target).toFixed(2) 
                          : '-'}
                      </td>
                      <td className="px-5 py-4 align-middle text-slate-700 font-semibold">
                        {tracker.production !== null && tracker.production !== undefined
                          ? Number(tracker.production).toFixed(2)
                          : '0.00'}
                      </td>
                      <td className="px-5 py-4 align-middle text-slate-700 font-semibold">
                        {tracker.worked_minutes != null || tracker.worked_hours != null
                          ? formatDurationLabel({
                              minutes: tracker.worked_minutes,
                              hours: tracker.worked_hours,
                            })
                          : "—"}
                      </td>
                      <td className="px-5 py-4 align-middle text-slate-700 font-semibold">
                        {tracker.billable_hours !== null && tracker.billable_hours !== undefined
                          ? Number(tracker.billable_hours).toFixed(2)
                          : "0.00"}
                      </td>
                      <td className="px-5 py-4 align-middle text-slate-600 text-sm">
                        {tracker.notes ? (
                          <div className="relative inline-flex items-center gap-1">
                            <span>
                              {tracker.notes.length > 10
                                ? `${tracker.notes.substring(0, 10)}...`
                                : tracker.notes}
                            </span>
                            {tracker.notes.length > 10 && (
                              <div className="relative group/notes">
                                <Info className="w-4 h-4 text-blue-500 cursor-pointer hover:text-blue-700 transition-colors" />
                                {/* Tooltip - Only shows on hover of icon */}
                                <div className={`absolute right-0 ${index >= trackers.length - 3 ? 'bottom-full mb-2' : 'top-full mt-2'} hidden group-hover/notes:block z-50 pointer-events-none`}>
                                  <div className="bg-white text-slate-800 text-xs rounded-lg px-3 py-2 shadow-xl border border-slate-200 min-w-[400px] max-w-2xl max-h-32 break-words whitespace-normal">
                                    {tracker.notes}
                                    {/* Arrow */}
                                    {index >= trackers.length - 3 ? (
                                      <div className="absolute top-full right-4 w-0 h-0 border-l-4 border-r-4 border-t-4 border-transparent border-t-white"></div>
                                    ) : (
                                      <div className="absolute bottom-full right-4 w-0 h-0 border-l-4 border-r-4 border-b-4 border-transparent border-b-white"></div>
                                    )}
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-300 font-medium">—</span>
                        )}
                      </td>
                      <td className="px-5 py-4 align-middle text-center">
                        {tracker.tracker_file ? (
                          <a
                            href={tracker.tracker_file}
                            download
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center text-blue-600 hover:text-white hover:bg-blue-600 transition-all bg-blue-50 rounded-lg p-2 shadow-sm"
                            title="Download file"
                          >
                            <Download className="w-4 h-4" />
                          </a>
                        ) : (
                          <span className="text-slate-300 font-medium">—</span>
                        )}
                      </td>
                      <td className="px-5 py-4 align-middle text-center">
                        {canDeleteTracker(tracker) ? (
                          <button
                            onClick={() => handleDelete(tracker.tracker_id)}
                            disabled={deletingId === tracker.tracker_id || trackerLocked}
                            className="inline-flex items-center justify-center text-red-600 hover:text-white hover:bg-red-600 transition-all bg-red-50 rounded-lg p-2 shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                            title="Delete Tracker"
                            aria-label="Delete Tracker"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        ) : (
                          <span className="text-slate-300 font-medium">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Totals Summary Card */}
        {!loading && trackers.length > 0 && (
          <div className="bg-white rounded-2xl shadow-lg p-8 border border-slate-200">
            <h3 className="text-xl font-bold text-slate-800 mb-6 flex items-center gap-3">
              <div className="w-1.5 h-8 bg-gradient-to-b from-blue-600 to-blue-700 rounded-full"></div>
              Summary Totals
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="bg-gradient-to-br from-blue-50 to-blue-100 border-2 border-blue-200 rounded-2xl p-6 shadow-md hover:shadow-xl hover:scale-105 transition-all duration-300">
                <p className="text-xs font-bold text-blue-700 uppercase tracking-wider mb-2">Per Hour Target</p>
                <p className="text-4xl font-extrabold text-blue-900">{totals.tenureTarget.toFixed(2)}</p>
              </div>

              <div className="bg-gradient-to-br from-green-50 to-green-100 border-2 border-green-200 rounded-2xl p-6 shadow-md hover:shadow-xl hover:scale-105 transition-all duration-300">
                <p className="text-xs font-bold text-green-700 uppercase tracking-wider mb-2">Production</p>
                <p className="text-4xl font-extrabold text-green-900">{totals.production.toFixed(2)}</p>
              </div>

              <div className="bg-gradient-to-br from-purple-50 to-purple-100 border-2 border-purple-200 rounded-2xl p-6 shadow-md hover:shadow-xl hover:scale-105 transition-all duration-300">
                <p className="text-xs font-bold text-purple-700 uppercase tracking-wider mb-2">Billable Hours</p>
                <p className="text-4xl font-extrabold text-purple-900">{totals.billableHours.toFixed(2)}</p>
              </div>
            </div>
          </div>
        )}

        {/* Today's hours utilization — separate modal opened from header chip */}
        {showUtilizationModal && (
          <div className="fixed inset-0 z-[60] bg-slate-900/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[85vh] overflow-hidden flex flex-col">
              <div className="shrink-0 px-6 py-4 border-b border-slate-200 flex items-start gap-4">
                <div className="min-w-0 flex-1">
                  <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                    <Clock className="w-5 h-5 text-blue-600" />
                    Today’s hours
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">
                    Clocked time for {dayUtilization?.date || formatISTDateMedium(entryDate)} (IST)
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-2xl font-extrabold tabular-nums text-slate-900">
                    {formatDurationLabel({
                      minutes: dayUtilization?.used_minutes,
                      hours: dayUtilization?.used_hours,
                      label: dayUtilization?.used_label,
                    })}
                    <span className="text-base font-semibold text-slate-500">
                      {" "}/ {Number(dayUtilization?.target_hours || 9)}h
                    </span>
                  </p>
                  <p className="text-xs font-semibold text-slate-500">
                    {formatDurationLabel({
                      minutes: dayUtilization?.remaining_minutes,
                      hours: dayUtilization?.remaining_hours,
                      label: dayUtilization?.remaining_label,
                    })}{" "}
                    remaining
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowUtilizationModal(false)}
                  className="w-9 h-9 rounded-lg text-slate-500 hover:bg-slate-100 flex items-center justify-center shrink-0"
                  title="Close"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="18" y1="6" x2="6" y2="18"></line>
                    <line x1="6" y1="6" x2="18" y2="18"></line>
                  </svg>
                </button>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4">
                {(dayUtilization?.rows || []).length === 0 ? (
                  <p className="text-sm text-slate-500">No clocked hours yet today. Clock in to start.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-sm">
                      <thead>
                        <tr className="text-left text-xs uppercase tracking-wider text-slate-500 border-b border-slate-200">
                          <th className="py-2 pr-4 font-semibold">Type</th>
                          <th className="py-2 pr-4 font-semibold">Project</th>
                          <th className="py-2 pr-4 font-semibold">Task</th>
                          <th className="py-2 pr-4 font-semibold">Hours</th>
                          <th className="py-2 font-semibold">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(dayUtilization?.rows || []).map((row, idx) => (
                          <tr key={`${row.kind || "prod"}-${row.project_id}-${row.task_id}-${idx}`} className="border-b border-slate-100">
                            <td className="py-2.5 pr-4">
                              <span
                                className={`text-xs font-semibold rounded-full px-2 py-0.5 border ${
                                  row.kind === "rework"
                                    ? "text-amber-800 bg-amber-50 border-amber-200"
                                    : row.kind === "correction"
                                      ? "text-indigo-800 bg-indigo-50 border-indigo-200"
                                      : "text-slate-700 bg-slate-50 border-slate-200"
                                }`}
                              >
                                {row.label || (row.kind === "rework" ? "Rework" : row.kind === "correction" ? "Correction" : "Production")}
                              </span>
                            </td>
                            <td className="py-2.5 pr-4 text-slate-800">{row.project_name || "-"}</td>
                            <td className="py-2.5 pr-4 text-slate-700">{row.task_name || "-"}</td>
                            <td className="py-2.5 pr-4 font-semibold tabular-nums text-slate-900">
                              {formatDurationLabel({
                                minutes: row.worked_minutes,
                                hours: row.worked_hours,
                                label: row.duration_label,
                              })}
                            </td>
                            <td className="py-2.5">
                              {row.is_open ? (
                                <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-2 py-0.5">
                                  In progress
                                </span>
                              ) : (
                                <span className="text-xs font-semibold text-slate-600">Done</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              <div className="shrink-0 px-6 py-3 border-t border-slate-200 flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowUtilizationModal(false)}
                  className="px-5 py-2.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 font-semibold text-sm"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Full-day tracker list quick popup */}
        {showSessionTrackersModal && (
          <div className="fixed inset-0 z-[70] bg-slate-900/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[85vh] overflow-hidden flex flex-col">
              <div className="shrink-0 px-6 py-4 border-b border-slate-200 flex items-start gap-4">
                <div className="min-w-0 flex-1">
                  <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                    <ListChecks className="w-5 h-5 text-emerald-600" />
                    Today’s trackers
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">
                    All trackers you added today ({formatISTDateMedium(entryDate)}, IST)
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-2xl font-extrabold tabular-nums text-slate-900">
                    {sessionTrackersLoading ? "…" : sessionTrackers.length}
                  </p>
                  <p className="text-xs font-semibold text-slate-500">
                    tracker{sessionTrackers.length !== 1 ? "s" : ""} · prod{" "}
                    {sessionTrackers
                      .reduce((sum, t) => sum + (Number(t.production) || 0), 0)
                      .toFixed(2)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSessionTrackersModal(false)}
                  className="w-9 h-9 rounded-lg text-slate-500 hover:bg-slate-100 flex items-center justify-center shrink-0"
                  title="Close"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="18" y1="6" x2="6" y2="18"></line>
                    <line x1="6" y1="6" x2="18" y2="18"></line>
                  </svg>
                </button>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4">
                {sessionTrackersLoading ? (
                  <p className="text-sm text-slate-500">Loading today’s trackers…</p>
                ) : sessionTrackers.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    No trackers saved today yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-sm">
                      <thead>
                        <tr className="text-left text-xs uppercase tracking-wider text-slate-500 border-b border-slate-200">
                          <th className="py-2 pr-4 font-semibold">#</th>
                          <th className="py-2 pr-4 font-semibold">Time</th>
                          <th className="py-2 pr-4 font-semibold">Project</th>
                          <th className="py-2 pr-4 font-semibold">Task</th>
                          <th className="py-2 pr-4 font-semibold">Production</th>
                          <th className="py-2 pr-4 font-semibold">File</th>
                          <th className="py-2 font-semibold">Notes</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sessionTrackers.map((row, idx) => (
                          <tr key={row.tracker_id || idx} className="border-b border-slate-100">
                            <td className="py-2.5 pr-4 font-semibold text-slate-700">
                              {sessionTrackers.length - idx}
                            </td>
                            <td className="py-2.5 pr-4 text-slate-800 whitespace-nowrap">
                              {(() => {
                                // Use date_time only — updated_date can differ after edits/uploads
                                // and was showing a different clock time than Tracker Report.
                                const when = formatISTDateTimeParts(row.date_time);
                                return (
                                  <span className="inline-flex flex-col leading-tight">
                                    <span className="font-semibold">{when.date}</span>
                                    <span className="text-xs text-slate-500">{when.time}</span>
                                  </span>
                                );
                              })()}
                            </td>
                            <td className="py-2.5 pr-4 text-slate-800">{row.project_name || "—"}</td>
                            <td className="py-2.5 pr-4 text-slate-700">{row.task_name || "—"}</td>
                            <td className="py-2.5 pr-4 font-semibold tabular-nums text-emerald-800">
                              {row.production != null ? Number(row.production).toFixed(2) : "—"}
                            </td>
                            <td className="py-2.5 pr-4">
                              {row.tracker_file ? (
                                <span className="text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-full px-2 py-0.5">
                                  Yes
                                </span>
                              ) : (
                                <span className="text-xs font-semibold text-slate-500">No</span>
                              )}
                            </td>
                            <td className="py-2.5 text-slate-600 max-w-[220px] truncate" title={row.notes || ""}>
                              {row.notes || "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              <div className="shrink-0 px-6 py-3 border-t border-slate-200 flex justify-between gap-3">
                <button
                  type="button"
                  onClick={() => loadSessionTrackers()}
                  disabled={sessionTrackersLoading}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-200 text-slate-700 font-semibold text-sm hover:bg-slate-50 disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 ${sessionTrackersLoading ? "animate-spin" : ""}`} />
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => setShowSessionTrackersModal(false)}
                  className="px-5 py-2.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 font-semibold text-sm"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Add Tracker Modal */}
        {showModal && (
          <div className="fixed inset-0 z-50 bg-slate-900/40">
            <div className="absolute inset-0 bg-white flex flex-col">
              <div className="shrink-0 h-16 px-6 border-b border-slate-200 flex items-center gap-6 bg-white">
                  <div className="min-w-[140px]">
                    <h2 className="text-xl font-bold text-slate-900 leading-tight">Add Tracker</h2>
                    <p className="text-xs text-slate-500">
                      {noFileClock
                        ? `${formatISTDateMedium(entryDate)} · Training / Sample — clock in, submit without file OK`
                        : `${formatISTDateMedium(entryDate)} · hourly without file · file + Submit clocks out`}
                    </p>
                  </div>
                  <div className="flex-1 flex items-center justify-between gap-4 rounded-xl bg-slate-50 border border-slate-200 px-4 h-11">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-2.5 h-2.5 rounded-full shrink-0 ${isClockedIn ? "bg-green-500 animate-pulse" : isClockedOut ? "bg-amber-500" : "bg-slate-300"}`} />
                      <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        {isClockedIn ? "Clocked in" : isClockedOut ? "Clocked out" : "Idle"}
                      </span>
                      <span className="text-xl font-bold tabular-nums text-slate-900">{clockElapsedLabel()}</span>
                      {(isClockedIn || isClockedOut) && sessionDuration.minutes >= 0 && (
                        <span className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5 whitespace-nowrap">
                          this session: {sessionDuration.label}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={openSessionTrackersModal}
                        className="text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-full px-2.5 py-0.5 whitespace-nowrap hover:bg-emerald-100"
                        title="View today’s tracker list"
                      >
                        {sessionTrackersLoading ? "…" : sessionTrackers.length} today
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      {noFileClock && (
                        <span className="text-xs font-semibold text-slate-600 hidden sm:inline">
                          No file needed to finish
                        </span>
                      )}
                      {import.meta.env.DEV && isClockedIn && (
                        <div className="flex items-center gap-1 mr-1">
                          <span className="text-[10px] font-bold uppercase text-violet-700">Test</span>
                          {[
                            [70, "1h10"],
                            [150, "2h30"],
                            [165, "2h45"],
                            [185, "3h05"],
                            [240, "4h"],
                          ].map(([minutes, label]) => (
                            <button
                              key={label}
                              type="button"
                              onClick={() => handleTestElapsed(minutes)}
                              disabled={clockBusy}
                              className="px-1.5 h-7 rounded-md border border-violet-200 bg-violet-50 text-[11px] font-semibold text-violet-800 hover:bg-violet-100 disabled:opacity-40"
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      )}
                    <button
                        type="button"
                        onClick={handleClockIn}
                        disabled={clockBusy || isClockedIn || isClockedOut || reworkLocked}
                        className="px-4 h-8 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        {clockBusy && !isClockedIn ? "Starting…" : reworkLocked ? "Rework locked" : "Clock in"}
                      </button>
                      </div>
                  </div>
                  <button
                    onClick={tryCloseTrackerModal}
                    className="w-10 h-10 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                    title={sessionMustFinish ? "Finish production and file submit first" : "Close"}
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="18" y1="6" x2="6" y2="18"></line>
                      <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                  </button>
              </div>

              <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2">
                <form className="min-h-0 h-full overflow-hidden bg-white flex flex-col" onSubmit={handleSubmit}>
                  <div className="flex-1 min-h-0 overflow-y-auto p-6 lg:p-8">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5">
                  {/* Project Selection */}
                  <div className="space-y-2">
                    <label className="flex items-center gap-2 text-sm font-bold text-slate-700 uppercase tracking-wide">
                      <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-blue-600">
                        <path d="M2 20h20"></path>
                        <path d="m5 9 3-3 3 3"></path>
                        <path d="M2 4h20"></path>
                        <path d="m19 15-3 3-3-3"></path>
                      </svg>
                      Project Name
                      <span className="text-red-500">*</span>
                    </label>
                    <SearchableSelect
                      value={selectedProject}
                      onChange={(value) => {
                        if (isClockedIn || isClockedOut) return;
                        setSelectedProject(value);
                        handleBlur('selectedProject');
                      }}
                      options={projectSelectOptions}
                      icon={Briefcase}
                      placeholder="Select a project..."
                      disabled={loadingProjects || isClockedIn || isClockedOut}
                    />
                    {touched.selectedProject && errors.selectedProject && (
                      <p className="text-xs text-red-600 font-medium flex items-center gap-1 mt-1">
                        <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="12" cy="12" r="10"></circle>
                          <line x1="12" x2="12" y1="8" y2="12"></line>
                          <line x1="12" x2="12.01" y1="16" y2="16"></line>
                        </svg>
                        {errors.selectedProject}
                      </p>
                    )}
                  </div>

                  {/* Task Selection */}
                  <div className="space-y-2">
                    <label className="flex items-center gap-2 text-sm font-bold text-slate-700 uppercase tracking-wide">
                      <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-blue-600">
                        <path d="M9 11 4 6l5-5 5 5-5 5Z"></path>
                        <path d="M13 13 8 8l5-5 5 5-5 5Z"></path>
                        <path d="m20 16-5 5-5-5 5-5 5 5Z"></path>
                      </svg>
                      Task Name
                      <span className="text-red-500">*</span>
                    </label>
                    <SearchableSelect
                      value={selectedTask}
                      onChange={(value) => {
                        if (isClockedIn || isClockedOut) return;
                        const taskValue = String(value);
                        setSelectedTask(taskValue);
                        handleBlur('selectedTask');
                        log('[Tracker] Task selected:', taskValue);
                        setTimeout(() => {
                          const project = projects.find(p => String(p.project_id) === String(selectedProject));
                          const task = project?.tasks?.find(t => String(t.task_id) === String(taskValue));
                          if (task) {
                            let tenure = Number(user?.user_tenure ?? user?.tenure) || 1;
                            if (tenure < 1) tenure = 1;
                            const taskTarget =
                              Number(task.task_target ?? task.per_hour_target ?? task.target ?? 0) || 0;
                            setBaseTarget((taskTarget * tenure).toFixed(2));
                          } else {
                            setBaseTarget("");
                          }
                        }, 0);
                      }}
                      options={taskSelectOptions}
                      icon={ListChecks}
                      placeholder="Select a task..."
                      disabled={!selectedProject || loadingTasks || isClockedIn || isClockedOut}
                    />
                    {touched.selectedTask && errors.selectedTask && (
                      <p className="text-xs text-red-600 font-medium flex items-center gap-1 mt-1">
                        <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="12" cy="12" r="10"></circle>
                          <line x1="12" x2="12" y1="8" y2="12"></line>
                          <line x1="12" x2="12.01" y1="16" y2="16"></line>
                        </svg>
                        {errors.selectedTask}
                      </p>
                    )}
                  </div>
                  {/* Shift Selection */}
                  <div className="space-y-2">
                    <label className="flex items-center gap-2 text-sm font-bold text-slate-700 uppercase tracking-wide">
                      <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-blue-600">
                        <circle cx="12" cy="12" r="10"></circle>
                        <polyline points="12 6 12 12 16 14"></polyline>
                      </svg>
                      Shift
                      <span className="text-red-500">*</span>
                    </label>
                    <SearchableSelect
                      value={shiftType}
                      onChange={(value) => {
                        shiftChosenByUserRef.current = true;
                        setShiftType(value);
                        handleBlur('shiftType');
                      }}
                      options={[
                        { value: 'day', label: 'Day' },
                        { value: 'night', label: 'Night' }
                      ]}
                      icon={Clock}
                      placeholder="Select shift..."
                      disabled={isClockedIn || isClockedOut}
                    />
                    {touched.shiftType && errors.shiftType && (
                      <p className="text-xs text-red-600 font-medium flex items-center gap-1 mt-1">
                        <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="12" cy="12" r="10"></circle>
                          <line x1="12" x2="12" y1="8" y2="12"></line>
                          <line x1="12" x2="12.01" y1="16" y2="16"></line>
                        </svg>
                        {errors.shiftType}
                      </p>
                    )}
                  </div>

                  {/* Base Target */}
                  <div className="space-y-2">
                    <label className="flex items-center gap-2 text-sm font-bold text-slate-700 uppercase tracking-wide">
                      <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-blue-600">
                        <circle cx="12" cy="12" r="10"></circle>
                        <circle cx="12" cy="12" r="6"></circle>
                        <circle cx="12" cy="12" r="2"></circle>
                      </svg>
                      Per hour target
                      <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <div className="w-full bg-gradient-to-r from-slate-50 to-slate-100 border border-slate-300 rounded-lg px-4 py-3 text-sm font-bold text-slate-700 shadow-sm flex items-center gap-2">
                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-blue-600">
                          <rect width="14" height="10" x="5" y="11" rx="2"></rect>
                          <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
                        </svg>
                        <span>{baseTargetLoading ? 'Calculating...' : (baseTarget ? Number(baseTarget).toFixed(2) : '—')}</span>
                      </div>
                    </div>
                    {sessionDuration.minutes > 0 && hourlyTarget > 0 && (
                      <p className="text-xs text-slate-500">
                        Expected production for this {sessionDuration.label} session:{" "}
                        <span className="font-semibold text-slate-700">{sessionExpectedProduction.toFixed(2)}</span>
                      </p>
                    )}
                    {touched.baseTarget && errors.baseTarget && (
                      <p className="text-xs text-red-600 font-medium flex items-center gap-1 mt-1">
                        <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="12" cy="12" r="10"></circle>
                          <line x1="12" x2="12" y1="8" y2="12"></line>
                          <line x1="12" x2="12.01" y1="16" y2="16"></line>
                        </svg>
                        {errors.baseTarget}
                      </p>
                    )}
                  </div>

                  {/* Production Target */}
                  <div className="space-y-2">
                    <label className="flex items-center gap-2 text-sm font-bold text-slate-700 uppercase tracking-wide">
                      <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-blue-600">
                        <line x1="12" x2="12" y1="2" y2="22"></line>
                        <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"></path>
                      </svg>
                      Production
                      <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="absolute left-3 top-1/2 -translate-y-1/2 text-blue-600 pointer-events-none">
                        <line x1="12" x2="12" y1="2" y2="22"></line>
                        <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"></path>
                      </svg>
                      <input
                        type="text"
                        className={`w-full bg-slate-50 border rounded-lg pl-10 pr-4 py-3 text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 transition-all shadow-sm hover:bg-white ${
                          touched.productionTarget && errors.productionTarget
                            ? 'border-red-500 focus:border-red-500 focus:ring-red-100'
                            : 'border-slate-300 focus:border-blue-500 focus:ring-blue-100'
                        }`}
                        value={productionTarget}
                        disabled={!sessionReady}
                        onChange={e => setProductionTarget(e.target.value)}
                        onBlur={(e) => {
                          handleBlur('productionTarget');
                          // Format to 2 decimal places
                          const value = e.target.value.trim();
                          if (value && !isNaN(value)) {
                            setProductionTarget(parseFloat(value).toFixed(2));
                          }
                        }}
                        placeholder={sessionExpectedProduction ? `Total for this file, e.g. ${sessionExpectedProduction.toFixed(2)}` : "Enter production"}
                      />
                    </div>
                    {hourlyTarget > 0 && hasProduction && (
                      <p className="text-xs text-slate-500">
                        This file ≈ <span className="font-semibold text-slate-700">{sessionPreviewBillable.toFixed(2)} billable hours</span>
                        {sessionDuration.minutes > 0 ? ` · clocked ${sessionDuration.label}` : ""}
                      </p>
                    )}
                    {touched.productionTarget && errors.productionTarget && (
                      <p className="text-xs text-red-600 font-medium flex items-center gap-1 mt-1">
                        <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="12" cy="12" r="10"></circle>
                          <line x1="12" x2="12" y1="8" y2="12"></line>
                          <line x1="12" x2="12.01" y1="16" y2="16"></line>
                        </svg>
                        {errors.productionTarget}
                      </p>
                    )}
                  </div>
                </div>

                <div className="space-y-2 md:col-span-2 mt-1">
                  <label className="flex items-center justify-between text-sm font-bold text-slate-700 uppercase tracking-wide">
                    <span className="flex items-center gap-2">
                      <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-blue-600">
                        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
                      </svg>
                      Notes
                    </span>
                    <span className={`text-xs font-medium ${
                      notes.length > 200 ? 'text-red-600' : 'text-slate-500'
                    }`}>
                      {notes.length}/200
                    </span>
                  </label>
                  <div className="relative">
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="absolute left-3 top-3 text-blue-600 pointer-events-none">
                      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
                    </svg>
                    <textarea
                      rows="3"
                      className="w-full bg-slate-50 border border-slate-300 rounded-lg pl-10 pr-4 py-3 text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:border-blue-500 focus:ring-blue-100 transition-all shadow-sm hover:bg-white resize-none"
                      value={notes}
                      onChange={e => setNotes(e.target.value)}
                      placeholder="Add any additional notes... (Optional)"
                    />
                  </div>
                </div>

                <div className="md:col-span-2">
                  <label className="flex items-center gap-2 text-sm font-bold text-slate-700 uppercase tracking-wide mb-2">
                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-blue-600">
                      <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"></path>
                      <polyline points="14 2 14 8 20 8"></polyline>
                    </svg>
                    Project Files
                  </label>
                  <div
                    onClick={() => !isUploading && sessionReady && document.getElementById('modal-file-upload').click()}
                    className={`relative border-2 border-dashed rounded-xl px-4 py-6 text-center transition-all overflow-hidden ${!isUploading && sessionReady ? 'cursor-pointer' : 'cursor-not-allowed opacity-70'} group ${
                      fileError 
                        ? 'border-red-300 bg-red-50/30 hover:border-red-400' 
                        : 'border-slate-300 hover:border-blue-400 hover:bg-blue-50/50'
                    }`}
                  >
                    {isUploading ? (
                      <div className="flex flex-col items-center gap-2">
                        <div className="flex items-center gap-2">
                          <svg className="animate-spin h-5 w-5 text-blue-600" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                          </svg>
                          <span className="text-sm font-bold text-blue-600">{uploadProgress}%</span>
                        </div>
                        <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                          <div 
                            className="bg-gradient-to-r from-blue-500 to-blue-600 h-full rounded-full transition-all duration-300"
                            style={{ width: `${uploadProgress}%` }}
                          ></div>
                        </div>
                        <p className="text-xs text-slate-600 font-semibold">Uploading...</p>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-1.5">
                        <div className={`w-9 h-9 rounded-full flex items-center justify-center group-hover:scale-110 transition-transform ${
                          fileError ? 'bg-red-100' : 'bg-blue-100'
                        }`}>
                          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={fileError ? 'text-red-600' : 'text-blue-600'}>
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                            <polyline points="17 8 12 3 7 8"></polyline>
                            <line x1="12" x2="12" y1="3" y2="15"></line>
                          </svg>
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-slate-700 break-all px-4">
                            {file ? (
                              <span className="text-blue-700">{file.name}</span>
                            ) : (
                              <>Click to upload <span className="text-blue-600">or drag and drop</span></>
                            )}
                          </p>
                          <p className="text-xs text-slate-500 mt-0.5">Supported formats: <span className="font-semibold text-blue-700">Excel (.xlsx, .xls)</span> • Max 10MB</p>
                        </div>
                      </div>
                    )}
                    <input
                      id="modal-file-upload"
                      type="file"
                      accept=".xlsx,.xls"
                      onChange={handleFileChange}
                      className="hidden"
                      disabled={isUploading}
                    />
                  </div>

                  {/* AI Evaluation and Duplicate Check Buttons */}
                  {uploadComplete && (requiresAIValidation || requiresDuplicateCheck) && (
                    <div className="mt-6 p-4 bg-blue-50 border-2 border-blue-200 rounded-xl">
                      <p className="text-sm font-semibold text-blue-900 mb-3 flex items-center gap-2">
                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-blue-600">
                          <circle cx="12" cy="12" r="10"></circle>
                          <line x1="12" y1="16" x2="12" y2="12"></line>
                          <line x1="12" y1="8" x2="12.01" y2="8"></line>
                        </svg>
                        File uploaded! Complete required checks in order:
                        {requiresAIValidation && " ① AI Evaluation"}
                        {requiresAIValidation && requiresDuplicateCheck && " →"}
                        {requiresDuplicateCheck && " ② Duplicate Check"}
                      </p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {/* AI Evaluation Button - only show if required */}
                        {requiresAIValidation && (
                        <div>
                          <button
                            type="button"
                            onClick={handleAIEvaluation}
                            disabled={isAIEvaluating || aiEvalComplete || isDuplicateChecking || duplicateCheckComplete}
                            className="w-full px-4 py-3 bg-gradient-to-r from-purple-600 to-purple-700 hover:from-purple-700 hover:to-purple-800 disabled:from-gray-400 disabled:to-gray-500 text-white font-bold text-sm rounded-lg shadow-md hover:shadow-lg transition-all duration-200 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                          >
                            {isAIEvaluating ? (
                              <>
                                <svg className="animate-spin h-4 w-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                </svg>
                                Evaluating ({aiEvalProgress}%)
                              </>
                            ) : aiEvalComplete ? (
                              <>
                                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <polyline points="20 6 9 17 4 12"></polyline>
                                </svg>
                                Completed
                              </>
                            ) : (
                              <>
                                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M12 2a2 2 0 0 1 2 2c0 .74-.4 1.39-1 1.73V7h1a7 7 0 0 1 7 7h1a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-1v1a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-1H2a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1h1a7 7 0 0 1 7-7h1V5.73c-.6-.34-1-.99-1-1.73a2 2 0 0 1 2-2z"></path>
                                </svg>
                                AI Evaluation
                              </>
                            )}
                          </button>
                          
                          {/* AI Evaluation Result Messages */}
                          {aiEvalComplete && aiEvalSuccess === true && (
                            <div className="mt-3 p-3 bg-green-50 border-2 border-green-300 rounded-lg flex items-center gap-2">
                              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-green-600 shrink-0">
                                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
                                <polyline points="22 4 12 14.01 9 11.01"></polyline>
                              </svg>
                              <p className="text-sm font-semibold text-green-700">AI Evaluation passed successfully!</p>
                            </div>
                          )}
                          {aiEvalComplete && aiEvalSuccess === false && (
                            <div className="mt-3 p-3 bg-red-50 border-2 border-red-300 rounded-lg flex items-start gap-2">
                              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-red-600 shrink-0 mt-0.5">
                                <circle cx="12" cy="12" r="10"></circle>
                                <line x1="12" x2="12" y1="8" y2="12"></line>
                                <line x1="12" x2="12.01" y1="16" y2="16"></line>
                              </svg>
                              <div>
                                <p className="text-sm font-bold text-red-700">{aiEvalError}</p>
                                {showSuggestions && suggestions.length > 0 && (
                                  <div className="mt-2">
                                    <p className="text-xs font-semibold text-red-600 mb-1">Suggestions:</p>
                                    <ul className="text-xs text-red-600 list-disc list-inside space-y-1">
                                      {suggestions.map((suggestion, index) => (
                                        <li key={index}>{suggestion}</li>
                                      ))}
                                    </ul>
                                  </div>
                                )}
                                {aiTextualSuggestion && (
                                  <div className="mt-2">
                                    <p className="text-xs font-semibold text-red-600 mb-1">AI Suggestion:</p>
                                    <p className="text-xs text-red-600">{aiTextualSuggestion}</p>
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                        )}

                        {/* Duplicate Check Button - only show if required */}
                        {requiresDuplicateCheck && (
                        <div>
                          <button
                            type="button"
                            onClick={handleDuplicateCheck}
                            disabled={isDuplicateChecking || duplicateCheckComplete || (requiresAIValidation && (!aiEvalComplete || aiEvalSuccess === false))}
                            className="w-full px-4 py-3 bg-gradient-to-r from-orange-600 to-orange-700 hover:from-orange-700 hover:to-orange-800 disabled:from-gray-400 disabled:to-gray-500 text-white font-bold text-sm rounded-lg shadow-md hover:shadow-lg transition-all duration-200 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                          >
                            {isDuplicateChecking ? (
                              <>
                                <svg className="animate-spin h-4 w-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                </svg>
                                Checking ({duplicateCheckProgress}%)
                              </>
                            ) : duplicateCheckComplete ? (
                              <>
                                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <polyline points="20 6 9 17 4 12"></polyline>
                                </svg>
                                Completed
                              </>
                            ) : (
                              <>
                                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <rect width="8" height="4" x="8" y="2" rx="1" ry="1"></rect>
                                  <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path>
                                  <path d="M12 11h4"></path>
                                  <path d="M12 16h4"></path>
                                  <path d="M8 11h.01"></path>
                                  <path d="M8 16h.01"></path>
                                </svg>
                                Duplicate Check
                              </>
                            )}
                          </button>
                          
                          {/* Duplicate Check Result Messages */}
                          {duplicateCheckComplete && duplicateCheckSuccess === true && (
                            <div className="mt-3 p-3 bg-green-50 border-2 border-green-300 rounded-lg flex items-center gap-2">
                              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-green-600 shrink-0">
                                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
                                <polyline points="22 4 12 14.01 9 11.01"></polyline>
                              </svg>
                              <p className="text-sm font-semibold text-green-700">No duplicates found. Check passed!</p>
                            </div>
                          )}
                          {duplicateCheckComplete && duplicateCheckSuccess === false && (
                            <div className="mt-3 p-3 bg-red-50 border-2 border-red-300 rounded-lg flex items-start gap-2">
                              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-red-600 shrink-0 mt-0.5">
                                <circle cx="12" cy="12" r="10"></circle>
                                <line x1="12" x2="12" y1="8" y2="12"></line>
                                <line x1="12" x2="12.01" y1="16" y2="16"></line>
                              </svg>
                              <div>
                                <p className="text-sm font-bold text-red-700">{duplicateCheckError}</p>
                                {duplicateCheckResult && (
                                  <>
                                  {/* Duplicates List */}
                              {duplicateCheckResult.duplicates && duplicateCheckResult.duplicates.length > 0 && (
                                <div className="mt-4 max-h-60 overflow-y-auto space-y-3 border-t border-red-100 pt-4 pr-1">
                                  <p className="text-[11px] font-bold text-red-800 uppercase tracking-wider mb-2">Duplicate Records Grouped by Match:</p>
                                  
                                  {/* Group duplicates by hash */}
                                  {Object.values(duplicateCheckResult.duplicates.reduce((acc, dup) => {
                                    if (!acc[dup.hash]) {
                                      acc[dup.hash] = { ...dup, allRows: [dup.row] };
                                    } else {
                                      acc[dup.hash].allRows.push(dup.row);
                                    }
                                    return acc;
                                  }, {})).map((dup, idx) => (
                                    <div key={idx} className="bg-red-50/50 p-4 rounded-xl border border-red-200 shadow-sm">
                                      <div className="flex items-start justify-between mb-3">
                                        <div className="flex items-center gap-2">
                                          <div className="w-8 h-8 bg-red-100 rounded-lg flex items-center justify-center">
                                            <Copy className="w-4 h-4 text-red-600" />
                                          </div>
                                          <span className="text-xs font-bold text-red-900">
                                            {dup.allRows.length} {dup.allRows.length === 1 ? 'Record' : 'Records'} with same data
                                          </span>
                                        </div>
                                        <div className="flex flex-wrap gap-1 justify-end max-w-[150px]">
                                          {dup.allRows.map(r => (
                                            <span key={r} className="text-[10px] font-bold bg-white text-red-700 px-1.5 py-0.5 rounded border border-red-200">
                                              Row {r}
                                            </span>
                                          ))}
                                        </div>
                                      </div>

                                      <div className="grid grid-cols-1 gap-1.5 mb-3">
                                        {dup.duplicateColumns && dup.duplicateValues && dup.duplicateColumns.map((col, cIdx) => (
                                          <div key={cIdx} className="flex gap-2 text-xs">
                                            <span className="font-bold text-red-800 shrink-0">{col}:</span>
                                            <span className="text-red-900 break-all">{String(dup.duplicateValues[col] || '(empty)')}</span>
                                          </div>
                                        ))}
                                      </div>

                                      <details className="text-[10px] group">
                                        <summary className="flex items-center gap-1 cursor-pointer font-bold text-red-600/70 hover:text-red-600 uppercase tracking-tighter select-none">
                                          <ChevronDown className="w-3 h-3 group-open:rotate-180 transition-transform" />
                                          <span>View Full Record Sample</span>
                                        </summary>
                                        <div className="mt-2 grid grid-cols-1 gap-1 p-2 bg-white/50 rounded-lg border border-red-100">
                                          {dup.data && Object.entries(dup.data).map(([key, value]) => (
                                            <div key={key} className="flex gap-2">
                                              <span className="font-semibold text-red-700/60 shrink-0 w-24 text-right">{key}:</span>
                                              <span className="text-red-900">{String(value || '(empty)')}</span>
                                            </div>
                                          ))}
                                        </div>
                                      </details>
                                    </div>
                                  ))}
                                </div>
                              )}
                                    {duplicateCheckResult.totalRecords && (
                                      <div className="mt-2">
                                        <p className="text-xs font-semibold text-red-600">Summary:</p>
                                        <p className="text-xs text-red-600">
                                          Total Records: {duplicateCheckResult.totalRecords} | 
                                          Unique Records: {duplicateCheckResult.uniqueRecords} | 
                                          Duplicates: {duplicateCheckResult.duplicateCount}
                                        </p>
                                      </div>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Info message when no validations are required but file is uploaded */}
                  {uploadComplete && !requiresAIValidation && !requiresDuplicateCheck && (
                    <div className="mt-4 p-4 bg-green-50 border-2 border-green-200 rounded-xl flex items-center gap-3">
                      <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-green-600 shrink-0">
                        <polyline points="20 6 9 17 4 12"></polyline>
                      </svg>
                      <p className="text-sm font-semibold text-green-900">File uploaded successfully! No validation checks required for this project.</p>
                    </div>
                  )}

                  {/* Success message when all required checks complete and passed */}
                  {uploadComplete && 
                   ((!requiresAIValidation && !requiresDuplicateCheck) || 
                    ((requiresAIValidation ? (aiEvalComplete && aiEvalSuccess === true) : true) && 
                     (requiresDuplicateCheck ? (duplicateCheckComplete && duplicateCheckSuccess === true) : true))) && 
                   (requiresAIValidation || requiresDuplicateCheck) && (
                    <div className="mt-4 p-4 bg-green-50 border-2 border-green-300 rounded-xl flex items-center gap-3">
                      <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-green-600 shrink-0">
                        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
                        <polyline points="22 4 12 14.01 9 11.01"></polyline>
                      </svg>
                      <div>
                        <p className="text-sm font-bold text-green-900">All validation checks passed!</p>
                        <p className="text-xs text-green-700 mt-1">You can now submit the tracker entry.</p>
                      </div>
                    </div>
                  )}

                  {fileError && (
                    <p className="text-xs text-red-600 font-medium flex items-center gap-1 mt-2">
                      <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="10"></circle>
                        <line x1="12" x2="12" y1="8" y2="12"></line>
                        <line x1="12" x2="12.01" y1="16" y2="16"></line>
                      </svg>
                      {fileError}
                    </p>
                  )}
                </div>
                  </div>

                <div className="shrink-0 px-6 lg:px-8 py-4 bg-white border-t border-slate-200 flex items-center justify-end gap-3">
                  {!sessionMustFinish && (
                  <button
                    type="button"
                    onClick={tryCloseTrackerModal}
                    className="px-6 py-3 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold text-sm rounded-lg transition-all duration-200"
                  >
                    Cancel
                  </button>
                  )}
                  {sessionMustFinish && (
                    <p className="text-sm text-slate-600 mr-auto">
                      {isClockedIn
                        ? noFileClock
                          ? "Submit with production to clock out (file optional)."
                          : "Submit hourly without a file anytime. Upload a file and Submit to clock out."
                        : "Submit the tracker. This screen stays open until the session is saved."}
                    </p>
                  )}
                  
                  {/* Submit button - Show when: no file uploaded OR validation requirements met */}
                  {(!file || (
                    // If no validations required, allow submit
                    (!requiresAIValidation && !requiresDuplicateCheck) ||
                    // If validations required, check they're complete and passed
                    ((requiresAIValidation ? (aiEvalComplete && aiEvalSuccess === true) : true) &&
                     (requiresDuplicateCheck ? (duplicateCheckComplete && duplicateCheckSuccess === true) : true))
                  )) && (
                    <button
                      type="submit"
                      disabled={submitting || isUploading || !canSubmitTracker}
                      className="px-8 py-3 font-bold text-sm rounded-lg shadow-lg transition-all duration-200 flex items-center gap-2 bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white hover:shadow-xl disabled:opacity-50 disabled:cursor-not-allowed"
                      title={
                        !sessionReady
                          ? "Clock in first"
                          : !hasProduction
                            ? "Add production first"
                            : willEndSessionOnSubmit
                              ? "Save tracker and clock out"
                              : "Save hourly tracker (stay clocked in)"
                      }
                    >
                      {submitting ? (
                        <>
                          <svg className="animate-spin h-4 w-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                          </svg>
                          Submitting...
                        </>
                      ) : (
                        <>
                          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="20 6 9 17 4 12"></polyline>
                          </svg>
                          {willEndSessionOnSubmit ? "Submit & clock out" : "Submit (stay clocked in)"}
                        </>
                      )}
                    </button>
                  )}
                </div>
              </form>
                <aside className="min-h-[50vh] lg:min-h-0 lg:h-full border-t lg:border-t-0 lg:border-l border-slate-200 bg-[#f7f5f0] overflow-hidden">
                  <TaskSopViewer taskId={selectedTask} userId={user?.user_id} className="h-full" />
                </aside>
              </div>
            </div>
          </div>
        )}

        <SopNoticeModal
          notice={sopNotice}
          feedback={sopFeedback}
          taskInfo={sopTaskInfo}
          onAck={handleAckSopNotice}
        />

        {/* Delete confirmation modal */}
        {deleteConfirm && (
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl shadow-2xl p-8 max-w-md w-full transform transition-all">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-12 h-12 bg-red-100 rounded-full flex items-center justify-center">
                  <Trash2 className="w-6 h-6 text-red-600" />
                </div>
                <h3 className="text-xl font-bold text-slate-800">Confirm Delete</h3>
              </div>
              <p className="mb-6 text-slate-600 leading-relaxed">Are you sure you want to delete this tracker entry? This action cannot be undone.</p>
              <div className="flex justify-end gap-3">
                <button
                  className="bg-slate-200 hover:bg-slate-300 text-slate-800 px-6 py-2.5 rounded-lg font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  onClick={() => setDeleteConfirm(null)}
                  disabled={deletingId}
                >
                  Cancel
                </button>
                <button
                  className="bg-red-600 hover:bg-red-700 text-white px-6 py-2.5 rounded-lg font-semibold transition-all shadow-lg disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                  onClick={confirmDelete}
                  disabled={deletingId}
                >
                  {deletingId ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                      Deleting...
                    </>
                  ) : (
                    "Delete"
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return embedded ? content : <AppLayout>{content}</AppLayout>;
}

export default Tracker;
