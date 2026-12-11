import { NextFollowupProvider } from '../../followups/components/NextFollowup';
// src/features/opportunities/pages/OpportunitiesPage.jsx
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Target,
  Plus,
  LayoutGrid,
  Table as TableIcon,
  Search,
  IndianRupee,
  TrendingUp,
  Building2,
  GitBranch,
  Filter,
  XCircle,
  CheckCircle2,
  Activity,
  ShieldCheck,
  Loader2,
  RefreshCw,
  Layers,
  UserCheck,
} from 'lucide-react';
import Button from '../../../shared/components/elements/Button';
import TextField from '../../../shared/components/elements/TextField';
import SelectField from '../../../shared/components/elements/SelectField';
import SearchInput from '../../../shared/components/elements/SearchInput';
import ConfirmModal from '../../../shared/components/elements/ConfirmModal';
import WinLossReasonModal from '../components/WinLossReasonModal';
import Skeleton from '../../../shared/components/elements/Skeleton';

import PageHeader from '../../../shared/components/modules/PageHeader';
import Pagination from '../../../shared/components/elements/Pagination';

import { useQuery } from '@tanstack/react-query';
import { companyService } from '../../company/services/companyService';
import { branchService } from '../../branch/services/branchService';
import { userService } from '../../users/services/userService';
import { getOpportunityStages, getWinLossReasons } from '../services/opportunityService';

import {
  useOpportunitiesQuery,
  useCreateOpportunityMutation,
  useUpdateOpportunityMutation,
  useCloseOpportunityMutation,
  useMoveOpportunityStageMutation,
} from '../hooks/useOpportunities';

import { OpportunityKanban } from '../components/OpportunityKanban';
import { OpportunitySpreadsheet } from '../components/OpportunitySpreadsheet';
import { CreateOpportunitySlideover } from '../components/CreateOpportunitySlideover';
import { OpportunityDetailDrawer } from '../components/OpportunityDetailDrawer';
import { useLeadsQuery } from '../../leads/hooks/useLeads';
import { useCoursesQuery } from '../../courses/hooks/useCourses';

import { useAuth } from '../../../app/providers/AuthProvider';
import { getRoleHierarchy } from '../../../lib/utils/roleHierarchy';
import { PERMISSIONS } from '../../../lib/constants/permissions';

const DEFAULT_STAGES = [
  { id: 1, name: 'Qualification', colorCode: '#6366f1', stageType: 'QUALIFICATION', code: 'QUALIFICATION' },
  { id: 2, name: 'Needs Analysis', colorCode: '#3b82f6', stageType: 'REGULAR', code: 'NEEDS_ANALYSIS' },
  { id: 3, name: 'Proposal', colorCode: '#8b5cf6', stageType: 'REGULAR', code: 'PROPOSAL' },
  { id: 4, name: 'Negotiation', colorCode: '#f59e0b', stageType: 'REGULAR', code: 'NEGOTIATION' },
  { id: 5, name: 'Final Review', colorCode: '#10b981', stageType: 'REGULAR', code: 'FINAL_REVIEW' },
  { id: 6, name: 'Closure', colorCode: '#10b981', stageType: 'WON', code: 'WON' },
  { id: 7, name: 'Lost', colorCode: '#ef4444', stageType: 'LOST', code: 'LOST' },
  { id: 8, name: 'Cancelled', colorCode: '#6b7280', stageType: 'CANCELLED', code: 'CANCELLED' },
];

// ── Metric Card Skeleton ────────────────────────────────────────────────────
const MetricCardSkeleton = () => (
  <div className="bg-white p-4 border border-slate-200 flex items-center justify-between">
    <div className="space-y-2">
      <Skeleton className="h-3 w-28 rounded-md" />
      <Skeleton className="h-6 w-20 rounded-md" />
    </div>
    <Skeleton className="w-10 h-10 rounded-md" />
  </div>
);

// ── Filter Bar Skeleton ─────────────────────────────────────────────────────
const FilterBarSkeleton = () => (
  <div className="bg-white p-3 border border-slate-200 flex items-center gap-3">
    <Skeleton className="h-9 w-72 rounded-lg" />
    <Skeleton className="h-9 w-40 rounded-lg" />
    <Skeleton className="h-9 w-40 rounded-lg" />
    <Skeleton className="h-9 w-40 rounded-lg" />
  </div>
);

// ── Kanban Skeleton ─────────────────────────────────────────────────────────
const KanbanSkeleton = ({ stageCount = 5 }) => (
  <div className="flex gap-4 overflow-x-auto pb-4">
    {[...Array(stageCount)].map((_, i) => (
      <div
        key={i}
        className="flex-shrink-0 w-[288px] rounded-lg bg-slate-50 border border-slate-200 p-3.5"
      >
        {/* Column header */}
        <div className="flex items-center justify-between mb-3 pb-2.5 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <Skeleton className="w-2.5 h-2.5 rounded-full" />
            <Skeleton className="h-4 w-24 rounded-md" />
            <Skeleton className="h-5 w-6 rounded-md" />
          </div>
          <Skeleton className="h-4 w-16 rounded-md" />
        </div>
        {/* Cards */}
        <div className="space-y-2.5">
          {[...Array(Math.max(1, 3 - i % 2))].map((_, j) => (
            <div key={j} className="bg-white rounded-md border border-slate-200 p-3 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <Skeleton className="h-4 w-32 rounded-md" />
                <Skeleton className="h-5 w-14 rounded-md" />
              </div>
              <Skeleton className="h-3 w-24 rounded-md" />
              <div className="flex items-center justify-between">
                <Skeleton className="h-3 w-20 rounded-md" />
                <Skeleton className="h-5 w-5 rounded-full" />
              </div>
              <div className="pt-1 border-t border-slate-100 flex items-center justify-between">
                <Skeleton className="h-3 w-16 rounded-md" />
                <Skeleton className="h-3 w-14 rounded-md" />
              </div>
            </div>
          ))}
        </div>
      </div>
    ))}
  </div>
);

export const OpportunitiesPage = () => {
  const navigate = useNavigate();
  const { user, hasPermission } = useAuth();

  const { isSuperAdmin, isCompanyWide, isBranchLevel, isBranchManager } = getRoleHierarchy(user);
  const isCompanyAdmin = isCompanyWide && !isSuperAdmin;
  const isBranchManagerOrAbove = isSuperAdmin || isCompanyWide || isBranchLevel || isBranchManager || (Number(user?.primaryRoleRank) >= 41);
  const canFilterByCompany = isSuperAdmin;
  const canFilterByBranch = isCompanyWide;
  const canFilterByUser = isBranchManagerOrAbove;
  const canCreateOpportunity = hasPermission('create:opportunity') || hasPermission('OPPORTUNITY', 'canCreate');

  const [searchParams, setSearchParams] = useSearchParams();

  // Read initial userFilter from URL search params (supports userFilter, userId, ownerId, roleId, ownerRole)
  const initialUserFilter = useMemo(() => {
    const rawUf = searchParams.get('userFilter');
    if (rawUf) return rawUf;
    const rawUid = searchParams.get('userId') || searchParams.get('ownerId');
    if (rawUid) return `userId:${rawUid}`;
    const rawRid = searchParams.get('roleId');
    if (rawRid) return `roleId:${rawRid}`;
    const rawRname = searchParams.get('ownerRole') || searchParams.get('roleName');
    if (rawRname) return `roleName:${rawRname}`;
    return '';
  }, []);

  // ── Role Scoping (All vs Mine) ──────────────────────────────────────────
  const isIse = user?.primaryRole === 'ISE' || Number(user?.primaryRoleRank) <= 20;
  const canViewAll = !isIse;
  const [scope, setScope] = useState(() => {
    const scopeParam = searchParams.get('scope');
    if (scopeParam === 'mine' || scopeParam === 'all') return scopeParam;
    return isIse ? 'mine' : 'all';
  });

  useEffect(() => {
    if (isIse && scope !== 'mine') {
      setScope('mine');
    }
  }, [isIse, scope]);

  const [viewMode, setViewMode] = useState('kanban');
  const [searchTerm, setSearchTerm] = useState(() => searchParams.get('search') || '');
  // stageFilter: { type: 'status'|'stageId', value: string } | null
  const [stageFilter, setStageFilter] = useState(() => {
    const statusParam = searchParams.get('status');
    if (statusParam) return { type: 'status', value: statusParam };
    const stageIdParam = searchParams.get('stageId');
    if (stageIdParam) return { type: 'stageId', value: stageIdParam };
    return null;
  });
  const [stageFilterOpen, setStageFilterOpen] = useState(false);
  const stageFilterRef = useRef(null);
  const [companyFilter, setCompanyFilter] = useState(() => searchParams.get('companyId') || '');
  const [branchFilter, setBranchFilter] = useState(() => searchParams.get('branchId') || '');
  const [userFilter, setUserFilter] = useState(initialUserFilter);

  // Initial mount guards to preserve deep links without cascading reset
  const isInitialCompanyMount = useRef(true);
  const isInitialBranchMount = useRef(true);

  // ── Filter Data Sources ────────────────────────────────────────────────────
  const companiesQuery = useQuery({
    queryKey: ['companies-raw'],
    queryFn: async () => {
      const res = await companyService.getCompaniesRaw();
      const raw = res?.data || res;
      return Array.isArray(raw) ? raw : [];
    },
    enabled: canFilterByCompany,
    staleTime: 60000,
  });

  const branchesQuery = useQuery({
    queryKey: ['branches-raw', companyFilter || user?.companyId],
    queryFn: async () => {
      const scopeId = companyFilter || user?.companyId || null;
      const res = await branchService.getBranchesRaw(scopeId);
      const raw = res?.data || res;
      return Array.isArray(raw) ? raw : (Array.isArray(raw?.branches) ? raw.branches : []);
    },
    enabled: canFilterByBranch && (!canFilterByCompany || !!companyFilter),
    staleTime: 30000,
  });

  const companies = companiesQuery.data || [];
  const branches = branchesQuery.data || [];

  // When company filter changes (user-driven), clear branch & user filter
  useEffect(() => {
    if (isInitialCompanyMount.current) {
      isInitialCompanyMount.current = false;
      return;
    }
    setBranchFilter('');
    setUserFilter('');
  }, [companyFilter]);

  // When branch filter changes (user-driven), clear user filter
  useEffect(() => {
    if (isInitialBranchMount.current) {
      isInitialBranchMount.current = false;
      return;
    }
    setUserFilter('');
  }, [branchFilter]);

  // ── Users for Assignee / Role Filtering ────────────────────────────────────
  const usersQuery = useQuery({
    queryKey: ['opportunity-filter-users', companyFilter || user?.companyId, branchFilter || user?.branchId],
    queryFn: async () => {
      const params = {
        limit: 200,
        status: 'ACTIVE',
      };
      if (canFilterByCompany && companyFilter) {
        params.companyId = companyFilter;
      } else if (user?.companyId) {
        params.companyId = user.companyId;
      }

      if (canFilterByBranch && branchFilter) {
        params.branchId = branchFilter;
      } else if (!isCompanyWide && user?.branchId) {
        params.branchId = user.branchId;
      }

      const res = await userService.getUsers(params);
      const raw = res?.data || res;
      return Array.isArray(raw?.users) ? raw.users : (Array.isArray(raw) ? raw : []);
    },
    enabled: canFilterByUser,
    staleTime: 30000,
  });

  const userOptions = useMemo(() => {
    const rawUsers = usersQuery.data || [];
    const actorRank = Number(user?.primaryRoleRank ?? 0);
    const isSuperAdminActor = actorRank >= 100 || user?.primaryRole === 'SUPER_ADMIN';

    const getRoleInfo = (u) => {
      const ur = u.userRoles?.find((r) => r.isPrimary) || u.userRoles?.[0];
      const role = ur?.role;
      const roleId = role?.id;
      const roleName = role?.name || u.primaryRole || '';
      const roleRank = Number(role?.rank ?? u.primaryRoleRank ?? 0);
      return { roleId, roleName, roleRank };
    };

    // Dynamic HRBAC visibility:
    // Super Admin: sees all users across company/branch
    // Managers (actorRank >= 41): see users with roleRank <= actorRank in their scoped tenant/branch
    const filteredUsers = rawUsers.filter((u) => {
      if (isSuperAdminActor) return true;
      const { roleRank } = getRoleInfo(u);
      return roleRank <= actorRank;
    });

    // Helper to format role names cleanly (e.g., BRANCH_MANAGER -> Branch Manager, BDE -> BDE)
    const formatRoleLabel = (str) => {
      if (!str) return '';
      if (/^[A-Z]{2,4}$/.test(str)) return str;
      return str
        .split('_')
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
        .join(' ');
    };

    // Dynamically discover all distinct roles present among eligible users in this scope
    const rolesMap = new Map();
    filteredUsers.forEach((u) => {
      const { roleId, roleName, roleRank } = getRoleInfo(u);
      if (roleName) {
        const key = roleId ? `id:${roleId}` : `name:${roleName}`;
        if (!rolesMap.has(key)) {
          rolesMap.set(key, {
            id: roleId,
            name: roleName,
            rank: roleRank,
            userCount: 1,
          });
        } else {
          rolesMap.get(key).userCount += 1;
        }
      }
    });

    // Sort discovered roles by rank descending
    const discoveredRoles = Array.from(rolesMap.values()).sort((a, b) => b.rank - a.rank);

    const options = [];

    // 1. Dynamic Role-Level Options (Discovered purely from active users in scope)
    discoveredRoles.forEach((role) => {
      const displayRole = formatRoleLabel(role.name);
      options.push({
        value: role.id ? `roleId:${role.id}` : `roleName:${role.name}`,
        label: `All ${displayRole}s (${role.userCount})`,
      });
    });

    // 2. Individual Users sorted by role rank descending, then alphabetical by name
    const sortedUsers = [...filteredUsers].sort((a, b) => {
      const infoA = getRoleInfo(a);
      const infoB = getRoleInfo(b);
      if (infoB.roleRank !== infoA.roleRank) {
        return infoB.roleRank - infoA.roleRank;
      }
      return (a.name || '').localeCompare(b.name || '');
    });

    sortedUsers.forEach((u) => {
      const { roleName } = getRoleInfo(u);
      const displayRole = formatRoleLabel(roleName);
      options.push({
        value: `userId:${u.id}`,
        label: `${u.name}${displayRole ? ` (${displayRole})` : ''}`,
      });
    });

    return options;
  }, [usersQuery.data, user?.primaryRoleRank, user?.primaryRole]);

  const handleUserFilterChange = (val) => {
    setUserFilter(val || '');
    if (val && scope === 'mine') {
      setScope('all');
    }
  };

  // Synchronize active filters with URL SearchParams for shareable URLs and browser navigation
  useEffect(() => {
    const nextParams = new URLSearchParams();
    if (scope && scope !== (isIse ? 'mine' : 'all')) {
      nextParams.set('scope', scope);
    }
    if (searchTerm) {
      nextParams.set('search', searchTerm);
    }
    if (companyFilter) {
      nextParams.set('companyId', companyFilter);
    }
    if (branchFilter) {
      nextParams.set('branchId', branchFilter);
    }
    if (userFilter) {
      if (userFilter.startsWith('userId:')) {
        nextParams.set('userId', userFilter.replace('userId:', ''));
      } else if (userFilter.startsWith('roleId:')) {
        nextParams.set('roleId', userFilter.replace('roleId:', ''));
      } else if (userFilter.startsWith('roleName:') || userFilter.startsWith('role:')) {
        nextParams.set('ownerRole', userFilter.replace(/^role(Name)?:/, ''));
      } else {
        nextParams.set('userFilter', userFilter);
      }
    }
    if (stageFilter?.type === 'status' && stageFilter.value) {
      nextParams.set('status', stageFilter.value);
    } else if (stageFilter?.type === 'stageId' && stageFilter.value) {
      nextParams.set('stageId', String(stageFilter.value));
    }

    if (nextParams.toString() !== searchParams.toString()) {
      setSearchParams(nextParams, { replace: true });
    }
  }, [scope, searchTerm, companyFilter, branchFilter, userFilter, stageFilter, isIse, searchParams, setSearchParams]);

  // Close stage filter dropdown on outside click
  useEffect(() => {
    if (!stageFilterOpen) return;
    const handler = (e) => {
      if (stageFilterRef.current && !stageFilterRef.current.contains(e.target)) {
        setStageFilterOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    document.addEventListener('touchstart', handler);
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('touchstart', handler);
    };
  }, [stageFilterOpen]);

  // ── Stages ─────────────────────────────────────────────────────────────────
  const oppStagesQuery = useQuery({
    queryKey: ['opportunity-stages', companyFilter || user?.companyId],
    queryFn: async () => {
      const scopeId = companyFilter || user?.companyId || null;
      const res = await getOpportunityStages(scopeId ? { companyId: scopeId } : {});
      const raw = res?.data || res;
      return Array.isArray(raw) && raw.length > 0 ? raw : DEFAULT_STAGES;
    },
    placeholderData: DEFAULT_STAGES,
    staleTime: 30000,
  });
  const stages = oppStagesQuery.data || DEFAULT_STAGES;

  // ── Form Data ──────────────────────────────────────────────────────────────
  const leadsQuery = useLeadsQuery({
    withoutOpenOpportunity: 'true',
    limit: 500,
    companyId: companyFilter || user?.companyId,
    ...(branchFilter ? { branchId: branchFilter } : {}),
  });
  const leads =
    leadsQuery.data?.data?.leads ||
    leadsQuery.data?.leads ||
    (Array.isArray(leadsQuery.data?.data) ? leadsQuery.data.data : []) ||
    (Array.isArray(leadsQuery.data) ? leadsQuery.data : []);

  const coursesQuery = useCoursesQuery();
  const courses =
    coursesQuery.data?.data?.courses ||
    coursesQuery.data?.courses ||
    (Array.isArray(coursesQuery.data?.data) ? coursesQuery.data.data : []) ||
    (Array.isArray(coursesQuery.data) ? coursesQuery.data : []);

  // ── Modals & Drawers ───────────────────────────────────────────────────────
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [selectedOpportunityId, setSelectedOpportunityId] = useState(null);
  const [closingOpportunity, setClosingOpportunity] = useState(null);
  // pendingStageId stores the target stage when drag triggers the closure modal
  const [pendingStageId, setPendingStageId] = useState(null);
  const [closeOutcome, setCloseOutcome] = useState('WON');
  const [closeRemarks, setCloseRemarks] = useState('');
  const [actualCloseDate, setActualCloseDate] = useState('');

  // Win/Loss reasons (fetched when needed)
  const winLossReasonsQuery = useQuery({
    queryKey: ['winLossReasons', companyFilter || user?.companyId],
    queryFn: async () => {
      const scopeId = companyFilter || user?.companyId || null;
      const res = await getWinLossReasons(scopeId ? { companyId: scopeId } : {});
      const raw = res?.data || res;
      return Array.isArray(raw) ? raw : [];
    },
    enabled: !!closingOpportunity && closeOutcome === 'LOST',
    staleTime: 60000,
  });

  // ── Main Data Query ────────────────────────────────────────────────────────
  const isRoleId = userFilter?.startsWith('roleId:');
  const isRoleName = userFilter?.startsWith('roleName:') || userFilter?.startsWith('role:');
  const isUserId = userFilter?.startsWith('userId:');
  const rawOwnerId = !isRoleId && !isRoleName && !isUserId && userFilter ? userFilter : null;

  const queryParams = {
    search: searchTerm,
    scope: scope,
    limit: 100,
    ...(stageFilter?.type === 'status' && { status: stageFilter.value }),
    ...(stageFilter?.type === 'stageId' && { stageId: stageFilter.value }),
    ...(companyFilter && { companyId: companyFilter }),
    ...(branchFilter && { branchId: branchFilter }),
    ...(isRoleId && { roleId: userFilter.replace('roleId:', '') }),
    ...(isRoleName && { ownerRole: userFilter.replace(/^role(Name)?:/, '') }),
    ...(isUserId && { ownerId: userFilter.replace('userId:', '') }),
    ...(rawOwnerId && { ownerId: rawOwnerId }),
  };
  const { data, isLoading, isError, error, isFetching } = useOpportunitiesQuery(queryParams, { allPages: true });

  const createMutation = useCreateOpportunityMutation();
  const updateMutation = useUpdateOpportunityMutation();
  const closeMutation = useCloseOpportunityMutation();
  const moveStageMutation = useMoveOpportunityStageMutation();

  const [localOpportunities, setLocalOpportunities] = useState([]);
  const snapshotRef = useRef(null);
  const inFlightCountRef = useRef(0);

  useEffect(() => {
    if (data?.items && inFlightCountRef.current === 0) {
      setLocalOpportunities(data.items);
    }
  }, [data?.items]);

  const opportunities = localOpportunities;

  const handleStageChange = (opportunityId, newStageId) => {
    const targetStageId = Number(newStageId);
    const targetStageObj = stages.find((s) => Number(s.id) === targetStageId);

    const isWon = targetStageObj?.stageType === 'WON' || targetStageObj?.code === 'WON' || ['won', 'closure'].includes(targetStageObj?.name?.toLowerCase());
    const isLost = targetStageObj?.stageType === 'LOST' || targetStageObj?.code === 'LOST' || targetStageObj?.name?.toLowerCase() === 'lost';
    const isCancelled = targetStageObj?.stageType === 'CANCELLED' || targetStageObj?.code === 'CANCELLED' || targetStageObj?.name?.toLowerCase() === 'cancelled';

    // Intercept drag and drop to system closure stages and trigger closure modal
    if (isWon || isLost || isCancelled) {
      const outcome = isWon ? 'WON' : isLost ? 'LOST' : 'CANCELLED';
      const oppObj = opportunities.find((o) => Number(o.id) === Number(opportunityId));
      setActualCloseDate('');
      setCloseOutcome(outcome);
      setClosingOpportunity(oppObj);
      setPendingStageId(targetStageId);
      return;
    }

    snapshotRef.current = [...localOpportunities];
    inFlightCountRef.current += 1;
    setLocalOpportunities((prev) =>
      prev.map((opp) =>
        Number(opp.id) === Number(opportunityId)
          ? { ...opp, stageId: targetStageId, stage: targetStageObj || opp.stage, status: 'OPEN' }
          : opp
      )
    );
    moveStageMutation.mutate(
      { id: opportunityId, data: { newStageId: targetStageId } },
      {
        onSuccess: () => {
          inFlightCountRef.current = Math.max(0, inFlightCountRef.current - 1);
        },
        onError: () => {
          inFlightCountRef.current = Math.max(0, inFlightCountRef.current - 1);
          if (snapshotRef.current) setLocalOpportunities(snapshotRef.current);
        },
      }
    );
  };

  const handleCreateSubmit = async (formData) => {
    await createMutation.mutateAsync(formData);
    setIsCreateOpen(false);
  };

  const handleConfirmClose = async (reasonId = null, extraRemarks = null) => {
    if (!closingOpportunity || (closeOutcome === 'WON' && !actualCloseDate)) return;

    // Resolve the target stage by stageType (WON / LOST / CANCELLED) from the stages list.
    const targetStageObj = stages.find(
      (s) =>
        s.stageType === closeOutcome ||
        s.code === closeOutcome ||
        s.name?.toUpperCase() === closeOutcome
    ) || (pendingStageId ? stages.find((s) => Number(s.id) === Number(pendingStageId)) : null);

    const targetStageId = targetStageObj?.id ?? pendingStageId ?? closingOpportunity.stageId;

    // Optimistically move the card to the correct column immediately
    setLocalOpportunities((prev) =>
      prev.map((opp) =>
        Number(opp.id) === Number(closingOpportunity.id)
          ? {
            ...opp,
            status: closeOutcome,
            stageId: targetStageId,
            stage: targetStageObj || opp.stage,
          }
          : opp
      )
    );

    // Capture before clearing state (state will be null after setClosingOpportunity(null))
    const oppId = closingOpportunity.id;
    const outcome = closeOutcome;
    const remarks = extraRemarks !== null ? extraRemarks : closeRemarks;
    const originalOpp = closingOpportunity;

    // Dismiss modal so the user sees the card move instantly
    setClosingOpportunity(null);
    setPendingStageId(null);
    setCloseRemarks('');
    setActualCloseDate('');

    try {
      const payload = { outcome, remarks, ...(outcome === 'WON' && { actualCloseDate }) };
      if (reasonId) payload.reasonId = reasonId;
      await closeMutation.mutateAsync({
        id: oppId,
        data: payload,
      });
    } catch (err) {
      // Roll back on error
      setLocalOpportunities((prev) =>
        prev.map((opp) =>
          Number(opp.id) === Number(oppId)
            ? { ...opp, status: originalOpp.status, stageId: originalOpp.stageId, stage: originalOpp.stage }
            : opp
        )
      );
    }
  };

  // ── Metrics ────────────────────────────────────────────────────────────────
  const totalPipelineRevenue = opportunities.reduce((acc, opp) => acc + Number(opp.expectedRevenue || 0), 0);
  const totalWonRevenue = opportunities.filter((opp) => opp.status === 'WON').reduce((acc, opp) => acc + Number(opp.expectedRevenue || 0), 0);
  const activeOpportunitiesCount = opportunities.filter(
    (opp) => !['WON', 'LOST', 'CANCELLED'].includes(opp.status?.toUpperCase())
  ).length;

  const [page, setPage] = useState(1);
  const limit = 10;

  // Reset pagination to page 1 whenever any filter or search changes
  useEffect(() => {
    setPage(1);
  }, [searchTerm, stageFilter, companyFilter, branchFilter, userFilter, scope]);

  const hasActiveFilters = !!(searchTerm || stageFilter || companyFilter || branchFilter || userFilter);
  const totalOpportunities = opportunities.length;
  const totalPages = Math.ceil(totalOpportunities / limit) || 1;
  const paginatedOpportunities = viewMode === 'spreadsheet'
    ? opportunities.slice((page - 1) * limit, page * limit)
    : opportunities;

  const tableLoadingState = isLoading ? 'loading' : isError ? 'error' : opportunities.length === 0 ? 'empty' : 'success';

  return (
    <NextFollowupProvider leadIds={paginatedOpportunities.map(opp => opp.leadId ?? opp.lead?.id)}>
    <div className="max-w-7xl mx-auto space-y-4 animate-in fade-in duration-300">
      {/* ── Page Header ─────────────────────────────────────────────── */}
      <PageHeader
        icon={Target}
        iconClassName="bg-orange-50 text-orange-600 border border-orange-100"
        title="Opportunities Engine"
        description="Manage sales pipeline deals, track revenue forecasting, and close opportunities."
        actions={
          <button
            type="button"
            onClick={() => opportunitiesQuery.refetch()}
            className="p-2 text-slate-400 hover:text-orange-500 transition-colors focus:outline-none cursor-pointer"
            title="Refresh Data"
          >
            <RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} />
          </button>
        }
      />

      {/* ── Metrics Row ─────────────────────────────────────────────── */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <MetricCardSkeleton />
          <MetricCardSkeleton />
          <MetricCardSkeleton />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white p-4 border border-slate-200 flex items-center justify-between">
            <div>
              <span className="text-xs text-slate-500 font-medium block mb-1">Total Pipeline Value</span>
              <span className="text-xl font-bold text-slate-900">
                ₹{totalPipelineRevenue.toLocaleString('en-IN')}
              </span>
            </div>
            <div className="w-10 h-10 rounded-md bg-orange-50 border border-orange-100 flex items-center justify-center text-orange-600">
              <IndianRupee className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-white p-4 border border-slate-200 flex items-center justify-between">
            <div>
              <span className="text-xs text-slate-500 font-medium block mb-1">Closed Won Revenue</span>
              <span className="text-xl font-bold text-emerald-600">
                ₹{totalWonRevenue.toLocaleString('en-IN')}
              </span>
            </div>
            <div className="w-10 h-10 rounded-md bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600">
              <TrendingUp className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-white p-4 border border-slate-200 flex items-center justify-between">
            <div>
              <span className="text-xs text-slate-500 font-medium block mb-1">Active Opportunities</span>
              <span className="text-xl font-bold text-slate-900">
                {activeOpportunitiesCount} {activeOpportunitiesCount === 1 ? 'Deal' : 'Deals'}
              </span>
            </div>
            <div className="w-10 h-10 rounded-md bg-amber-50 border border-amber-100 flex items-center justify-center text-amber-600">
              <Target className="w-5 h-5" />
            </div>
          </div>
        </div>
      )}

      {/* ── Scope Tabs (All / Mine) ── */}
      <div className="flex items-center gap-6 border-b border-slate-200 px-1 pt-1">
        {canViewAll && (
          <button
            type="button"
            onClick={() => setScope('all')}
            className={`pb-3 font-semibold text-sm transition-colors flex items-center gap-2 cursor-pointer ${scope === 'all'
              ? 'text-orange-600 border-b-2 border-orange-600'
              : 'text-slate-500 hover:text-slate-700 border-b-2 border-transparent'
              }`}
          >
            <Layers size={16} /> All
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setScope('mine');
            setUserFilter('');
          }}
          className={`pb-3 font-semibold text-sm transition-colors flex items-center gap-2 cursor-pointer ${scope === 'mine'
            ? 'text-orange-600 border-b-2 border-orange-600'
            : 'text-slate-500 hover:text-slate-700 border-b-2 border-transparent'
            }`}
        >
          <UserCheck size={16} /> Mine
        </button>
      </div>

      <div className="bg-white p-3.5 border border-slate-200">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Filters on Left */}
          <div className="flex flex-wrap items-center gap-3 flex-1">
            {/* Search */}
            <div className="w-full sm:w-64">
              <SearchInput
                placeholder="Search by lead ID, name, title..."
                value={searchTerm}
                onChange={(val) => setSearchTerm(val)}
              />
            </div>

            {/* Stage Filter — searchable status dropdown */}
            <div className="w-full sm:w-44">
              <SelectField
                placeholder="All Statuses"
                value={stageFilter ? stageFilter.value : ''}
                onChange={(val) => {
                  if (!val) {
                    setStageFilter(null);
                  } else {
                    const statusOpts = [
                      { label: 'Open', type: 'status', value: 'OPEN' },
                      { label: 'Closure', type: 'status', value: 'WON' },
                      { label: 'Lost', type: 'status', value: 'LOST' },
                      { label: 'Cancelled', type: 'status', value: 'CANCELLED' },
                    ];
                    const selected = statusOpts.find((s) => s.value === val);
                    setStageFilter(selected || null);
                  }
                }}
                allowEmptyOption={true}
                searchable={true}
                options={[
                  { value: 'OPEN', label: 'Open' },
                  { value: 'WON', label: 'Closure' },
                  { value: 'LOST', label: 'Lost' },
                  { value: 'CANCELLED', label: 'Cancelled' },
                ]}
              />
            </div>

            {/* Company Filter — Super Admin only */}
            {canFilterByCompany && (
              <div className="w-full sm:w-44">
                <SelectField
                  placeholder="All Companies"
                  value={companyFilter}
                  onChange={(val) => setCompanyFilter(val === undefined ? '' : val)}
                  allowEmptyOption
                  searchable={true}
                  isLoading={companiesQuery.isLoading}
                  options={companies.map((c) => ({ value: String(c.id), label: c.name }))}
                />
              </div>
            )}

            {/* Branch Filter — SA and Company Admin */}
            {canFilterByBranch && (!canFilterByCompany || companyFilter) && (
              <div className="w-full sm:w-44">
                <SelectField
                  placeholder="All Branches"
                  value={branchFilter}
                  onChange={(val) => setBranchFilter(val === undefined ? '' : val)}
                  allowEmptyOption
                  searchable={true}
                  isLoading={branchesQuery.isLoading}
                  options={branches.map((b) => ({ value: String(b.id), label: b.name }))}
                />
              </div>
            )}

            {/* User / Role Filter — BM and Above */}
            {canFilterByUser && (
              <div className="w-full sm:w-52">
                <SelectField
                  placeholder="All Users / Roles"
                  value={userFilter}
                  onChange={handleUserFilterChange}
                  allowEmptyOption
                  searchable={true}
                  isLoading={usersQuery.isLoading}
                  options={userOptions}
                />
              </div>
            )}

            {/* Clear Filters */}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setStageFilter(null);
                  setCompanyFilter('');
                  setBranchFilter('');
                  setUserFilter('');
                  setPage(1);
                  setSearchParams({}, { replace: true });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold uppercase tracking-wider text-orange-600 hover:text-orange-700 bg-orange-50 hover:bg-orange-100 border border-orange-200 rounded-lg transition-all cursor-pointer whitespace-nowrap"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            )}

            {/* Refetch Loading Indicator */}
            {isFetching && !isLoading && (
              <div className="flex items-center gap-2 px-3 py-1.5 bg-orange-50 border border-orange-100 rounded-md">
                <svg className="animate-spin h-3.5 w-3.5 text-orange-500" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
                <span className="text-xs font-medium text-indigo-600">Filtering...</span>
              </div>
            )}
          </div>

          {/* Action Controls on Right */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* View Toggle */}
            <div className="flex items-center bg-slate-100 p-1 rounded-lg border border-slate-200 shrink-0 h-[38px]">
              <button
                type="button"
                onClick={() => setViewMode('kanban')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-bold transition-all h-[28px] cursor-pointer ${viewMode === 'kanban' ? 'bg-white text-orange-600 border border-slate-200/80 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                  }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" /> Kanban
              </button>
              <button
                type="button"
                onClick={() => setViewMode('spreadsheet')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-bold transition-all h-[28px] cursor-pointer ${viewMode === 'spreadsheet' ? 'bg-white text-orange-600 border border-slate-200/80 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                  }`}
              >
                <TableIcon className="w-3.5 h-3.5" /> Table
              </button>
            </div>

            {hasPermission(PERMISSIONS.MANAGE_STAGES) && (
              <Button
                size="small"
                variant="outlined"
                startIcon={<GitBranch className="w-4 h-4" />}
                onClick={() => navigate('/opportunities/stages')}
                sx={{
                  height: '38px',
                  borderRadius: '8px',
                  borderColor: '#cbd5e1',
                  color: '#475569',
                  fontSize: '12px',
                  fontWeight: 600,
                  textTransform: 'none',
                  whiteSpace: 'nowrap',
                  '&:hover': { backgroundColor: '#f8fafc', borderColor: '#94a3b8' },
                }}
              >
                Manage Stages
              </Button>
            )}

            {canCreateOpportunity && (
              <Button
                size="small"
                variant="contained"
                startIcon={<Plus className="w-4 h-4" />}
                onClick={() => setIsCreateOpen(true)}
                sx={{
                  height: '38px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--brand-500, #474ce1)',
                  fontSize: '12px',
                  fontWeight: 700,
                  textTransform: 'none',
                  whiteSpace: 'nowrap',
                  '&:hover': { backgroundColor: 'var(--brand-600, #242ae1)' },
                }}
              >
                New Opportunity
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* ── Main View ────────────────────────────────────────────────── */}
      {isLoading ? (
        viewMode === 'kanban' ? (
          <KanbanSkeleton stageCount={stages.length || 5} />
        ) : (
          <div className="bg-white border border-slate-200 overflow-hidden">
            <OpportunitySpreadsheet opportunities={[]} loadingState="loading" />
          </div>
        )
      ) : isError ? (
        <div className="bg-white border border-rose-200 p-12 flex flex-col items-center gap-4 text-center">
          <div className="w-14 h-14 rounded-xl bg-rose-50 flex items-center justify-center text-rose-400">
            <Target className="w-7 h-7" />
          </div>
          <div>
            <p className="font-bold text-slate-800 text-base">Failed to load opportunities</p>
            <p className="text-sm text-slate-500 mt-1">{error?.message || 'Something went wrong. Please try again.'}</p>
          </div>
          <button
            onClick={() => window.location.reload()}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-sm font-semibold transition-colors"
          >
            Retry
          </button>
        </div>
      ) : viewMode === 'kanban' ? (
        isSuperAdmin && !companyFilter ? (
          <div className="bg-white border border-slate-200 p-12 flex flex-col items-center gap-4 text-center">
            <div className="w-14 h-14 rounded-xl bg-orange-50 flex items-center justify-center text-orange-500">
              <Building2 className="w-6 h-6" />
            </div>
            <div>
              <p className="font-bold text-slate-800 text-base">Select a Company</p>
              <p className="text-sm text-slate-500 mt-1">Opportunity pipelines and custom stages are managed per company. Select a company from the filters above to view the Kanban board.</p>
            </div>
          </div>
        ) : (
          <OpportunityKanban
            opportunities={opportunities}
            stages={stages}
            onCardClick={(opp) =>
              navigate(`/opportunities/${opp.id}`, {
                state: { leadName: opp.lead?.name || opp.opportunityName, opportunityName: opp.opportunityName },
              })
            }
            onStageChange={handleStageChange}
          />
        )
      ) : (
        <div className="space-y-4">
          <OpportunitySpreadsheet
            opportunities={paginatedOpportunities}
            loadingState={tableLoadingState}
            onRowClick={(opp) =>
              navigate(`/opportunities/${opp.id}`, {
                state: { leadName: opp.lead?.name || opp.opportunityName, opportunityName: opp.opportunityName },
              })
            }
            onCloseClick={(opp) => { setCloseOutcome('WON'); setActualCloseDate(''); setClosingOpportunity(opp); }}
          />
          {!isLoading && !isError && (
            <Pagination
              pagination={{
                page,
                totalPages,
                total: totalOpportunities,
                limit,
              }}
              onPageChange={(newPage) => setPage(newPage)}
              isLoading={isLoading}
              entityName="opportunities"
            />
          )}
        </div>
      )}

      {/* ── Create Opportunity Slideover ──────────────────────────── */}
      <CreateOpportunitySlideover
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onSubmit={handleCreateSubmit}
        isLoading={createMutation.isPending}
        stages={stages}
        courses={courses}
        leads={leads}
      />

      {/* ── Opportunity Detail Drawer ─────────────────────────────── */}
      <OpportunityDetailDrawer
        opportunityId={selectedOpportunityId}
        isOpen={!!selectedOpportunityId}
        onClose={() => setSelectedOpportunityId(null)}
        onCloseOpportunityClick={(opp) => {
          setSelectedOpportunityId(null);
          setCloseOutcome('WON');
          setActualCloseDate('');
          setClosingOpportunity(opp);
        }}
      />

      {/* ── Close Opportunity Confirm / Reason Modal ──────────────────────── */}
      {closingOpportunity && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-md border border-slate-200 shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-md bg-orange-50 border border-orange-100 flex items-center justify-center text-orange-600 shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 leading-tight">
                    Close Opportunity Outcome
                  </h3>
                  <span className="text-xs text-slate-500 font-medium">
                    Select final outcome for {closingOpportunity.opportunityName}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setClosingOpportunity(null);
                  setPendingStageId(null);
                  setCloseRemarks('');
                }}
                disabled={closeMutation.isPending}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-md transition-colors"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            {/* Outcome Selection Buttons */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-700 block">Select Final Deal Outcome</label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setCloseOutcome('WON')}
                  className={`p-3 rounded-md border text-center transition-all cursor-pointer flex flex-col items-center gap-1 text-xs font-bold ${closeOutcome === 'WON'
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm ring-2 ring-emerald-200'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>CLOSURE</span>
                </button>

                <button
                  type="button"
                  onClick={() => setCloseOutcome('LOST')}
                  className={`p-3 rounded-md border text-center transition-all cursor-pointer flex flex-col items-center gap-1 text-xs font-bold ${closeOutcome === 'LOST'
                    ? 'bg-rose-600 text-white border-rose-600 shadow-sm ring-2 ring-rose-200'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                >
                  <XCircle className="w-4 h-4" />
                  <span>CLOSED LOST</span>
                </button>

                <button
                  type="button"
                  onClick={() => setCloseOutcome('CANCELLED')}
                  className={`p-3 rounded-md border text-center transition-all cursor-pointer flex flex-col items-center gap-1 text-xs font-bold ${closeOutcome === 'CANCELLED'
                    ? 'bg-slate-800 text-white border-slate-800 shadow-sm ring-2 ring-slate-300'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                >
                  <Activity className="w-4 h-4" />
                  <span>CANCELLED</span>
                </button>
              </div>
            </div>

            {closeOutcome === 'WON' && (
              <label className="block space-y-1 text-xs font-bold text-slate-700">
                Closure Done Date <span className="text-rose-600">*</span>
                <input type="date" value={actualCloseDate} onChange={(e) => setActualCloseDate(e.target.value)}
                  max={new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10)}
                  required className="block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm" />
                <span className="block font-normal text-slate-500">Use the day the deal was actually won.</span>
              </label>
            )}
            {/* Remarks Textarea */}
            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-700 block">Closing Remarks / Notes</label>
              <textarea
                rows={3}
                value={closeRemarks}
                onChange={(e) => setCloseRemarks(e.target.value)}
                placeholder="Enter closure details (e.g. Contract signed for ₹25,000 package or competitor selected)..."
                className="w-full p-2.5 rounded-md border border-slate-200 text-xs text-slate-800 outline-none focus:ring-2 focus:ring-orange-200 focus:border-orange-500 transition-all resize-none"
              />
            </div>

            {/* Actions */}
            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={closeMutation.isPending}
                onClick={() => {
                  setClosingOpportunity(null);
                  setPendingStageId(null);
                  setCloseRemarks('');
                }}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-md border border-slate-200 transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={closeMutation.isPending || (closeOutcome === 'WON' && !actualCloseDate)}
                onClick={() => handleConfirmClose(null, closeRemarks)}
                className={`px-4 py-2 text-xs font-bold text-white rounded-md shadow-xs transition-colors cursor-pointer flex items-center gap-2 disabled:opacity-60 ${closeOutcome === 'WON'
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : closeOutcome === 'LOST'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-slate-800 hover:bg-slate-900'
                  }`}
              >
                {closeMutation.isPending ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Closing Deal...</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Confirm Outcome</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
    </NextFollowupProvider>
  );
};

export default OpportunitiesPage;
