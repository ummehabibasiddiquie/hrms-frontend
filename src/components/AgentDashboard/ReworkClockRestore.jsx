import { useEffect, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import api from "../../services/api";
import { ROLE_AGENT } from "../../utils/roles";

/**
 * While rework/correction is clocked in: keep the agent on Billable → QC Report
 * (same idea as production Tracker keeping the session modal open — no other work).
 */
const ReworkClockRestore = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const sessionRef = useRef(null);

  useEffect(() => {
    if (!user?.user_id) return undefined;
    const roleId = Number(user.role_id);
    const role = String(user.role_name || user.role || "").toLowerCase();
    const isAgent =
      roleId === ROLE_AGENT || (role.includes("agent") && !role.includes("qa"));
    if (!isAgent) return undefined;

    let cancelled = false;

    const enforce = async () => {
      try {
        const res = await api.post("/rework/clock/status", {
          logged_in_user_id: user.user_id,
        });
        if (cancelled) return;
        const session = res.data?.data?.session || null;
        sessionRef.current = session;
        if (!session?.is_clocked_in) return;

        try {
          sessionStorage.setItem("agent_billable_active_tab", "qc");
          sessionStorage.setItem("rework_clock_auto_open", "1");
        } catch {
          /* ignore */
        }

        const params = new URLSearchParams(location.search);
        const onBillable =
          (location.pathname.includes("/dashboard") ||
            location.pathname === "/" ||
            location.pathname.endsWith("/dashboard")) &&
          params.get("tab") === "billable_report";

        if (!onBillable) {
          navigate("/dashboard?tab=billable_report", { replace: true });
        }
      } catch {
        /* skip */
      }
    };

    enforce();
    const timer = setInterval(enforce, 15000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [
    user?.user_id,
    user?.role_id,
    user?.role_name,
    user?.role,
    navigate,
    location.pathname,
    location.search,
  ]);

  return null;
};

export default ReworkClockRestore;
