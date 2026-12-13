import React, { useState, useEffect } from 'react';
import { api, CustomProblemItem } from '../../api/client';
import { CustomProblemDetailModal } from './CustomProblemDetailModal';
import { ProblemEditorModal, ProblemEditorInitialData } from './ProblemEditorModal';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';
import { formatDate, formatRelativeTime } from '../../lib/utils';
import {
  Sparkles,
  Search,
  Copy,
  Check,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  Trash2,
} from 'lucide-react';

interface AdminCustomProblemsTabProps {
  extendedTimeoutAllowed?: boolean;
  onDataChanged?: () => void;
}

export const AdminCustomProblemsTab: React.FC<AdminCustomProblemsTabProps> = ({
  extendedTimeoutAllowed = true,
  onDataChanged,
}) => {
  const [problems, setProblems] = useState<CustomProblemItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [search, setSearch] = useState<string>('');
  const [filter, setFilter] = useState<'all' | 'unpromoted' | 'promoted'>('all');
  const [includeEmpty, setIncludeEmpty] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Selected for inspection modal
  const [selectedCustomProblemId, setSelectedCustomProblemId] = useState<string | null>(null);

  // Delete / cleanup state
  const [deletingProblem, setDeletingProblem] = useState<CustomProblemItem | null>(null);
  const [isConfirmCleanupOpen, setIsConfirmCleanupOpen] = useState<boolean>(false);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [cleanupNotice, setCleanupNotice] = useState<string | null>(null);

  // Promotion Editor Modal state
  const [editorInitialData, setEditorInitialData] = useState<ProblemEditorInitialData | null>(null);
  const [isEditorOpen, setIsEditorOpen] = useState<boolean>(false);

  const loadCustomProblems = async () => {
    try {
      setLoading(true);
      const data = await api.getAdminCustomProblems({
        search: search.trim() || undefined,
        filter: filter,
        include_empty: includeEmpty,
      });
      setProblems(data);
    } catch (err) {
      console.error('Failed to load custom problems:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCustomProblems();
  }, [filter, includeEmpty]);

  // Debounced or on-submit search
  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    loadCustomProblems();
  };

  const handleCopyVisitor = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(id);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleOpenDetail = (item: CustomProblemItem) => {
    setSelectedCustomProblemId(item.id);
  };

  const handlePromoteFromDetail = (initialData: ProblemEditorInitialData) => {
    setSelectedCustomProblemId(null);
    setEditorInitialData(initialData);
    setIsEditorOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!deletingProblem) return;
    try {
      setIsDeleting(true);
      await api.deleteAdminCustomProblem(deletingProblem.id);
      setProblems((prev) => prev.filter((p) => p.id !== deletingProblem.id));
      setDeletingProblem(null);
      onDataChanged?.();
    } catch (err) {
      console.error('Failed to delete custom problem session:', err);
      alert('Failed to delete custom problem session.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleCleanupConfirm = async () => {
    try {
      setIsDeleting(true);
      const res = await api.cleanupUnusedCustomProblems();
      setIsConfirmCleanupOpen(false);
      setCleanupNotice(
        res.deletedCount > 0
          ? `Removed ${res.deletedCount} empty unused custom sandbox session${res.deletedCount === 1 ? '' : 's'}.`
          : 'No empty unused custom sessions found.'
      );
      await loadCustomProblems();
      onDataChanged?.();
    } catch (err) {
      console.error('Failed to clean empty custom sessions:', err);
      alert('Failed to clean empty custom sessions.');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header & Search Bar */}
      <div className="flex flex-col sm:flex-row gap-4 items-stretch sm:items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-purple-400" />
            <span>Anonymous Custom Problems</span>
            <span className="text-xs font-normal text-slate-400">
              ({problems.length} total)
            </span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Inspect custom drill problems authored by anonymous visitors and promote promising ones to the public catalog.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Filter Pills */}
          <div className="flex items-center bg-slate-900 border border-slate-800 p-1 rounded-xl">
            <button
              onClick={() => setFilter('all')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                filter === 'all'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              All
            </button>
            <button
              onClick={() => setFilter('unpromoted')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                filter === 'unpromoted'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Unpromoted
            </button>
            <button
              onClick={() => setFilter('promoted')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                filter === 'promoted'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Promoted
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIncludeEmpty((prev) => !prev)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
              includeEmpty
                ? 'bg-slate-800 text-purple-300 border-purple-500/40'
                : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
            }`}
            title="Show untouched empty custom problem drafts with 0 runs"
          >
            {includeEmpty ? 'Showing Empty' : 'Include Empty'}
          </button>

          <button
            type="button"
            onClick={() => setIsConfirmCleanupOpen(true)}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 transition-colors flex items-center gap-1.5"
            title="Delete all empty custom sandbox sessions with no statement and 0 runs"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clean Empty</span>
          </button>

          <button
            onClick={loadCustomProblems}
            disabled={loading}
            className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
            title="Refresh custom problems"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin text-purple-400' : ''}`} />
          </button>
        </div>
      </div>

      {cleanupNotice && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-950/30 border border-emerald-900/40 flex items-center justify-between gap-3 text-xs text-emerald-300">
          <span>{cleanupNotice}</span>
          <button
            type="button"
            onClick={() => setCleanupNotice(null)}
            className="text-emerald-400 hover:text-white font-semibold"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Search Input */}
      <form onSubmit={handleSearchSubmit} className="relative w-full">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
        <input
          type="text"
          placeholder="Search by title, statement keywords, or visitor ID... (Press Enter to search)"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full pl-10 pr-24 py-2.5 bg-slate-900 border border-slate-800 rounded-xl text-xs text-slate-200 placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-purple-500"
        />
        <button
          type="submit"
          className="absolute right-2 top-1/2 -translate-y-1/2 px-3 py-1 bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold rounded-lg transition-colors"
        >
          Search
        </button>
      </form>

      {/* Custom Problems Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl shadow-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950 text-slate-400 uppercase font-semibold text-[11px] tracking-wider border-b border-slate-800">
              <tr>
                <th className="py-3 px-4">Title & Statement Snippet</th>
                <th className="py-3 px-4">Visitor ID</th>
                <th className="py-3 px-4">Total Runs</th>
                <th className="py-3 px-4">Last Active</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-800/60 font-mono">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    <Loader2 className="h-6 w-6 animate-spin mx-auto text-purple-400 mb-2" />
                    <span>Loading anonymous problems...</span>
                  </td>
                </tr>
              ) : problems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-500 font-sans">
                    No custom practice problems found matching current filters.
                  </td>
                </tr>
              ) : (
                problems.map((p) => {
                  const shortVisitorId = `${p.visitor_id.slice(0, 8)}...${p.visitor_id.slice(-4)}`;
                  const isCopied = copiedId === p.visitor_id;
                  const statementSnippet = p.problem_statement
                    ? p.problem_statement.replace(/[#*`\n]/g, ' ').slice(0, 90) + '...'
                    : 'No problem statement recorded.';

                  const isPromoted = p.promoted_problem_id !== null || p.is_promoted;

                  return (
                    <tr
                      key={p.id}
                      onClick={() => handleOpenDetail(p)}
                      className="hover:bg-slate-800/40 cursor-pointer transition-colors group"
                    >
                      {/* Title & Statement snippet */}
                      <td className="py-3 px-4 max-w-md">
                        <div className="flex flex-col">
                          <span className="font-bold text-slate-200 text-sm font-sans flex items-center gap-2">
                            <span className="group-hover:text-purple-300 transition-colors">
                              {p.title || 'Untitled Practice Problem'}
                            </span>
                            {extendedTimeoutAllowed && p.time_limit_enabled === false ? (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/10 text-amber-300 border border-amber-500/30">
                                3m Max
                              </span>
                            ) : p.time_limit_locked_by_admin ? (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-800 text-slate-300 border border-slate-700">
                                3s Locked
                              </span>
                            ) : !extendedTimeoutAllowed ? (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-500/10 text-rose-300 border border-rose-500/30">
                                3s Global OFF
                              </span>
                            ) : null}
                          </span>
                          <span className="text-[11px] text-slate-400 font-sans truncate mt-0.5" title={p.problem_statement}>
                            {statementSnippet}
                          </span>
                        </div>
                      </td>

                      {/* Visitor ID */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5 font-bold text-sky-400">
                          <span>{shortVisitorId}</span>
                          <button
                            onClick={(e) => handleCopyVisitor(p.visitor_id, e)}
                            className="p-1 text-slate-500 hover:text-white rounded hover:bg-slate-800 transition-colors opacity-80 group-hover:opacity-100"
                            title="Copy Visitor ID"
                          >
                            {isCopied ? (
                              <Check className="h-3 w-3 text-emerald-400" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        </div>
                      </td>

                      {/* Total Runs */}
                      <td className="py-3 px-4 text-slate-300">
                        <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 text-[11px] font-mono">
                          {p.run_count || 0} runs
                        </span>
                      </td>

                      {/* Last Active */}
                      <td className="py-3 px-4 text-slate-400 font-sans text-xs" title={formatDate(p.last_run_at || p.updated_at)}>
                        {formatRelativeTime(p.last_run_at || p.updated_at)}
                      </td>

                      {/* Promoted Status Badge */}
                      <td className="py-3 px-4 font-sans">
                        {isPromoted ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>Promoted</span>
                            {p.promoted_slug && (
                              <a
                                href={`/problems/${p.promoted_slug}`}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="ml-0.5 hover:underline text-emerald-300"
                              >
                                ({p.promoted_slug})
                              </a>
                            )}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-800 text-slate-400 border border-slate-700">
                            Not Promoted
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <span className="inline-flex items-center gap-1 text-[11px] text-purple-400 font-sans font-semibold group-hover:underline">
                            <span>Inspect</span>
                            <ExternalLink className="h-3 w-3" />
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeletingProblem(p);
                            }}
                            className="p-1.5 text-slate-400 hover:text-rose-400 rounded-lg hover:bg-slate-800 transition-colors"
                            title="Delete custom problem session"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Custom Problem Detail Modal */}
      {selectedCustomProblemId && (
        <CustomProblemDetailModal
          customProblemId={selectedCustomProblemId}
          onClose={() => setSelectedCustomProblemId(null)}
          onPromote={handlePromoteFromDetail}
          onUpdated={() => {
            loadCustomProblems();
            onDataChanged?.();
          }}
          onDeleted={() => {
            setSelectedCustomProblemId(null);
            loadCustomProblems();
            onDataChanged?.();
          }}
        />
      )}

      {/* Problem Promotion Editor Modal */}
      {isEditorOpen && (
        <ProblemEditorModal
          initialData={editorInitialData}
          extendedTimeoutAllowed={extendedTimeoutAllowed}
          onClose={() => setIsEditorOpen(false)}
          onSaved={() => {
            setIsEditorOpen(false);
            loadCustomProblems();
            onDataChanged?.();
          }}
        />
      )}

      {/* Delete Single Custom Problem Session Confirmation */}
      {deletingProblem && (
        <ConfirmDeleteModal
          title="Delete Custom Problem Session"
          confirmLabel="Delete Session"
          isDeleting={isDeleting}
          onCancel={() => setDeletingProblem(null)}
          onConfirm={handleDeleteConfirm}
          description={
            <>
              Delete custom sandbox session{' '}
              <strong className="text-white">
                "{deletingProblem.title || 'Untitled Practice Problem'}"
              </strong>{' '}
              and its {deletingProblem.run_count || 0} recorded run{deletingProblem.run_count === 1 ? '' : 's'}?
              {deletingProblem.promoted_problem_id && (
                <span className="block mt-1.5 text-slate-400">
                  The promoted problem in the public catalog will not be affected.
                </span>
              )}
            </>
          }
        />
      )}

      {/* Cleanup Empty Custom Problem Sessions Confirmation */}
      {isConfirmCleanupOpen && (
        <ConfirmDeleteModal
          title="Clean Empty Sandbox Sessions"
          confirmLabel="Clean Empty Sessions"
          isDeleting={isDeleting}
          onCancel={() => setIsConfirmCleanupOpen(false)}
          onConfirm={handleCleanupConfirm}
          description={
            <>
              Delete all unused custom sandbox sessions that have an empty problem statement,{' '}
              <strong className="text-white">0 execution runs</strong>, and have not been promoted?
            </>
          }
        />
      )}
    </div>
  );
};
