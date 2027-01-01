// import AgentBillableReport from '../components/AgentDashboard/AgentBillableReport';
// import BillableReport from '../components/AgentDashboard/BillableReport';
import Tracker from '../components/AgentDashboard/Tracker';
import React, { useMemo, useState, useCallback, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { Settings, Lock, File, CalendarDays, BookOpen } from 'lucide-react';
import { MONTHLY_GOAL, SHIFT_START_HOUR, SHIFT_HOURS_COUNT } from '../utils/constants';
import { isWithinRange, getComparisonRange } from '../utils/dateHelpers';
import FilterBar from '../components/dashboard/FilterBar';
import OverviewTab from '../components/dashboard/overview/OverviewTab';
import QATrackerReport from '../components/dashboard/QATrackerReport';
import QAAgentList from '../components/dashboard/QAAgentList';
import QAAgentAudit from '../components/dashboard/QAAgentAudit';
import ManagerQCReportsOverview from '../components/dashboard/ManagerQCReportsOverview';
import QAAgentDashboard from '../components/QAAgentDashboard/QAAgentDashboard';
import AssistantManagerDashboard from '../components/dashboard/AssistantManagerDashboard';
import AdminDashboard from '../components/dashboard/AdminDashboard';
import { useAuth } from '../context/AuthContext'; // Updated to use AuthContext
import { isOperationsRole, isProjectManagerLike } from '../utils/roles';
import { useDeviceInfo } from '../hooks/useDeviceInfo';
import { useUserDropdowns } from '../hooks/useUserDropdowns';
import BillableReportCommon from '../components/common/BillableReport';
import AgentBillableReport from '../components/AgentDashboard/AgentBillableReport';
import KraReport from '../components/dashboard/KraReport';

// Import the split admin components
import UsersManagement from '../components/dashboard/manage/user/UsersManagement';
import ProjectsManagement from '../components/dashboard/manage/project/ProjectsManagement';
import AFDManagement from '../components/dashboard/manage/afd/AFDManagement';
import ProjectCategory from '../components/dashboard/manage/category/ProjectCategory';
import UserTrackingView from '../components/common/UserTrackingView';
import { fetchUsersList } from '../services/authService';
import { fetchProjectsList } from '../services/projectService';
import { toast } from 'react-hot-toast';
import { getFriendlyErrorMessage, showApiError } from '../utils/errorMessages';
import ErrorMessage from '../components/common/ErrorMessage';
import AgentTabsNavigation from '../components/AgentDashboard/AgentTabsNavigation';
import RosterManagement from '../components/roster/RosterManagement';
import SopLibrary from '../components/sop/SopLibrary';
import MyProjects from '../components/common/MyProjects';
import ReportEmails from '../components/dashboard/manage/ReportEmails';
import MyRoster from '../components/roster/MyRoster';
import BiometricAttendance from '../components/attendance/BiometricAttendance';
import QAHoursTracker from '../components/QAAgentDashboard/QAHoursTracker';
import QATabsNavigation from '../components/QAAgentDashboard/QATabsNavigation';
import QAIndividualAuditReport from '../components/QAAgentDashboard/QAIndividualAuditReport';
import SubTabsBar from '../components/common/SubTabsBar';
import { dashboardTabUrl, isAnalyticsTab } from '../routes/paths';

// Import db if needed for admin operations
import db from '../utils/db';

const DashboardPage = ({ 
  logs = [], 
  projects = [], 
  users = [],
  qcRecords = [], // Add if needed for other tabs
  onUpdateUsers, 
  onUpdateProjects
}) => {
  // All hooks and state declarations at the top
  const { 
    user: currentUser, 
    canManageUsers, 
    canManageProjects, 
    canViewSalary,
    canAccessAgentFilesQc,
    canAccessQaAgentAudit,
    canAccessQcReportOverview,
    canManageUserPermissions,
  } = useAuth();
  const { device_id, device_type } = useDeviceInfo();
  const { dropdowns, loadDropdowns } = useUserDropdowns();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const viewParam = searchParams.get('view');
  const [selectedAgent, setSelectedAgent] = useState(null);
  const emptyDate = '';
  const todayStr = new Date().toISOString().slice(0, 10);
  const [dateRange, setDateRange] = useState({ start: emptyDate, end: emptyDate });
  const [selectedTask, setSelectedTask] = useState('All');
  const [comparisonMode, setComparisonMode] = useState('previous_period');
  const role = currentUser?.role_name || '';
  const userRole = currentUser?.user_role || '';
  const roleId = Number(currentUser?.role_id ?? currentUser?.user_role_id ?? 0);

  const roleText = String(role).trim().toLowerCase();
  const userRoleText = String(userRole).trim().toLowerCase();

  // Role-based only — designation is never used for access
  const isSuperAdmin =
    roleId === 1 ||
    roleText.includes('super') ||
    userRoleText.includes('super');

  const isAdmin =
    !isSuperAdmin &&
    (roleId === 2 ||
      roleText === 'admin' ||
      userRoleText === 'admin');
  const isAgent = roleId === 6 || roleText === 'agent' || userRoleText === 'agent';
  const isQA = roleId === 5 || roleText === 'qa' || roleText.includes('qa');
  const isTeamLeader = roleId === 7 || roleText.includes('team leader');
  const isAssistantManager =
    !isTeamLeader &&
    (roleId === 4 ||
      roleText === 'assistant manager' ||
      (roleText.includes('assistant') && !roleText.includes('team leader')));
  const canViewAsAm = isAssistantManager || isTeamLeader;
  const isProjectManager = isProjectManagerLike(roleId, roleText);
  const isOperations = isOperationsRole(roleId, roleText);
  const canViewTrackerReport = isQA || canViewAsAm || isProjectManager;
  const canSeeManageProjects = !isOperations && (isAssistantManager || isQA || canManageProjects);
  const canSeeManageCategoryAndPermissions =
    !isOperations && (isSuperAdmin || isAdmin || isProjectManager || isAssistantManager);
  const [activeTab, setActiveTab] = useState(() => searchParams.get('tab') || 'overview');
  const [adminRequests, setAdminRequests] = useState([]);
  const [managedUsers, setManagedUsers] = useState([]);
  const [loadingManagedUsers, setLoadingManagedUsers] = useState(false);
  const [managedProjects, setManagedProjects] = useState([]);
  const [loadingManagedProjects, setLoadingManagedProjects] = useState(false);
  const [adminActiveTab, setAdminActiveTab] = useState(() => searchParams.get('adminTab') || 'users');
  const [error, setError] = useState(null);
  const canAccessRoster = isSuperAdmin || isAdmin || isProjectManager || isAssistantManager || isTeamLeader;
  const canManageReportEmails = isSuperAdmin;
  // SOP editors use Manage > SOPs; everyone else views SOPs from the main menu.
  const canManageSops = isSuperAdmin || isAdmin || isProjectManager;
  const canAccessManage = canManageUsers || canManageProjects || isSuperAdmin || canAccessRoster || isQA;
  const canViewIncentivesTab = isAdmin || userRole === 'FINANCE_HR' || userRole === 'PROJECT_MANAGER' || isSuperAdmin;
  const canViewAdherence = isAdmin || userRole === 'PROJECT_MANAGER' || isQA || isSuperAdmin;

  // Keep tabs in sync with ?tab= / ?adminTab= query params
  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam === 'roster_management') {
      setSearchParams({ tab: 'manage', adminTab: 'roster' }, { replace: true });
      setActiveTab('manage');
      setAdminActiveTab('roster');
      return;
    }
    if (tabParam === 'cosec_mapping') {
      setSearchParams({ tab: 'biometric_attendance', section: 'mapping' }, { replace: true });
      setActiveTab('biometric_attendance');
      return;
    }
    if (tabParam && tabParam !== activeTab) {
      setActiveTab(tabParam);
    }
    const adminTabParam = searchParams.get('adminTab');
    if (adminTabParam && adminTabParam !== adminActiveTab) {
      setAdminActiveTab(adminTabParam);
    }
  }, [searchParams, activeTab, adminActiveTab, setSearchParams]);

  const setManageSubTab = useCallback((subTab) => {
    setAdminActiveTab(subTab);
    navigate(dashboardTabUrl('manage', { adminTab: subTab }));
  }, [navigate]);

  useEffect(() => {
    if (activeTab !== 'manage') return;
    const visibleTabs = [
      ...(canManageUsers || isSuperAdmin || isAdmin || isProjectManager ? ['users'] : []),
      ...(canSeeManageProjects ? ['projects'] : []),
      ...(!isOperations && (isAssistantManager || canManageProjects) ? ['afd'] : []),
      ...(canSeeManageCategoryAndPermissions ? ['category'] : []),
      ...(canManageUserPermissions ? ['permissions'] : []),
      ...(canAccessRoster ? ['roster'] : []),
      ...(canManageSops ? ['sops'] : []),
    ];
    if (!visibleTabs.includes(adminActiveTab) && visibleTabs.length > 0) {
      setManageSubTab(visibleTabs[0]);
    }
  }, [activeTab, adminActiveTab, canManageUsers, isSuperAdmin, isAdmin, isAssistantManager, isProjectManager, isQA, canManageProjects, canSeeManageProjects, canSeeManageCategoryAndPermissions, canManageUserPermissions, canAccessRoster, canManageReportEmails, canManageSops, setManageSubTab]);

  useEffect(() => {
    if (activeTab === 'sops' && canManageSops) {
      navigate(dashboardTabUrl('manage', { adminTab: 'sops' }), { replace: true });
    }
  }, [activeTab, canManageSops, navigate]);

  const setDashboardTab = useCallback((tab) => {
    setActiveTab(tab);
    navigate(dashboardTabUrl(tab));
  }, [navigate]);

  useEffect(() => {
    if (activeTab === 'task_eod_report') {
      setDashboardTab('overview');
    }
  }, [activeTab, setDashboardTab]);

  // Initialize admin data when Manage tab is active
  useEffect(() => {
    if (activeTab === 'manage') {
      const passwordRequests = db.getPasswordRequests() || [];
      setAdminRequests(passwordRequests);
    }
  }, [activeTab]);

  const allTasks = useMemo(() => {
    const tasks = new Set();
    managedProjects.forEach(p => p.tasks?.forEach(t => tasks.add(t.name)));
    return Array.from(tasks).sort();
  }, [managedProjects]);

  // Load projects for Manage → Projects tab from backend
  const loadProjects = useCallback(async () => {
    try {
      setLoadingManagedProjects(true);
      console.log('[AssistantManager] Loading projects...');
      const res = await fetchProjectsList(currentUser?.user_id, { includeInactive: true });
      console.log('[AssistantManager] fetchProjectsList response:', res);
      if (res.status === 200 || res.status === '200') {
        const projectsArray = Array.isArray(res.data) ? res.data : [];
        console.log('[AssistantManager] Raw projects array:', projectsArray);
        const formatted = projectsArray.map(p => {
          const ensureArray = (value) => {
            if (!value) return [];
            if (Array.isArray(value)) return value;
            return [value];
          };
          return {
            id: p.project_id,
            name: p.project_name,
            description: p.project_description || '',
            project_manager_id: p.project_manager_id,
            project_manager_name: p.project_manager_name || '',
            asst_project_manager_id: ensureArray(p.asst_project_manager_id),
            asst_project_manager_names: ensureArray(p.asst_project_manager_names),
            project_qa_id: ensureArray(p.project_qa_id),
            project_qa_names: ensureArray(p.project_qa_names),
            project_team_id: ensureArray(p.project_team_id),
            project_team_names: ensureArray(p.project_team_names),
            files: p.files || null,
            tasks: p.tasks || [],
            is_active: p.is_active ?? 1,
            created_at: p.created_at,
            updated_at: p.updated_at,
          };
        });
        console.log('[AssistantManager] Formatted projects:', formatted);
        setManagedProjects(formatted);
      } else {
        toast.error(getFriendlyErrorMessage(res.message || 'Failed to load projects'));
      }
    } catch (err) {
      showApiError(err);
      console.error('[AssistantManager] Exception loading projects:', err);
    } finally {
      setLoadingManagedProjects(false);
    }
  }, [currentUser?.user_id]);

  // Load users for Manage → Users tab from backend
  // Fallback no-op for handleResolveRequest to prevent ReferenceError
  const handleResolveRequest = () => {};
  // Fallbacks for project management props
  const potentialOwners = [];
  const potentialAPMs = [];
  const potentialQAs = [];
  const loadUsers = useCallback(async () => {
    try {
      setLoadingManagedUsers(true);
      const userId = currentUser?.user_id || currentUser?.id;
      if (!userId) {
        setError(getFriendlyErrorMessage('User session invalid. Please log in again.'));
        return;
      }
      let designationList = dropdowns.designations;
      if (!designationList?.length) {
        const data = await loadDropdowns();
        designationList = data?.designations || designationList || [];
      }
      const res = await fetchUsersList(userId, device_id, device_type);
      if (res.status === 200 || res.status === '200') {
        const usersArray = Array.isArray(res.data) ? res.data : [];
        const formatted = usersArray.map(u => {
          let designationName = u.designation || u.designation_name || '';
          if (!designationName && u.designation_id && designationList?.length) {
            const designationObj = designationList.find(
              d => d.designation_id === u.designation_id || d.id === u.designation_id
            );
            if (designationObj) {
              designationName = designationObj.designation_name || designationObj.name || '';
            }
          }
          if (!designationName && u.designation_id) {
            console.log('[DashboardPage] User missing designation:', u.user_name, 'designation_id:', u.designation_id, 'Available fields:', Object.keys(u));
          }
          return {
            id: u.user_id,
            user_id: u.user_id,
            name: u.user_name,
            email: u.user_email,
            phone: u.user_number,
            role: (u.role || u.role_name || '').toUpperCase().replace(/\s+/g, '_'),
            role_id: u.role_id ?? null,
            designation: designationName,
            designation_id: u.designation_id ?? null,
            reportingManager: u.project_manager || '',
            project_manager_name: u.project_manager || '',
            project_manager_names: u.project_manager_names || u.project_manager || '',
            project_managers: u.project_managers || [],
            project_manager_id: u.project_manager_id ?? null,
            assistantManager: u.assistant_manager_id || u.asst_manager || '',
            asst_manager_names: u.asst_manager_names || u.asst_manager || '',
            asst_managers: u.asst_managers || [],
            qualityAnalyst: u.qa_id || u.qa || '',
            team: u.team_id || u.team || '',
            team_name: u.team_name || '',
            password: u.user_password || '',
            password_plain: u.user_password || '',
            asst_manager: u.asst_manager || '',
            qa: u.qa || '',
            address: u.user_address || '',
            tenure: u.user_tenure ?? u.tenure ?? '',
            joining_date: u.joining_date ? String(u.joining_date).slice(0, 10) : '',
            company_joining_date: u.company_joining_date ? String(u.company_joining_date).slice(0, 10) : '',
            biometric_user_id: u.biometric_user_id || '',
            shift_code: u.shift_code || (Number(u.role_id) === 5 ? 'QA' : 'GENERAL'),
            profile_picture: u.profile_picture || null,
            is_active: u.is_active ?? 1
          };
        });
        setManagedUsers(formatted);
      } else {
        toast.error(getFriendlyErrorMessage(res.message || 'Failed to load users'));
      }
    } catch (err) {
      showApiError(err);
    } finally {
      setLoadingManagedUsers(false);
    }
  }, [currentUser?.user_id, currentUser?.id, device_id, device_type, loadDropdowns]);

  useEffect(() => {
    // Load users ONLY when on the Manage tab AND User Management sub-tab is active AND user has permission
    if (activeTab === 'manage' && adminActiveTab === 'users' && canManageUsers) {
      loadUsers();
    }
    // Load projects for Assistant Manager when switching to projects tab
    if (activeTab === 'manage' && adminActiveTab === 'projects' && (isAssistantManager || isQA || canManageProjects)) {
      loadProjects();
    }
  }, [activeTab, adminActiveTab, canManageUsers, loadUsers, isAssistantManager, canManageProjects, loadProjects]);
  // ...existing code...

  // Place all hooks above this line!

  // Use a render variable instead of early return
  // Handler for date range change (for FilterBar)
  const handleDateRangeChange = (range) => {
    setDateRange(range);
  };

  // Conditional rendering for special tabs
  if (error) {
    return <ErrorMessage message={error} />;
  }
  if ((roleId === 1 || roleId === 2 || roleId === 3 || roleId === 8 || isQA || canViewAsAm) && activeTab === 'tracker_report') {
    return <QATrackerReport />;
  }
  if ((roleId === 1 || roleId === 2 || roleId === 3 || roleId === 8) && activeTab === 'qa_hours') {
    return <QAHoursTracker mode="manager" />;
  }
  // Team Leaders do QC like a QA (on agents where they are set as the QA)
  if (canAccessAgentFilesQc && activeTab === 'agent_file_report') {
    return <QAAgentList />;
  }
  if (canAccessQaAgentAudit && activeTab === 'qa_agent_audit') {
    return <QAAgentAudit />;
  }
  if (canAccessQcReportOverview && activeTab === 'qc_report_overview') {
    return <ManagerQCReportsOverview />;
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-10">
      {/* Debug: Show current active tab */}
      {console.log('[DashboardPage Render] activeTab:', activeTab)}

      {isAnalyticsTab(activeTab) && (() => {
        const isDefault = !dateRange.start && !dateRange.end;
        let rangeToSend = dateRange;
        if (isDefault && isAgent) {
          // Default to current month for agents
          const today = new Date();
          const firstDayOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
          const lastDayOfMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0);
          rangeToSend = {
            start: firstDayOfMonth.toISOString().slice(0, 10),
            end: lastDayOfMonth.toISOString().slice(0, 10)
          };
        } else if (isDefault) {
          // For non-agents, fallback to today
          const dynamicToday = new Date().toISOString().slice(0, 10);
          rangeToSend = { start: dynamicToday, end: dynamicToday };
        }
        // Show OverviewTab (dashboard) for admin and project manager
        // Provide empty objects as fallback for analytics and hourlyChartData to prevent ReferenceError
        const emptyAnalytics = {
          prodCurrent: 0,
          trendText: '',
          trendDir: 'neutral',
          prevRange: { label: '' },
          prodPrevious: 0,
          goalProgress: 0,
          effectiveGoal: 0,
          agentStats: []
        };
        const emptyHourlyChartData = [];
        if (isAdmin || isSuperAdmin || isProjectManager) {
          return <AdminDashboard initialTab="overview" />;
        } else if (canViewAsAm) {
          // Team Leader's My Report (QA hours) has its own block below
          if (isTeamLeader && activeTab === 'my_hours') return null;
          return <AssistantManagerDashboard />;
        } else if (isQA) {
          // my_roster / my_hours have dedicated blocks below (main menu, not Analytics)
          if (activeTab === 'my_roster' || activeTab === 'my_hours') return null;
          return <QAAgentDashboard embedded={true} />;
        } else if (isAgent) {
          if (activeTab === 'billable_report' || activeTab === 'kra_report') {
            return (
              <div className="max-w-7xl mx-auto mt-2">
                <AgentTabsNavigation activeTab={activeTab} setActiveTab={setDashboardTab} />
                <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 mt-4">
                  {activeTab === 'billable_report' && <AgentBillableReport hideTabBar />}
                  {activeTab === 'kra_report' && <KraReport />}
                </div>
              </div>
            );
          }
          // my_roster has a dedicated block below; other agent analytics tabs use OverviewTab
          if (activeTab === 'my_roster') return null;
          return (
            <OverviewTab
              analytics={emptyAnalytics}
              hourlyChartData={emptyHourlyChartData}
              isAgent={isAgent}
              dateRange={rangeToSend}
            />
          );
        } else {
          // fallback for any other role
          return (
            <OverviewTab
              analytics={emptyAnalytics}
              hourlyChartData={emptyHourlyChartData}
              isAgent={isAgent}
              dateRange={rangeToSend}
            />
          );
        }
      })()}

      {/* Remove agent_dashboard navigation panel for agents */}



      {/* Billable Report / Analytics tabs — handled above via AdminDashboard / AssistantManagerDashboard / QAAgentDashboard */}

      {/* User Monthly Report — handled by role dashboards via ?tab=user_monthly_report */}

      {/* Agent's Files & QC Report tab for Assistant Manager and QA (not Team Leader) */}
      {activeTab === 'agent_file_report' && canAccessAgentFilesQc && (
        <div className="max-w-7xl mx-auto mt-6">
          <QAAgentList />
        </div>
      )}

      {/* Tracker Report tab for Assistant Manager, Team Leader and QA */}
      {activeTab === 'tracker_report' && (canViewAsAm || isQA) && (
        <div className="max-w-7xl mx-auto mt-6">
          <QATrackerReport />
        </div>
      )}

      {/* Manage Tab (AdminPanel) - Show UI to all who can access, control actions by specific permissions */}
      {activeTab === 'manage' && canAccessManage && (
        <div className="max-w-7xl mx-auto space-y-6">
          <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-100">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-blue-100 text-blue-700 rounded-lg">
                  <Settings className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-slate-800">Administration & Management</h2>
                  <p className="text-sm text-slate-500">Manage organization resources, users, and targets.</p>
                </div>
              </div>
            </div>

            {/* Admin Tabs Navigation */}
            <SubTabsBar
              className="mb-6"
              bordered
              activeTab={adminActiveTab}
              onChange={setManageSubTab}
              tabs={[
                {
                  id: 'sops',
                  label: 'ORG SOPs',
                  icon: BookOpen,
                  hidden: !canManageSops,
                },
                {
                  id: 'users',
                  label: 'User Management',
                  hidden: !(canManageUsers || isSuperAdmin || isAdmin || isProjectManager),
                },
                {
                  id: 'projects',
                  label: 'Projects & Targets',
                  hidden: !canSeeManageProjects,
                },
                {
                  id: 'afd',
                  label: 'AFD Management',
                  hidden: !canSeeManageProjects,
                },
                {
                  id: 'category',
                  label: 'Project Category',
                  hidden: !canSeeManageCategoryAndPermissions,
                },
                {
                  id: 'permissions',
                  label: 'User Permission',
                  hidden: !canManageUserPermissions,
                },
                {
                  id: 'roster',
                  label: 'Roster Management',
                  icon: CalendarDays,
                  hidden: !canAccessRoster,
                },
              ]}
            />

            {/* Admin Tab Content */}
            {adminActiveTab === 'users' && (
              canManageUsers ? (
                <UsersManagement
                  users={managedUsers}
                  projects={projects}
                  onUpdateUsers={setManagedUsers}
                  pendingRequests={adminRequests}
                  onResolveRequest={handleResolveRequest}
                  loading={loadingManagedUsers}
                  loadUsers={loadUsers}
                />
              ) : (
                <div className="p-12 text-center">
                  <div className="w-16 h-16 bg-amber-100 rounded-full flex items-center justify-center mx-auto mb-4">
                    <Lock className="w-8 h-8 text-amber-600" />
                  </div>
                  <h3 className="font-bold text-xl mb-2 text-slate-800">View Only Access</h3>
                  <p className="text-slate-600 mb-4">You can view user information but don't have permission to make changes.</p>
                  <p className="text-sm text-slate-500">Contact your administrator if you need edit access.</p>
                  
                  {/* Show read-only view */}
                  <div className="mt-8">
                    <UsersManagement
                      users={managedUsers}
                      projects={projects}
                      onUpdateUsers={setManagedUsers}
                      pendingRequests={adminRequests}
                      onResolveRequest={handleResolveRequest}
                      loading={loadingManagedUsers}
                      loadUsers={loadUsers}
                      readOnly={true}
                    />
                  </div>
                </div>
              )
            )}
            
            {adminActiveTab === 'projects' && (
              canManageProjects ? (
                <ProjectsManagement
                  projects={managedProjects}
                  onUpdateProjects={setManagedProjects}
                  loading={loadingManagedProjects}
                  loadProjects={loadProjects}
                  potentialOwners={potentialOwners}
                  potentialAPMs={potentialAPMs}
                  potentialQAs={potentialQAs}
                />
              ) : isQA || isAssistantManager ? (
                <div className="space-y-3">
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-left text-amber-950">
                    <p className="text-sm font-bold">Task SOP access</p>
                    <p className="text-xs mt-0.5">
                      You can open tasks to add, edit draft, discard, or approve Task SOPs.
                      Project and task fields stay view-only unless you have project manage permission.
                    </p>
                  </div>
                  <ProjectsManagement
                    projects={managedProjects}
                    onUpdateProjects={setManagedProjects}
                    loading={loadingManagedProjects}
                    loadProjects={loadProjects}
                    potentialOwners={potentialOwners}
                    potentialAPMs={potentialAPMs}
                    potentialQAs={potentialQAs}
                    readOnly={true}
                  />
                </div>
              ) : (
                <div className="p-12 text-center">
                  <div className="w-16 h-16 bg-amber-100 rounded-full flex items-center justify-center mx-auto mb-4">
                    <Lock className="w-8 h-8 text-amber-600" />
                  </div>
                  <h3 className="font-bold text-xl mb-2 text-slate-800">View Only Access</h3>
                  <p className="text-slate-600 mb-4">You can view project information but don't have permission to make changes.</p>
                  <p className="text-sm text-slate-500">Contact your administrator if you need edit access.</p>
                </div>
              )
            )}
            
            {adminActiveTab === 'afd' && (
              <AFDManagement />
            )}
            
            {adminActiveTab === 'category' && (
              <ProjectCategory />
            )}
            
            {adminActiveTab === 'permissions' && canManageUserPermissions && (
              <UserTrackingView />
            )}

            {adminActiveTab === 'roster' && canAccessRoster && (
              <RosterManagement />
            )}

            {adminActiveTab === 'sops' && canManageSops && (
              <SopLibrary />
            )}
          </div>
        </div>
      )}

      {/* My Roster — Agent & QA read-only (standalone, no analytics sub-tabs) */}
      {activeTab === 'report_emails' && canManageReportEmails && (
        <div className="max-w-7xl mx-auto mt-2">
          <ReportEmails />
        </div>
      )}

      {activeTab === 'my_projects' && (isQA || isTeamLeader) && <MyProjects />}

      {activeTab === 'sops' && !canManageSops && (
        <div className="max-w-7xl mx-auto mt-2">
          <SopLibrary />
        </div>
      )}

      {activeTab === 'my_roster' && (isAgent || isQA) && (
        <div className="max-w-7xl mx-auto mt-2">
          <MyRoster />
        </div>
      )}

      {activeTab === 'my_hours' && (isQA || isTeamLeader) && (
        <div className="max-w-7xl mx-auto mt-2">
          <QAHoursTracker mode="self" />
        </div>
      )}

      {activeTab === 'biometric_attendance' && (
        <BiometricAttendance />
      )}

      {/* Show message if user tries to access Manage tab without permission */}
      {activeTab === 'manage' && !canAccessManage && (
        <div className="bg-white p-6 rounded-lg shadow">
          <h2 className="text-xl font-bold mb-4 text-red-600">Access Denied</h2>
          <p className="text-slate-600">
            You don't have permission to access the Manage tab. 
            Only users with user creation or project creation permissions can access this section.
          </p>
        </div>
      )}

      {selectedAgent && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white p-6 rounded-lg max-w-lg w-full max-h-[80vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-xl font-bold">{selectedAgent} Details</h2>
              <button
                onClick={() => setSelectedAgent(null)}
                className="bg-slate-200 hover:bg-slate-300 px-4 py-2 rounded transition-colors"
              >
                Close
              </button>
            </div>
            <p className="text-slate-600">
              Detailed view for {selectedAgent}. Add more information here as needed.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

export default DashboardPage;
