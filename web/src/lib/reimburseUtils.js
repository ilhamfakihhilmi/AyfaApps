export function normalizeReimburseStatus(status) {
  const s = String(status || '').trim().toLowerCase();
  if (s === 'pending' || s === 'reimbursed') return s;
  return '';
}

export function nextReimburseStatus(status) {
  const cur = normalizeReimburseStatus(status);
  if (cur === '') return 'pending';
  if (cur === 'pending') return 'reimbursed';
  return '';
}

export function shouldShowReimburseRecap({ pendingCount = 0, activeFilter = 'all' } = {}) {
  return Number(pendingCount) > 0 || (Boolean(activeFilter) && activeFilter !== 'all');
}

export function getReimburseMeta(status) {
  const cur = normalizeReimburseStatus(status);
  if (cur === 'pending') {
    return {
      status: 'pending',
      label: 'Harus Diganti',
      shortLabel: 'Talangan',
      nextStatus: 'reimbursed',
      nextLabel: 'Sudah Diganti',
      backdropClass: 'bg-emerald-600 dark:bg-emerald-700',
      badgeClass:
        'bg-amber-100 text-amber-900 border border-amber-300/80 dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-700/70',
      rowAccentClass: 'border-l-[3px] border-l-amber-500 bg-amber-50/40 dark:bg-amber-950/15',
      toastMessage: 'Ditandai Harus Diganti (Talangan).',
    };
  }
  if (cur === 'reimbursed') {
    return {
      status: 'reimbursed',
      label: 'Sudah Diganti',
      shortLabel: 'Diganti',
      nextStatus: '',
      nextLabel: 'Batal Talangan',
      backdropClass: 'bg-slate-600 dark:bg-slate-700',
      badgeClass:
        'bg-emerald-100 text-emerald-900 border border-emerald-300/80 dark:bg-emerald-950/70 dark:text-emerald-200 dark:border-emerald-700/70',
      rowAccentClass: 'border-l-[3px] border-l-emerald-500',
      toastMessage: 'Ditandai Sudah Diganti!',
    };
  }
  return {
    status: '',
    label: 'Normal',
    shortLabel: '',
    nextStatus: 'pending',
    nextLabel: 'Harus Diganti',
    backdropClass: 'bg-amber-500 dark:bg-amber-600',
    badgeClass: '',
    rowAccentClass: '',
    toastMessage: 'Status talangan dibatalkan.',
  };
}
