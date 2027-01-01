import api from "./api";

const loggedInUserId = () => {
  try {
    return JSON.parse(sessionStorage.getItem("user") || "{}")?.user_id;
  } catch {
    return null;
  }
};

const withLogin = (params = {}) => ({
  logged_in_user_id: loggedInUserId(),
  ...params,
});

export const fetchBiometricStatus = async () => {
  const res = await api.get("/api/biometric/status", { params: withLogin() });
  return res.data;
};

export const fetchAttendanceSettings = async () => {
  const res = await api.get("/api/biometric/attendance/settings", { params: withLogin() });
  return res.data;
};

export const saveAttendanceGrace = async (graceMinutes) => {
  const res = await api.put("/api/biometric/attendance/settings", {
    logged_in_user_id: loggedInUserId(),
    grace_minutes: graceMinutes,
  });
  return res.data;
};

export const fetchBiometricAttendance = async ({ from, to, userId, biometricUserId }) => {
  const params = withLogin({ from, to });
  if (userId) params.user_id = userId;
  if (biometricUserId) params.biometric_user_id = biometricUserId;
  const res = await api.get("/api/biometric/attendance", { params });
  return res.data;
};

export const fetchBiometricEmployees = async () => {
  const res = await api.get("/api/biometric/employees", { params: withLogin() });
  return res.data;
};

export const fetchBiometricSummary = async (date) => {
  const res = await api.get("/api/biometric/attendance/summary", {
    params: withLogin({ date }),
  });
  return res.data;
};

export const fetchBiometricTeamStats = async ({ from, to }) => {
  const res = await api.get("/api/biometric/attendance/team-stats", {
    params: withLogin({ from, to }),
  });
  return res.data;
};

export const fetchUnmappedBiometricIds = async () => {
  const res = await api.get("/api/biometric/unmapped", { params: withLogin() });
  return res.data;
};

export const backfillBiometricMappings = async () => {
  const res = await api.post("/api/biometric/backfill-mappings", {
    logged_in_user_id: loggedInUserId(),
  });
  return res.data;
};

export const fetchBiometricMappingOptions = async (userId) => {
  const params = withLogin();
  if (userId) params.user_id = userId;
  const res = await api.get("/api/biometric/mapping-options", { params });
  return res.data;
};

export const fetchCosecUsersForMapping = async () => {
  const res = await api.get("/api/biometric/cosec-users", { params: withLogin() });
  return res.data;
};

export const linkBiometricMapping = async ({ userId, biometricUserId }) => {
  const res = await api.post("/api/biometric/link", {
    logged_in_user_id: loggedInUserId(),
    user_id: userId,
    biometric_user_id: biometricUserId,
  });
  return res.data;
};

export const linkSuggestedBiometricMappings = async () => {
  const res = await api.post("/api/biometric/link-suggested", {
    logged_in_user_id: loggedInUserId(),
  });
  return res.data;
};
