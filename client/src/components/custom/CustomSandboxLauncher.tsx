import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CustomProblemItem } from '../../api/client';
import { formatRelativeTime } from '../../lib/utils';
import {
  ChevronLeft,
  Sparkles,
  Layers,
  Terminal,
  ArrowRight,
  FolderOpen,
  Clock,
  Lock,
} from 'lucide-react';

interface CustomSandboxLauncherProps {
  recentProblems: CustomProblemItem[];
  extendedTimeoutAllowed?: boolean;
  onLaunchMode: (withTestCases: boolean, withTimeLimit: boolean) => void;
  onSelectRecent: (id: string) => void;
}

export const CustomSandboxLauncher: React.FC<CustomSandboxLauncherProps> = ({
  recentProblems,
  extendedTimeoutAllowed = true,
  onLaunchMode,
  onSelectRecent,
}) => {
  const [timeLimitEnabled, setTimeLimitEnabled] = useState<boolean>(!extendedTimeoutAllowed);
  const effectiveTimeLimitEnabled = !extendedTimeoutAllowed || timeLimitEnabled;
  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 md:py-14">
      <div className="mb-6">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-slate-200 px-2.5 py-1.5 rounded-lg hover:bg-slate-800/70 transition-colors"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          <span>Back to Problem Catalog</span>
        </Link>
      </div>

      <div className="mb-6">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-sky-500/10 text-sky-400 border border-sky-500/20 mb-3">
          <Sparkles className="h-3.5 w-3.5 text-amber-400" />
          <span>Custom Problem Sandbox</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
          Choose How You Want to Practice
        </h1>
        <p className="mt-2 text-sm text-slate-400 max-w-2xl">
          Pick whether to validate your Java solution against custom test cases or run your code directly to inspect program output and execution errors. You can toggle test cases and time limits anytime inside the workspace.
        </p>

        <div className="mt-4 inline-flex flex-wrap items-center gap-3 px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-800">
          <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-sky-400" />
            <span>Execution Time Limit:</span>
          </span>
          {extendedTimeoutAllowed ? (
            <div className="inline-flex bg-slate-950 p-0.5 rounded-lg border border-slate-800" role="group" aria-label="Execution time limit">
              <button
                type="button"
                aria-pressed={!effectiveTimeLimitEnabled}
                onClick={() => setTimeLimitEnabled(false)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                  !effectiveTimeLimitEnabled
                    ? 'bg-amber-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                3m Max Wait (Default)
              </button>
              <button
                type="button"
                aria-pressed={effectiveTimeLimitEnabled}
                onClick={() => setTimeLimitEnabled(true)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                  effectiveTimeLimitEnabled
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                3s Bound
              </button>
            </div>
          ) : (
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-950 text-slate-300 border border-slate-800"
              title="Extended 3m timeout is disabled by admin"
            >
              <Lock className="h-3.5 w-3.5 text-slate-400" />
              <span>3s Bound (Disabled by Admin)</span>
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <button
          type="button"
          onClick={() => onLaunchMode(true, effectiveTimeLimitEnabled)}
          className="text-left p-6 rounded-2xl bg-slate-900 border border-slate-800 hover:border-sky-500/50 transition-all group flex flex-col justify-between gap-6 focus:outline-none focus:ring-2 focus:ring-sky-500"
        >
          <div>
            <div className="flex items-center justify-between gap-3 mb-4">
              <div className="p-2.5 rounded-xl bg-sky-500/10 border border-sky-500/20 text-sky-400">
                <Layers className="h-5 w-5" />
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-sky-500/10 text-sky-300 border border-sky-500/20">
                Test Cases Enabled
              </span>
            </div>
            <h2 className="text-lg font-bold text-white group-hover:text-sky-300 transition-colors">
              Practice With Custom Test Cases
            </h2>
            <p className="mt-2 text-sm text-slate-400 leading-relaxed">
              Specify up to 10 standard input cases and optional expected outputs. Compare actual stdout per case with Passed / Failed verdicts.
            </p>
          </div>
          <div className="flex items-center justify-between pt-4 border-t border-slate-800/80 text-xs font-semibold text-sky-400">
            <span>Open Test-Case Sandbox</span>
            <ArrowRight className="h-4 w-4 transform group-hover:translate-x-1 transition-transform" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onLaunchMode(false, effectiveTimeLimitEnabled)}
          className="text-left p-6 rounded-2xl bg-slate-900 border border-slate-800 hover:border-indigo-500/50 transition-all group flex flex-col justify-between gap-6 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <div>
            <div className="flex items-center justify-between gap-3 mb-4">
              <div className="p-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400">
                <Terminal className="h-5 w-5" />
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-500/10 text-indigo-300 border border-indigo-500/20">
                Test Cases Disabled
              </span>
            </div>
            <h2 className="text-lg font-bold text-white group-hover:text-indigo-300 transition-colors">
              Just Code &amp; See Output / Errors
            </h2>
            <p className="mt-2 text-sm text-slate-400 leading-relaxed">
              Skip defining test cases altogether. Write standalone{' '}
              <code className="text-xs font-mono text-slate-300 bg-slate-800 px-1.5 py-0.5 rounded">
                Main.java
              </code>
              , hit Run, and see the raw program output or any compile/runtime errors immediately.
            </p>
          </div>
          <div className="flex items-center justify-between pt-4 border-t border-slate-800/80 text-xs font-semibold text-indigo-400">
            <span>Open Code-Only Sandbox</span>
            <ArrowRight className="h-4 w-4 transform group-hover:translate-x-1 transition-transform" />
          </div>
        </button>
      </div>

      {recentProblems.length > 0 && (
        <div className="mt-10">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3 flex items-center gap-2">
            <FolderOpen className="h-4 w-4 text-sky-400" />
            <span>Resume Recent Sessions ({recentProblems.length})</span>
          </h3>
          <div className="bg-slate-900 border border-slate-800 rounded-2xl divide-y divide-slate-800/80 overflow-hidden">
            {recentProblems.slice(0, 8).map((p) => {
              const isTestsMode = p.test_cases_enabled !== false;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectRecent(p.id)}
                  className="w-full text-left px-5 py-3.5 hover:bg-slate-800/50 transition-colors flex items-center justify-between gap-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="text-sm font-semibold text-slate-200 truncate">
                        {p.title || 'Untitled Custom Problem'}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                          isTestsMode
                            ? 'bg-sky-500/10 text-sky-300 border-sky-500/20'
                            : 'bg-indigo-500/10 text-indigo-300 border-indigo-500/20'
                        }`}
                      >
                        {isTestsMode ? 'Test Cases' : 'Direct Run'}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                          extendedTimeoutAllowed && p.time_limit_enabled === false
                            ? 'bg-amber-500/10 text-amber-300 border-amber-500/20'
                            : 'bg-slate-800 text-slate-400 border-slate-700'
                        }`}
                      >
                        {extendedTimeoutAllowed && p.time_limit_enabled === false
                          ? '3m Max'
                          : '3s Bound'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                      Updated {formatRelativeTime(p.updated_at)}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 flex-shrink-0">
                    {p.run_count !== undefined && p.run_count > 0 && (
                      <span className="text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono">
                        {p.run_count} run{p.run_count === 1 ? '' : 's'}
                      </span>
                    )}
                    <ArrowRight className="h-4 w-4 text-slate-500" />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
