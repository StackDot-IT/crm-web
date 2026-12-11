import React, { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getOpportunityEditOptions } from '../services/opportunityService';
import { useUpdateOpportunityMutation } from '../hooks/useOpportunities';

const fieldClass = 'w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-500';

export default function EditOpportunityDialog({ opportunity, onClose }) {
  const dialog = useRef(null);
  const initial = useRef({
    opportunityName: opportunity.opportunityName || '',
    expectedRevenue: String(opportunity.expectedRevenue ?? ''),
    closingDate: String(opportunity.closingDate || '').slice(0, 10),
    productId: String(opportunity.productId ?? ''),
    ownerId: String(opportunity.ownerId ?? ''),
    notes: opportunity.notes || '',
  }).current;
  const [form, setForm] = useState(initial);
  const [saveError, setSaveError] = useState('');
  const mutation = useUpdateOpportunityMutation();
  const query = useQuery({
    queryKey: ['opportunity-edit-options', opportunity.id],
    queryFn: async ({ signal }) => {
      const response = await getOpportunityEditOptions(opportunity.id, signal);
      return response?.data || response;
    },
    staleTime: 15000,
  });

  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);

  const set = (key) => (event) => {
    setForm((prev) => ({ ...prev, [key]: event.target.value }));
    setSaveError('');
  };
  const options = query.data || {};
  const courses = options.courses || [];
  const owners = options.owners || [];
  const changed = Object.keys(form).filter((key) => form[key] !== initial[key]);

  const save = async (event) => {
    event.preventDefault();
    if (!changed.length || mutation.isPending) return;
    const data = {};
    for (const key of changed) {
      if (key === 'expectedRevenue') data[key] = Number(form[key]);
      else if (key === 'ownerId' || key === 'productId') data[key] = form[key] ? Number(form[key]) : null;
      else if (key === 'notes') data[key] = form[key].trim() || null;
      else data[key] = form[key].trim();
    }
    try {
      await mutation.mutateAsync({ id: opportunity.id, data });
      onClose();
    } catch (error) {
      setSaveError(error?.message || 'Could not save this Opportunity.');
    }
  };

  return (
    <dialog ref={dialog} aria-labelledby="edit-opportunity-title"
      className="m-auto w-[calc(100%-2rem)] max-w-xl max-h-[90dvh] overflow-y-auto rounded-xl bg-white p-0 shadow-xl backdrop:bg-slate-900/50"
      onCancel={(event) => { event.preventDefault(); if (!mutation.isPending) onClose(); }}>
      <form onSubmit={save} className="space-y-4 p-5 sm:p-6">
        <h2 id="edit-opportunity-title" className="text-lg font-bold text-slate-900">Edit Opportunity</h2>
        <fieldset disabled={mutation.isPending} className="space-y-4">
          <label className="block space-y-1 text-sm font-medium">Opportunity name
            <input className={fieldClass} required minLength={3} maxLength={100} value={form.opportunityName} onChange={set('opportunityName')} />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1 text-sm font-medium">Expected revenue (₹)
              <input className={fieldClass} type="number" required min="0" step="0.01" max="9999999999.99" value={form.expectedRevenue} onChange={set('expectedRevenue')} />
            </label>
            <label className="block space-y-1 text-sm font-medium">Target closing date
              <input className={fieldClass} type="date" required value={form.closingDate} onChange={set('closingDate')} />
            </label>
          </div>
          <label className="block space-y-1 text-sm font-medium">Course or service
            <select className={fieldClass} value={form.productId} disabled={!query.isSuccess} onChange={set('productId')}>
              <option value="">No course or service</option>
              {initial.productId && !courses.some((c) => String(c.id) === initial.productId) && (
                <option value={initial.productId}>{opportunity.product?.name || 'Current course or service'}</option>
              )}
              {courses.map((course) => <option key={course.id} value={course.id}>{course.name}{course.code ? ' (' + course.code + ')' : ''}</option>)}
            </select>
          </label>
          {options.canReassign && (
            <label className="block space-y-1 text-sm font-medium">Assigned representative
              <select className={fieldClass} required value={form.ownerId} onChange={set('ownerId')}>
                {initial.ownerId && !owners.some((owner) => String(owner.id) === initial.ownerId) && (
                  <option value={initial.ownerId}>{opportunity.owner?.name || 'Current owner'}</option>
                )}
                {owners.map((owner) => <option key={owner.id} value={owner.id}>{owner.name}</option>)}
              </select>
            </label>
          )}
          {query.isPending && <p className="text-xs text-slate-600" role="status">Loading courses and assignment options…</p>}
          {query.isError && <p className="text-sm text-red-700" role="alert">Could not load courses or assignment options. <button type="button" className="underline" onClick={() => query.refetch()}>Retry</button></p>}
          <label className="block space-y-1 text-sm font-medium">Notes
            <textarea className={fieldClass} maxLength={1000} rows={3} value={form.notes} onChange={set('notes')} />
          </label>
        </fieldset>
        {saveError && <p className="text-sm text-red-700" role="alert">{saveError}</p>}
        <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
          <button type="button" disabled={mutation.isPending} onClick={onClose} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium">Cancel</button>
          <button type="submit" disabled={!changed.length || mutation.isPending} className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {mutation.isPending ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
