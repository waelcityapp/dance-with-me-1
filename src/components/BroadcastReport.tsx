import React from 'react';
import { AlertCircle, CheckCircle2, XCircle } from 'lucide-react';
import type { broadcastReport } from '../../shared/broadcastReport.js';

export function BroadcastReport({ report }: { report: ReturnType<typeof broadcastReport> }) {
  const [Icon, color] = report.status === 'success'
    ? [CheckCircle2, 'bg-emerald-50 text-emerald-900']
    : report.status === 'warning' ? [AlertCircle, 'bg-amber-50 text-amber-900']
      : [XCircle, 'bg-red-50 text-red-900'];
  return (
    <div role="status" className={`flex items-start gap-3 p-4 rounded-xl text-start text-sm leading-relaxed ${color}`}>
      <Icon className="h-5 w-5 shrink-0" />
      <div><p className="font-bold">{report.message}</p><p>{report.inbox}</p></div>
    </div>
  );
}
