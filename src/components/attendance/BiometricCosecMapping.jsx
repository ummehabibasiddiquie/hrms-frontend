import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays } from "lucide-react";
import { toast } from "react-hot-toast";
import {
  backfillBiometricMappings,
  fetchBiometricEmployees,
  fetchCosecUsersForMapping,
  linkBiometricMapping,
  linkSuggestedBiometricMappings,
} from "../../services/biometricService";
import SearchableSelect from "../common/SearchableSelect";

const BiometricCosecMapping = ({ embedded = false }) => {
  const [employees, setEmployees] = useState([]);
  const [cosecUsers, setCosecUsers] = useState([]);
  const [linkChoices, setLinkChoices] = useState({});
  const [linkingId, setLinkingId] = useState("");
  const [error, setError] = useState("");

  const mappingEmployeeOptions = useMemo(() => {
    const mappedIds = new Set(
      cosecUsers.filter((row) => row.mapped && row.mapped_user_id != null).map((row) => Number(row.mapped_user_id))
    );
    return employees
      .filter((row) => !mappedIds.has(Number(row.user_id)))
      .map((row) => ({
        value: String(row.user_id),
        label: row.role_name ? `${row.user_name || "Employee"} (${row.role_name})` : row.user_name || "Employee",
      }));
  }, [cosecUsers, employees]);

  const loadEmployees = useCallback(async () => {
    try {
      const res = await fetchBiometricEmployees();
      setEmployees(Array.isArray(res?.employees) ? res.employees : []);
    } catch {
      setEmployees([]);
    }
  }, []);

  const loadCosecUsers = useCallback(async () => {
    try {
      const data = await fetchCosecUsersForMapping();
      setCosecUsers(Array.isArray(data?.users) ? data.users : []);
      setError("");
    } catch (err) {
      setCosecUsers([]);
      setError(err.response?.data?.error || err.response?.data?.message || err.message || "Failed to load COSEC users");
    }
  }, []);

  const refresh = useCallback(() => {
    loadEmployees();
    loadCosecUsers();
  }, [loadCosecUsers, loadEmployees]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const handleBackfill = async () => {
    try {
      const data = await backfillBiometricMappings();
      toast.success(
        data?.mapping_available === false
          ? data.message
          : `Backfill complete: ${data?.updated || 0} punches linked.`
      );
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.error || err.response?.data?.message || "Backfill failed");
    }
  };

  const handleLinkSuggested = async () => {
    try {
      const data = await linkSuggestedBiometricMappings();
      toast.success(
        `Linked ${data?.linked || 0} employees by name. ${data?.punches_updated || 0} punches updated.`
      );
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.error || err.response?.data?.message || "Link suggested failed");
    }
  };

  const handleLink = async (biometricUserId, userId, cosecName) => {
    if (!userId) {
      toast.error("Select an employee to link");
      return;
    }
    setLinkingId(String(biometricUserId));
    try {
      const data = await linkBiometricMapping({ userId, biometricUserId });
      toast.success(
        `Linked ${cosecName || "COSEC user"} to ${data?.user_name || "employee"}. ${data?.punches_linked || 0} punches updated.`
      );
      setLinkChoices((prev) => ({ ...prev, [biometricUserId]: "" }));
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.error || err.response?.data?.message || "Link failed");
    } finally {
      setLinkingId("");
    }
  };

  return (
    <div className={embedded ? "space-y-5" : "max-w-7xl mx-auto space-y-5 pb-10"}>
      {!embedded && (
      <div>
        <h1 className="text-2xl font-bold text-slate-800">Biometric mapping</h1>
        <p className="text-sm text-slate-500">Link biometric users to HRMS employees. Names only suggest a match.</p>
      </div>
      )}

      {error && <div className="rounded-lg bg-red-50 text-red-700 px-4 py-3 text-sm">{error}</div>}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold text-slate-800 flex items-center gap-2">
            <CalendarDays className="w-4 h-4" /> Biometric mapping
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm text-slate-500">{cosecUsers.length} users</span>
            <button type="button" onClick={handleBackfill} className="px-3 py-1.5 rounded-lg border border-blue-600 text-blue-700 text-sm font-semibold hover:bg-blue-50">
              Backfill Mappings
            </button>
            <button type="button" onClick={handleLinkSuggested} className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700">
              Link suggested
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-slate-500 text-xs uppercase">
              <tr>
                {["COSEC name", "Punches", "Last Punch", "Mapped employee", "Suggestion"].map((label) => (
                  <th key={label} className="text-left px-4 py-3 font-semibold">{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {cosecUsers.length === 0 ? (
                <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">No COSEC users synced yet.</td></tr>
              ) : (
                cosecUsers.map((row) => (
                  <tr key={row.biometric_user_id} className="border-t border-slate-100">
                    <td className="px-4 py-3">{row.full_name || "–"}</td>
                    <td className="px-4 py-3">{row.punch_count}</td>
                    <td className="px-4 py-3">{row.last_punch || "–"}</td>
                    <td className="px-4 py-3">{row.mapped ? (row.mapped_user_name || "Mapped") : "Not mapped"}</td>
                    <td className="px-4 py-3">
                      {row.mapped ? (
                        "–"
                      ) : (
                        <div className="flex flex-wrap items-center gap-2 min-w-[260px]">
                          {row.suggested_employee ? (
                            <span className="text-slate-600">{row.suggested_employee.user_name}</span>
                          ) : (
                            <div className="min-w-[180px]">
                              <SearchableSelect
                                value={linkChoices[row.biometric_user_id] || ""}
                                onChange={(val) => setLinkChoices((prev) => ({ ...prev, [row.biometric_user_id]: val }))}
                                options={mappingEmployeeOptions}
                                placeholder="Select employee"
                              />
                            </div>
                          )}
                          <button
                            type="button"
                            disabled={linkingId === String(row.biometric_user_id)}
                            onClick={() => handleLink(
                              row.biometric_user_id,
                              row.suggested_employee?.user_id || linkChoices[row.biometric_user_id],
                              row.full_name
                            )}
                            className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-60"
                          >
                            Link
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default BiometricCosecMapping;
