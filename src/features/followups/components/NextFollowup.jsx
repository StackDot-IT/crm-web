import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueries } from '@tanstack/react-query';
import { CalendarClock } from 'lucide-react';
import { useAuth } from '../../../app/providers/AuthProvider';
import { apiClient } from '../../../lib/api/api';
import { FOLLOWUP_KEYS, useFollowupQuery } from '../hooks/useFollowups';
import FollowupForm from './FollowupForm';

const Context = createContext(null);
const dateFormat = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true,
});
const types = { CALL: 'Call', MEETING: 'Meeting', DEMO: 'Demo', WHATSAPP: 'WhatsApp', EMAIL: 'Email', VISIT: 'Visit' };

export function NextFollowupProvider({ leadIds, children }) {
  const { user } = useAuth();
  const perm = user?.permissions?.FOLLOWUP;
  const canView = !!perm?.canView || ['SUPER_ADMIN', 'COMPANY_ADMIN'].includes(user?.primaryRole);
  const batches = useMemo(() => {
    if (!canView) return [];
    const ids = [...new Set(leadIds.map(Number).filter(id => Number.isInteger(id) && id > 0))].sort((a, b) => a - b);
    return Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, i * 100 + 100));
  }, [leadIds, canView]);
  const results = useQueries({
    queries: batches.map(ids => ({
      queryKey: [...FOLLOWUP_KEYS.all, 'next', user.id, user.companyId, user.branchId, user.primaryRole, ids.join(',')],
      queryFn: async ({ signal }) => {
        const response = await apiClient('/followups/next?' + new URLSearchParams({ leadIds: ids.join(',') }), { signal });
        if (!response?.data?.summaries) throw new Error('Follow-ups unavailable');
        return response.data.summaries;
      },
      staleTime: 30_000,
      refetchInterval: 60_000,
      retry: false,
    })),
  });
  const byLead = new Map();
  batches.forEach((ids, i) => ids.forEach(id => {
    const result = results[i];
    const unavailable = result.isError || (!result.isPending && !Object.hasOwn(result.data ?? {}, id));
    byLead.set(id, { loading: result.isPending, unavailable, summary: result.data?.[id] });
  }));
  const [target, setTarget] = useState(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(interval);
  }, []);
  return (
    <Context.Provider value={{ byLead, now, setTarget, canCreate: !!perm?.canCreate, canEdit: !!perm?.canEdit }}>
      {children}
      {target && canView && createPortal(
        <FollowupEditor key={target.followupId ?? target.leadId} target={target} onClose={() => setTarget(null)} />,
        document.body,
      )}
    </Context.Provider>
  );
}

function FollowupEditor({ target, onClose }) {
  const { data, isPending, isError } = useFollowupQuery(target.followupId, { staleTime: 0, retry: false });
  const followup = data?.data?.followup ?? data?.followup;
  if (!target.followupId || (!isError && followup && Number(followup.leadId) === target.leadId &&
    ['PENDING', 'MISSED'].includes(followup.status))) {
    return <FollowupForm leadId={target.leadId} followup={followup ?? null} onClose={onClose} />;
  }
  return (
    <div className="fixed inset-0 z-[9999] grid place-items-center bg-slate-900/40 p-4">
      <div className="rounded-xl bg-white p-5 shadow-xl" role="dialog" aria-modal="true" aria-label="Next follow-up">
        <p className="text-sm text-slate-700">{isPending ? 'Loading follow-up…' : 'This follow-up is no longer available to edit. Refresh and try again.'}</p>
        <button autoFocus type="button" className="mt-3 rounded border px-3 py-1 text-sm" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

export function NextFollowup({ leadId, compact = false, showLabel = true, readOnly = false }) {
  const ctx = useContext(Context);
  const id = Number(leadId);
  const item = ctx?.byLead.get(id);
  if (!item) return compact ? <span className="text-slate-400">—</span> : null;
  const { summary, loading, unavailable } = item;
  const overdue = summary && (summary.status === 'MISSED' || Date.parse(summary.scheduledAt) < ctx.now);
  const detail = loading ? 'Loading…' : unavailable ? 'Unavailable' : summary
    ? `${overdue ? 'Overdue · ' : ''}${types[summary.followupType] ?? 'Follow-up'} · ${dateFormat.format(new Date(summary.scheduledAt))}`
    : 'Not scheduled';
  const action = !readOnly && !unavailable && !loading && (summary ? ctx.canEdit : ctx.canCreate);
  const classes = `flex w-full min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-left text-[11px] ${
    overdue ? 'text-rose-700' : 'text-slate-600'} ${action ? 'cursor-pointer rounded focus-visible:outline focus-visible:outline-2 hover:underline' : ''}`;
  const contents = <><CalendarClock className="size-3 shrink-0" aria-hidden="true" />{showLabel && <strong>Next follow-up:</strong>}<span>{detail}</span></>;
  return action ? (
    <button type="button" className={classes} aria-label={`${summary ? 'Edit' : 'Schedule'} follow-up: ${detail}`}
      onPointerDown={event => event.stopPropagation()}
      onKeyDown={event => event.stopPropagation()}
      onClick={event => { event.stopPropagation(); ctx.setTarget({ leadId: id, followupId: summary?.id }); }}>
      {contents}
    </button>
  ) : <div className={classes}>{contents}</div>;
}
