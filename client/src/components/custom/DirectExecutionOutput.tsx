import React, { useState } from 'react';
import { ExecutionResult, TestCaseResult, Verdict } from '../../api/client';
import { AlertTriangle, Check, Copy } from 'lucide-react';

interface DirectExecutionOutputProps {
  executionResult: ExecutionResult;
  rawResults: TestCaseResult[];
  renderVerdictBadge: (verdict: Verdict) => React.ReactNode;
}

function getErrorHeading(verdict: Verdict): string {
  switch (verdict) {
    case 'COMPILE_ERROR':
      return 'Compilation Error';
    case 'SECURITY_VIOLATION':
      return 'Security Policy Violation';
    case 'TIME_LIMIT_EXCEEDED':
      return 'Time Limit Exceeded';
    case 'OUTPUT_LIMIT_EXCEEDED':
      return 'Output Limit Exceeded';
    default:
      return 'Runtime Exception / Execution Error';
  }
}

export const DirectExecutionOutput: React.FC<DirectExecutionOutputProps> = ({
  executionResult,
  rawResults,
  renderVerdictBadge,
}) => {
  const [copiedField, setCopiedField] = useState<'error' | 'stdout' | null>(null);

  const rawStdout = executionResult.stdout ?? rawResults[0]?.stdout ?? '';
  const rawStderr = executionResult.stderr ?? rawResults[0]?.stderr ?? '';
  const rawError =
    executionResult.error_output ??
    executionResult.errorOutput ??
    rawResults[0]?.errorMessage ??
    '';

  const hasExecutionError = executionResult.verdict !== 'EXECUTED';
  const combinedError =
    rawStderr && rawError && rawStderr !== rawError && !rawError.includes(rawStderr)
      ? `${rawError}\n\n${rawStderr}`
      : rawStderr || rawError;

  const handleCopy = (text: string, field: 'error' | 'stdout') => {
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 1800);
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-y-auto">
      <div className="p-3 bg-slate-900/60 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 flex-shrink-0">
        <div className="flex items-center gap-3">
          {renderVerdictBadge(executionResult.verdict)}
          <span className="text-xs text-slate-400 font-mono">
            Direct execution (no test cases)
          </span>
        </div>

        <div className="text-xs font-mono text-slate-400">
          {executionResult.runtime_ms} ms execution time
        </div>
      </div>

      <div className="p-4 space-y-4 text-xs flex-1 overflow-y-auto">
        {hasExecutionError && combinedError && (
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span
                className={`text-[11px] font-semibold uppercase tracking-wider flex items-center gap-1.5 ${
                  executionResult.verdict === 'COMPILE_ERROR'
                    ? 'text-amber-400'
                    : 'text-rose-400'
                }`}
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>{getErrorHeading(executionResult.verdict)}</span>
              </span>
              <button
                type="button"
                onClick={() => handleCopy(combinedError, 'error')}
                className="text-[11px] text-slate-400 hover:text-white flex items-center gap-1 px-2 py-0.5 rounded hover:bg-slate-800 transition-colors"
              >
                {copiedField === 'error' ? (
                  <Check className="h-3 w-3 text-emerald-400" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                <span>{copiedField === 'error' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <pre
              className={`p-3 rounded-lg border font-mono whitespace-pre-wrap select-text overflow-x-auto leading-relaxed ${
                executionResult.verdict === 'COMPILE_ERROR'
                  ? 'bg-amber-950/30 border-amber-800/50 text-amber-200'
                  : 'bg-rose-950/30 border-rose-900/50 text-rose-200'
              }`}
            >
              {combinedError}
            </pre>
          </div>
        )}

        {(!hasExecutionError || rawStdout.length > 0) && (
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                Program Output (stdout)
              </span>
              {rawStdout.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleCopy(rawStdout, 'stdout')}
                  className="text-[11px] text-slate-400 hover:text-white flex items-center gap-1 px-2 py-0.5 rounded hover:bg-slate-800 transition-colors"
                >
                  {copiedField === 'stdout' ? (
                    <Check className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>{copiedField === 'stdout' ? 'Copied' : 'Copy'}</span>
                </button>
              )}
            </div>
            {rawStdout.length > 0 ? (
              <pre className="p-3 rounded-lg bg-slate-900 border border-slate-800 font-mono text-slate-100 whitespace-pre-wrap select-text overflow-x-auto leading-relaxed">
                {rawStdout}
              </pre>
            ) : (
              <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800 font-mono text-slate-500 italic">
                (Program exited with code 0 and produced no output)
              </div>
            )}
          </div>
        )}

        {!hasExecutionError && rawStderr.length > 0 && (
          <div>
            <div className="text-[11px] font-semibold text-amber-400 uppercase tracking-wider mb-1.5">
              Standard Error (stderr)
            </div>
            <pre className="p-3 rounded-lg bg-amber-950/20 border border-amber-900/40 font-mono text-amber-200 whitespace-pre-wrap select-text overflow-x-auto leading-relaxed">
              {rawStderr}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};
