import React, { useState } from 'react';
import { ArrowLeft, Sparkles, CheckCircle2, BookmarkCheck } from 'lucide-react';
import type { DoctorPublic } from '../lib/types';
import { RaviAssistantView } from './RaviAssistantView';
import { SavedPrescriptionsView } from './SavedPrescriptionsView';
import {
  deletePrescriptionRecord,
  loadSavedPrescriptions,
  savePrescriptionRecord,
  type SavedPrescriptionRecord,
} from '../utils/prescriptionArchive';

interface PrescriptionAiPageProps {
  doctor?: DoctorPublic;
  onBackToQueue: () => void;
}

export const PrescriptionAiPage: React.FC<PrescriptionAiPageProps> = ({
  doctor,
  onBackToQueue,
}) => {
  const mainClinic = doctor?.clinics?.[0];
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [showArchive, setShowArchive] = useState(false);
  const [archivedRecords, setArchivedRecords] = useState<SavedPrescriptionRecord[]>(() =>
    loadSavedPrescriptions()
  );
  const [recordToOpen, setRecordToOpen] = useState<SavedPrescriptionRecord | null>(null);

  return (
    <div className="max-w-6xl mx-auto px-3.5 sm:px-6 py-4 sm:py-6 space-y-4">
      {/* Compact Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0D3B2E] border border-[#D8B45F]/50 text-[#D8B45F] text-[11px] font-bold uppercase tracking-wider">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Prescription AI</span>
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => {
              setArchivedRecords(loadSavedPrescriptions());
              setShowArchive((prev) => !prev);
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
              showArchive
                ? 'bg-[#0D3B2E] border-[#0D3B2E] text-[#FAF6EE]'
                : 'bg-[#FAF6EE] hover:bg-[#F6ECD1] border-[#C49A3B]/60 text-[#0D3B2E]'
            }`}
          >
            <BookmarkCheck className={`w-4 h-4 ${showArchive ? 'text-[#D8B45F]' : 'text-[#1B6650]'}`} />
            <span>
              {showArchive ? 'Back to Workspace' : `Saved Archive (${archivedRecords.length})`}
            </span>
          </button>

          <button
            type="button"
            onClick={onBackToQueue}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-[#FAF6EE] border border-[#E4D9BE] text-[#0D3B2E] text-xs font-bold cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Queue</span>
          </button>
        </div>
      </div>

      {savedBanner && (
        <div className="p-3.5 rounded-xl bg-[#E3EFEA] border border-[#1B6650]/35 text-xs font-semibold text-[#0D3B2E] flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-[#1B6650] shrink-0" />
            <span>{savedBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setArchivedRecords(loadSavedPrescriptions());
              setShowArchive(true);
            }}
            className="text-[11px] font-bold text-[#0D3B2E] underline cursor-pointer shrink-0"
          >
            View Archive ({archivedRecords.length})
          </button>
        </div>
      )}

      {showArchive ? (
        <SavedPrescriptionsView
          records={archivedRecords}
          onOpenRecord={(rec) => {
            setRecordToOpen(rec);
            setShowArchive(false);
          }}
          onDeleteRecord={(id) => {
            setArchivedRecords(deletePrescriptionRecord(id));
          }}
          onNewCase={() => {
            setRecordToOpen(null);
            setShowArchive(false);
          }}
        />
      ) : (
        <RaviAssistantView
          isDark={false}
          hideHeading={true}
          externalRecord={recordToOpen}
          onClearExternalTriggers={() => setRecordToOpen(null)}
          initialPatient={{
            name: '',
            contact: '',
            email: '',
            age: '',
            gender: '',
            symptoms: '',
            duration: '',
            notes: '',
          }}
          doctorInfo={
            doctor
              ? {
                  name: doctor.name,
                  degree: doctor.degree,
                  regNumber: doctor.registrationNumber,
                  clinicName: mainClinic?.name || `${doctor.name} Clinic`,
                  clinicAddress: mainClinic?.address || '',
                  clinicPhone: mainClinic?.phone || '',
                }
              : undefined
          }
          medicineFulfillmentMode={doctor?.medicineFulfillmentMode || 'ayurveez'}
          doctorWhatsapp={doctor?.publicWhatsappNumber || mainClinic?.phone || ''}
          customFooterNote={
            doctor
              ? `Generated via Ayurveez Connect — Prescription AI (${doctor.name}, ${doctor.degree})`
              : 'Generated via Ayurveez Connect — Prescription AI'
          }
          onSavePrescriptionToArchive={(rec) => {
            savePrescriptionRecord(rec);
            const updated = loadSavedPrescriptions();
            setArchivedRecords(updated);
            setSavedBanner(
              `Saved to Archive: ${rec.patientName || 'External patient'} — ${rec.diagnosisTitle || 'Clinical Evaluation'}.`
            );
            setTimeout(() => setSavedBanner(null), 6000);
          }}
        />
      )}
    </div>
  );
};

