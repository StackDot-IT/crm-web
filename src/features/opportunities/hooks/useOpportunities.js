// src/features/opportunities/hooks/useOpportunities.js
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  getOpportunities,
  getOpportunityById,
  createOpportunity,
  updateOpportunity,
  closeOpportunity,
  getOpportunityStages,
  createOpportunityStage,
  updateOpportunityStage,
  toggleOpportunityStage,
  deleteOpportunityStage,
  moveOpportunityStage,
  bulkUpdateOpportunityStages,
  qualifyOpportunity,
} from '../services/opportunityService';
import { toast } from '../../../shared/utils/toast';

export const OPPORTUNITY_KEYS = {
  all: ['opportunities'],
  lists: () => [...OPPORTUNITY_KEYS.all, 'list'],
  list: (params) => [...OPPORTUNITY_KEYS.lists(), params],
  details: () => [...OPPORTUNITY_KEYS.all, 'detail'],
  detail: (id) => [...OPPORTUNITY_KEYS.details(), id],
};

/**
 * Hook to fetch paginated list of opportunities
 */
export const useOpportunitiesQuery = (params = {}, { allPages = false } = {}) => {
  return useQuery({
    queryKey: OPPORTUNITY_KEYS.list({ ...params, allPages }),
    queryFn: async ({ signal }) => {
      const first = await getOpportunities(params, signal);
      const unpack = (res) => {
        const raw = res?.data || res;
        return { items: Array.isArray(raw) ? raw : (raw?.items || res?.items || []),
          pagination: raw?.pagination || res?.pagination };
      };
      const { items, pagination } = unpack(first);
      if (!allPages || !pagination) return { items, pagination };
      const byId = new Map(items.map((item) => [item.id, item]));
      for (let page = Number(pagination.page || 1) + 1; page <= Number(pagination.totalPages); page += 1) {
        const next = unpack(await getOpportunities({ ...params, page }, signal));
        for (const item of next.items) byId.set(item.id, item);
      }
      return { items: [...byId.values()], pagination };
    },
    placeholderData: (prev) => prev,
    staleTime: 5000,
  });
};

/**
 * Hook to fetch a single opportunity by ID
 */
export const useOpportunityDetailQuery = (id) => {
  return useQuery({
    queryKey: OPPORTUNITY_KEYS.detail(id),
    queryFn: async () => {
      const res = await getOpportunityById(id);
      return res?.data || null;
    },
    enabled: !!id,
  });
};

/**
 * Hook to create a new Opportunity
 */
export const useCreateOpportunityMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createOpportunity,
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: OPPORTUNITY_KEYS.lists() });
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      toast.success(res?.message || 'Opportunity created successfully');
    },
    onError: (error) => {
      if (error?.statusCode === 403 || error?.status === 403) return;
      let msg = '';
      if (Array.isArray(error?.details) && error.details.length > 0) {
        msg = error.details.map((d) => d.message || d.msg || d).join(' · ');
      }
      if (!msg && typeof error?.message === 'string' && error.message.trim()) {
        msg = error.message;
      }
      if (!msg) {
        msg = 'Failed to process request';
      }
      toast.error(msg);
    },
  });
};

/**
 * Hook to update an existing Opportunity
 */
export const useUpdateOpportunityMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }) => updateOpportunity(id, data),
    onSuccess: (res, variables) => {
      const updatedData = res?.data?.opportunity || res?.data || res?.opportunity || res;

      // INSTANTLY update detail cache so stepper & metrics re-render at 0ms delay!
      if (updatedData) {
        queryClient.setQueryData(OPPORTUNITY_KEYS.detail(variables.id), (old) => {
          if (!old) return updatedData;
          return {
            ...old,
            ...updatedData,
            stage: updatedData.stage || old.stage,
            stageHistory: updatedData.stageHistory || old.stageHistory,
          };
        });
      }

      queryClient.invalidateQueries({ queryKey: OPPORTUNITY_KEYS.lists() });
      queryClient.invalidateQueries({ queryKey: OPPORTUNITY_KEYS.detail(variables.id) });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['revenue-metrics'] });
      queryClient.invalidateQueries({ queryKey: ['revenue-report'] });
      queryClient.invalidateQueries({ queryKey: ['sales-performance'] });
      queryClient.invalidateQueries({ queryKey: ['deals'] });
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      toast.success(res?.message || 'Opportunity updated successfully');
    },
    onError: (error) => {
      if (error?.statusCode === 403) return;
      let msg = '';
      if (Array.isArray(error?.details) && error.details.length > 0) {
        msg = error.details.map((d) => d.message || d.msg || d).join(' · ');
      }
      if (!msg && typeof error?.message === 'string' && error.message.trim()) {
        msg = error.message;
      }
      if (!msg && typeof error?.data?.message === 'string') {
        msg = error.data.message;
      }
      if (!msg) {
        msg = 'Failed to update opportunity';
      }
      toast.error(msg);
    },
  });
};

/**
 * Hook to close an Opportunity (WON / LOST / CANCELLED)
 */
export const useCloseOpportunityMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }) => closeOpportunity(id, data),
    onSuccess: (res, variables) => {
      const updatedData = res?.data?.opportunity || res?.data || res?.opportunity || res;

      // INSTANT 0ms cache update for detail view
      if (updatedData) {
        queryClient.setQueryData(OPPORTUNITY_KEYS.detail(variables.id), (old) => {
          if (!old) return updatedData;
          return {
            ...old,
            ...updatedData,
            status: updatedData.status || old.status,
          };
        });
      }

      queryClient.invalidateQueries({ queryKey: OPPORTUNITY_KEYS.lists() });
      queryClient.invalidateQueries({ queryKey: OPPORTUNITY_KEYS.detail(variables.id) });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['revenue-metrics'] });
      queryClient.invalidateQueries({ queryKey: ['revenue-report'] });
      queryClient.invalidateQueries({ queryKey: ['sales-performance'] });
      queryClient.invalidateQueries({ queryKey: ['deals'] });
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      toast.success(res?.message || 'Opportunity outcome updated successfully');
    },
    onError: (error) => {
      if (error?.statusCode === 403) return;
      const msg =
        error?.statusCode === 400 && Array.isArray(error.details)
          ? error.details.map((d) => d.message).join(' · ')
          : error?.message || 'Failed to close opportunity';
      toast.error(msg);
    },
  });
};

/**
 * Hook to fetch opportunity stages
 */
export const useOpportunityStagesQuery = (params = {}, options = {}) => {
  return useQuery({
    queryKey: ['opportunityStages', params],
    queryFn: async () => {
      const res = await getOpportunityStages(params);
      return res?.data || res || [];
    },
    ...options,
  });
};

/**
 * Hook to create a new Opportunity Stage
 */
export const useCreateOpportunityStageMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createOpportunityStage,
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['opportunityStages'] });
      toast.success(res?.message || 'Opportunity stage created successfully');
    },
    onError: (error) => {
      toast.error(error?.message || 'Failed to create opportunity stage');
    },
  });
};

/**
 * Hook to update an existing Opportunity Stage
 */
export const useUpdateOpportunityStageMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }) => updateOpportunityStage(id, data),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['opportunityStages'] });
      toast.success(res?.message || 'Opportunity stage updated successfully');
    },
    onError: (error) => {
      toast.error(error?.message || 'Failed to update opportunity stage');
    },
  });
};

/**
 * Hook to toggle an Opportunity Stage status
 */
export const useToggleOpportunityStageMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status, companyId }) => toggleOpportunityStage(id, status, companyId ? { companyId } : {}),
    onSuccess: (res, variables) => {
      queryClient.invalidateQueries({ queryKey: ['opportunityStages'] });
      toast.success(res?.message || `Opportunity stage status updated to ${variables.status}`);
    },
    onError: (error) => {
      toast.error(error?.message || 'Failed to toggle opportunity stage status');
    },
  });
};

/**
 * Hook to delete an Opportunity Stage
 */
export const useDeleteOpportunityStageMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, companyId }) => deleteOpportunityStage(id, companyId ? { companyId } : {}),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['opportunityStages'] });
      toast.success(res?.message || 'Opportunity stage deleted successfully');
    },
    onError: (error) => {
      toast.error(error?.message || 'Failed to delete opportunity stage');
    },
  });
};

/**
 * Hook to move an Opportunity to a new Stage
 */
export const useMoveOpportunityStageMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }) => moveOpportunityStage(id, data),
    onSuccess: (res, variables) => {
      queryClient.invalidateQueries({ queryKey: OPPORTUNITY_KEYS.lists() });
      queryClient.invalidateQueries({ queryKey: OPPORTUNITY_KEYS.detail(variables.id) });
      toast.success(res?.message || 'Opportunity stage updated successfully');
    },
    onError: (error) => {
      if (error?.statusCode === 403 || error?.status === 403 || error?.code === 'FORBIDDEN') return;
      toast.error(error?.message || 'Failed to move opportunity stage');
    },
  });
};

/**
 * Hook to bulk update Opportunity Stages display order and status
 */
export const useBulkUpdateOpportunityStagesMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: bulkUpdateOpportunityStages,
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['opportunityStages'] });
      toast.success(res?.message || 'Opportunity stages saved successfully');
    },
    onError: (error) => {
      toast.error(error?.message || 'Failed to save opportunity stages');
    },
  });
};

/**
 * Hook to qualify an opportunity and compute a priority score (0–100%).
 * On success invalidates both the list and the detail queries so the badge
 * appears immediately everywhere (kanban card + detail page + drawer).
 */
export const useQualifyOpportunityMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ opportunityId, data }) => qualifyOpportunity(opportunityId, data),
    onSuccess: (res, variables) => {
      const { opportunityId } = variables;
      // Bust all opportunity queries so badge appears everywhere instantly
      queryClient.invalidateQueries({ queryKey: OPPORTUNITY_KEYS.all });
      queryClient.invalidateQueries({ queryKey: OPPORTUNITY_KEYS.detail(opportunityId) });
      const score = res?.score ?? res?.data?.score;
      toast.success(
        score !== undefined
          ? `Opportunity qualified! Score: ${score}% 🏆`
          : 'Opportunity qualification saved'
      );
    },
    onError: (error) => {
      const msg =
        error?.response?.data?.message ||
        error?.message ||
        'Failed to qualify opportunity';
      toast.error(msg);
    },
  });
};
