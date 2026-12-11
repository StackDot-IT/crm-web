import { NextFollowupProvider } from '../../followups/components/NextFollowup';
import { useState, useRef, useCallback, useMemo, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import {
  DndContext,
  DragOverlay,
  pointerWithin,
  closestCenter,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { Plus, ArrowLeft, RefreshCw, AlertCircle, Kanban, Upload, SlidersHorizontal, Layers, UserCheck, ChevronDown, ChevronRight, Search, Check } from 'lucide-react';
import { useKanban } from '../hooks/useKanban';
import { usePipelines } from '../../pipelines/hooks/usePipelines';
import { useKanbanFilters } from '../hooks/useKanbanFilters';
import { KanbanFilterSidebar } from '../components/KanbanFilterSidebar';
import { useAuth } from '../../../app/providers/AuthProvider';
import { PERMISSIONS } from '../../../lib/constants/permissions';
import { useLoader } from '../../../shared/context/LoaderContext';
import KanbanColumn from '../components/KanbanColumn';
import LeadCard from '../components/LeadCard';
import LeadCreateModal from '../components/LeadCreateModal';
import LeadImportModal from '../components/LeadImportModal';
import LeadDetailDrawer from '../components/LeadDetailDrawer';
import LeadEditModal from '../components/LeadEditModal';
import LeadDeleteModal from '../components/LeadDeleteModal';
import LostReasonModal from '../components/LostReasonModal';
import { toast } from '../../../shared/utils/toast';
import { isTerminalStage, requiresReason, isClosureStage } from '../../pipelines/utils/stageRules';
import ClosurePopupModal from '../../pipelines/components/ClosurePopupModal';
import { createFromPipelineClosure } from '../../opportunities/services/opportunityService';
import { useQuery, useQueryClient } from '@tanstack/react-query';


/**
 * LeadsKanbanPage — Main Kanban board orchestrator.
 *
 * Layout:
 *   [ KanbanFilterSidebar ] [ Kanban board (horizontal scroll) ]
 *
 *   Desktop (lg+): Sidebar is a fixed-width panel, collapsible to icon rail.
 *   Mobile/Tablet: Sidebar is a slide-over drawer triggered by the header button.
 *
 * Filter flow (unchanged):
 *   1. Sidebar edits draftFilters locally — no API calls.
 *   2. Apply → commits draft to URL → one API request.
 *   3. isRefetching → board dims subtly, Apply shows spinner.
 *   4. On complete → success toast.
 */

/**
 * Custom collision detector for the Kanban board.
 *
 * Strategy:
 *  1. Try pointerWithin first — most accurate when pointer is inside a column.
 *  2. Fall back to closestCenter when pointer is between columns or near edges.
 *
 * This prevents the closestCorners bug (wrong column activates) while also
 * preventing the pointerWithin bug (no column activates near column edges).
 */
const kanbanCollision = (args) => {
  const pointerHits = pointerWithin(args);
  if (pointerHits.length > 0) return pointerHits;
  return closestCenter(args);
};

const LeadsKanbanPage = () => {
  const { id: pipelineId } = useParams();
  const navigate = useNavigate();
  const { hasPermission, user } = useAuth();
  const queryClient = useQueryClient();
  const { forceHideLoader } = useLoader();
  const { pipelines, loading: loadingPipelines } = usePipelines();

  // Remember active pipeline in localStorage
  useEffect(() => {
    if (pipelineId && user?.id) {
      try {
        localStorage.setItem(`last_active_pipeline_${user.id}`, String(pipelineId));
      } catch {}
    }
  }, [pipelineId, user?.id]);

  // Dropdown state for pipeline switcher
  const [isPipelineDropdownOpen, setIsPipelineDropdownOpen] = useState(false);
  const [pipelineSearchTerm, setPipelineSearchTerm] = useState('');
  const pipelineDropdownRef = useRef(null);

  useEffect(() => {
    function handleClickOutside(event) {
      if (pipelineDropdownRef.current && !pipelineDropdownRef.current.contains(event.target)) {
        setIsPipelineDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filteredPipelines = useMemo(() => {
    if (!pipelines) return [];
    if (!pipelineSearchTerm.trim()) return pipelines;
    return pipelines.filter((p) =>
      p.name.toLowerCase().includes(pipelineSearchTerm.toLowerCase())
    );
  }, [pipelines, pipelineSearchTerm]);

  // ── Role Scoping (All vs Mine) ──────────────────────────────────────────
  const isIse = user?.primaryRole === 'ISE' || Number(user?.primaryRoleRank) <= 20;
  const canViewAll = !isIse;
  const [scope, setScope] = useState(() => (isIse ? 'mine' : 'all'));

  useEffect(() => {
    if (isIse && scope !== 'mine') {
      setScope('mine');
    }
  }, [isIse, scope]);

  // ── Sidebar collapse/mobile state ───────────────────────────────────────
  // Desktop: start expanded. Persisted in localStorage so it survives navigation.
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    try { return localStorage.getItem('kanban-sidebar-collapsed') === 'true'; } catch { return false; }
  });
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  // ── Closure Popup state (Auto-opportunity from CLOSURE drop) ────────
  const [showClosurePopup, setShowClosurePopup] = useState(false);
  const [pendingClosureLead, setPendingClosureLead] = useState(null);
  const [isClosureSubmitting, setIsClosureSubmitting] = useState(false);

  // ── Lost Reason Modal state (Sprint 4) ─────────────────────────────
  // When drag targets a LOST stage, we intercept and store the pending move
  // here instead of calling moveCard immediately.
  const [lostReasonModal, setLostReasonModal] = useState(null); // { leadId, fromStageId, toStageId, leadName, targetStageName }
  const [isMovingLead, setIsMovingLead] = useState(false);

  const handleToggleCollapse = useCallback(() => {
    setIsSidebarCollapsed((v) => {
      const next = !v;
      try { localStorage.setItem('kanban-sidebar-collapsed', String(next)); } catch { }
      return next;
    });
  }, []);

  // ── Filter state (staged: draft → applied) ──────────────────────────────
  const {
    draftFilters,
    setDraftFilters,
    apiParams,
    hasActiveFilters,
    hasDraftActiveFilters,
    applyFilters,
    resetFilters,
    isDirty,
    dateRangeError,
  } = useKanbanFilters();

  // ── Board state ──────────────────────────────────────────────────────────
  const kanbanParams = useMemo(() => {
    const params = { ...apiParams };
    if (scope === 'mine' && user?.id) {
      params.assignedToId = user.id;
    }
    return params;
  }, [apiParams, scope, user?.id]);

  const {
    columns,
    orderedStages,
    loading,
    isRefetching,
    error,
    moveCard,
    addLeadToColumn,
    updateLeadLocal,
    deleteLeadLocal,
    refetch,
    pipelineName,
    assignableUsers,
  } = useKanban(pipelineId, kanbanParams);

  // Dedicated courses query for the ClosurePopupModal Service dropdown.
  const { data: coursesRes } = useQuery({
    queryKey: ['courses-active-kanban', user?.companyId],
    queryFn: () =>
      courseService.getCourses({ status: 'ACTIVE', companyId: user?.companyId, limit: 200 }),
    enabled: !!user?.companyId,
    staleTime: 5 * 60 * 1000, // 5 min — courses rarely change mid-session
  });
  const courses =
    coursesRes?.data?.courses ||
    coursesRes?.data?.data ||
    (Array.isArray(coursesRes?.data) ? coursesRes.data : []);

  // ── Toast feedback for filter actions ───────────────────────────────────
  const prevIsRefetchingRef = useRef(false);
  const pendingFilterActionRef = useRef(null);
  const isFirstLoadRef = useRef(true);

  const handleApplyFilters = useCallback(() => {
    pendingFilterActionRef.current = 'apply';
    applyFilters();
  }, [applyFilters]);

  const handleResetFilters = useCallback(() => {
    pendingFilterActionRef.current = 'reset';
    resetFilters();
  }, [resetFilters]);

  const handleRefetch = useCallback(() => {
    pendingFilterActionRef.current = 'refresh';
    refetch();
  }, [refetch]);

  useEffect(() => {
    const wasRefetching = prevIsRefetchingRef.current;
    prevIsRefetchingRef.current = isRefetching;

    if (isFirstLoadRef.current) {
      if (!loading && !isRefetching) isFirstLoadRef.current = false;
      return;
    }

    if (wasRefetching && !isRefetching && !error) {
      const action = pendingFilterActionRef.current;
      pendingFilterActionRef.current = null;
      if (action === 'apply') toast.success('Filters applied');
      else if (action === 'reset') toast.success('Filters reset');
      else if (action === 'refresh') toast.success('Board refreshed');
    }
  }, [isRefetching, loading, error]);

  // ── DnD setup ────────────────────────────────────────────────────────────
  const didHideInitialRouteLoaderRef = useRef(false);

  const [activeCard, setActiveCard] = useState(null);
  const [activeFrom, setActiveFrom] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [selectedLead, setSelectedLead] = useState(null);
  const [showImport, setShowImport] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const leadIdParam = searchParams.get('lead') || searchParams.get('leadId');

  // Auto-select lead on initial load if URL has ?lead=xxx
  useEffect(() => {
    if (leadIdParam && !loading && !selectedLead && columns) {
      let found = null;
      for (const col of Object.values(columns)) {
        found = col.leads?.find(l => String(l.id) === leadIdParam);
        if (found) break;
      }
      if (found) setSelectedLead(found);
    } else if (!leadIdParam && selectedLead) {
      setSelectedLead(null);
    }
  }, [leadIdParam, loading, columns, selectedLead]);

  const handleLeadClick = useCallback((lead) => {
    setSelectedLead(lead);
    setSearchParams(prev => {
      if (prev.get('lead') === String(lead.id)) return prev;
      const next = new URLSearchParams(prev);
      next.set('lead', lead.id);
      next.set('leadName', lead.name);
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  const handleCloseDrawer = useCallback(() => {
    setSelectedLead(null);
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.delete('lead');
      next.delete('leadName');
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  // Edit / Delete modal state
  const [editingLead, setEditingLead] = useState(null);
  const [deletingLead, setDeletingLead] = useState(null);

  const canCreate = hasPermission(PERMISSIONS.CREATE_LEAD);
  const canEdit = hasPermission(PERMISSIONS.EDIT_LEAD);

  // canManage gates Edit, Delete, and Kanban drag actions:
  const canManage = hasPermission(PERMISSIONS.MANAGE_KANBAN) || hasPermission(PERMISSIONS.MANAGE_LEADS) || canEdit || canCreate || !!(user?.permissions?.LEAD?.canCreate);

  const scrollContainerRef = useRef(null);
  const dragPositionRef = useRef({ x: 0, y: 0 });
  const autoScrollRafRef = useRef(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } })
  );

  const currentSpeedXRef = useRef(0);
  const currentSpeedYRef = useRef(0);

  const startAutoScroll = useCallback(() => {
    const tick = () => {
      const container = scrollContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const { x, y } = dragPositionRef.current;

      const thresholdX = Math.min(110, Math.max(50, rect.width * 0.22));
      const thresholdY = Math.min(70, Math.max(35, rect.height * 0.18));

      const distLeft = x - rect.left;
      const distRight = rect.right - x;
      const distTop = y - rect.top;
      const distBottom = rect.bottom - y;

      let targetSpeedX = 0;
      let targetSpeedY = 0;

      // Horizontal target speed calculation
      if (distLeft < thresholdX && container.scrollLeft > 0) {
        const intensity = Math.min(1, Math.max(0.15, (thresholdX - distLeft) / thresholdX));
        targetSpeedX = -Math.round(intensity * 22); // Negative for left
      } else if (distRight < thresholdX) {
        const maxScroll = container.scrollWidth - container.clientWidth;
        if (container.scrollLeft < maxScroll) {
          const intensity = Math.min(1, Math.max(0.15, (thresholdX - distRight) / thresholdX));
          targetSpeedX = Math.round(intensity * 22); // Positive for right
        }
      }

      // Vertical target speed calculation
      if (distTop < thresholdY && container.scrollTop > 0) {
        const intensity = Math.min(1, Math.max(0.15, (thresholdY - distTop) / thresholdY));
        targetSpeedY = -Math.round(intensity * 14);
      } else if (distBottom < thresholdY) {
        const maxScrollY = container.scrollHeight - container.clientHeight;
        if (container.scrollTop < maxScrollY) {
          const intensity = Math.min(1, Math.max(0.15, (thresholdY - distBottom) / thresholdY));
          targetSpeedY = Math.round(intensity * 14);
        }
      }

      // Physics LERP (Linear Interpolation) for buttery smooth momentum
      currentSpeedXRef.current = currentSpeedXRef.current * 0.72 + targetSpeedX * 0.28;
      currentSpeedYRef.current = currentSpeedYRef.current * 0.72 + targetSpeedY * 0.28;

      // Apply horizontal movement
      if (Math.abs(currentSpeedXRef.current) > 0.1) {
        if (currentSpeedXRef.current < 0 && container.scrollLeft > 0) {
          container.scrollLeft = Math.max(0, container.scrollLeft + currentSpeedXRef.current);
        } else if (currentSpeedXRef.current > 0) {
          const maxScroll = container.scrollWidth - container.clientWidth;
          if (container.scrollLeft < maxScroll) {
            container.scrollLeft = Math.min(maxScroll, container.scrollLeft + currentSpeedXRef.current);
          }
        }
      }

      // Apply vertical movement
      if (Math.abs(currentSpeedYRef.current) > 0.1) {
        if (currentSpeedYRef.current < 0 && container.scrollTop > 0) {
          container.scrollTop = Math.max(0, container.scrollTop + currentSpeedYRef.current);
        } else if (currentSpeedYRef.current > 0) {
          const maxScrollY = container.scrollHeight - container.clientHeight;
          if (container.scrollTop < maxScrollY) {
            container.scrollTop = Math.min(maxScrollY, container.scrollTop + currentSpeedYRef.current);
          }
        }
      }

      autoScrollRafRef.current = requestAnimationFrame(tick);
    };
    autoScrollRafRef.current = requestAnimationFrame(tick);
  }, []);

  const stopAutoScroll = useCallback(() => {
    currentSpeedXRef.current = 0;
    currentSpeedYRef.current = 0;
    if (autoScrollRafRef.current) {
      cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
  }, []);

  /**
   * Find which stage a lead currently lives in.
   * Returns the NUMERIC stage id (not stringified object key).
   */
  const findColumn = useCallback(
    (leadId) => {
      for (const col of Object.values(columns)) {
        if (col.leads.some((l) => l.id === leadId)) return col.stage.id;
      }
      return null;
    },
    [columns]
  );


  // Edit lead: open edit modal (permission already checked at render time)
  const handleEditLead = useCallback((lead) => {
    setEditingLead(lead);
  }, []);

  // Delete lead: open delete confirmation modal
  const handleDeleteLead = useCallback((lead) => {
    setDeletingLead(lead);
  }, []);

  // Called by LeadEditModal on successful update
  const handleLeadUpdated = useCallback((updatedLead) => {
    setEditingLead(null);
    updateLeadLocal(updatedLead.id, updatedLead);
    // If the detail drawer is open for this lead, refresh it too
    setSelectedLead((prev) => prev?.id === updatedLead.id ? { ...prev, ...updatedLead } : prev);
  }, [updateLeadLocal]);

  // Called by LeadDeleteModal on successful delete
  const handleLeadDeleted = useCallback((leadId) => {
    deleteLeadLocal(leadId);
    // Close detail drawer if it was showing the deleted lead
    setSelectedLead((prev) => prev?.id === leadId ? null : prev);
  }, [deleteLeadLocal]);


  // Real-time window pointer listener for auto-scrolling during drag
  const updatePointerPos = useCallback((e) => {
    const clientX = e.clientX ?? e.touches?.[0]?.clientX ?? e.changedTouches?.[0]?.clientX;
    const clientY = e.clientY ?? e.touches?.[0]?.clientY ?? e.changedTouches?.[0]?.clientY;
    if (clientX !== undefined && clientY !== undefined) {
      dragPositionRef.current = { x: clientX, y: clientY };
    }
  }, []);

  const handleDragStart = ({ active, activatorEvent }) => {
    // Attach global listeners for active pointer position tracking
    window.addEventListener('pointermove', updatePointerPos, { passive: true });
    window.addEventListener('touchmove', updatePointerPos, { passive: true });

    const initialX = activatorEvent?.clientX ?? activatorEvent?.nativeEvent?.clientX ?? activatorEvent?.touches?.[0]?.clientX ?? 0;
    const initialY = activatorEvent?.clientY ?? activatorEvent?.nativeEvent?.clientY ?? activatorEvent?.touches?.[0]?.clientY ?? 0;
    dragPositionRef.current = { x: initialX, y: initialY };

    // Read source stageId from DnD metadata attached in LeadCard's useSortable
    const data = active.data?.current;
    const rawId = active.id;
    const leadId = data?.leadId ?? Number(String(rawId).replace('card-', ''));
    const fromStageId = data?.stageId ?? findColumn(leadId);
    if (!fromStageId) return;

    setActiveFrom(fromStageId);
    let card = null;
    for (const col of Object.values(columns)) {
      const found = col.leads.find((l) => Number(l.id) === Number(leadId));
      if (found) {
        card = found;
        break;
      }
    }
    setActiveCard(card);
    startAutoScroll();
  };

  const handleDragMove = useCallback((event) => {
    const { activatorEvent, delta } = event;
    const startX = activatorEvent?.clientX ?? activatorEvent?.nativeEvent?.clientX ?? activatorEvent?.touches?.[0]?.clientX ?? 0;
    const startY = activatorEvent?.clientY ?? activatorEvent?.nativeEvent?.clientY ?? activatorEvent?.touches?.[0]?.clientY ?? 0;
    if (startX || startY) {
      dragPositionRef.current = { x: startX + (delta?.x ?? 0), y: startY + (delta?.y ?? 0) };
    }
  }, []);

  const handleDragEnd = async ({ active, over }) => {
    window.removeEventListener('pointermove', updatePointerPos);
    window.removeEventListener('touchmove', updatePointerPos);
    stopAutoScroll();
    const draggedCard = activeCard;
    const fromStage = activeFrom;
    setActiveCard(null);
    setActiveFrom(null);

    if (!over || !canManage || !fromStage || !draggedCard) return;

    // Resolve destination stageId robustly
    const overData = over.data?.current;
    let toStageId = overData?.stageId;

    if (!toStageId && over.id) {
      const strId = String(over.id);
      if (strId.startsWith('stage-')) {
        toStageId = Number(strId.replace('stage-', ''));
      } else if (strId.startsWith('card-')) {
        const targetLeadId = Number(strId.replace('card-', ''));
        toStageId = findColumn(targetLeadId);
      } else {
        const parsed = Number(strId);
        if (!isNaN(parsed)) toStageId = findColumn(parsed) || parsed;
      }
    }

    if (!toStageId) return;
    if (String(fromStage) === String(toStageId)) return;

    // ── Terminal lock: prevent dragging OUT of WON/CLOSURE stages or converted leads ─────────
    const fromStageObj = Object.values(columns).find(
      (col) => String(col.stage.id) === String(fromStage)
    )?.stage;
    if (isTerminalStage(fromStageObj) || draggedCard.qualificationStatus === 'CONVERTED') {
      toast.error(`Converted leads in "${fromStageObj?.name || 'Closure'}" stage cannot be moved to another stage.`);
      return;
    }

    // ── CLOSURE intercept: show popup before calling any stage API ────────
    const toStageObj = Object.values(columns).find(
      (col) => String(col.stage.id) === String(toStageId)
    )?.stage;

    if (isClosureStage(toStageObj)) {
      setPendingClosureLead({
        lead: draggedCard,
        targetStageId: toStageId,
        sourceStageId: fromStage,
      }); // store the lead and target closure stage being closed
      setShowClosurePopup(true);          // open the popup
      return;                             // DO NOT call moveCard or any stage API here
    }

    // ── LOST intercept: show reason modal before calling moveCard ─────────
    if (requiresReason(toStageObj)) {
      setLostReasonModal({
        leadId: draggedCard.id,
        fromStageId: fromStage,
        toStageId,
        leadName: draggedCard.name || 'this lead',
        targetStageName: toStageObj?.name || 'Lost',
      });
      return; // do NOT call moveCard yet — modal will do it
    }

    await moveCard(draggedCard.id, fromStage, toStageId);
  };

  // ── Closure Popup Modal handlers ────────────────────────────────────
  const handleClosureConfirm = useCallback(
    async ({ expectedRevenue, closingDate, productId }) => {
      const targetLead = pendingClosureLead?.lead || pendingClosureLead;
      if (!targetLead) return;
      setIsClosureSubmitting(true);
      try {
        const result = await createFromPipelineClosure(targetLead.id, {
          expectedRevenue,
          closingDate,
          productId: productId || null,
          stageId: pendingClosureLead?.targetStageId || null,
        });
        // Smart toast: show who the opportunity was assigned to (from backend response)
        const ownerName = result?.data?.owner?.name || result?.owner?.name;
        const toastMsg =
          ownerName && ownerName !== user?.name
            ? `Lead closed! Opportunity assigned to ${ownerName}.`
            : 'Lead closed! Opportunity created successfully.';
        toast.success(toastMsg);
        setShowClosurePopup(false);
        setPendingClosureLead(null);
        queryClient.invalidateQueries({ queryKey: ['dashboard'] });
        queryClient.invalidateQueries({ queryKey: ['opportunities'] });
        queryClient.invalidateQueries({ queryKey: ['revenue-metrics'] });
        refetch(); // Board refetches — lead is now in Closure stage column and locked
      } catch (err) {
        // Keep popup open so user can correct and retry
        toast.error(
          err?.response?.data?.message || err?.message || 'Failed to close lead. Please try again.'
        );
      } finally {
        setIsClosureSubmitting(false);
      }
    },
    [pendingClosureLead, refetch, user?.name]
  );

  const handleClosureCancel = useCallback(() => {
    // Lead stays in its previous column — popup was intercepted before stage API call
    setShowClosurePopup(false);
    setPendingClosureLead(null);
  }, []);

  // ── Lost Reason Modal handlers (Sprint 4) ───────────────────────────
  const handleLostReasonConfirm = useCallback(async (reason) => {
    if (!lostReasonModal) return;
    const { leadId, fromStageId, toStageId } = lostReasonModal;
    setIsMovingLead(true);
    try {
      await moveCard(leadId, fromStageId, toStageId, reason);
      setLostReasonModal(null);
    } catch {
      // Rollback handled inside moveCard
    } finally {
      setIsMovingLead(false);
    }
  }, [lostReasonModal, moveCard]);

  const handleLostReasonCancel = useCallback(() => {
    setLostReasonModal(null);
  }, []);

  const stageForLead = useCallback(
    (lead) => {
      for (const col of Object.values(columns)) {
        if (col.leads.some((l) => l.id === lead?.id)) return col.stage?.name;
      }
      return null;
    },
    [columns]
  );

  const handleLeadCreated = (lead) => {
    setShowForm(false);
    if (!lead) {
      refetch();
      return;
    }

    const currentPipelineId = Number(pipelineId);
    const leadPipelineId = lead.pipelineId ? Number(lead.pipelineId) : null;

    // Only inject into the local board if the lead belongs to this active pipeline
    if (leadPipelineId && leadPipelineId === currentPipelineId) {
      const targetStageId = lead.stageId
        ? Number(lead.stageId)
        : (orderedStages.find((s) => s.isDefault)?.id || orderedStages[0]?.id);

      if (targetStageId && columns[targetStageId]) {
        addLeadToColumn(targetStageId, {
          ...lead,
          pipelineId: currentPipelineId,
          stageId: targetStageId,
        });
      }
      refetch();
    } else {
      // Lead was created without a pipeline or assigned to another pipeline
      if (leadPipelineId) {
        toast.info('Lead created in its assigned pipeline.');
      } else {
        toast.info('Lead created without a pipeline assignment (available in Leads list).');
      }
      refetch();
    }
  };

  useEffect(() => {
    if (!didHideInitialRouteLoaderRef.current && Object.keys(columns).length > 0) {
      forceHideLoader();
      didHideInitialRouteLoaderRef.current = true;
    }
  }, [columns, forceHideLoader]);

  const totalLeadsCount = useMemo(
    () => Object.values(columns).reduce((sum, col) => sum + (col.leads?.length || 0), 0),
    [columns]
  );

  const totalPipelineRevenue = useMemo(
    () =>
      Object.values(columns).reduce((sum, col) => {
        return sum + (col.leads?.reduce((cSum, lead) => cSum + (Number(lead.budget) || 0), 0) || 0);
      }, 0),
    [columns]
  );

  // ── Error state ──────────────────────────────────────────────────────────
  if (error) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-3 text-zinc-500">
        <div className="h-12 w-12 bg-red-50 rounded-2xl flex items-center justify-center">
          <AlertCircle size={24} className="text-red-400" />
        </div>
        <p className="text-[13px] font-medium text-zinc-600">{error}</p>
        <button
          onClick={handleRefetch}
          className="flex items-center gap-2 px-4 py-2 rounded-xl bg-zinc-900 text-white text-[12px] font-semibold hover:bg-zinc-800 transition-colors shadow-sm"
        >
          <RefreshCw size={14} /> Retry
        </button>
      </div>
    );
  }

  const boardTitle = pipelineName || 'Pipeline Board';

  return (
    /*
     * Root: full height, horizontal flex.
     * [ KanbanFilterSidebar ] [ flex-col: header + board ]
     *
     * The sidebar is rendered first in DOM order (correct for LTR layout).
     * On mobile it becomes a fixed overlay — does not affect board layout.
     */
    <NextFollowupProvider leadIds={Object.values(columns).flatMap(col => (col.leads ?? []).map(lead => lead.id))}>
    <div className="flex h-full overflow-hidden bg-zinc-50">

      {/* ── Left: header + board ── */}
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">

        {/* ── Page header ── */}
        <div className="flex-shrink-0 flex items-center justify-between px-3 sm:px-5 py-2.5 sm:py-3 border-b border-zinc-200/70 bg-white shadow-[0_1px_0_rgba(0,0,0,0.04)] gap-2 relative z-30">
          <div className="flex items-center gap-2 min-w-0">
            {/* Back to all pipeline cards */}
            <button
              onClick={() => navigate('/pipelines/cards')}
              className="flex items-center justify-center p-1.5 rounded-xl border border-zinc-200 text-zinc-500 hover:bg-zinc-50 hover:border-zinc-300 hover:text-zinc-700 transition-all duration-150 shrink-0 cursor-pointer"
              title="View all pipeline cards"
            >
              <ArrowLeft size={15} />
            </button>

            {/* Pipeline Searchable Selector Dropdown */}
            <div className="relative min-w-0 z-30" ref={pipelineDropdownRef}>
              <button
                type="button"
                onClick={() => {
                  setIsPipelineDropdownOpen((prev) => !prev);
                  setPipelineSearchTerm('');
                }}
                className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl border transition-all duration-150 text-left cursor-pointer group ${
                  isPipelineDropdownOpen
                    ? 'border-orange-300 bg-orange-50/60 ring-2 ring-orange-500/10'
                    : 'border-zinc-200 hover:border-zinc-300 bg-white hover:bg-zinc-50/80 shadow-2xs'
                }`}
                title="Switch pipeline"
              >
                <div className="flex items-center justify-center w-6 h-6 rounded-lg bg-orange-50 shrink-0">
                  <Kanban size={13} className="text-primary" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[12px] sm:text-[14px] font-bold font-heading text-zinc-900 truncate tracking-tight max-w-[110px] xs:max-w-[150px] sm:max-w-[220px] md:max-w-[280px]">
                      {boardTitle}
                    </span>
                    <ChevronDown
                      size={14}
                      className={`text-zinc-400 group-hover:text-zinc-600 transition-transform duration-200 shrink-0 ${
                        isPipelineDropdownOpen ? 'rotate-180 text-primary' : ''
                      }`}
                    />
                  </div>
                </div>
              </button>

              {/* Floating Searchable Menu */}
              {isPipelineDropdownOpen && (
                <div className="absolute left-0 top-full mt-1.5 w-72 sm:w-80 bg-white border border-slate-200 rounded-2xl shadow-xl z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                  {/* Search Bar */}
                  <div className="p-2.5 border-b border-slate-100 bg-slate-50/70">
                    <div className="relative">
                      <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        autoFocus
                        value={pipelineSearchTerm}
                        onChange={(e) => setPipelineSearchTerm(e.target.value)}
                        placeholder="Search pipelines..."
                        className="w-full bg-white border border-slate-200 rounded-xl pl-9 pr-3 py-1.5 text-xs text-slate-900 outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all font-medium placeholder:text-slate-400"
                      />
                    </div>
                  </div>

                  {/* Pipelines List */}
                  <div className="max-h-60 overflow-y-auto p-1.5 space-y-0.5">
                    {loadingPipelines ? (
                      <div className="py-6 text-center text-xs text-slate-400">Loading pipelines...</div>
                    ) : filteredPipelines.length === 0 ? (
                      <div className="py-6 text-center text-xs text-slate-400 font-medium">No pipelines found</div>
                    ) : (
                      filteredPipelines.map((p) => {
                        const isCurrent = String(p.id) === String(pipelineId);
                        const stageCount = p.stages?.length ?? p._count?.stages ?? 0;
                        const leadCount = p.leadCount ?? p._count?.leads ?? 0;

                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              try {
                                localStorage.setItem(`last_active_pipeline_${user?.id || 'default'}`, String(p.id));
                              } catch {}
                              setIsPipelineDropdownOpen(false);
                              navigate(`/pipelines/${p.id}/board`);
                            }}
                            className={`w-full flex items-center justify-between p-2 rounded-xl text-left transition-colors cursor-pointer ${
                              isCurrent
                                ? 'bg-orange-50/80 text-orange-900 font-semibold'
                                : 'hover:bg-slate-50 text-slate-700 font-normal'
                            }`}
                          >
                            <div className="min-w-0 flex-1 pr-2">
                              <p className="text-xs truncate font-medium">{p.name}</p>
                              <p className="text-[10px] text-slate-400 mt-0.5">
                                {stageCount} stages &middot; {leadCount} leads
                              </p>
                            </div>
                            {isCurrent && <Check size={14} className="text-primary shrink-0" />}
                          </button>
                        );
                      })
                    )}
                  </div>

                  {/* Footer - All Pipelines Cards shortcut */}
                  <div className="border-t border-slate-100 p-1.5 bg-slate-50/50">
                    <button
                      type="button"
                      onClick={() => {
                        setIsPipelineDropdownOpen(false);
                        navigate('/pipelines/cards');
                      }}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:text-primary hover:bg-white hover:shadow-2xs transition-all cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5">
                        <Layers size={13} /> View All Pipeline Cards
                      </span>
                      <ChevronRight size={13} />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {totalPipelineRevenue > 0 && (
              <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200/80 text-[11px] font-bold text-emerald-700 shrink-0">
                ₹{totalPipelineRevenue.toLocaleString('en-IN')}
              </span>
            )}
          </div>

          {/* Right actions */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {/* All Pipelines cards button */}
            <button
              onClick={() => navigate('/pipelines/cards')}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-zinc-200 text-zinc-600 hover:bg-zinc-50 hover:border-zinc-300 hover:text-zinc-900 transition-all duration-150 shrink-0 text-[11px] sm:text-[12px] font-semibold cursor-pointer shadow-2xs"
              title="View all pipeline cards"
            >
              <Layers size={13} />
              <span className="hidden md:inline">All Pipelines</span>
            </button>

            {/* Mobile/Tablet filter toggle — hidden on lg+ where sidebar is always visible */}
            <button
              onClick={() => setIsMobileSidebarOpen(true)}
              className={`lg:hidden flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-xl border transition-all duration-150 shrink-0 text-[11px] sm:text-[12px] font-semibold ${hasActiveFilters
                ? 'border-orange-200 bg-orange-50 text-orange-600'
                : 'border-zinc-200 text-zinc-500 hover:bg-zinc-50 hover:border-zinc-300'
                }`}
              aria-label="Open filters"
            >
              <SlidersHorizontal size={13} />
              <span className="hidden xs:inline sm:inline">Filters</span>
              {hasActiveFilters && (
                <span className="inline-flex items-center justify-center h-4 min-w-[16px] px-1 rounded-full bg-primary text-white text-[9px] font-black leading-none">
                  ●
                </span>
              )}
            </button>
            <button
              onClick={handleRefetch}
              disabled={isRefetching}
              className="flex items-center justify-center w-8 h-8 rounded-xl border border-zinc-200 text-zinc-500 hover:bg-zinc-50 hover:border-zinc-300 transition-all duration-150 disabled:opacity-50"
              title="Refresh board"
            >
              <RefreshCw size={14} className={isRefetching ? 'animate-spin' : ''} />
            </button>
            {canCreate && (
              <button
                onClick={() => setShowForm(true)}
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-primary text-white text-[11px] sm:text-[12px] font-bold shadow-sm shadow-primary/20 hover:bg-primary/90 transition-all duration-150 active:scale-[0.97]"
              >
                <Plus size={13} />
                <span className="hidden sm:inline">Add Lead</span>
                <span className="sm:hidden">Add</span>
              </button>
            )}
          </div>
        </div>

        {/* ── Scope Tabs (All / Mine) ── */}
        <div className="flex-shrink-0 px-3 sm:px-5 bg-white border-b border-zinc-200/70 flex items-center justify-between">
          <div className="flex items-center gap-6">
            {canViewAll && (
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`py-2.5 font-semibold text-xs sm:text-sm transition-colors flex items-center gap-1.5 cursor-pointer ${
                  scope === 'all'
                    ? 'text-orange-600 border-b-2 border-orange-600'
                    : 'text-slate-500 hover:text-slate-700 border-b-2 border-transparent'
                }`}
              >
                <Layers size={15} /> All
              </button>
            )}
            <button
              type="button"
              onClick={() => setScope('mine')}
              className={`py-2.5 font-semibold text-xs sm:text-sm transition-colors flex items-center gap-1.5 cursor-pointer ${
                scope === 'mine'
                  ? 'text-orange-600 border-b-2 border-orange-600'
                  : 'text-slate-500 hover:text-slate-700 border-b-2 border-transparent'
              }`}
            >
              <UserCheck size={15} /> Mine
            </button>
          </div>
        </div>

        {/* ── Kanban board ── */}
        <div className="flex-1 flex flex-col overflow-hidden">
          <DndContext
            sensors={sensors}
            collisionDetection={kanbanCollision}
            onDragStart={handleDragStart}
            onDragMove={handleDragMove}
            onDragEnd={handleDragEnd}
          >
            <div
              ref={scrollContainerRef}
              className="flex-1 overflow-x-auto overflow-y-hidden custom-scrollbar"
              style={{ WebkitOverflowScrolling: 'touch' }}
            >
              <div className="flex gap-2.5 sm:gap-3 md:gap-3.5 p-2.5 sm:p-3 md:p-4 h-full items-stretch min-w-max">
                {loading && Object.keys(columns).length === 0 ? (
                  // Initial skeleton
                  [...Array(3)].map((_, i) => (
                    <div key={i} className="w-[76vw] xs:w-[72vw] sm:w-[272px] md:w-[288px] flex-shrink-0">
                      <div className="h-5 bg-zinc-300 rounded-lg animate-pulse mb-3 w-28" />
                      <div className="space-y-2.5">
                        {[...Array(2)].map((_, j) => (
                          <div key={j} className="h-24 bg-zinc-200 rounded-2xl animate-pulse" />
                        ))}
                      </div>
                    </div>
                  ))
                ) : orderedStages.length === 0 && !loading && !isRefetching ? (
                  // No stages configured
                  <div className="flex flex-col items-center justify-center w-full py-20 text-center animate-in fade-in duration-300 min-w-[60vw]">
                    <div className="h-14 w-14 bg-orange-50 rounded-2xl flex items-center justify-center text-primary mb-4 mx-auto shadow-sm border border-orange-100">
                      <Kanban size={24} />
                    </div>
                    <h2 className="text-[14px] font-semibold text-zinc-800 mb-1 tracking-tight">No Stages Configured</h2>
                    <p className="text-[12px] text-zinc-500 max-w-xs mb-5 mx-auto leading-relaxed">
                      This pipeline has no stages configured yet. Go to stage configuration to setup stages.
                    </p>
                    <button
                      onClick={() => navigate(`/pipelines/${pipelineId}/stages`)}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-white text-[12px] font-bold shadow-sm shadow-primary/20 hover:bg-primary/90 transition-all active:scale-95"
                    >
                      Configure Stages
                    </button>
                  </div>
                ) : (
                  // Board columns — always visible with stage header and empty drop zones
                  orderedStages.map((stage) => (
                    <KanbanColumn
                      key={stage.id}
                      stage={stage}
                      leads={columns[stage.id]?.leads || []}
                      loading={loading && Object.keys(columns).length === 0}
                      isRefetching={isRefetching}
                      isFiltered={hasActiveFilters}
                      onLeadClick={handleLeadClick}
                      canManage={canManage}
                      onEditLead={handleEditLead}
                      onDeleteLead={handleDeleteLead}
                    />
                  ))
                )}
              </div>
            </div>

            {/* Drag overlay */}
            <DragOverlay>
              {activeCard ? (
                <div className="w-[76vw] xs:w-[72vw] sm:w-[272px] md:w-[288px] rotate-1 sm:rotate-2 shadow-2xl opacity-90">
                  <LeadCard lead={activeCard} stageId={activeFrom} onClick={() => { }} />
                </div>
              ) : null}
            </DragOverlay>
          </DndContext>
        </div>
      </div>

      {/* ── Right filter sidebar ── */}
      <KanbanFilterSidebar
        draftFilters={draftFilters}
        setDraftFilters={setDraftFilters}
        applyFilters={handleApplyFilters}
        resetFilters={handleResetFilters}
        hasActiveFilters={hasActiveFilters}
        hasDraftActiveFilters={hasDraftActiveFilters}
        isDirty={isDirty}
        dateRangeError={dateRangeError}
        isRefetching={isRefetching}
        assignableUsers={assignableUsers}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={handleToggleCollapse}
        isMobileOpen={isMobileSidebarOpen}
        onMobileClose={() => setIsMobileSidebarOpen(false)}
      />

      {/* ── Modals ── */}
      {showForm && (
        <LeadCreateModal
          isOpen={showForm}
          initialPipelineId={pipelineId}
          onClose={() => setShowForm(false)}
          onCreated={handleLeadCreated}
        />
      )}
      {showImport && (
        <LeadImportModal
          initialPipelineId={pipelineId}
          onClose={() => setShowImport(false)}
          onImported={refetch}
        />
      )}
      {selectedLead && (
        <LeadDetailDrawer
          lead={selectedLead}
          stageName={selectedLead.stage?.name || orderedStages.find(s => s.id === selectedLead.stageId)?.name}
          onClose={handleCloseDrawer}
        />
      )}
      {editingLead && canManage && (
        <LeadEditModal
          lead={editingLead}
          assignableUsers={assignableUsers}
          onClose={() => setEditingLead(null)}
          onUpdated={handleLeadUpdated}
        />
      )}
      {deletingLead && canManage && (
        <LeadDeleteModal
          lead={deletingLead}
          isOpen={!!deletingLead}
          onClose={() => setDeletingLead(null)}
          onDeleted={handleLeadDeleted}
        />
      )}

      {/* Pipeline Closure Popup — fires when lead is dragged to CLOSURE column */}
      <ClosurePopupModal
        isOpen={showClosurePopup && !!pendingClosureLead}
        lead={pendingClosureLead?.lead || pendingClosureLead}
        courses={courses}
        onClose={handleClosureCancel}
        onConfirm={handleClosureConfirm}
        isLoading={isClosureSubmitting}
      />

      {/* Lost Reason Modal (Sprint 4) */}
      <LostReasonModal
        isOpen={!!lostReasonModal}
        isLoading={isMovingLead}
        leadName={lostReasonModal?.leadName}
        targetStage={lostReasonModal?.targetStageName}
        onConfirm={handleLostReasonConfirm}
        onCancel={handleLostReasonCancel}
      />
    </div>
    </NextFollowupProvider>
  );
};


export default LeadsKanbanPage;
