import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '../../../lib/api/api';
import { toast } from '../../../shared/utils/toast';

const businessDay = (value) => new Date(new Date(value).getTime() + 330 * 60000).toISOString().slice(0, 10);

export default function CorrectClosureDateDialog({ opportunity, onClose }) {
  const dialog = useRef(null);
  const original = businessDay(opportunity.deal.closingDate);
  const [date, setDate] = useState(original);
  const [error, setError] = useState('');
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => apiClient(`/opportunities/${opportunity.id}/closure-date`, { method: 'PATCH', body: { actualCloseDate: date } }),
    onSuccess: (response) => {
      const deal = response?.data || response;
      const key = ['opportunities', 'detail', opportunity.id];
      queryClient.setQueryData(key, (prev) => prev ? { ...prev, deal } : prev);
      for (const name of ['opportunities', 'reports', 'dashboard', 'sales-performance', 'deals', 'kpi', 'kpi-analytics']) {
        queryClient.invalidateQueries({ queryKey: [name] });
      }
      toast.success('Closure Done Date updated');
      onClose();
    },
    onError: (err) => setError(err?.message || 'Could not update the closure date.'),
  });

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  return (
    <dialog ref={dialog} aria-labelledby="closure-edit-title"
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl bg-white p-0 shadow-xl backdrop:bg-slate-900/50"
      onCancel={(event) => { event.preventDefault(); if (!mutation.isPending) onClose(); }}>
      <form className="space-y-4 p-6" onSubmit={(event) => { event.preventDefault(); if (date && date !== original && !mutation.isPending) mutation.mutate(); }}>
        <h2 id="closure-edit-title" className="text-lg font-bold text-slate-900">Edit Closure Done Date</h2>
        <p className="text-sm text-slate-600">This changes the date used in won-deal reporting. Payment and target dates stay unchanged.</p>
        <label className="block space-y-1 text-sm font-medium">
          Actual closure date
          <input type="date" required min="1900-01-01" max={businessDay(new Date())}
            value={date} disabled={mutation.isPending}
            onChange={(event) => { setDate(event.target.value); setError(''); }}
            className="block w-full rounded-md border border-slate-300 bg-white px-3 py-2" />
        </label>
        {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onClose} disabled={mutation.isPending} className="rounded-md border border-slate-300 px-4 py-2 text-sm">Cancel</button>
          <button type="submit" disabled={!date || date === original || mutation.isPending}
            className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {mutation.isPending ? 'Saving…' : 'Save date'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
