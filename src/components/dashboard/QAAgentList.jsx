/**
 * File: QAAgentList.jsx
 * Author: Naitik Maisuriya
 * Description: QA Agent List - Shows assigned agents with their tracker data (files only)
 */
import React, { useEffect, useState, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { format } from "date-fns";
import { ChevronDown, ChevronUp, Download, FileText, FileCheck, Users as UsersIcon, Search, X, RotateCcw, Check, Loader2, RefreshCw, AlertTriangle, XCircle, AlertCircle, CheckCircle2, Clock, FolderOpen } from "lucide-react";
import { toast } from "react-hot-toast";
import api from "../../services/api";
import nodeApi from "../../services/nodeApi";
import { fetchProjectCategoryAFD, generateQCSample } from "../../services/qcService";
import { useAuth } from "../../context/AuthContext";
import { useDeviceInfo } from "../../hooks/useDeviceInfo";
import { log, logError } from "../../config/environment";

import QAAgentQCFormReport from "./QAAgentQCFormReport";
import QAAgentReworkCorrectionReview from "./QAAgentReworkCorrectionReview";
import { DateRangePicker } from '../common/CustomCalendar';
import { useClientPagination } from "../../hooks/useClientPagination";
import TablePaginationBar from "../common/TablePaginationBar";
import { useRoutedSubTab } from "../../hooks/useRoutedDashboardTab";
import SubTabsBar from "../common/SubTabsBar";
import { formatISTDateTimeParts, getISTParts, todayISTISO } from "../../utils/dateTimeIST";
import { getErrorIdentity, enrichErrorListFromFile } from "../../utils/qcErrorIdentity";


// Helper to get today's date in YYYY-MM-DD format (IST)
const getTodayDate = () => todayISTISO() || new Date().toISOString().split('T')[0];

/** Agent upload time stored in the Cloudinary file URL. */
const fileUploadedAt = (fileUrl) => {
  const raw = String(fileUrl || "");
  const version = raw.match(/\/v(\d{9,11})\//);
  if (version) {
    const uploaded = new Date(Number(version[1]) * 1000);
    if (!Number.isNaN(uploaded.getTime())) return uploaded.toISOString();
  }
  const millis = raw.match(/_(\d{13})(?:\D|$)/);
  if (millis) {
    const uploaded = new Date(Number(millis[1]));
    if (!Number.isNaN(uploaded.getTime())) return uploaded.toISOString();
  }
  return null;
};

/** Compare a datetime to YYYY-MM-DD range using IST calendar day. */
const isDateInRange = (dateValue, startDate, endDate) => {
  if (!startDate || !endDate) return true;
  const parts = getISTParts(dateValue);
  let iso = null;
  if (parts) {
    iso = `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
  } else {
    const raw = String(dateValue || "").trim().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) iso = raw;
  }
  // Keep the row if the date cannot be parsed — pending files must not vanish.
  if (!iso) return true;
  return iso >= startDate && iso <= endDate;
};

/** Map one pending QC API record to a sidebar/detail file row (prefer rework over correction). */
const mapPendingQcRecord = (record) => {
  const hasRework = record.latest_rework && Object.keys(record.latest_rework).length > 0;
  const hasCorrection = record.latest_correction && Object.keys(record.latest_correction).length > 0;

  let type, updatedAt, attempt, previousScore, previousErrors, filePath, qcRecordId, trackerFile;

  if (hasRework) {
    type = "rework";
    updatedAt = record.latest_rework.updated_at || record.latest_rework.created_at;
    attempt = record.latest_rework.rework_count;
    previousScore = record.latest_rework.previous_qc_score;
    previousErrors = record.latest_rework.previous_error_list;
    filePath = record.latest_rework.rework_file_path;
    qcRecordId = record.latest_rework.qc_record_id;
    trackerFile = record.latest_rework.rework_file_path;
  } else if (hasCorrection) {
    type = "correction";
    updatedAt = record.latest_correction.updated_at || record.latest_correction.created_at;
    attempt = record.latest_correction.correction_count;
    previousScore = record.latest_correction.previous_qc_score;
    previousErrors = record.latest_correction.previous_error_list;
    filePath = record.latest_correction.correction_file_path;
    qcRecordId = record.latest_correction.qc_record_id;
    trackerFile = record.latest_correction.correction_file_path;
  } else {
    return null;
  }

  const agentId = record.agent_id ?? record.user_id;

  return {
    ...record,
    id: qcRecordId,
    agent_name: record.agent_name,
    qa_name: record.qa_name,
    qa_user_id: record.qa_user_id,
    project_name: record.project_name,
    task_name: record.task_name,
    type,
    updated_at: updatedAt,
    attempt,
    previous_qc_score: previousScore,
    previous_error_list: previousErrors,
    file_path: filePath,
    qc_record_id: qcRecordId,
    tracker_file: trackerFile,
    tracker_id: record.tracker_id,
    agent_id: agentId,
    user_id: agentId,
    project_id: record.project_id,
    task_id: record.task_id,
    project_category_id: record.project_category_id,
    qc_percentage: record.sampling_percentage || record.qc_percentage || 50,
    work_date: record.work_date || record.date_time || null,
    rework_at: fileUploadedAt(filePath) || updatedAt,
    date_of_file_submission: record.work_date || record.date_time || updatedAt,
  };
};

const formatSlaRemaining = (hoursRemaining, isOverdue) => {
  if (hoursRemaining == null || Number.isNaN(Number(hoursRemaining))) return "—";
  const abs = Math.abs(Number(hoursRemaining));
  const h = Math.floor(abs);
  const m = Math.round((abs - h) * 60);
  const label = h > 0 ? `${h}h ${m}m` : `${m}m`;
  if (isOverdue || Number(hoursRemaining) < 0) return `Overdue ${label}`;
  return `${label} left`;
};

/** Agent list pages: active, or deactivated within last 3 months. */
const isAgentVisibleInListing = (isActive, deactivatedAt) => {
  const active = Number(isActive) === 1;
  if (active) return true;
  if (!deactivatedAt) return false;
  const left = new Date(String(deactivatedAt).slice(0, 10));
  if (Number.isNaN(left.getTime())) return false;
  const cutoff = new Date();
  cutoff.setHours(0, 0, 0, 0);
  cutoff.setMonth(cutoff.getMonth() - 3);
  return left >= cutoff;
};

const QC_FORM_EFFECTIVE_FROM = "2026-09-01";
const QC_SLA_WORKING_HOURS = 24;
const NIGHT_SHIFT_SLA_WORKING_HOURS = 48;

const slaHoursForTracker = (tracker) => {
  const shift = String(tracker.shift || tracker.shift_type || tracker.tracker_shift || "")
    .toUpperCase()
    .replace(/\s+/g, "_");
  if (shift !== "NIGHT" && shift !== "NIGHT_SHIFT") return QC_SLA_WORKING_HOURS;
  const submitted = parseTrackerDate(tracker.date_time || tracker.file_submitted_at);
  if (submitted && submitted.getHours() < 9) return NIGHT_SHIFT_SLA_WORKING_HOURS;
  return QC_SLA_WORKING_HOURS;
};
const URGENT_HOURS_THRESHOLD = 4;

const parseTrackerDate = (value) => {
  if (!value) return null;
  const text = String(value).trim().replace("T", " ").slice(0, 19);
  const d = new Date(text.includes(" ") ? text.replace(" ", "T") : text);
  return Number.isNaN(d.getTime()) ? null : d;
};

const taskGroupKey = (projectId, taskId) => `${projectId ?? "p"}::${taskId ?? "t"}`;

/** Files in a task: tracker order (oldest/first submitted), never name A–Z or newest-first. */
const compareFilesInTaskOrder = (a, b) => {
  const aid = Number(a?.tracker_id);
  const bid = Number(b?.tracker_id);
  if (Number.isFinite(aid) && Number.isFinite(bid) && aid !== bid) return aid - bid;
  const at = parseTrackerDate(a?.date_time || a?.updated_at || a?.file_submitted_at || a?.date_of_file_submission);
  const bt = parseTrackerDate(b?.date_time || b?.updated_at || b?.file_submitted_at || b?.date_of_file_submission);
  if (at && bt && at.getTime() !== bt.getTime()) return at.getTime() - bt.getTime();
  return 0;
};

const isWeekend = (d) => {
  const day = d.getDay();
  return day === 0 || day === 6;
};

/** Advance by working hours (pauses Sat/Sun). Holidays ignored client-side. */
const addWorkingHoursClient = (start, hours = QC_SLA_WORKING_HOURS) => {
  if (!start) return null;
  let current = new Date(start.getTime());
  let remainingMs = hours * 3600 * 1000;
  // If start is weekend, jump to next Monday 00:00
  while (isWeekend(current)) {
    current.setDate(current.getDate() + 1);
    current.setHours(0, 0, 0, 0);
  }
  for (let i = 0; i < 10000 && remainingMs > 0; i += 1) {
    if (isWeekend(current)) {
      current.setDate(current.getDate() + 1);
      current.setHours(0, 0, 0, 0);
      continue;
    }
    const nextMidnight = new Date(current);
    nextMidnight.setDate(nextMidnight.getDate() + 1);
    nextMidnight.setHours(0, 0, 0, 0);
    const available = nextMidnight.getTime() - current.getTime();
    if (remainingMs <= available) {
      return new Date(current.getTime() + remainingMs);
    }
    remainingMs -= available;
    current = nextMidnight;
  }
  return current;
};

const workingHoursBetweenClient = (from, to) => {
  if (!from || !to) return null;
  let start = new Date(from.getTime());
  let end = new Date(to.getTime());
  let sign = 1;
  if (end < start) {
    const tmp = start;
    start = end;
    end = tmp;
    sign = -1;
  }
  let totalMs = 0;
  let current = new Date(start.getTime());
  while (isWeekend(current) && current < end) {
    current.setDate(current.getDate() + 1);
    current.setHours(0, 0, 0, 0);
  }
  for (let i = 0; i < 10000 && current < end; i += 1) {
    if (isWeekend(current)) {
      current.setDate(current.getDate() + 1);
      current.setHours(0, 0, 0, 0);
      continue;
    }
    const nextMidnight = new Date(current);
    nextMidnight.setDate(nextMidnight.getDate() + 1);
    nextMidnight.setHours(0, 0, 0, 0);
    const sliceEnd = end < nextMidnight ? end : nextMidnight;
    if (sliceEnd > current) totalMs += sliceEnd.getTime() - current.getTime();
    current = sliceEnd < nextMidnight ? sliceEnd : nextMidnight;
  }
  return sign * Math.round((totalMs / 3600000) * 100) / 100;
};

/** Resolve SLA for urgent queue — prefer API fields, else compute locally. */
const resolveTrackerSla = (tracker) => {
  const submittedRaw = tracker.date_time || tracker.file_submitted_at;
  const submittedStr = String(submittedRaw || "").slice(0, 10);
  if (tracker.sla_applies === false) {
    return { slaApplies: false, hours: null, overdue: false };
  }
  if (submittedStr && submittedStr < QC_FORM_EFFECTIVE_FROM) {
    return { slaApplies: false, hours: null, overdue: false };
  }

  if (tracker.hours_remaining != null && tracker.hours_remaining !== "") {
    const hours = Number(tracker.hours_remaining);
    if (!Number.isNaN(hours)) {
      return {
        slaApplies: true,
        hours,
        overdue: Boolean(tracker.is_overdue) || hours < 0,
      };
    }
  }

  const submitted = parseTrackerDate(submittedRaw);
  if (!submitted) {
    return { slaApplies: false, hours: null, overdue: false };
  }
  const deadline = addWorkingHoursClient(submitted, slaHoursForTracker(tracker));
  const hours = workingHoursBetweenClient(new Date(), deadline);
  return {
    slaApplies: true,
    hours,
    overdue: hours != null && hours < 0,
  };
};

const PendingQCFilesTable = ({ trackers, handleQCForm, qcFormLoading, handleSaveStatus, savingStatus, correctionStatus, setCorrectionStatus, user, selectedGroupKey }) => {
  const [errorModal, setErrorModal] = useState({ open: false, errors: [], title: '' });
  const trackerPagination = useClientPagination(trackers, { resetKeys: [selectedGroupKey, trackers.length] });


  const formatDateTime = (dateString) => {
    if (!dateString) return { date: '—', time: '' };
    return formatISTDateTimeParts(dateString);
  };

  const getScoreClass = (score) => {
    if (score === null || score === undefined) return 'text-slate-400';
    if (score === 100) return 'text-green-600 font-bold';
    if (score >= 95) return 'text-yellow-600 font-bold';
    return 'text-red-600 font-bold';
  };

  const parseErrors = (errors) => {
    if (!errors) return [];
    if (typeof errors === 'string') {
      try { return JSON.parse(errors); } catch { return []; }
    }
    return Array.isArray(errors) ? errors : [];
  };

  const openErrorModal = (errors, title, fileUrls) => {
    const parsed = parseErrors(errors);
    setErrorModal({ open: true, errors: parsed, title });
    enrichErrorListFromFile(parsed, fileUrls).then((enriched) => {
      setErrorModal((prev) => (prev.open ? { ...prev, errors: enriched } : prev));
    });
  };

  const getTypeBadge = (type) => {
    if (type === 'rework') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold bg-red-100 text-red-700">
          <XCircle className="w-3 h-3" /> Rework
        </span>
      );
    } else if (type === 'correction') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold bg-yellow-100 text-yellow-700">
          <AlertCircle className="w-3 h-3" /> Correction
        </span>
      );
    }
    return <span className="text-xs text-slate-500">—</span>;
  };

  return (
    <>
      <div className="bg-white rounded-xl shadow-lg border border-slate-200 overflow-x-auto">
        <table className="w-full min-w-[1080px] text-sm">
          <thead className="bg-gradient-to-r from-blue-600 to-indigo-600 text-white">
            <tr>
              <th className="px-3 py-3 text-left font-semibold whitespace-nowrap">Type</th>
              <th className="px-3 py-3 text-left font-semibold whitespace-nowrap">Agent</th>
              <th className="px-3 py-3 text-left font-semibold whitespace-nowrap">QA</th>
              <th className="px-3 py-3 text-left font-semibold min-w-[220px]">Project / Task</th>
              <th className="px-3 py-3 text-left font-semibold w-[7.5rem]">Work Date</th>
              <th className="px-3 py-3 text-left font-semibold w-[7.5rem]">File Submitted</th>
              <th className="px-4 py-3 text-center font-semibold">Attempt</th>
              <th className="px-4 py-3 text-center font-semibold">Previous Score</th>
              <th className="px-4 py-3 text-center font-semibold">Previous Errors</th>
              <th className="px-4 py-3 text-center font-semibold">File</th>
              <th className="px-4 py-3 text-center font-semibold">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {trackerPagination.pagedItems.map((tracker, index) => {
              const errors = parseErrors(tracker.previous_error_list);
              const trackerId = tracker.qc_record_id || tracker.id || `tracker-${index}`;
              return (
                <tr key={trackerId} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    {getTypeBadge(tracker.type)}
                  </td>
                  <td className="px-4 py-3 font-medium text-slate-800">
                    {tracker.agent_name || tracker.user_name || "—"}
                  </td>
                  <td className="px-3 py-3 font-medium text-slate-800 whitespace-nowrap">
                    {tracker.qa_name || "—"}
                  </td>
                  <td className="px-3 py-3 align-top max-w-[260px]">
                    <div>
                      <p className="font-medium text-slate-800 break-all leading-snug">{tracker.project_name || '—'}</p>
                      <p className="text-xs text-slate-500 break-all leading-snug">{tracker.task_name || '—'}</p>
                    </div>
                  </td>
                  <td className="px-3 py-3 text-slate-600 align-top w-[7.5rem]">
                    {(() => {
                      const dateTime = formatDateTime(tracker.work_date);
                      return (
                        <div>
                          <p className="font-medium leading-snug">{dateTime.date}</p>
                          {dateTime.time ? <p className="text-xs text-slate-500 leading-snug">{dateTime.time}</p> : null}
                        </div>
                      );
                    })()}
                  </td>
                  <td className="px-3 py-3 text-slate-600 align-top w-[7.5rem]">
                    {(() => {
                      const dateTime = formatDateTime(tracker.rework_at || tracker.updated_at);
                      return (
                        <div>
                          <p className="font-medium leading-snug">{dateTime.date}</p>
                          {dateTime.time ? <p className="text-xs text-slate-500 leading-snug">{dateTime.time}</p> : null}
                        </div>
                      );
                    })()}
                  </td>
                  <td className="px-4 py-3 text-center">
                    <span className="px-2 py-1 rounded text-xs font-bold bg-blue-100 text-blue-700">
                      {tracker.attempt || '—'}
                    </span>
                  </td>
                  <td className={`px-4 py-3 text-center ${getScoreClass(tracker.previous_qc_score)}`}>
                    {tracker.previous_qc_score !== null && tracker.previous_qc_score !== undefined ? `${tracker.previous_qc_score}%` : '—'}
                  </td>
                  <td className="px-4 py-3 text-center">
                    {errors.length > 0 ? (
                      <button
                        onClick={() => openErrorModal(
                          tracker.previous_error_list,
                          `Previous Errors - ${tracker.type === 'rework' ? 'Rework' : 'Correction'} #${tracker.attempt}`,
                          [tracker.qc_file_path, tracker.file_path, tracker.tracker_file]
                        )}
                        className="relative inline-flex items-center justify-center px-3 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-600 text-white text-xs font-semibold transition-colors"
                      >
                        View
                        <span className="absolute -top-2 -right-2 min-w-[18px] h-[18px] flex items-center justify-center px-1 rounded-full bg-rose-700 text-white text-xs font-bold">
                          {errors.length}
                        </span>
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-green-50 text-green-600 text-xs font-medium">
                        <CheckCircle2 className="w-3 h-3" /> None
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-center">
                    {tracker.file_path ? (
                      <a
                        href={tracker.file_path}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-blue-100 hover:bg-blue-200 text-blue-600 transition-colors"
                        title="Download File"
                      >
                        <Download className="w-4 h-4" />
                      </a>
                    ) : (
                      <span className="text-slate-400 text-xs">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-center">
                    {tracker.type === 'rework' ? (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleQCForm(tracker);
                        }}
                        disabled={qcFormLoading === trackerId}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-green-600 hover:bg-green-700 disabled:bg-slate-400 text-white text-xs font-semibold transition-colors"
                      >
                        {qcFormLoading === trackerId ? (
                          <>
                            <Loader2 className="w-3 h-3 animate-spin" />
                            Loading
                          </>
                        ) : (
                          <>
                            <FileCheck className="w-3 h-3" />
                            QC Form
                          </>
                        )}
                      </button>
                    ) : tracker.type === 'correction' ? (
                      <div className="flex flex-col items-center gap-2">
                        <select
                          value={correctionStatus[trackerId] || ''}
                          onChange={e => {
                            setCorrectionStatus(prev => ({ ...prev, [trackerId]: e.target.value }));
                          }}
                          disabled={savingStatus[trackerId]}
                          required
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold border ${correctionStatus[trackerId] === undefined || correctionStatus[trackerId] === '' ? 'bg-slate-100 text-slate-500 border-slate-300' : correctionStatus[trackerId] === 'completed' ? 'bg-green-100 text-green-700 border-green-300' : 'bg-yellow-100 text-yellow-700 border-yellow-300'} ${savingStatus[trackerId] ? 'opacity-60 cursor-not-allowed' : ''}`}
                          style={{ minWidth: 120 }}
                        >
                          <option value="" disabled>Select status</option>
                          <option value="completed">Completed</option>
                          <option value="correction">Correction</option>
                        </select>
                        {correctionStatus[trackerId] && (
                          <button
                            className="mt-1 px-3 py-1 rounded bg-blue-600 hover:bg-blue-700 disabled:bg-slate-400 disabled:cursor-not-allowed text-white text-xs font-semibold transition-colors flex items-center gap-1"
                            onClick={() => handleSaveStatus(tracker, trackerId)}
                            disabled={savingStatus[trackerId]}
                          >
                            {savingStatus[trackerId] ? (
                              <>
                                <Loader2 className="w-3 h-3 animate-spin" />
                                Saving...
                              </>
                            ) : (
                              'Save Status'
                            )}
                          </button>
                        )}
                      </div>
                    ) : (
                      <span className="text-slate-400 text-xs">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <TablePaginationBar {...trackerPagination} itemLabel="files" />
      </div>

      {/* Error Modal */}
      {errorModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setErrorModal({ open: false, errors: [], title: '' })}></div>
          <div className="relative bg-white rounded-xl shadow-2xl w-full max-w-lg max-h-[80vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-gradient-to-r from-blue-600 to-indigo-600">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center">
                  <AlertTriangle className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white">{errorModal.title}</h3>
                  <p className="text-blue-100 text-sm">{errorModal.errors.length} error{errorModal.errors.length !== 1 ? 's' : ''} found</p>
                </div>
              </div>
              <button
                onClick={() => setErrorModal({ open: false, errors: [], title: '' })}
                className="w-8 h-8 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center text-white transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              <div className="space-y-2">
                {errorModal.errors.map((err, idx) => (
                  <div key={idx} className="flex items-start gap-3 p-3 bg-rose-50 border border-rose-200 rounded-lg">
                    <span className="shrink-0 w-8 h-8 rounded-full bg-rose-400 text-white text-xs font-bold flex items-center justify-center">
                      {idx + 1}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        {getErrorIdentity(err) && <span className="px-2 py-0.5 bg-rose-400 text-white text-xs font-semibold rounded">{getErrorIdentity(err)}</span>}
                        {err.points && <span className="px-2 py-0.5 bg-slate-500 text-white text-xs font-semibold rounded">-{err.points} pts</span>}
                      </div>
                      <p className="text-sm text-rose-700 font-medium">{err.error || `${err.category}${err.subcategory ? ` - ${err.subcategory}` : ''}`}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50">
              <button
                onClick={() => setErrorModal({ open: false, errors: [], title: '' })}
                className="w-full px-4 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-semibold rounded-lg transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

const QAAgentList = () => {
  const { user } = useAuth();
  const { device_id, device_type } = useDeviceInfo();
  const roleId = Number(user?.role_id ?? user?.user_role_id ?? 0);
  const roleText = String(user?.role_name || user?.role || user?.user_role || '').trim().toLowerCase();
  // Assistant Team Leaders do QC like a QA, on agents where they are set as the QA.
  const isQA = roleId === 5 || roleId === 7 || roleText.includes('qa') || roleText.includes('team leader');
  const [listingReady, setListingReady] = useState(false);
  const [listingAgentIds, setListingAgentIds] = useState(null);
  const [loading, setLoading] = useState(false);
  const [agentLoading, setAgentLoading] = useState(false);
  const [qcFormLoading, setQcFormLoading] = useState(null); // Track specific tracker_id that's loading
  const [fileGroups, setFileGroups] = useState({});
  const [allPendingTrackers, setAllPendingTrackers] = useState([]);
  const [showAllUrgent, setShowAllUrgent] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [urgentSearch, setUrgentSearch] = useState("");
  const groupBeforeSearchRef = useRef(null);
  
  // Tab state - synced to ?subtab= (e.g. /dashboard?tab=agent_file_report&subtab=rework_review)
  const [activeTab, setActiveTab] = useRoutedSubTab('agent_files', {
    parentTab: 'agent_file_report',
  });

  useEffect(() => {
    if (!isQA && activeTab === 'qc_report') {
      setActiveTab('agent_files');
    }
  }, [activeTab, isQA, setActiveTab]);  
  const [selectedGroupKey, setSelectedGroupKey] = useState(null);
  
  // Global date filter state
  const [globalDateFilter, setGlobalDateFilter] = useState({ 
    startDate: getTodayDate(), 
    endDate: getTodayDate() 
  });

  // Project/task name mapping state
  const [projectNameMap, setProjectNameMap] = useState({});
  const [taskNameMap, setTaskNameMap] = useState({});

  // Local state for correction status selection per tracker
  const [correctionStatus, setCorrectionStatus] = useState({});
  const [savingStatus, setSavingStatus] = useState({});
  const fileLoadRequestId = useRef(0);


  // Fetch project/task mapping, then tracker data
  useEffect(() => {
    const fetchAllData = async () => {
      if (!user?.user_id) return;
      setLoading(true);
      try {
        // 1. Fetch mapping
        const dropdownRes = await api.post("/dropdown/get", {
          dropdown_type: "projects with tasks",
          logged_in_user_id: user?.user_id,
          scope: "qc",
        });
        const projectsWithTasks = dropdownRes.data?.data || [];
        const pMap = {};
        const tMap = {};
        projectsWithTasks.forEach(project => {
          pMap[String(project.project_id)] = project.project_name;
          (project.tasks || []).forEach(task => {
            tMap[String(task.task_id)] = task.task_name || task.label;
          });
        });
        setProjectNameMap(pMap);
        setTaskNameMap(tMap);

        // 2. Visible agent IDs (active + deactivated within last 3 months)
        let listingAgentIds = null;
        try {
          const listingRes = await api.post("/dropdown/get", {
            logged_in_user_id: user?.user_id,
            dropdown_type: "agent",
            scope: "qc",
          });
          const listingAgents = listingRes.data?.data || [];
          listingAgentIds = new Set(
            listingAgents.map((a) => String(a.user_id)).filter(Boolean)
          );
        } catch (err) {
          logError('[QAAgentList] Error fetching listing agents:', err);
        }

        // 3. Fetch ALL pending QC trackers (agent sidebar uses 3-month listing filter)
        const allTrackersRes = await api.post("/tracker/view", {
          logged_in_user_id: user?.user_id,
          device_id: device_id,
          device_type: device_type,
          qc_pending: 0,  // Fetch only QC pending trackers
          scope: "qc",
        });
        const allTrackerData = allTrackersRes.data?.data || {};
        const allTrackers = allTrackerData.trackers || [];
        let myTrackers = allTrackers;
        if (myTrackers.some(t => t.qa_agent_id !== undefined)) {
          myTrackers = myTrackers.filter(t => String(t.qa_agent_id) === String(user?.user_id));
        }

        const trackerVisibleInListing = (tracker) => {
          const uid = String(tracker.user_id);
          if (listingAgentIds && listingAgentIds.size > 0) {
            return listingAgentIds.has(uid);
          }
          const isActive = tracker.user_is_active ?? tracker.is_active;
          const deactivatedAt = tracker.user_deactivated_at ?? tracker.deactivated_at;
          // If status fields missing, keep visible (avoid wiping list before backend deploy)
          if (isActive === undefined && deactivatedAt === undefined) return true;
          return isAgentVisibleInListing(isActive, deactivatedAt);
        };

        myTrackers = myTrackers.filter(trackerVisibleInListing);
        setAllPendingTrackers(myTrackers);
        setListingAgentIds(listingAgentIds);
        setListingReady(true);
        log("[QAAgentList] Listing ready for project/task groups");
      } catch (err) {
        logError('[QAAgentList] Error fetching agent list data:', err);
        toast.error("Failed to load agent data");
        setListingReady(false);
        setFileGroups({});
      } finally {
        setLoading(false);
      }
    };
    fetchAllData();
  }, [user?.user_id, device_id, device_type]);

  const isTrackerVisible = (tracker) => {
    const uid = String(tracker.user_id ?? tracker.agent_id ?? "");
    if (listingAgentIds && listingAgentIds.size > 0) {
      return listingAgentIds.has(uid);
    }
    const isActive = tracker.user_is_active ?? tracker.is_active;
    const deactivatedAt = tracker.user_deactivated_at ?? tracker.deactivated_at;
    if (isActive === undefined && deactivatedAt === undefined) return true;
    return isAgentVisibleInListing(isActive, deactivatedAt);
  };

  const loadAllTrackerFiles = async (dateFrom, dateTo) => {
    if (!user?.user_id) return;
    const requestId = ++fileLoadRequestId.current;
    setAgentLoading(true);
    try {
      log("[QAAgentList] Loading tracker files by project/task:", { dateFrom, dateTo });

      const trackerRes = await api.post("/tracker/view", {
        logged_in_user_id: user?.user_id,
        device_id: device_id,
        device_type: device_type,
        date_from: dateFrom,
        date_to: dateTo,
        qc_pending: 0,
        scope: "qc",
      });

      if (requestId !== fileLoadRequestId.current) return;

      const allTrackers = trackerRes.data?.data?.trackers || [];
      let myTrackers = allTrackers;
      if (myTrackers.some((t) => t.qa_agent_id !== undefined)) {
        myTrackers = myTrackers.filter((t) => String(t.qa_agent_id) === String(user?.user_id));
      }

      const byTask = {};
      myTrackers.forEach((tracker) => {
        if (!tracker.tracker_file) return;
        if (!isTrackerVisible(tracker)) return;
        const key = taskGroupKey(tracker.project_id, tracker.task_id);
        if (!byTask[key]) byTask[key] = [];
        byTask[key].push({
          ...tracker,
          user_name: tracker.user_name || "-",
          project_name: tracker.project_name || projectNameMap[String(tracker.project_id)] || "-",
          task_name: tracker.task_name || taskNameMap[String(tracker.task_id)] || "-",
        });
      });
      Object.keys(byTask).forEach((key) => {
        byTask[key].sort(compareFilesInTaskOrder);
      });

      setFileGroups(byTask);
      log("[QAAgentList] Tracker files grouped by project/task:", Object.keys(byTask).length);
    } catch (error) {
      if (requestId !== fileLoadRequestId.current) return;
      logError("[QAAgentList] Error loading tracker files:", error);
      toast.error("Failed to fetch tracker data");
      setFileGroups({});
    } finally {
      if (requestId === fileLoadRequestId.current) {
        setAgentLoading(false);
      }
    }
  };

  const loadAllReworkFiles = async (dateFrom, dateTo) => {
    if (!user?.user_id) return;
    const requestId = ++fileLoadRequestId.current;
    setAgentLoading(true);
    try {
      log("[QAAgentList] Loading pending rework/correction files by project/task:", { dateFrom, dateTo });

      const response = await api.post("/qc_rework/view_pending_qc_files", {});
      if (requestId !== fileLoadRequestId.current) return;

      const records = response.data?.data?.record || [];
      const mapped = records.map(mapPendingQcRecord).filter(Boolean);
      const dated = mapped.filter((file) => isDateInRange(file.work_date, dateFrom, dateTo));

      const byTask = {};
      dated.forEach((file) => {
        if (!isTrackerVisible(file)) return;
        const key = taskGroupKey(file.project_id, file.task_id);
        if (!byTask[key]) byTask[key] = [];
        byTask[key].push({
          ...file,
          project_name: file.project_name || projectNameMap[String(file.project_id)] || "-",
          task_name: file.task_name || taskNameMap[String(file.task_id)] || "-",
        });
      });
      Object.keys(byTask).forEach((key) => {
        byTask[key].sort(compareFilesInTaskOrder);
      });

      setFileGroups(byTask);
      log("[QAAgentList] Rework/correction grouped by project/task:", {
        totalPending: mapped.length,
        inDateRange: dated.length,
        groups: Object.keys(byTask).length,
      });
    } catch (error) {
      if (requestId !== fileLoadRequestId.current) return;
      logError("[QAAgentList] Error loading pending QC files:", error);
      toast.error("Failed to fetch pending QC files data");
      setFileGroups({});
    } finally {
      if (requestId === fileLoadRequestId.current) {
        setAgentLoading(false);
      }
    }
  };

  useEffect(() => {
    if (!user?.user_id) return;
    if (activeTab === "agent_files") {
      loadAllTrackerFiles(globalDateFilter.startDate, globalDateFilter.endDate);
    } else if (activeTab === "agent_rework_files" || activeTab === "rework_review") {
      loadAllReworkFiles(globalDateFilter.startDate, globalDateFilter.endDate);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload on tab/date/listing
  }, [user?.user_id, listingReady, listingAgentIds, activeTab, globalDateFilter.startDate, globalDateFilter.endDate]);

  const taskGroups = useMemo(() => {
    const groups = Object.entries(fileGroups)
      .filter(([, files]) => (files || []).length > 0)
      .map(([id, files]) => {
        const sample = files[0] || {};
        return {
          id,
          project_id: sample.project_id,
          task_id: sample.task_id,
          project_name: sample.project_name || projectNameMap[String(sample.project_id)] || "—",
          task_name: sample.task_name || taskNameMap[String(sample.task_id)] || "—",
          fileCount: files.length,
        };
      });
    groups.sort((a, b) => b.fileCount - a.fileCount);
    return groups;
  }, [fileGroups, projectNameMap, taskNameMap]);

  useEffect(() => {
    if (activeTab === "rework_review" && selectedGroupKey) {
      const trackers = fileGroups[selectedGroupKey] || [];
      const initial = {};
      trackers.forEach((tracker, idx) => {
        if (tracker.type === "correction") {
          const trackerId = tracker.qc_record_id || tracker.id || `tracker-${idx}`;
          initial[trackerId] = "";
        }
      });
      setCorrectionStatus(initial);
    }
  }, [fileGroups, selectedGroupKey, activeTab]);

  const fileMatchesSearch = (file, query) => {
    if (!query) return true;
    return (
      String(file.user_name || file.agent_name || "").toLowerCase().includes(query) ||
      String(file.qa_name || "").toLowerCase().includes(query) ||
      String(file.project_name || "").toLowerCase().includes(query) ||
      String(file.task_name || "").toLowerCase().includes(query)
    );
  };

  const filteredTaskGroups = useMemo(() => {
    if (!searchQuery.trim()) return taskGroups;
    const query = searchQuery.toLowerCase();
    return taskGroups.filter((group) => {
      const files = fileGroups[group.id] || [];
      return files.some((file) => fileMatchesSearch(file, query)) ||
        String(group.project_name || "").toLowerCase().includes(query) ||
        String(group.task_name || "").toLowerCase().includes(query);
    });
  }, [taskGroups, searchQuery, fileGroups]);

  useEffect(() => {
    if (!filteredTaskGroups.length) {
      setSelectedGroupKey(null);
      return;
    }
    if (!filteredTaskGroups.some((g) => g.id === selectedGroupKey)) {
      setSelectedGroupKey(filteredTaskGroups[0].id);
    }
  }, [filteredTaskGroups, selectedGroupKey]);

  const urgentPendingFiles = useMemo(() => {
    const rows = (allPendingTrackers || [])
      .filter((t) => t?.tracker_file)
      .map((t) => {
        const sla = resolveTrackerSla(t);
        return {
          ...t,
          _hours: sla.hours,
          _overdue: sla.overdue,
          _slaApplies: sla.slaApplies,
        };
      })
      .filter((t) => t._slaApplies)
      // Only overdue or ≤ 4 working hours left
      .filter((t) => {
        if (t._overdue) return true;
        if (t._hours == null || Number.isNaN(t._hours)) return false;
        return t._hours <= URGENT_HOURS_THRESHOLD;
      })
      // Most urgent first: deepest overdue, then smallest time remaining
      .sort((a, b) => {
        const ah = a._hours == null ? Number.POSITIVE_INFINITY : a._hours;
        const bh = b._hours == null ? Number.POSITIVE_INFINITY : b._hours;
        return ah - bh;
      });
    return rows;
  }, [allPendingTrackers]);

  const filteredUrgentFiles = useMemo(() => {
    const query = urgentSearch.trim().toLowerCase();
    if (!query) return urgentPendingFiles;
    return urgentPendingFiles.filter((tracker) => {
      const agent = String(tracker.user_name || tracker.agent_name || "").toLowerCase();
      const project = String(projectNameMap[String(tracker.project_id)] || tracker.project_name || "").toLowerCase();
      const task = String(taskNameMap[String(tracker.task_id)] || tracker.task_name || "").toLowerCase();
      return agent.includes(query) || project.includes(query) || task.includes(query);
    });
  }, [urgentPendingFiles, urgentSearch, projectNameMap, taskNameMap]);

  const visibleUrgentFiles = useMemo(
    () => (showAllUrgent ? filteredUrgentFiles : filteredUrgentFiles.slice(0, 15)),
    [filteredUrgentFiles, showAllUrgent]
  );

  const selectedTaskFiles = useMemo(() => {
    if (!selectedGroupKey) return [];
    const files = fileGroups[selectedGroupKey] || [];
    const query = searchQuery.trim().toLowerCase();
    if (!query) return files;
    return files.filter((file) => fileMatchesSearch(file, query));
  }, [selectedGroupKey, fileGroups, searchQuery]);

  const selectedTaskGroup = useMemo(
    () => taskGroups.find((g) => g.id === selectedGroupKey) || null,
    [taskGroups, selectedGroupKey]
  );

  const trackerPagination = useClientPagination(selectedTaskFiles, {
    resetKeys: [selectedGroupKey, searchQuery, globalDateFilter.startDate, globalDateFilter.endDate],
  });

  // Remember the open task before a search jumps to a match, and put it back when the box is cleared.
  const handleSearchChange = (value) => {
    const wasEmpty = !searchQuery.trim();
    const nextEmpty = !String(value || "").trim();
    if (wasEmpty && !nextEmpty) {
      groupBeforeSearchRef.current = selectedGroupKey;
    }
    if (!wasEmpty && nextEmpty) {
      const restore = groupBeforeSearchRef.current;
      groupBeforeSearchRef.current = null;
      if (restore) setSelectedGroupKey(restore);
    }
    setSearchQuery(value);
  };

  const handleClearSearch = () => {
    handleSearchChange("");
  };

  // Handle global date changes — counts reload via useEffect for ALL agents
  const handleGlobalStartDateChange = (dateValue) => {
    setAgentLoading(true);
    setGlobalDateFilter((prev) => ({
      ...prev,
      startDate: dateValue,
    }));
  };

  const handleGlobalEndDateChange = (dateValue) => {
    setAgentLoading(true);
    setGlobalDateFilter((prev) => ({
      ...prev,
      endDate: dateValue,
    }));
  };

  const handleResetGlobalFilters = () => {
    setAgentLoading(true);
    const today = getTodayDate();
    setGlobalDateFilter({ startDate: today, endDate: today });
  };

  // Handler to save correction status
  const handleSaveStatus = async (tracker, trackerId) => {
    const selectedStatus = correctionStatus[trackerId];
    
    if (!selectedStatus) {
      toast.error('Please select a status');
      return;
    }

    // Validate required fields
    if (!tracker.agent_id) {
      toast.error('Agent ID is missing');
      return;
    }
    if (!tracker.project_id) {
      toast.error('Project ID is missing');
      return;
    }
    if (!tracker.task_id) {
      toast.error('Task ID is missing');
      return;
    }
    if (!tracker.tracker_id) {
      toast.error('Tracker ID is missing');
      return;
    }

    setSavingStatus(prev => ({ ...prev, [trackerId]: true }));
    const loadingToast = toast.loading('Saving status...');

    try {
      const payload = {
        agent_id: tracker.agent_id,
        logged_in_user_id: user?.user_id,
        project_id: tracker.project_id,
        task_id: tracker.task_id,
        qa_user_id: user?.user_id,
        status: selectedStatus,
        tracker_id: tracker.tracker_id
      };

      console.group('[QAAgentList] 💾 Save Correction Status');
      console.log('Payload:', payload);
      console.groupEnd();

      // Pending rows carry type, not correction_cycle_count. Use type so
      // Completed/Correction is saved on the correction record.
      let endpoint = '/qc-regular/save';
      if (tracker.type === 'correction' || Number(tracker.correction_cycle_count) > 0) {
        endpoint = '/qc-correction/save';
      } else if (tracker.type === 'rework' || Number(tracker.rework_cycle_count) > 0) {
        endpoint = '/qc-rework/save';
      }

      console.log(`[QAAgentList] Using endpoint: ${endpoint}`);

      const response = await nodeApi.post(endpoint, payload);

      toast.dismiss(loadingToast);
      
      // Check for successful response (status code 200-299 means success)
      if (response.status >= 200 && response.status < 300) {
        toast.success('Status saved successfully!');
        
        // Refresh all agents' pending files after successful save
        await loadAllReworkFiles(
          globalDateFilter.startDate,
          globalDateFilter.endDate
        );
      } else {
        toast.error(response.data?.message || 'Failed to save status');
      }
    } catch (error) {
      toast.dismiss(loadingToast);
      console.error('[QAAgentList] Error saving status:', error);
      toast.error(error.response?.data?.message || 'Failed to save status');
    } finally {
      setSavingStatus(prev => ({ ...prev, [trackerId]: false }));
    }
  };

  // Handle QC Form action
  const navigate = useNavigate();
  const handleQCForm = async (tracker) => {
    console.group('[QAAgentList] 🔍 QC Form Handler');
    console.log('Tracker ID:', tracker.tracker_id);
    console.table({
      'tracker_id': tracker.tracker_id,
      'agent_id': tracker.agent_id,
      'user_id': tracker.user_id,
      'project_id': tracker.project_id, 
      'task_id': tracker.task_id,
      'project_category_id': tracker.project_category_id,
      'qc_percentage': tracker.qc_percentage
    });
    console.groupEnd();
    
    // Validate required data
    if (!tracker.project_category_id) {
      toast.error('Project category not found for this tracker');
      logError('[QAAgentList] Missing project_category_id in tracker:', tracker);
      return;
    }
    
    if (!user?.user_id) {
      toast.error('User not authenticated');
      return;
    }
    
    // Validate that required IDs are present
    if (!tracker.agent_id) {
      console.error('❌ [QAAgentList] Agent ID is missing!');
      toast.error('Agent ID not found. Cannot proceed with QC. Check console for details.');
      return;
    }
    
    if (!tracker.project_id) {
      console.error('❌ [QAAgentList] Project ID is missing!');
      toast.error('Project ID not found. Cannot proceed with QC. Check console for details.');
      return;
    }
    
    if (!tracker.task_id) {
      console.error('❌ [QAAgentList] Task ID is missing!');
      toast.error('Task ID not found. Cannot proceed with QC. Check console for details.');
      return;
    }
    
    setQcFormLoading(tracker.tracker_id); // Set the specific tracker ID that's loading
    const loadingToast = toast.loading('Preparing QC Form...');
    
    try {
      // Fetch AFD data, generate sample, and get agent's user details concurrently
      log('[QAAgentList] Fetching AFD and generating sample for tracker:', tracker.tracker_id);
      
      const [afdResponse, sampleResponse, userListResponse] = await Promise.all([
        fetchProjectCategoryAFD(tracker.project_category_id),
        generateQCSample(tracker.tracker_id, user.user_id, tracker.qc_percentage),
        // Fetch user list to get agent's manager information
        api.post('/user/list', {
          user_id: user?.user_id,
          scope: 'qc',
          device_id: user?.device_id || 'web',
          device_type: user?.device_type || 'Laptop'
        }).catch(err => {
          logError('[QAAgentList] Failed to fetch user list:', err);
          return { data: { data: [] } };
        })
      ]);
      
      log('[QAAgentList] AFD Response:', afdResponse);
      log('[QAAgentList] Sample Response:', sampleResponse);
      
      // Extract AFD data from response
      const afdData = afdResponse?.data?.[0]?.afd?.[0] || null;
      
      if (!afdData) {
        toast.error('No AFD data found for this project category', { id: loadingToast });
        logError('[QAAgentList] No AFD data in response:', afdResponse);
        return;
      }
      
      // Extract sample data from response
      const sampleData = sampleResponse?.data || null;
      
      if (!sampleData) {
        toast.error('Failed to generate sample data', { id: loadingToast });
        logError('[QAAgentList] No sample data in response:', sampleResponse);
        return;
      }
      
      // Find the agent's user data to get their manager
      const usersList = userListResponse?.data?.data || [];
      const agentUserData = usersList.find(u => String(u.user_id) === String(tracker.user_id));
      
      // Helper function to extract valid ID (not 0, null, or undefined)
      const extractValidId = (id) => {
        const numId = id ? Number(id) : null;
        return numId && numId > 0 ? numId : null;
      };
      
      // Extract assistant manager ID from agent's user data
      const assistantManagerId = extractValidId(agentUserData?.assistant_manager_id)
        || extractValidId(agentUserData?.asst_manager_id)
        || extractValidId(agentUserData?.manager_id)
        || extractValidId(tracker.assistant_manager_id)
        || extractValidId(tracker.asst_manager_id)
        || extractValidId(tracker.project_manager_id)
        || null;
      
      log('[QAAgentList] Agent user data:', agentUserData);
      log('[QAAgentList] Extracted assistant_manager_id:', assistantManagerId, 'is_null:', assistantManagerId === null);
      
      // Enhance tracker with assistant manager ID (only if valid, otherwise don't include the fields)
      const enhancedTracker = {
        ...tracker,
        assistant_manager_id: assistantManagerId,
        asst_manager_id: assistantManagerId,
        ass_manager_id: assistantManagerId
      };
      
      toast.success('QC Form ready!', { id: loadingToast });
      
      // Log tracker data to debug assistant manager field
      console.log('[QAAgentList] Tracker data being passed to QC form:', {
        tracker_id: enhancedTracker.tracker_id,
        user_id: enhancedTracker.user_id,
        project_id: enhancedTracker.project_id,
        task_id: enhancedTracker.task_id,
        assistant_manager_id: enhancedTracker.assistant_manager_id,
        asst_manager_id: enhancedTracker.asst_manager_id,
        ass_manager_id: enhancedTracker.ass_manager_id,
        project_manager_id: enhancedTracker.project_manager_id,
        manager_id: enhancedTracker.manager_id,
        all_tracker_fields: Object.keys(enhancedTracker)
      });
      
      // Navigate to QC form with all the data
      navigate('/qc-form', { 
        state: { 
          tracker: enhancedTracker,
          afdData,
          sampleData
        } 
      });
      
    } catch (error) {
      logError('[QAAgentList] Error preparing QC Form:', error);
      toast.error(
        error.response?.data?.message || error.message || 'Failed to prepare QC Form',
        { id: loadingToast }
      );
    } finally {
      setQcFormLoading(null); // Reset loading state
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-slate-100 py-6 px-3">
      <div className="max-w-[1600px] mx-auto">
        {/* Header Section with Tabs */}
        <div className="bg-white rounded-2xl shadow-xl mb-6 border border-slate-200 overflow-hidden">
          <div className="p-6 pb-4">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 bg-blue-100 rounded-xl flex items-center justify-center">
                <UsersIcon className="w-6 h-6 text-blue-600" />
              </div>
              <div>
                <h2 className="text-2xl font-bold text-slate-800 tracking-tight cursor-default">Agent Files & QC Report</h2>
                <p className="text-slate-600 text-sm font-medium mt-1 cursor-default">View and manage agent files with QC forms</p>
              </div>
            </div>
          </div>

          <SubTabsBar
            equalWidth
            bordered={false}
            activeTab={activeTab}
            onChange={setActiveTab}
            tabs={[
              { id: 'agent_files', label: "Agent's Tracker File", icon: FileText },
              { id: 'rework_review', label: "Agent's Rework & Correction File", icon: RefreshCw },
              { id: 'qc_report', label: 'QC Report', icon: FileCheck, hidden: !isQA },
            ]}
          />

          {(activeTab === 'agent_files' || activeTab === 'rework_review') && (
            <div className="flex items-center justify-end gap-4 px-6 py-3 border-t border-slate-100">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-500">Work Date</span>
              <DateRangePicker
                startDate={globalDateFilter.startDate}
                endDate={globalDateFilter.endDate}
                onStartDateChange={handleGlobalStartDateChange}
                onEndDateChange={handleGlobalEndDateChange}
                onClear={handleResetGlobalFilters}
                label=""
                description=""
                showClearButton={true}
                noWrapper={true}
                fieldWidth="140px"
              />
            </div>
          )}
        </div>

        {/* Urgent pending QC — all agents, least time remaining first */}
        {activeTab === 'agent_files' && !loading && (
          <div className="bg-white rounded-2xl shadow-xl border border-red-100 mb-6 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-red-50 bg-gradient-to-r from-red-50 to-amber-50">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-red-100 flex items-center justify-center">
                  <Clock className="w-5 h-5 text-red-600" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-800">Urgent Files — do these first</h3>
                  <p className="text-xs font-medium text-slate-500">
                    Only files from Sep 2026 onward with ≤4 working hours left or overdue. Pre-September pending files are excluded.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-64">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    value={urgentSearch}
                    onChange={(e) => {
                      setUrgentSearch(e.target.value);
                      setShowAllUrgent(false);
                    }}
                    placeholder="Search agent, project, or task..."
                    className="w-full pl-9 pr-8 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-400"
                  />
                  {urgentSearch && (
                    <button
                      type="button"
                      onClick={() => setUrgentSearch("")}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-red-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <span className="text-xs font-bold text-red-700 bg-red-100 px-2.5 py-1 rounded-full">
                  {filteredUrgentFiles.filter((t) => t._overdue).length} overdue
                </span>
                <span className="text-xs font-semibold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-full">
                  {filteredUrgentFiles.length} urgent
                </span>
              </div>
            </div>
            {urgentPendingFiles.length === 0 ? (
              <div className="px-5 py-6 text-sm font-medium text-slate-500">
                No urgent pending files right now. Files appear here when they are overdue or have ≤4 working hours left on the QC SLA. Night files added after midnight get 48 working hours; others get 24.
              </div>
            ) : filteredUrgentFiles.length === 0 ? (
              <div className="px-5 py-6 text-sm font-medium text-slate-500">
                No urgent files match "{urgentSearch}".
              </div>
            ) : (
              <>
            <div className="overflow-x-auto max-h-[280px]">
              <table className="min-w-full text-sm">
                <thead className="sticky top-0 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-bold">Time left</th>
                    <th className="px-4 py-2.5 text-left font-bold">Agent</th>
                    <th className="px-4 py-2.5 text-left font-bold">Project</th>
                    <th className="px-4 py-2.5 text-left font-bold">Task</th>
                    <th className="px-4 py-2.5 text-left font-bold">Submitted</th>
                    <th className="px-4 py-2.5 text-center font-bold">File</th>
                    <th className="px-4 py-2.5 text-center font-bold">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleUrgentFiles.map((tracker) => {
                    const hours = tracker._hours;
                    const overdue = tracker._overdue;
                    const soon = !overdue && hours != null && hours < 4;
                    const timeClass = overdue
                      ? "text-red-700 font-bold"
                      : soon
                        ? "text-amber-700 font-bold"
                        : "text-slate-700 font-semibold";
                    const rowClass = overdue
                      ? "bg-red-50/80"
                      : soon
                        ? "bg-amber-50/60"
                        : "hover:bg-slate-50";
                    const projectName =
                      projectNameMap[String(tracker.project_id)] || tracker.project_name || "-";
                    const taskName =
                      taskNameMap[String(tracker.task_id)] || tracker.task_name || "-";
                    return (
                      <tr
                        key={tracker.tracker_id}
                        className={`border-t border-slate-100 cursor-pointer ${rowClass}`}
                        onClick={() => {
                          setSelectedGroupKey(taskGroupKey(tracker.project_id, tracker.task_id));
                        }}
                      >
                        <td className={`px-4 py-2.5 whitespace-nowrap ${timeClass}`}>
                          {formatSlaRemaining(hours, overdue)}
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-slate-800">
                          {tracker.user_name || "-"}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">{projectName}</td>
                        <td className="px-4 py-2.5 text-slate-600">{taskName}</td>
                        <td className="px-3 py-2.5 text-slate-500 text-xs align-top w-[7.5rem]">
                          {(() => {
                            const dateTime = formatISTDateTimeParts(
                              tracker.date_time || tracker.file_submitted_at
                            );
                            return (
                              <div>
                                <p className="leading-snug">{dateTime.date || tracker.date_time || "-"}</p>
                                {dateTime.time ? <p className="leading-snug">{dateTime.time}</p> : null}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          {tracker.tracker_file ? (
                            <a
                              href={tracker.tracker_file}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-blue-100 hover:bg-blue-200 text-blue-600 transition-colors"
                              title="Download File"
                            >
                              <Download className="w-4 h-4" />
                            </a>
                          ) : (
                            <span className="text-slate-400 text-xs">—</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedGroupKey(taskGroupKey(tracker.project_id, tracker.task_id));
                              handleQCForm(tracker);
                            }}
                            disabled={qcFormLoading === tracker.tracker_id}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-60"
                          >
                            {qcFormLoading === tracker.tracker_id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <FileCheck className="w-3.5 h-3.5" />
                            )}
                            QC Form
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {filteredUrgentFiles.length > 15 ? (
              <div className="border-t border-slate-100 px-5 py-2.5 text-center">
                <button
                  type="button"
                  onClick={() => setShowAllUrgent((v) => !v)}
                  className="text-xs font-bold text-blue-600 hover:text-blue-800"
                >
                  {showAllUrgent
                    ? "Show top 15 only"
                    : `View all ${filteredUrgentFiles.length} urgent files`}
                </button>
              </div>
            ) : null}
              </>
            )}
          </div>
        )}

        {/* Split View Layout - Agent Files */}
        {activeTab === 'agent_files' && (
          <>
        <div className="bg-white rounded-2xl shadow-xl border-2 border-slate-200 overflow-hidden" style={{ height: 'calc(100vh - 200px)', minHeight: '640px' }}>
          {loading || agentLoading ? (
            <div className="h-full flex flex-col items-center justify-center p-16">
              <div className="relative">
                <div className="w-20 h-20 border-4 border-blue-200 border-t-blue-600 rounded-full animate-spin"></div>
                <div className="absolute inset-0 flex items-center justify-center">
                  <UsersIcon className="w-8 h-8 text-blue-600 animate-pulse" />
                </div>
              </div>
              <p className="text-slate-700 font-bold text-lg mt-6">Loading files</p>
              <p className="text-slate-500 text-sm mt-2">Please wait while we fetch the information...</p>
            </div>
          ) : filteredTaskGroups.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center p-16">
              <div className="w-24 h-24 bg-gradient-to-br from-slate-100 to-slate-200 rounded-3xl flex items-center justify-center mb-6 shadow-inner">
                <FolderOpen className="w-12 h-12 text-slate-400" />
              </div>
              <h3 className="text-xl font-bold text-slate-800 mb-3">
                {searchQuery ? 'No Tasks Found' : 'No Tracker Files'}
              </h3>
              <p className="text-slate-600 text-sm max-w-md mb-6 text-center">
                {searchQuery 
                  ? `We couldn't find any agent, project, or task matching "${searchQuery}". Try adjusting your search.`
                  : 'No pending tracker files for the selected date range.'
                }
              </p>
              {searchQuery && (
                <button
                  onClick={handleClearSearch}
                  className="inline-flex items-center gap-2 px-6 py-3 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-bold text-sm rounded-xl shadow-md hover:shadow-xl transition-all duration-300"
                >
                  <X className="w-4 h-4" />
                  Clear Search
                </button>
              )}
            </div>
          ) : (
            <div className="flex h-full">
              {/* Left Sidebar - Agent List */}
              <div className="w-[22rem] shrink-0 border-r-2 border-slate-200 bg-gradient-to-b from-slate-50 to-white flex flex-col">
                {/* Sidebar Header */}
                <div className="px-5 py-4 border-b-2 border-slate-200 bg-gradient-to-r from-blue-600 to-indigo-600">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-white/20 rounded-xl flex items-center justify-center backdrop-blur-sm">
                      <UsersIcon className="w-5 h-5 text-white" />
                    </div>
                    <div>
                      <h3 className="text-white font-bold text-base">Projects / Tasks</h3>
                      <p className="text-blue-100 text-xs font-medium">{filteredTaskGroups.length} tasks</p>
                    </div>
                  </div>
                </div>

                {/* Search Section */}
                <div className="p-3 border-b-2 border-slate-200 bg-white">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-blue-600 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => handleSearchChange(e.target.value)}
                      placeholder="Search agent, project, or task..."
                      className="w-full pl-10 pr-9 py-2.5 text-sm font-medium border-2 border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-slate-50 hover:bg-white transition-all placeholder:text-slate-400"
                    />
                    {searchQuery && (
                      <button
                        onClick={handleClearSearch}
                        className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 bg-slate-200 hover:bg-red-100 text-slate-600 hover:text-red-600 rounded-md transition-all flex items-center justify-center group"
                      >
                        <X className="w-3.5 h-3.5 group-hover:rotate-90 transition-transform duration-300" />
                      </button>
                    )}
                  </div>
                  {searchQuery && (
                    <div className="mt-2 flex items-center justify-center gap-2 bg-gradient-to-r from-blue-600 to-indigo-600 text-white px-3 py-1.5 rounded-lg shadow-sm">
                      <div className="w-1.5 h-1.5 bg-white rounded-full animate-pulse"></div>
                      <span className="font-bold text-xs">
                        {filteredTaskGroups.length} result{filteredTaskGroups.length !== 1 ? 's' : ''}
                      </span>
                    </div>
                  )}
                </div>

                {/* Project / Task list */}
                <div className="flex-1 overflow-y-auto p-3 space-y-2">
                  {filteredTaskGroups.map((group) => {
                    const query = searchQuery.trim().toLowerCase();
                    const trackers = (fileGroups[group.id] || []).filter((file) => fileMatchesSearch(file, query));
                    const isSelected = selectedGroupKey === group.id;
                    
                    return (
                      <button
                        key={group.id}
                        onClick={() => {
                          setSelectedGroupKey(group.id);
                        }}
                        disabled={agentLoading}
                        className={`w-full text-left p-3 rounded-xl transition-all duration-300 border-2 relative ${
                          isSelected
                            ? 'bg-white border-blue-600 shadow-md'
                            : 'bg-white border-slate-200 hover:border-blue-300 hover:shadow-md'
                        } ${agentLoading ? 'opacity-70 cursor-not-allowed' : ''}`}
                      >
                        {isSelected && (
                          <div className="absolute left-0 top-0 bottom-0 w-1 bg-gradient-to-b from-blue-600 to-indigo-600"></div>
                        )}
                        
                        <div className="flex items-center gap-3">
                          <div className={`w-12 h-12 rounded-xl flex items-center justify-center transition-all shadow-sm bg-gradient-to-br from-blue-100 to-indigo-100`}>
                            <FolderOpen className="w-6 h-6 text-blue-600" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-start gap-1.5 mb-1">
                              <h4 className="font-bold text-sm text-slate-900 break-all leading-snug flex-1 min-w-0">
                                {group.task_name}
                              </h4>
                              {isSelected && (
                                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-sm shrink-0">
                                  <Check className="w-3 h-3" />
                                  <span className="text-xs font-bold">Selected</span>
                                </div>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 break-all mb-1">{group.project_name}</p>
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-blue-100 text-blue-700">
                              <FileText className="w-3 h-3" />
                              <span>{trackers.length} file{trackers.length !== 1 ? 's' : ''}</span>
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right Panel - Agent Details */}
              <div className="flex-1 min-w-0 flex flex-col bg-gradient-to-br from-slate-50 to-blue-50/30">
                {agentLoading ? (
                  <div className="h-full flex items-center justify-center">
                    <div className="text-center">
                      <Loader2 className="w-12 h-12 text-blue-600 animate-spin mx-auto mb-4" />
                      <p className="text-slate-700 font-bold text-lg">Loading files...</p>
                      <p className="text-slate-500 text-sm mt-2">Please wait</p>
                    </div>
                  </div>
                ) : selectedGroupKey ? (() => {
                  const trackers = selectedTaskFiles;
                  
                  return (
                    <>
                      {/* Header */}
                      <div className="px-6 py-5 border-b-2 border-slate-200 bg-white">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-4">
                            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center shadow-lg">
                              <FolderOpen className="w-7 h-7 text-white" />
                            </div>
                            <div className="min-w-0">
                              <h2 className="text-xl font-bold text-slate-900 break-all leading-snug">{selectedTaskGroup?.task_name || "Task"}</h2>
                              <p className="text-sm text-slate-500 break-all">{selectedTaskGroup?.project_name}</p>
                              <div className="flex items-center gap-2 mt-1">
                                <span className="px-2 py-0.5 rounded text-xs font-bold bg-blue-100 text-blue-700">
                                  {trackers.length} file{trackers.length !== 1 ? 's' : ''}
                                </span>
                                {trackers.length > 0 && (
                                  <span className="text-xs text-slate-500 font-medium bg-slate-100 px-2 py-0.5 rounded">
                                    {globalDateFilter.startDate === globalDateFilter.endDate
                                      ? format(new Date(globalDateFilter.startDate), 'dd MMM yyyy')
                                      : `${format(new Date(globalDateFilter.startDate), 'dd MMM')} - ${format(new Date(globalDateFilter.endDate), 'dd MMM yyyy')}`
                                    }
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>



                      {/* Files Table */}
                      <div className="flex-1 overflow-y-auto p-6">
                        {trackers.length > 0 ? (
                          <div className="bg-white rounded-xl shadow-lg border border-slate-200 overflow-x-auto">
                            <table className="w-full min-w-[720px] text-sm">
                              <thead className="bg-gradient-to-r from-blue-600 to-indigo-600 text-white">
                                <tr>
                                  <th className="px-3 py-3 text-left font-semibold w-[7.5rem]">Date & Time</th>
                                  <th className="px-3 py-3 text-left font-semibold whitespace-nowrap">Agent</th>
                                  <th className="px-3 py-3 text-left font-semibold min-w-[200px]">Project / Task</th>
                                  <th className="px-3 py-3 text-center font-semibold">File</th>
                                  <th className="px-3 py-3 text-center font-semibold">Action</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {trackerPagination.pagedItems.map((tracker, index) => {
                                  const formatDateTime = (dateTimeStr) => {
                                    if (!dateTimeStr) return { date: '—', time: '' };
                                    return formatISTDateTimeParts(dateTimeStr);
                                  };

                                  const dateTime = formatDateTime(tracker.date_time || tracker.tracker_datetime);

                                  return (
                                    <tr key={tracker.tracker_id || index} className="hover:bg-slate-50">
                                      <td className="px-3 py-3 text-slate-600 align-top w-[7.5rem]">
                                        <div>
                                          <p className="font-medium leading-snug">{dateTime.date}</p>
                                          {dateTime.time ? <p className="text-xs text-slate-500 leading-snug">{dateTime.time}</p> : null}
                                        </div>
                                      </td>
                                      <td className="px-3 py-3 font-medium text-slate-800 whitespace-nowrap align-top">
                                        {tracker.user_name || tracker.agent_name || "—"}
                                      </td>
                                      <td className="px-3 py-3 align-top max-w-[260px]">
                                        <div>
                                          <p className="font-medium text-slate-800 break-all leading-snug">{tracker.project_name || '—'}</p>
                                          <p className="text-xs text-slate-500 break-all leading-snug">{tracker.task_name || '—'}</p>
                                        </div>
                                      </td>
                                      <td className="px-4 py-3 text-center">
                                        {tracker.tracker_file ? (
                                          <a
                                            href={tracker.tracker_file}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-blue-100 hover:bg-blue-200 text-blue-600 transition-colors"
                                            title="Download File"
                                          >
                                            <Download className="w-4 h-4" />
                                          </a>
                                        ) : (
                                          <span className="text-slate-400 text-xs">—</span>
                                        )}
                                      </td>
                                      <td className="px-4 py-3 text-center">
                                        <button
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleQCForm(tracker);
                                          }}
                                          disabled={qcFormLoading === tracker.tracker_id}
                                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-green-600 hover:bg-green-700 disabled:bg-slate-400 text-white text-xs font-semibold transition-colors"
                                        >
                                          {qcFormLoading === tracker.tracker_id ? (
                                            <>
                                              <Loader2 className="w-3 h-3 animate-spin" />
                                              Loading
                                            </>
                                          ) : (
                                            <>
                                              <FileCheck className="w-3 h-3" />
                                              QC Form
                                            </>
                                          )}
                                        </button>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                            <TablePaginationBar {...trackerPagination} itemLabel="files" />
                          </div>
                        ) : (
                          <div className="bg-white rounded-2xl border-2 border-dashed border-slate-300 p-12 text-center">
                            <FileText className="w-12 h-12 text-slate-400 mx-auto mb-3" />
                            <h3 className="text-lg font-bold text-slate-700">No Files Found</h3>
                            <p className="text-sm text-slate-500">No tracker files available for this task in the selected date range.</p>
                          </div>
                        )}
                      </div>
                    </>
                  );
                })() : (
                  <div className="h-full flex items-center justify-center p-16">
                    <div className="text-center">
                      <div className="w-24 h-24 bg-gradient-to-br from-blue-100 to-indigo-100 rounded-3xl flex items-center justify-center mx-auto mb-4 shadow-lg">
                        <UsersIcon className="w-12 h-12 text-blue-600" />
                      </div>
                      <h3 className="text-xl font-bold text-slate-800 mb-2">Select a task</h3>
                      <p className="text-slate-600 text-sm">Choose a project/task from the sidebar to view files</p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
        </>
        )}

        {/* QC Form Report Tab */}
        {activeTab === 'qc_report' && (
          <QAAgentQCFormReport />
        )}

        {/* Rework & Correction Review Tab */}
        {activeTab === 'rework_review' && (
          <>
        <div className="bg-white rounded-2xl shadow-xl border-2 border-slate-200 overflow-hidden" style={{ height: 'calc(100vh - 200px)', minHeight: '640px' }}>
          {loading || agentLoading ? (
            <div className="h-full flex flex-col items-center justify-center p-16">
              <div className="relative">
                <div className="w-20 h-20 border-4 border-blue-200 border-t-blue-600 rounded-full animate-spin"></div>
                <div className="absolute inset-0 flex items-center justify-center">
                  <UsersIcon className="w-8 h-8 text-blue-600 animate-pulse" />
                </div>
              </div>
              <p className="text-slate-700 font-bold text-lg mt-6">Loading files</p>
              <p className="text-slate-500 text-sm mt-2">Please wait while we fetch the information...</p>
            </div>
          ) : filteredTaskGroups.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center p-16">
              <div className="w-24 h-24 bg-gradient-to-br from-slate-100 to-slate-200 rounded-3xl flex items-center justify-center mb-6 shadow-inner">
                <FolderOpen className="w-12 h-12 text-slate-400" />
              </div>
              <h3 className="text-xl font-bold text-slate-800 mb-3">
                {searchQuery ? 'No Tasks Found' : 'No Rework / Correction Files'}
              </h3>
              <p className="text-slate-600 text-sm max-w-md mb-6 text-center">
                {searchQuery 
                  ? `We couldn't find any agent, project, or task matching "${searchQuery}". Try adjusting your search.`
                  : 'No pending rework or correction files for the selected date range.'
                }
              </p>
              {searchQuery && (
                <button
                  onClick={handleClearSearch}
                  className="inline-flex items-center gap-2 px-6 py-3 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-bold text-sm rounded-xl shadow-md hover:shadow-xl transition-all duration-300"
                >
                  <X className="w-4 h-4" />
                  Clear Search
                </button>
              )}
            </div>
          ) : (
            <div className="flex h-full">
              {/* Left Sidebar - Agent List */}
              <div className="w-[22rem] shrink-0 border-r-2 border-slate-200 bg-gradient-to-b from-slate-50 to-white flex flex-col">
                {/* Sidebar Header */}
                <div className="px-5 py-4 border-b-2 border-slate-200 bg-gradient-to-r from-blue-600 to-indigo-600">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-white/20 rounded-xl flex items-center justify-center backdrop-blur-sm">
                      <UsersIcon className="w-5 h-5 text-white" />
                    </div>
                    <div>
                      <h3 className="text-white font-bold text-base">Projects / Tasks</h3>
                      <p className="text-blue-100 text-xs font-medium">{filteredTaskGroups.length} tasks</p>
                    </div>
                  </div>
                </div>

                {/* Search Section */}
                <div className="p-3 border-b-2 border-slate-200 bg-white">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-blue-600 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => handleSearchChange(e.target.value)}
                      placeholder="Search agent, QA, project, or task..."
                      className="w-full pl-10 pr-9 py-2.5 text-sm font-medium border-2 border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-slate-50 hover:bg-white transition-all placeholder:text-slate-400"
                    />
                    {searchQuery && (
                      <button
                        onClick={handleClearSearch}
                        className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 bg-slate-200 hover:bg-red-100 text-slate-600 hover:text-red-600 rounded-md transition-all flex items-center justify-center group"
                      >
                        <X className="w-3.5 h-3.5 group-hover:rotate-90 transition-transform duration-300" />
                      </button>
                    )}
                  </div>
                  {searchQuery && (
                    <div className="mt-2 flex items-center justify-center gap-2 bg-gradient-to-r from-blue-600 to-indigo-600 text-white px-3 py-1.5 rounded-lg shadow-sm">
                      <div className="w-1.5 h-1.5 bg-white rounded-full animate-pulse"></div>
                      <span className="font-bold text-xs">
                        {filteredTaskGroups.length} result{filteredTaskGroups.length !== 1 ? 's' : ''}
                      </span>
                    </div>
                  )}
                </div>

                {/* Project / Task list */}
                <div className="flex-1 overflow-y-auto p-3 space-y-2">
                  {filteredTaskGroups.map((group) => {
                    const query = searchQuery.trim().toLowerCase();
                    const trackers = (fileGroups[group.id] || []).filter((file) => fileMatchesSearch(file, query));
                    const isSelected = selectedGroupKey === group.id;
                    
                    return (
                      <button
                        key={group.id}
                        onClick={() => {
                          setSelectedGroupKey(group.id);
                        }}
                        disabled={agentLoading}
                        className={`w-full text-left p-3 rounded-xl transition-all duration-300 border-2 relative ${
                          isSelected
                            ? 'bg-white border-blue-600 shadow-md'
                            : 'bg-white border-slate-200 hover:border-blue-300 hover:shadow-md'
                        } ${agentLoading ? 'opacity-70 cursor-not-allowed' : ''}`}
                      >
                        {isSelected && (
                          <div className="absolute left-0 top-0 bottom-0 w-1 bg-gradient-to-b from-blue-600 to-indigo-600"></div>
                        )}
                        
                        <div className="flex items-center gap-3">
                          <div className={`w-12 h-12 rounded-xl flex items-center justify-center transition-all shadow-sm bg-gradient-to-br from-blue-100 to-indigo-100`}>
                            <FolderOpen className="w-6 h-6 text-blue-600" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-start gap-1.5 mb-1">
                              <h4 className="font-bold text-sm text-slate-900 break-all leading-snug flex-1 min-w-0">
                                {group.task_name}
                              </h4>
                              {isSelected && (
                                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-sm shrink-0">
                                  <Check className="w-3 h-3" />
                                  <span className="text-xs font-bold">Selected</span>
                                </div>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 break-all mb-1">{group.project_name}</p>
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-blue-100 text-blue-700">
                              <FileText className="w-3 h-3" />
                              <span>{trackers.length} file{trackers.length !== 1 ? 's' : ''}</span>
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right Panel - Agent Details */}
              <div className="flex-1 min-w-0 flex flex-col bg-gradient-to-br from-slate-50 to-blue-50/30">
                {agentLoading ? (
                  <div className="h-full flex items-center justify-center">
                    <div className="text-center">
                      <Loader2 className="w-12 h-12 text-blue-600 animate-spin mx-auto mb-4" />
                      <p className="text-slate-700 font-bold text-lg">Loading Pending QC Files...</p>
                      <p className="text-slate-500 text-sm mt-2">Please wait</p>
                    </div>
                  </div>
                ) : selectedGroupKey ? (() => {
                  const trackers = selectedTaskFiles;
                  
                  return (
                    <>
                      {/* Header */}
                      <div className="px-6 py-5 border-b-2 border-slate-200 bg-white">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-4">
                            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center shadow-lg">
                              <FolderOpen className="w-7 h-7 text-white" />
                            </div>
                            <div className="min-w-0">
                              <h2 className="text-xl font-bold text-slate-900 break-all leading-snug">{selectedTaskGroup?.task_name || "Task"}</h2>
                              <p className="text-sm text-slate-500 break-all">{selectedTaskGroup?.project_name}</p>
                              <div className="flex items-center gap-2 mt-1">
                                <span className="px-2 py-0.5 rounded text-xs font-bold bg-blue-100 text-blue-700">
                                  {trackers.length} pending file{trackers.length !== 1 ? 's' : ''}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>



                      {/* Pending Files Table */}
                      <div className="flex-1 overflow-y-auto p-6">
                        {trackers.length > 0 ? (
                          <PendingQCFilesTable 
                            trackers={trackers}
                            handleQCForm={handleQCForm}
                            qcFormLoading={qcFormLoading}
                            handleSaveStatus={handleSaveStatus}
                            savingStatus={savingStatus}
                            correctionStatus={correctionStatus}
                            setCorrectionStatus={setCorrectionStatus}
                            user={user}
                            selectedGroupKey={selectedGroupKey}
                          />
                        ) : (
                          <div className="bg-white rounded-2xl border-2 border-dashed border-slate-300 p-12 text-center">
                            <FileText className="w-12 h-12 text-slate-400 mx-auto mb-3" />
                            <h3 className="text-lg font-bold text-slate-700">No Pending Files</h3>
                            <p className="text-sm text-slate-500">No pending rework or correction files for this task.</p>
                          </div>
                        )}
                      </div>
                    </>
                  );
                })() : (
                  <div className="h-full flex items-center justify-center p-16">
                    <div className="text-center">
                      <div className="w-24 h-24 bg-gradient-to-br from-blue-100 to-indigo-100 rounded-3xl flex items-center justify-center mx-auto mb-4 shadow-lg">
                        <UsersIcon className="w-12 h-12 text-blue-600" />
                      </div>
                      <h3 className="text-xl font-bold text-slate-800 mb-2">Select a task</h3>
                      <p className="text-slate-600 text-sm">Choose a project/task from the sidebar to view pending files</p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
        </>
        )}

        {/* QC Dashboard Tab */}
        {activeTab === 'qc_dashboard' && (
          <QAAgentQCDashboard />
        )}

        {/* Loader spinner style */}
        <style>{`
          .loader {
            border: 4px solid #e0e7ef;
            border-top: 4px solid #2563eb;
            border-radius: 50%;
            width: 36px;
            height: 36px;
            animation: spin 1s linear infinite;
          }
          @keyframes spin {
            0% { transform: rotate(0deg); }
            100% { transform: rotate(360deg); }
          }
        `}</style>
      </div>
    </div>
  );
}

export default QAAgentList;
