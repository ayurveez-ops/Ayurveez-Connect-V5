import React, { useEffect, useMemo, useState } from 'react';
import {
  Brain,
  Check,
  CheckCircle2,
  Copy,
  Download,
  RefreshCw,
  Search,
  Trash2,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  deleteDiagnosticFlowEntry,
  deleteSymptomMemoryEntry,
  generateDiagnosticFlowsTsExport,
  generateSymptomMemoryTsExport,
  listDiagnosticFlowsForAdmin,
  listSymptomMemoryForAdmin,
  setSymptomMemoryVerified,
  type SymptomMemoryEntry,
} from '../lib/symptomMemory';
import type { DiagnosticFlowDoc } from '../lib/diagnosticFlowCache';

type MemoryTab = 'symptoms' | 'flows';

function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const AdminDiagnosticMemoryPanel: React.FC = () => {
  const [subTab, setSubTab] = useState<MemoryTab>('symptoms');
  const [symptomRows, setSymptomRows] = useState<SymptomMemoryEntry[]>([]);
  const [flowRows, setFlowRows] = useState<DiagnosticFlowDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [expandedFlowId, setExpandedFlowId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [showGuide, setShowGuide] = useState(true);

  const flash = (msg: string) => {
    setNotice(msg);
    setError(null);
    window.setTimeout(() => setNotice((prev) => (prev === msg ? null : prev)), 4000);
  };

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [sx, fl] = await Promise.all([
        listSymptomMemoryForAdmin(100),
        listDiagnosticFlowsForAdmin(100),
      ]);
      setSymptomRows(sx);
      setFlowRows(fl);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not load diagnostic memory. Ensure you are signed in as admin.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const filteredSymptoms = useMemo(() => {
    const q = search.trim().toLowerCase();
    return symptomRows.filter((row) => {
      if (verifiedOnly && !row.verified) return false;
      if (!q) return true;
      return (
        row.diseaseName.toLowerCase().includes(q) ||
        row.symptomSummary.toLowerCase().includes(q) ||
        (row.ayurvedicName || '').toLowerCase().includes(q) ||
        (row.modernName || '').toLowerCase().includes(q) ||
        row.symptomKeywords.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [symptomRows, search, verifiedOnly]);

  const filteredFlows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return flowRows.filter((row) => {
      if (!q) return true;
      return (
        row.diseaseLabel.toLowerCase().includes(q) ||
        row.diseaseKey.toLowerCase().includes(q) ||
        (row.confirmedSubtypes || []).some((s) =>
          s.typeOrSubtype.toLowerCase().includes(q)
        )
      );
    });
  }, [flowRows, search]);

  const handleToggleVerify = async (row: SymptomMemoryEntry) => {
    setBusyId(row.memoryId);
    setError(null);
    try {
      const next = !row.verified;
      await setSymptomMemoryVerified(row.memoryId, next);
      setSymptomRows((prev) =>
        prev.map((r) =>
          r.memoryId === row.memoryId
            ? { ...r, verified: next, source: next ? 'admin' : 'doctor' }
            : r
        )
      );
      flash(next ? `Verified "${row.diseaseName}".` : `Marked "${row.diseaseName}" unverified.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update verification status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteSymptom = async (memoryId: string) => {
    setBusyId(memoryId);
    setError(null);
    try {
      await deleteSymptomMemoryEntry(memoryId);
      setSymptomRows((prev) => prev.filter((r) => r.memoryId !== memoryId));
      setConfirmDeleteId(null);
      flash('Removed symptom memory entry.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete entry.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteFlow = async (flowId: string) => {
    setBusyId(flowId);
    setError(null);
    try {
      await deleteDiagnosticFlowEntry(flowId);
      setFlowRows((prev) => prev.filter((r) => r.flowId !== flowId));
      setConfirmDeleteId(null);
      flash('Removed diagnostic flow entry.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete flow.');
    } finally {
      setBusyId(null);
    }
  };

  const buildActiveExportTs = () => {
    if (subTab === 'symptoms') {
      const targets = verifiedOnly ? filteredSymptoms : filteredSymptoms.filter((r) => r.verified).length > 0 ? filteredSymptoms.filter((r) => r.verified) : filteredSymptoms;
      return {
        filename: `ayurveez-symptom-memory-${new Date().toISOString().slice(0, 10)}.ts`,
        code: generateSymptomMemoryTsExport(targets),
        count: targets.length,
      };
    }
    return {
      filename: `ayurveez-diagnostic-flows-${new Date().toISOString().slice(0, 10)}.ts`,
      code: generateDiagnosticFlowsTsExport(filteredFlows),
      count: filteredFlows.length,
    };
  };

  const handleCopyExportCode = async () => {
    const exp = buildActiveExportTs();
    if (exp.count === 0) {
      setError('No entries available to export yet.');
      return;
    }
    try {
      await navigator.clipboard.writeText(exp.code);
      setCopiedCode(true);
      flash(`Copied ${exp.count} ${subTab === 'symptoms' ? 'symptom' : 'questionnaire'} entries as TypeScript code.`);
      window.setTimeout(() => setCopiedCode(false), 2500);
    } catch {
      downloadTextFile(exp.filename, exp.code);
      flash(`Downloaded ${exp.filename}.`);
    }
  };

  const handleDownloadTs = () => {
    const exp = buildActiveExportTs();
    if (exp.count === 0) {
      setError('No entries available to export yet.');
      return;
    }
    downloadTextFile(exp.filename, exp.code);
    flash(`Downloaded ${exp.filename} (${exp.count} entries).`);
  };

  const handleDownloadJson = () => {
    const data = subTab === 'symptoms' ? filteredSymptoms : filteredFlows;
    if (data.length === 0) {
      setError('No entries available to export yet.');
      return;
    }
    const name = `ayurveez-${subTab}-${new Date().toISOString().slice(0, 10)}.json`;
    downloadTextFile(name, JSON.stringify(data, null, 2), 'application/json');
    flash(`Downloaded ${name}.`);
  };

  return (
    <div className="divide-y divide-[#E4D9BE]">
      <div className="px-5 sm:px-6 py-4 bg-[#FAF6EE] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-2xl font-semibold text-[#0D3B2E] flex items-center gap-2">
            <Brain className="w-5 h-5 text-[#1B6650]" />
            <span>Diagnostic Memory</span>
          </h3>
          <p className="text-xs text-[#4A645B]">
            Review de-identified AI &amp; doctor-learned patterns (zero patient info) and export verified ones into your website code for instant diagnosis.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#D8CEB3] text-xs font-semibold text-[#0D3B2E] hover:bg-[#E3EFEA] cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="p-5 sm:p-6 space-y-5">
        {notice && (
          <div className="p-3 rounded-xl bg-[#E3EFEA] border border-[#1B6650]/30 text-xs text-[#0D3B2E] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#1B6650] shrink-0" />
            <span>{notice}</span>
          </div>
        )}
        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Sub-tabs + Export Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl border border-[#D8CEB3] bg-white p-1 gap-1">
            <button
              type="button"
              onClick={() => {
                setSubTab('symptoms');
                setConfirmDeleteId(null);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                subTab === 'symptoms'
                  ? 'bg-[#0D3B2E] text-[#FAF6EE]'
                  : 'text-[#355248] hover:bg-[#FAF6EE]'
              }`}
            >
              Symptom → Diagnosis ({symptomRows.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setSubTab('flows');
                setConfirmDeleteId(null);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                subTab === 'flows'
                  ? 'bg-[#0D3B2E] text-[#FAF6EE]'
                  : 'text-[#355248] hover:bg-[#FAF6EE]'
              }`}
            >
              Questionnaires &amp; Subtypes ({flowRows.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyExportCode()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-xs font-semibold cursor-pointer"
            >
              {copiedCode ? <Check className="w-3.5 h-3.5 text-[#D8B45F]" /> : <Copy className="w-3.5 h-3.5 text-[#D8B45F]" />}
              <span>{copiedCode ? 'Copied Code' : 'Copy Code (.ts)'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadTs}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#0D3B2E]/30 hover:bg-[#E3EFEA] text-[#0D3B2E] text-xs font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export .ts</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadJson}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#D8CEB3] hover:bg-[#FAF6EE] text-[#355248] text-xs font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>JSON Backup</span>
            </button>
          </div>
        </div>

        {/* How to add exported code guide */}
        <div className="rounded-xl border border-[#C49A3B]/40 bg-[#FAF6EE] overflow-hidden">
          <button
            type="button"
            onClick={() => setShowGuide((v) => !v)}
            className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left text-xs font-bold text-[#0D3B2E] cursor-pointer"
          >
            <span>How to add exported memory into your website code</span>
            {showGuide ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
          {showGuide && (
            <ol className="px-4 pb-3.5 pt-0.5 space-y-1 text-[11.5px] text-[#355248] list-decimal list-inside leading-relaxed">
              <li>
                Review entries below and click <strong>Verify</strong> on accurate symptom → disease mappings.
              </li>
              <li>
                Click <strong>Copy Code (.ts)</strong> (or <strong>Export .ts</strong>) — if any entries are verified, only verified ones are exported automatically.
              </li>
              <li>
                Open <code className="font-mono bg-white px-1 py-0.5 rounded border border-[#E4D9BE]">src/data/trainedDiagnosticDb.ts</code> and replace the empty{' '}
                <code className="font-mono bg-white px-1 py-0.5 rounded border border-[#E4D9BE]">EXPORTED_SYMPTOM_MEMORY</code> (or{' '}
                <code className="font-mono bg-white px-1 py-0.5 rounded border border-[#E4D9BE]">EXPORTED_DIAGNOSTIC_FLOWS</code>) array with your pasted code.
              </li>
              <li>
                Publish/redeploy your app — those diseases &amp; questionnaires will now appear instantaneously without calling AI or Firestore.
              </li>
            </ol>
          )}
        </div>

        {/* Search & Filter */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-[#5A736A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search disease or symptom keywords..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-[#D8CEB3] text-xs text-[#102A22] focus:outline-none focus:border-[#0D3B2E]"
            />
          </div>
          {subTab === 'symptoms' && (
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#355248] cursor-pointer">
              <input
                type="checkbox"
                checked={verifiedOnly}
                onChange={(e) => setVerifiedOnly(e.target.checked)}
                className="accent-[#0D3B2E]"
              />
              <span>Verified only</span>
            </label>
          )}
        </div>

        {/* List Content */}
        {loading ? (
          <div className="space-y-2.5">
            <div className="h-20 rounded-xl bg-[#F2EBD9] animate-pulse" />
            <div className="h-20 rounded-xl bg-[#F2EBD9] animate-pulse" />
          </div>
        ) : subTab === 'symptoms' ? (
          filteredSymptoms.length === 0 ? (
            <div className="p-6 rounded-xl bg-white border border-dashed border-[#D8CEB3] text-center text-xs text-[#5A736A]">
              No symptom-to-diagnosis entries saved yet. As doctors run consultations and confirm diagnoses, de-identified patterns will appear here automatically.
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredSymptoms.map((row) => (
                <div
                  key={row.memoryId}
                  className="p-3.5 rounded-xl bg-white border border-[#E4D9BE] space-y-2"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-[#0D3B2E]">
                          {row.diseaseName}
                        </span>
                        <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#FAF6EE] border border-[#E4D9BE] text-[#355248]">
                          {row.acuity}
                        </span>
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#F2EBD9] text-[#5A736A]">
                          {row.source} · {row.hitCount}×
                        </span>
                        {row.verified && (
                          <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#E3EFEA] text-[#1B6650]">
                            Verified
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#355248]">{row.symptomSummary}</p>
                      {row.reasoning && (
                        <p className="text-[11px] text-[#5A736A] leading-snug">{row.reasoning}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === row.memoryId}
                        onClick={() => void handleToggleVerify(row)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer disabled:opacity-50 ${
                          row.verified
                            ? 'bg-white border-[#D8CEB3] text-[#355248] hover:bg-[#FAF6EE]'
                            : 'bg-[#E3EFEA] border-[#1B6650]/30 text-[#0D3B2E] hover:bg-[#d3e7df]'
                        }`}
                      >
                        {row.verified ? 'Unverify' : 'Verify'}
                      </button>
                      {confirmDeleteId === row.memoryId ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={busyId === row.memoryId}
                            onClick={() => void handleDeleteSymptom(row.memoryId)}
                            className="px-2 py-1.5 rounded-lg bg-rose-600 text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1.5 rounded-lg border border-[#D8CEB3] text-[11px] text-[#355248] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(row.memoryId)}
                          aria-label="Delete entry"
                          className="p-1.5 rounded-lg border border-[#E4D9BE] text-rose-700 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {row.symptomKeywords.map((kw) => (
                      <span
                        key={kw}
                        className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#FAF6EE] border border-[#E4D9BE] text-[#4A645B]"
                      >
                        {kw}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )
        ) : filteredFlows.length === 0 ? (
          <div className="p-6 rounded-xl bg-white border border-dashed border-[#D8CEB3] text-center text-xs text-[#5A736A]">
            No learned questionnaire flows saved yet. They are saved automatically when doctors finish AI questionnaires.
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredFlows.map((flow) => {
              const expanded = expandedFlowId === flow.flowId;
              return (
                <div
                  key={flow.flowId}
                  className="p-3.5 rounded-xl bg-white border border-[#E4D9BE] space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-[#0D3B2E]">
                          {flow.diseaseLabel}
                        </span>
                        <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#FAF6EE] border border-[#E4D9BE] text-[#355248]">
                          {flow.pathyMode}
                        </span>
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#F2EBD9] text-[#5A736A]">
                          {flow.questions?.length || 0} Qs · {flow.confirmedSubtypes?.length || 0} subtypes · {flow.hitCount || 1}×
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setExpandedFlowId(expanded ? null : flow.flowId)}
                        className="px-2.5 py-1.5 rounded-lg border border-[#D8CEB3] bg-[#FAF6EE] text-[11px] font-semibold text-[#0D3B2E] cursor-pointer"
                      >
                        {expanded ? 'Hide' : 'Preview'}
                      </button>
                      {confirmDeleteId === flow.flowId ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={busyId === flow.flowId}
                            onClick={() => void handleDeleteFlow(flow.flowId)}
                            className="px-2 py-1.5 rounded-lg bg-rose-600 text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1.5 rounded-lg border border-[#D8CEB3] text-[11px] text-[#355248] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(flow.flowId)}
                          aria-label="Delete flow"
                          className="p-1.5 rounded-lg border border-[#E4D9BE] text-rose-700 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  {expanded && (
                    <div className="pt-2 border-t border-[#E4D9BE] space-y-2 text-[11px] text-[#355248]">
                      {(flow.questions || []).map((q, idx) => (
                        <div key={q.id || idx} className="rounded-lg bg-[#FAF6EE] p-2">
                          <div className="font-semibold text-[#0D3B2E]">
                            Q{idx + 1}. {q.question}
                          </div>
                          <div className="text-[#5A736A] mt-0.5">
                            Options: {(q.options || []).join(' · ')}
                          </div>
                        </div>
                      ))}
                      {(flow.confirmedSubtypes || []).length > 0 && (
                        <div className="space-y-1">
                          <div className="font-bold text-[#1B6650]">Confirmed Subtypes:</div>
                          {(flow.confirmedSubtypes || []).map((s, i) => (
                            <div key={i} className="text-[#355248]">
                              • <strong>{s.typeOrSubtype}</strong> — {s.reasoning}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
