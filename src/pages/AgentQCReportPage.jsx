/**
 * File: AgentQCReportPage.jsx
 * Description: Agent's QC Report page - simplified table view
 */
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { toast } from 'react-hot-toast';
import {
  FileCheck,
  Upload,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Download,
  Clock,
  X,
  AlertTriangle,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Search,
  Play
} from 'lucide-react';
import LoadingSpinner from '../components/common/LoadingSpinner';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';
import nodeApi from '../services/nodeApi';
import { DateRangePicker } from '../components/common/CustomCalendar';
import { formatISTDateTimeParts } from "../utils/dateTimeIST";
import { getErrorIdentity, enrichErrorListFromFile } from "../utils/qcErrorIdentity";

const formatElapsed = (clockInAt, nowMs = Date.now()) => {
  if (!clockInAt) return '00:00:00';
  const raw = String(clockInAt).replace('T', ' ').slice(0, 19);
  const start = new Date(raw.includes('Z') || raw.includes('+') ? raw : `${raw.replace(' ', 'T')}+05:30`).getTime();
  if (Number.isNaN(start)) return '00:00:00';
  const secs = Math.max(0, Math.floor((nowMs - start) / 1000));
  const h = String(Math.floor(secs / 3600)).padStart(2, '0');
  const m = String(Math.floor((secs % 3600) / 60)).padStart(2, '0');
  const s = String(secs % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
};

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

const cycleQcDate = (item) => {
  if (!item) return null;
  if (item.type === "correction") {
    const done =
      String(item.correction_file_qc_status || "").toLowerCase() === "completed" ||
      (item.correction_qc_score != null && item.correction_qc_score !== "");
    return done ? item.updated_at : null;
  }
  const done =
    String(item.rework_file_qc_status || "").toLowerCase() === "completed" ||
    (item.score != null && item.score !== "");
  return done ? item.updated_at : null;
};

const AgentQCReportPage = () => {
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);
  const [qcRecords, setQcRecords] = useState([]);
  const [expandedRow, setExpandedRow] = useState(null);
  const [errorModal, setErrorModal] = useState({ open: false, errors: [], title: '' });
  const [uploadModal, setUploadModal] = useState({ open: false, record: null, type: '', historyItem: null });
  const [uploadFile, setUploadFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [reworkClock, setReworkClock] = useState(null);
  const [clockBusy, setClockBusy] = useState(false);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const autoOpenedRef = useRef(false);
  
  // Filter states
  const [dateRange, setDateRange] = useState({ start: '', end: '' });
  const [searchQuery, setSearchQuery] = useState('');

  const loadReworkClock = async () => {
    if (!user?.user_id) return null;
    try {
      const res = await api.post('/rework/clock/status', { logged_in_user_id: user.user_id });
      const session = res.data?.data?.session || null;
      setReworkClock(session);
      return session;
    } catch (error) {
      console.error('[AgentQCReport] Rework clock status failed:', error);
      return null;
    }
  };

  const buildHistoryItemForSession = (record, session) => {
    if (!record || !session) return null;
    const list = session.work_type === 'correction' ? record.qc_correction : record.qc_rework;
    const hist = (list || []).find((h) =>
      Number(session.work_type === 'correction' ? h.qc_correction_id : h.qc_rework_id) ===
      Number(session.history_id)
    );
    if (!hist) return null;
    return {
      ...hist,
      type: session.work_type,
      attempt: hist.rework_count || hist.correction_count,
      errors: hist.rework_error_list || hist.correction_error_list,
      work_file: hist.rework_sample_file || hist.qc_file_path || record.qc_file_path,
    };
  };

  const openModalFromReworkSession = (session, records) => {
    if (!session?.is_clocked_in || !records?.length) return false;
    const match = records.find((r) => Number(r.id) === Number(session.qc_record_id));
    if (!match) return false;
    const historyItem = buildHistoryItemForSession(match, session);
    if (!historyItem) return false;
    setExpandedRow(match.id);
    setUploadFile(null);
    setUploadModal({
      open: true,
      record: match,
      type: session.work_type,
      historyItem,
    });
    return true;
  };

  useEffect(() => {
    loadReworkClock();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.user_id]);

  useEffect(() => {
    if (!reworkClock?.is_clocked_in) return undefined;
    const timer = setInterval(() => setClockNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [reworkClock?.is_clocked_in, reworkClock?.clock_in_at]);

  // Fetch QC history from API
  const fetchQCHistory = async () => {
    if (!user?.user_id) return;
    
    try {
      setLoading(true);
      const response = await api.post('qc_history_user/view_qc_history_user_based', {
        logged_in_user_id: user.user_id
      });

      if (response.data?.status === 200 && response.data?.data?.records) {
        setQcRecords(response.data.data.records);
      } else {
        toast.error('Failed to fetch QC history');
      }
    } catch (error) {
      console.error('Error fetching QC history:', error);
      toast.error('Failed to fetch QC history');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchQCHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.user_id]);

  // After refresh/login: reopen the rework/correction work modal while clocked in
  useEffect(() => {
    if (autoOpenedRef.current) return;
    if (!reworkClock?.is_clocked_in) return;
    if (!qcRecords.length) return;
    if (uploadModal.open) {
      autoOpenedRef.current = true;
      return;
    }
    if (openModalFromReworkSession(reworkClock, qcRecords)) {
      autoOpenedRef.current = true;
      try {
        sessionStorage.removeItem('rework_clock_auto_open');
      } catch {
        /* ignore */
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reworkClock, qcRecords, uploadModal.open]);

  const formatDate = (dateString) => {
    if (!dateString) return { date: 'N/A', time: '' };
    return formatISTDateTimeParts(dateString);
  };

  const formatDateTime = (dateString) => {
    if (!dateString) return { date: '—', time: '' };
    return formatISTDateTimeParts(dateString);
  };

  const parseErrors = (errors) => {
    if (!errors) return [];
    if (typeof errors === 'string') {
      try { return JSON.parse(errors); } catch { return []; }
    }
    return Array.isArray(errors) ? errors : [];
  };

  const getStatusInfo = (record) => {
    const score = record.qc_score;
    const status = record.status;
    const qcStatus = record.qc_status;
    const hasCorrection = record.qc_correction?.length > 0;
    const lastCorrection = record.qc_correction?.[record.qc_correction.length - 1];
    const hasRework = record.qc_rework?.length > 0;
    const lastRework = record.qc_rework?.[record.qc_rework.length - 1];
    const hasReworkInProgress = lastRework && (lastRework.rework_status === 'rework' || lastRework.rework_file_qc_status === 'pending');
    const hasCorrectionInProgress = lastCorrection && (lastCorrection.correction_status === 'correction' || lastCorrection.correction_file_qc_status === 'pending');

    if (status === 'regular' || score === 100) {
      return {
        badge: <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold bg-green-100 text-green-700"><CheckCircle2 className="w-3 h-3" /> Passed</span>,
        message: 'Congratulations! Your file has successfully passed quality check.',
        canUpload: false
      };
    }
    if (status === 'correction') {
      return {
        badge: hasCorrectionInProgress
          ? <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold bg-blue-100 text-blue-700"><Clock className="w-3 h-3" /> Under Review</span>
          : <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold bg-yellow-100 text-yellow-700"><AlertCircle className="w-3 h-3" /> Correction</span>,
        message: hasCorrectionInProgress
          ? 'Your correction file is under review by QA team.'
          : '',
        canUpload: !hasCorrectionInProgress,
        uploadType: 'correction'
      };
    }
    if (status === 'rework') {
      return {
        badge: hasReworkInProgress
          ? <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold bg-blue-100 text-blue-700"><Clock className="w-3 h-3" /> Under Review</span>
          : <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold bg-red-100 text-red-700"><XCircle className="w-3 h-3" /> Rework</span>,
        message: hasReworkInProgress
          ? 'Your rework file is under review by QA team.'
          : 'Please fix all errors and upload the reworked file.',
        canUpload: !hasReworkInProgress,
        uploadType: 'rework'
      };
    }
    return { badge: <span className="text-xs text-slate-500">—</span>, message: '', canUpload: false };
  };

  const getScoreClass = (score) => {
    if (score === null || score === undefined) return 'text-slate-400';
    if (score === 100) return 'text-green-600 font-bold';
    if (score >= 95) return 'text-yellow-600 font-bold';
    return 'text-red-600 font-bold';
  };

  const latestCycleCount = (rows, key) =>
    (rows || []).reduce((max, row) => Math.max(max, Number(row?.[key]) || 0), 0);

  const withCycleNumber = (label, count) => (count ? `${label} #${count}` : label);

  const getQCStatusBadge = (qcStatus) => {
    if (qcStatus === 'completed') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold bg-green-100 text-green-700">
          <CheckCircle2 className="w-3 h-3" /> Completed
        </span>
      );
    } else if (qcStatus === 'pending') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold bg-blue-100 text-blue-700">
          <Clock className="w-3 h-3" /> Pending
        </span>
      );
    } else if (qcStatus === 'correction') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold bg-yellow-100 text-yellow-700">
          <AlertCircle className="w-3 h-3" /> Correction
        </span>
      );
    } else if (qcStatus === 'rework') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold bg-red-100 text-red-700">
          <XCircle className="w-3 h-3" /> Rework
        </span>
      );
    }
    return <span className="text-xs text-slate-500">{qcStatus || '—'}</span>;
  };

  const getTypeBadge = (type, count) => {
    if (type === 'rework') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold bg-red-100 text-red-700">
          <XCircle className="w-3 h-3" /> {withCycleNumber('Rework', count)}
        </span>
      );
    } else if (type === 'correction') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold bg-yellow-100 text-yellow-700">
          <AlertCircle className="w-3 h-3" /> {withCycleNumber('Correction', count)}
        </span>
      );
    }
    return <span className="text-xs text-slate-500">—</span>;
  };

  const getStatusBadge = (status, count) => {
    if (status === 'regular' || status === 'completed') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold bg-green-100 text-green-700">
          <CheckCircle2 className="w-3 h-3" /> {status === 'completed' ? 'Completed' : 'Regular'}
        </span>
      );
    } else if (status === 'correction') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold bg-yellow-100 text-yellow-700">
          <AlertCircle className="w-3 h-3" /> {withCycleNumber('Correction', count)}
        </span>
      );
    } else if (status === 'rework') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold bg-red-100 text-red-700">
          <XCircle className="w-3 h-3" /> {withCycleNumber('Rework', count)}
        </span>
      );
    }
    return <span className="text-xs text-slate-500">—</span>;
  };

  const openErrorModal = (errors, projectTask, fileUrls) => {
    const parsed = parseErrors(errors);
    setErrorModal({ open: true, errors: parsed, title: `${projectTask} - Errors` });
    enrichErrorListFromFile(parsed, fileUrls).then((enriched) => {
      setErrorModal((prev) => (prev.open ? { ...prev, errors: enriched } : prev));
    });
  };

  const openUploadModal = async (record, type, historyItem = null) => {
    setUploadModal({ open: true, record, type, historyItem });
    setUploadFile(null);
    await loadReworkClock();
  };

  const historyIdForItem = (type, historyItem) => {
    if (!historyItem) return null;
    if (type === 'rework') return historyItem.qc_rework_id || historyItem.history_id || null;
    return historyItem.qc_correction_id || historyItem.history_id || null;
  };

  const isClockedOnModalItem = () => {
    if (!reworkClock?.is_clocked_in || !uploadModal.open) return false;
    const histId = historyIdForItem(uploadModal.type, uploadModal.historyItem);
    const qcId = uploadModal.historyItem?.qc_record_id || uploadModal.record?.id;
    return (
      String(reworkClock.work_type) === String(uploadModal.type) &&
      Number(reworkClock.qc_record_id) === Number(qcId) &&
      Number(reworkClock.history_id) === Number(histId)
    );
  };

  const handleReworkClockIn = async () => {
    if (!uploadModal.record || !uploadModal.historyItem || !user?.user_id) return;
    const qcId = uploadModal.historyItem.qc_record_id || uploadModal.record.id;
    const historyId = historyIdForItem(uploadModal.type, uploadModal.historyItem);
    if (!qcId || !historyId) {
      toast.error('Could not find this rework/correction cycle');
      return;
    }
    setClockBusy(true);
    try {
      const res = await api.post('/rework/clock/in', {
        logged_in_user_id: user.user_id,
        qc_record_id: Number(qcId),
        history_id: Number(historyId),
        type: uploadModal.type,
      });
      setReworkClock(res.data?.data?.session || null);
      setClockNow(Date.now());
      toast.success(`Clocked in for ${uploadModal.type}`);
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Could not clock in for rework/correction');
    } finally {
      setClockBusy(false);
    }
  };

  /** QC-marked sample file the agent must fix (same file managers see with errors). */
  const resolveWorkFile = (record, historyItem) => {
    if (!record && !historyItem) return null;
    return (
      historyItem?.rework_sample_file ||
      historyItem?.qc_file_path ||
      record?.qc_file_path ||
      record?.whole_file_path ||
      null
    );
  };

  /** Errors for this cycle — fall back to parent QC errors when the open cycle has none yet. */
  const resolveWorkErrors = (record, historyItem) => {
    const fromItem = parseErrors(historyItem?.errors || historyItem?.rework_error_list || historyItem?.correction_error_list);
    if (fromItem.length > 0) return fromItem;
    return parseErrors(record?.error_list);
  };

  const closeUploadModal = () => {
    // Closing the popup does not end the clock — session stays locked like production.
    setUploadModal({ open: false, record: null, type: '', historyItem: null });
    setUploadFile(null);
  };


  // Filter QC records based on date range and search query (project/task)
  const filteredRecords = useMemo(() => {
    let filtered = [...qcRecords];

    // Filter by date range
    if (dateRange.start || dateRange.end) {
      filtered = filtered.filter(record => {
        const submissionDate = record.date_of_file_submission ? new Date(record.date_of_file_submission) : null;
        if (!submissionDate) return false;

        const startDate = dateRange.start ? new Date(dateRange.start) : null;
        const endDate = dateRange.end ? new Date(dateRange.end) : null;

        if (startDate && submissionDate < startDate) return false;
        if (endDate) {
          const endDateTime = new Date(endDate);
          endDateTime.setHours(23, 59, 59, 999);
          if (submissionDate > endDateTime) return false;
        }
        return true;
      });
    }

    // Filter by project name or task name (unified search)
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      filtered = filtered.filter(record => 
        record.project_name?.toLowerCase().includes(query) ||
        record.task_name?.toLowerCase().includes(query)
      );
    }

    return filtered;
  }, [qcRecords, dateRange, searchQuery]);

  // Clear all filters
  const handleClearFilters = () => {
    setDateRange({ start: '', end: '' });
    setSearchQuery('');
  };

  const handleFileUpload = async () => {
    if (!uploadFile || !uploadModal.record) {
      toast.error('Please select a file first');
      return;
    }

    if (!uploadModal.historyItem) {
      toast.error('History item not found');
      return;
    }

    if (!isClockedOnModalItem()) {
      toast.error('Clock in on this rework/correction before uploading');
      return;
    }

    try {
      setUploading(true);
      
      // Get qcId from historyItem based on type
      let qcId;
      if (uploadModal.type === 'rework') {
        qcId = uploadModal.historyItem.qc_record_id;
      } else if (uploadModal.type === 'correction') {
        qcId = uploadModal.historyItem.qc_record_id;
      }

      if (!qcId) {
        toast.error('QC record ID not found');
        setUploading(false);
        return;
      }

      // Create FormData for file upload
      const formData = new FormData();
      formData.append('qcId', qcId);
      formData.append('type', uploadModal.type); // 'rework' or 'correction'
      formData.append('file', uploadFile);
      formData.append('logged_in_user_id', user.user_id);

      // Call the upload API
      const response = await nodeApi.post('qc-records/agent-upload', formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      });

      if (response.data?.status === 200 || response.data?.success) {
        const { type } = uploadModal;
        let durationNote = '';
        try {
          const done = await api.post('/rework/clock/complete', {
            logged_in_user_id: user.user_id,
          });
          setReworkClock(null);
          if (done.data?.data?.duration_label) {
            durationNote = ` · ${done.data.data.duration_label}`;
          }
        } catch (clockErr) {
          console.error('[AgentQCReport] Rework clock complete failed:', clockErr);
        }
        toast.success(
          `${type === 'rework' ? 'Rework' : 'Correction'} file uploaded successfully!${durationNote}`
        );

        // Refresh data
        await fetchQCHistory();

        setUploadModal({ open: false, record: null, type: '', historyItem: null });
        setUploadFile(null);
      } else {
        toast.error(response.data?.message || 'Failed to upload file');
      }
    } catch (error) {
      console.error('Upload error:', error);
      toast.error(error.response?.data?.message || 'Failed to upload file');
    } finally {
      setUploading(false);
    }
  };

  if (loading) {
    return <div className="flex items-center justify-center h-64"><LoadingSpinner /></div>;
  }

  return (
    <div className="space-y-4">
      {reworkClock?.is_clocked_in && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-lg border border-emerald-200 bg-emerald-50">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-emerald-900">
              {reworkClock.label || 'Rework'} clock in progress
              {reworkClock.project_name ? ` · ${reworkClock.project_name}` : ''}
              {reworkClock.task_name ? ` / ${reworkClock.task_name}` : ''}
            </p>
            <p className="text-xs text-emerald-800 mt-0.5">
              Timer {formatElapsed(reworkClock.clock_in_at, clockNow)}. Tracker is locked until you upload the corrected file and submit.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!openModalFromReworkSession(reworkClock, qcRecords)) {
                toast.error('Could not reopen this rework/correction — expand History and continue from there');
              }
            }}
            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
          >
            Continue
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3 bg-white rounded-lg border border-slate-200">
        <FileCheck className="w-6 h-6 text-blue-600" />
        <div>
          <h1 className="text-lg font-bold text-slate-800">My QC Reports</h1>
          <p className="text-xs text-slate-500">View your file quality check results</p>
        </div>
      </div>

      {/* Filters - All in One Line */}
      <div className="bg-white rounded-lg border border-slate-200 p-4">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-end gap-4">
          {/* Date Range Filter */}
          <DateRangePicker
            startDate={dateRange.start}
            endDate={dateRange.end}
            onStartDateChange={(date) => setDateRange(prev => ({ ...prev, start: date }))}
            onEndDateChange={(date) => setDateRange(prev => ({ ...prev, end: date }))}
            onClear={handleClearFilters}
            label=""
            description=""
            showClearButton={false}
            noWrapper={true}
            fieldWidth="200px"
          />

          {/* Unified Project/Task Search */}
          <div style={{ width: '250px' }} className="flex-shrink-0">
            <label className="flex items-center gap-1.5 text-xs font-bold text-slate-600 uppercase mb-1.5">
              <Search className="w-3 h-3 text-blue-600" />
              Project / Task
            </label>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by project or task name..."
              className="w-full px-3 py-2.5 text-sm border-2 border-blue-200 rounded-lg bg-slate-50 hover:bg-blue-50 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-200 transition-all"
            />
          </div>
        </div>

        {/* Active Filters & Clear Button */}
        {(dateRange.start || dateRange.end || searchQuery) && (
          <div className="flex items-center justify-between pt-4 mt-4 border-t border-slate-200">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-bold text-slate-700">Active Filters:</span>
              {(dateRange.start || dateRange.end) && (
                <span className="px-3 py-1.5 bg-gradient-to-r from-purple-600 to-pink-600 text-white rounded-full font-bold shadow-sm">
                  Date Range
                </span>
              )}
              {searchQuery && (
                <span className="px-3 py-1.5 bg-gradient-to-r from-blue-600 to-indigo-600 text-white rounded-full font-bold shadow-sm">
                  Project/Task
                </span>
              )}
              <span className="font-bold text-slate-700 ml-2">
                Showing <span className="text-blue-700">{filteredRecords.length}</span> of <span className="text-slate-500">{qcRecords.length}</span> records
              </span>
            </div>
            <button
              onClick={handleClearFilters}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg transition-colors flex items-center gap-2"
            >
              <X className="w-3 h-3" />
              Clear All Filters
            </button>
          </div>
        )}
      </div>

      {/* Table */}
      <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gradient-to-r from-blue-600 to-indigo-600 text-white">
              <tr>
                <th className="px-4 py-3 text-left font-semibold">QC Date</th>
                <th className="px-4 py-3 text-left font-semibold">File Submission</th>
                <th className="px-4 py-3 text-left font-semibold">Project / Task</th>
                <th className="px-4 py-3 text-center font-semibold">Score</th>
                <th className="px-4 py-3 text-center font-semibold">Status</th>
                <th className="px-4 py-3 text-center font-semibold">QC Status</th>
                <th className="px-4 py-3 text-center font-semibold">Errors</th>
                <th className="px-4 py-3 text-center font-semibold">History</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRecords.map((record) => {
                const errors = parseErrors(record.error_list);
                const statusInfo = getStatusInfo(record);
                const isExpanded = expandedRow === record.id;

                return (
                  <React.Fragment key={record.id}>
                    <tr className="hover:bg-slate-50">
                      <td className="px-4 py-3 text-slate-600">
                        {(() => {
                          const dt = formatDateTime(record.created_at);
                          return (
                            <div>
                              <p className="font-medium">{dt.date}</p>
                              {dt.time && <p className="text-xs text-slate-500">{dt.time}</p>}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {(() => {
                          const dt = formatDateTime(record.date_of_file_submission);
                          return (
                            <div>
                              <p className="font-medium">{dt.date}</p>
                              {dt.time && <p className="text-xs text-slate-500">{dt.time}</p>}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-800">{record.project_name}</div>
                        <div className="text-xs text-slate-500">{record.task_name}</div>
                      </td>
                      <td className={`px-4 py-3 text-center ${getScoreClass(record.qc_score)}`}>
                        {record.qc_score !== null && record.qc_score !== undefined ? `${record.qc_score}%` : '—'}
                      </td>
                      <td className="px-4 py-3 text-center">
                        {getStatusBadge(
                          record.status,
                          record.status === 'rework'
                            ? latestCycleCount(record.qc_rework, 'rework_count')
                            : record.status === 'correction'
                              ? latestCycleCount(record.qc_correction, 'correction_count')
                              : 0
                        )}
                      </td>
                      <td className="px-4 py-3 text-center">{getQCStatusBadge(record.qc_status)}</td>
                      <td className="px-4 py-3 text-center">
                        {errors.length > 0 ? (
                          <button
                            onClick={() => openErrorModal(record.error_list, `${record.project_name} - ${record.task_name}`, [record.qc_file_path, record.whole_file_path, record.tracker_file])}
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
                        {((record.qc_rework && record.qc_rework.length > 0) || (record.qc_correction && record.qc_correction.length > 0)) ? (
                          <button
                            onClick={() => setExpandedRow(isExpanded ? null : record.id)}
                            className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 transition-colors"
                          >
                            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                    </tr>

                    {/* Expanded Row - History + Message */}
                    {isExpanded && (
                      <tr>
                        <td colSpan="8" className="p-0">
                          <div className="bg-gradient-to-r from-blue-50 to-indigo-50 border-t-2 border-blue-200">
                            {/* History */}
                            <div className="p-4">
                              <h4 className="text-sm font-semibold text-indigo-700 mb-3 flex items-center gap-2">
                                <Clock className="w-4 h-4" />
                                QC History
                              </h4>
                              
                              {/* Build history items from rework and correction */}
                              {(() => {
                                const historyItems = [];
                                
                                // Add rework items
                                (record.qc_rework || []).forEach(r => {
                                  historyItems.push({
                                    ...r,
                                    type: 'rework',
                                    updated_at: r.updated_at,
                                    attempt: r.rework_count,
                                    status: r.rework_status,
                                    score: r.rework_qc_score,
                                    errors: r.rework_error_list,
                                    file_path: r.rework_file_path,
                                    work_file: r.rework_sample_file || r.qc_file_path || record.qc_file_path,
                                  });
                                });
                                
                                // Add correction items
                                (record.qc_correction || []).forEach(c => {
                                  historyItems.push({
                                    ...c,
                                    type: 'correction',
                                    updated_at: c.updated_at,
                                    attempt: c.correction_count,
                                    status: c.correction_status,
                                    score: null,
                                    errors: c.correction_error_list,
                                    file_path: c.correction_file_path,
                                    work_file: c.qc_file_path || record.qc_file_path,
                                  });
                                });
                                
                                // Sort by updated_at
                                historyItems.sort((a, b) => new Date(a.updated_at) - new Date(b.updated_at));
                                
                                if (historyItems.length === 0) {
                                  return (
                                    <div className="text-center py-8 text-slate-500">
                                      <Clock className="w-8 h-8 mx-auto mb-2 text-slate-300" />
                                      <p className="text-sm font-medium">No history available</p>
                                    </div>
                                  );
                                }
                                
                                return (
                                  <div className="overflow-hidden rounded-lg border border-slate-200">
                                    <table className="w-full text-sm">
                                      <thead className="bg-gradient-to-r from-blue-600 to-indigo-600 text-white">
                                        <tr>
                                          <th className="px-3 py-2 text-left font-semibold">Type</th>
                                          <th className="px-3 py-2 text-left font-semibold">QC Date</th>
                                          <th className="px-3 py-2 text-left font-semibold">File Submission</th>
                                          <th className="px-3 py-2 text-center font-semibold">Status</th>
                                          <th className="px-3 py-2 text-center font-semibold">Score</th>
                                          <th className="px-3 py-2 text-center font-semibold">Errors</th>
                                          <th className="px-3 py-2 text-center font-semibold">File</th>
                                          <th className="px-3 py-2 text-center font-semibold">Action</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100 bg-white">
                                        {historyItems.map((item, idx) => {
                                          const itemErrors = item.type === 'rework' ? parseErrors(item.errors) : [];
                                          const canUploadHere = item.type === 'rework' 
                                            ? (item.rework_status === 'rework' && !item.rework_file_path)
                                            : (item.correction_status === 'correction' && !item.correction_file_path);
                                          
                                          return (
                                            <tr key={idx} className="hover:bg-slate-50">
                                              <td className="px-3 py-2">{getTypeBadge(item.type, item.attempt)}</td>
                                              <td className="px-3 py-2 text-slate-600">
                                                {(() => {
                                                  const dt = formatDateTime(cycleQcDate(item));
                                                  return (
                                                    <div>
                                                      <p className="font-medium">{dt.date}</p>
                                                      {dt.time && <p className="text-xs text-slate-500">{dt.time}</p>}
                                                    </div>
                                                  );
                                                })()}
                                              </td>
                                              <td className="px-3 py-2 text-slate-600">
                                                {(() => {
                                                  const dt = formatDateTime(fileUploadedAt(item.file_path));
                                                  return (
                                                    <div>
                                                      <p className="font-medium">{dt.date}</p>
                                                      {dt.time && <p className="text-xs text-slate-500">{dt.time}</p>}
                                                    </div>
                                                  );
                                                })()}
                                              </td>
                                              <td className="px-3 py-2 text-center">
                                                {getStatusBadge(item.status)}
                                              </td>
                                              <td className={`px-3 py-2 text-center ${getScoreClass(item.score)}`}>
                                                {item.type === 'rework' && item.score !== null && item.score !== undefined ? `${item.score}%` : '—'}
                                              </td>
                                              <td className="px-3 py-2 text-center">
                                                {item.type === 'rework' && itemErrors.length > 0 ? (
                                                  <button
                                                    onClick={() => openErrorModal(item.errors, `${item.type === 'rework' ? 'Rework' : 'Correction'} #${item.attempt} - Errors`, [item.file_path, record.qc_file_path])}
                                                    className="relative inline-flex items-center justify-center px-3 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-600 text-white text-xs font-semibold transition-colors"
                                                  >
                                                    View
                                                    <span className="absolute -top-2 -right-2 min-w-[18px] h-[18px] flex items-center justify-center px-1 rounded-full bg-rose-700 text-white text-xs font-bold">
                                                      {itemErrors.length}
                                                    </span>
                                                  </button>
                                                ) : '—'}
                                              </td>
                                              <td className="px-3 py-2 text-center">
                                                {item.file_path ? (
                                                  <a
                                                    href={item.file_path}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors"
                                                  >
                                                    <Download className="w-3 h-3" />
                                                  </a>
                                                ) : (
                                                  <span className="text-xs text-slate-400">—</span>
                                                )}
                                              </td>
                                              <td className="px-3 py-2 text-center">
                                                {canUploadHere ? (
                                                  <button
                                                    onClick={() => openUploadModal(record, item.type, item)}
                                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs font-semibold transition-colors"
                                                  >
                                                    <Play className="w-3 h-3" />
                                                    Work on fix
                                                  </button>
                                                ) : (
                                                  <span className="text-xs text-slate-400">—</span>
                                                )}
                                              </td>
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                    </table>
                                  </div>
                                );
                              })()}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        {qcRecords.length === 0 && (
          <div className="text-center py-12 text-slate-500">
            <FileCheck className="w-12 h-12 mx-auto mb-3 text-slate-300" />
            <p className="font-medium">No QC Records Found</p>
            <p className="text-sm">Your submitted files will appear here after QC review.</p>
          </div>
        )}

        {qcRecords.length > 0 && filteredRecords.length === 0 && (
          <div className="text-center py-12 text-slate-500">
            <Search className="w-12 h-12 mx-auto mb-3 text-slate-300" />
            <p className="font-medium">No Records Match Your Filters</p>
            <p className="text-sm">Try adjusting your search criteria or date range.</p>
          </div>
        )}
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
                      <p className="text-sm text-rose-700 font-medium">{err.error}</p>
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

      {/* Upload / rework work modal */}
      {uploadModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => {
              // While clocked in, modal stays open (no hide).
              if (isClockedOnModalItem()) return;
              closeUploadModal();
            }}
          ></div>
          <div className="relative bg-white rounded-xl shadow-2xl w-full max-w-xl max-h-[90vh] overflow-hidden flex flex-col">
            <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-gradient-to-r from-blue-600 to-indigo-600">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                  <Upload className="w-5 h-5 text-white" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-lg font-bold text-white truncate">
                    {uploadModal.type === 'rework' ? 'Rework' : 'Correction'}
                    {uploadModal.historyItem?.attempt ? ` · Attempt #${uploadModal.historyItem.attempt}` : ''}
                  </h3>
                  <p className="text-blue-100 text-sm truncate">
                    {uploadModal.record?.project_name}
                    {uploadModal.record?.task_name ? ` / ${uploadModal.record.task_name}` : ''}
                  </p>
                </div>
              </div>
              {!isClockedOnModalItem() && (
                <button
                  onClick={closeUploadModal}
                  className="w-8 h-8 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center text-white transition-colors shrink-0"
                  title="Close"
                >
                  <X className="w-5 h-5" />
                </button>
              )}
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
              {(() => {
                const clockedHere = isClockedOnModalItem();
                const otherOpen =
                  reworkClock?.is_clocked_in && !clockedHere
                    ? reworkClock
                    : null;
                const workFile =
                  uploadModal.historyItem?.work_file ||
                  resolveWorkFile(uploadModal.record, uploadModal.historyItem);
                const workErrors = resolveWorkErrors(uploadModal.record, uploadModal.historyItem);
                return (
                  <>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          {uploadModal.type === 'rework' ? 'Rework' : 'Correction'} clock
                        </p>
                        {clockedHere && (
                          <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-2 py-0.5">
                            In progress
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="min-w-0 flex-1">
                          {clockedHere ? (
                            <p className="text-2xl font-extrabold tabular-nums text-emerald-700">
                              {formatElapsed(reworkClock?.clock_in_at, clockNow)}
                            </p>
                          ) : otherOpen ? (
                            <p className="text-sm text-amber-700">
                              Already clocked in on another {otherOpen.label || otherOpen.work_type}. Upload that corrected file first.
                            </p>
                          ) : (
                            <p className="text-sm text-slate-600 leading-snug">
                              Clock in, download the file, fix the errors, then upload updated file. Tracker stays locked while clocked in.
                            </p>
                          )}
                        </div>
                        {!clockedHere && !otherOpen && (
                          <button
                            type="button"
                            onClick={handleReworkClockIn}
                            disabled={clockBusy}
                            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-400 text-white text-sm font-semibold whitespace-nowrap shrink-0"
                          >
                            {clockBusy ? (
                              <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                            ) : (
                              <Play className="w-4 h-4 shrink-0 fill-current" />
                            )}
                            <span>Clock in</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-200 p-3 space-y-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        File to fix
                      </p>
                      {workFile ? (
                        <a
                          href={workFile}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
                        >
                          <Download className="w-4 h-4" />
                          Download file
                        </a>
                      ) : (
                        <p className="text-sm text-slate-500">File is not available for this cycle.</p>
                      )}
                    </div>

                    <div className="rounded-lg border border-rose-200 bg-rose-50/60 p-3">
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <p className="text-xs font-semibold uppercase tracking-wide text-rose-700">
                          QC errors ({workErrors.length})
                        </p>
                      </div>
                      {workErrors.length === 0 ? (
                        <p className="text-sm text-slate-600">No error details listed for this cycle.</p>
                      ) : (
                        <div className="space-y-2 max-h-40 overflow-y-auto">
                          {workErrors.map((err, idx) => (
                            <div key={idx} className="flex items-start gap-2 p-2 bg-white border border-rose-100 rounded-lg">
                              <span className="shrink-0 w-6 h-6 rounded-full bg-rose-400 text-white text-[10px] font-bold flex items-center justify-center">
                                {idx + 1}
                              </span>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1 mb-0.5">
                                  {getErrorIdentity(err) && (
                                    <span className="px-1.5 py-0.5 bg-rose-400 text-white text-[10px] font-semibold rounded">
                                      {getErrorIdentity(err)}
                                    </span>
                                  )}
                                  {err.points != null && err.points !== '' && (
                                    <span className="px-1.5 py-0.5 bg-slate-500 text-white text-[10px] font-semibold rounded">
                                      -{err.points} pts
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-rose-800 font-medium">{err.error || err.message || String(err)}</p>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                        Upload corrected file
                      </p>
                      <input
                        type="file"
                        accept=".xlsx,.xls,.csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                        id="upload-file-input"
                        className="hidden"
                        disabled={!clockedHere}
                        onChange={(e) => setUploadFile(e.target.files[0])}
                      />
                      <label
                        htmlFor="upload-file-input"
                        className={`block w-full px-4 py-4 border-2 border-dashed rounded-lg text-center transition-colors ${
                          clockedHere
                            ? 'bg-slate-50 border-slate-300 cursor-pointer hover:border-blue-500'
                            : 'bg-slate-100 border-slate-200 cursor-not-allowed opacity-60'
                        }`}
                      >
                        <Upload className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                        <span className="text-sm text-slate-600">
                          {!clockedHere
                            ? 'Clock in to enable file upload'
                            : uploadFile
                              ? uploadFile.name
                              : 'Click to select corrected file (Excel/CSV)'}
                        </span>
                      </label>
                    </div>
                  </>
                );
              })()}
            </div>
            <div className="shrink-0 px-5 py-3 border-t border-slate-200 bg-slate-50 flex gap-3">
              {!isClockedOnModalItem() && (
                <button
                  onClick={closeUploadModal}
                  className="flex-1 px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 font-semibold rounded-lg transition-colors"
                >
                  Close
                </button>
              )}
              <button
                onClick={handleFileUpload}
                disabled={!isClockedOnModalItem() || !uploadFile || uploading}
                className="flex-1 px-4 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 disabled:from-slate-400 disabled:to-slate-500 text-white font-semibold rounded-lg transition-colors flex items-center justify-center gap-2"
              >
                {uploading ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    Uploading...
                  </>
                ) : (
                  'Submit & clock out'
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AgentQCReportPage;
