import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  History,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  isLocalDemoAppointment,
  listDoctorPrescriptions,
  savePrescriptionRecord,
  triggerPrescriptionEmail,
  updatePrescriptionFollowUp,
} from '../lib/firestoreService';
import {
  buildDoctorPrescriptionLink,
  computeFollowUpDateFromLabel,
  FOLLOW_UP_DURATION_OPTIONS,
  formatDisplayDate,
  isAppointmentConfirmed,
  type Appointment,
  type DoctorPublic,
  type MedicosPrescriptionSnapshot,
  type MedicineItem,
  type Prescription,
} from '../lib/types';
import type { MedicalAnalysisResult } from '../services/geminiMedical';
import {
  RaviAssistantView,
  type MedicosInitialSnapshot,
  type MedicosPrescriptionActionPayload,
} from './RaviAssistantView';
import { clearExpiredClinicalImage } from '../lib/firestoreService';
import { isClinicalImageExpired } from '../lib/imageUtils';
import { PrescriptionPadView } from './PrescriptionPadView';
import { PrescriptionPrintModal } from './PrescriptionPrintModal';

interface ConsultationViewProps {
  appointment: Appointment;
  pastVisits: Appointment[];
  doctor: DoctorPublic;
  onBack: () => void;
  onApproved: () => void;
}

function buildCompactMedicosSnapshot(
  payload: MedicosPrescriptionActionPayload
): MedicosPrescriptionSnapshot {
  const isAll = payload.selectedAcharya === 'all';
  const allProtocols = payload.result.ayurvedicAnalysis.acharyaProtocols;
  const activeProto = isAll ? undefined : allProtocols?.[payload.selectedAcharya];
  const keptProtocols = isAll
    ? allProtocols
    : activeProto
      ? { [payload.selectedAcharya]: activeProto }
      : undefined;

  const compactResult: MedicalAnalysisResult = {
    ...payload.result,
    ayurvedicAnalysis: {
      ...payload.result.ayurvedicAnalysis,
      acharyaProtocols: keptProtocols,
    },
  };

  return {
    result: compactResult,
    patientAddress: payload.patientAddress || '',
    patientContact: payload.patientContact || '',
    diseaseInput: payload.diseaseInput || '',
    selectedAcharya: payload.selectedAcharya || 'charaka',
    confirmedMedicines: payload.confirmedMedicines || {},
    confirmedShodhana: payload.confirmedShodhana || {},
    confirmedInvestigations: payload.confirmedInvestigations || {},
    confirmedModernMedicines: payload.confirmedModernMedicines || {},
  };
}

function extractTickedInvestigations(payload: MedicosPrescriptionActionPayload): string[] {
  const list = payload.result.modernMedicineAnalysis?.recommendedInvestigations || [];
  return list
    .map((inv) => (typeof inv === 'string' ? inv : inv.testName))
    .filter((name) => Boolean(name?.trim()) && payload.confirmedInvestigations[name] !== false)
    .map((name) => name.trim().slice(0, 160))
    .slice(0, 20);
}

function mapMedicosPayloadToPrescriptionFields(
  payload: MedicosPrescriptionActionPayload
): {
  diagnosis: string;
  medicines: MedicineItem[];
  prescribedInvestigations: string[];
  dietAdvice: string;
  lifestyleAdvice: string;
  notes: string;
  medicosData: string;
} {
  const isAll = payload.selectedAcharya === 'all';
  const allProtocolsMap = payload.result.ayurvedicAnalysis.acharyaProtocols;
  const directProtocols = allProtocolsMap
    ? Object.values(allProtocolsMap).filter((p) => p && p.isDirectlyMentioned !== false)
    : [];
  const acharyaProto = isAll ? undefined : allProtocolsMap?.[payload.selectedAcharya];

  const baseShamana = payload.result.ayurvedicAnalysis.shamanaChikitsa || [];
  const allShamana = isAll
    ? (() => {
        const seen = new Set<string>();
        const deduped: typeof baseShamana = [];
        const pushMed = (m: (typeof baseShamana)[number]) => {
          const key = (m.medicineName || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ');
          if (!key || seen.has(key)) return;
          seen.add(key);
          deduped.push(m);
        };
        directProtocols.forEach((p) => (p.shamanaChikitsa || []).forEach(pushMed));
        baseShamana.forEach(pushMed);
        return deduped;
      })()
    : acharyaProto?.shamanaChikitsa && acharyaProto.shamanaChikitsa.length > 0
      ? acharyaProto.shamanaChikitsa
      : baseShamana;

  const activeShamana = allShamana.filter(
    (m) => payload.confirmedMedicines[m.medicineName] !== false
  );

  const medicines: MedicineItem[] = activeShamana.slice(0, 20).map((m) => ({
    name: m.medicineName.slice(0, 120),
    dose: (m.dosage || '').slice(0, 80),
    timing: [m.timing, m.anupana ? `with ${m.anupana}` : '']
      .filter(Boolean)
      .join(' ')
      .slice(0, 80),
    duration: (m.category || 'As directed').slice(0, 80),
  }));

  const cleanDiagnosis = (
    payload.diseaseInput ||
    payload.result.ayurvedicAnalysis.vyadhiVinischaya ||
    'Clinical Evaluation'
  )
    .replace(/\s*[-–—•]?\s*Samprapti Evaluation for[^[\n]*/gi, '')
    .trim()
    .slice(0, 400);

  const pathya = payload.result.ayurvedicAnalysis.pathyaApathya?.pathyaAhara || [];
  const apathya = payload.result.ayurvedicAnalysis.pathyaApathya?.apathyaAhara || [];
  const vihara = payload.result.ayurvedicAnalysis.pathyaApathya?.viharaRules || [];

  const dietParts = [
    pathya.length ? `Pathya (Take): ${pathya.slice(0, 6).join('; ')}` : '',
    apathya.length ? `Apathya (Avoid): ${apathya.slice(0, 6).join('; ')}` : '',
  ].filter(Boolean);

  const dietAdvice = dietParts.join('\n').slice(0, 1500);
  const lifestyleAdvice = vihara.slice(0, 6).join('; ').slice(0, 1500);

  const baseShodhana = payload.result.ayurvedicAnalysis.shodhanaChikitsa || [];
  const allShodhana = isAll
    ? (() => {
        const seen = new Set<string>();
        const deduped: typeof baseShodhana = [];
        const pushProc = (s: (typeof baseShodhana)[number]) => {
          const key = (s.procedure || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ');
          if (!key || seen.has(key)) return;
          seen.add(key);
          deduped.push(s);
        };
        directProtocols.forEach((p) => (p.shodhanaChikitsa || []).forEach(pushProc));
        baseShodhana.forEach(pushProc);
        return deduped;
      })()
    : acharyaProto?.shodhanaChikitsa && acharyaProto.shodhanaChikitsa.length > 0
      ? acharyaProto.shodhanaChikitsa
      : baseShodhana;
  const activeShodhana = allShodhana
    .filter((s) => payload.confirmedShodhana[s.procedure] !== false)
    .map((s) => s.procedure);

  const activeInvestigations =
    payload.result.modernMedicineAnalysis.recommendedInvestigations
      .filter((inv) => {
        const key = typeof inv === 'string' ? inv : inv.testName;
        return payload.confirmedInvestigations[key] !== false;
      })
      .map((inv) => (typeof inv === 'string' ? inv : inv.testName));

  const noteLines = [
    payload.patientPrakriti
      ? `Prakriti: ${payload.patientPrakriti}${payload.patientAgni ? ` | Agni: ${payload.patientAgni}` : ''}${payload.patientKostha ? ` | Kostha: ${payload.patientKostha}` : ''}`
      : '',
    isAll
      ? 'Protocol Authority: All Acharya References'
      : acharyaProto?.acharyaName
        ? `Protocol Authority: ${acharyaProto.acharyaName}`
        : '',
    activeShodhana.length ? `Shodhana / Panchakarma: ${activeShodhana.join(', ')}` : '',
    activeInvestigations.length
      ? `Investigations Ordered: ${activeInvestigations.join(', ')}`
      : '',
  ].filter(Boolean);

  const snapshot = buildCompactMedicosSnapshot(payload);
  let medicosData = JSON.stringify(snapshot);
  if (medicosData.length > 118000) {
    // Strip heavy optional modern text only if an exceptionally large AI response exceeds Firestore field limit
    const slimSnapshot: MedicosPrescriptionSnapshot = {
      ...snapshot,
      result: {
        ...payload.result,
        ayurvedicAnalysis: {
          ...payload.result.ayurvedicAnalysis,
          acharyaProtocols: acharyaProto
            ? { [payload.selectedAcharya]: acharyaProto }
            : undefined,
          differentialDiagnosis: [],
        },
        modernMedicineAnalysis: {
          ...payload.result.modernMedicineAnalysis,
          differentialDiagnosis: [],
          competingConditions: [],
        },
      },
    };
    medicosData = JSON.stringify(slimSnapshot);
  }

  return {
    diagnosis: cleanDiagnosis || 'Clinical Evaluation',
    medicines,
    prescribedInvestigations: activeInvestigations
      .map((x) => x.trim().slice(0, 160))
      .filter(Boolean)
      .slice(0, 20),
    dietAdvice,
    lifestyleAdvice,
    notes: noteLines.join('\n').slice(0, 2500),
    medicosData: medicosData.length <= 120000 ? medicosData : '',
  };
}

function parseInitialSnapshot(rx: Prescription | null): MedicosInitialSnapshot | null {
  if (!rx?.medicosData) return null;
  try {
    const parsed = JSON.parse(rx.medicosData) as MedicosPrescriptionSnapshot;
    if (!parsed || typeof parsed !== 'object' || !parsed.result) return null;
    const result = parsed.result as MedicalAnalysisResult;
    if (!result.ayurvedicAnalysis || !result.modernMedicineAnalysis) return null;
    return {
      result,
      patientAddress: parsed.patientAddress || '',
      patientContact: parsed.patientContact || '',
      diseaseInput: parsed.diseaseInput || rx.diagnosis || '',
      selectedAcharya: parsed.selectedAcharya || rx.selectedAcharya || 'charaka',
      confirmedMedicines: parsed.confirmedMedicines || {},
      confirmedShodhana: parsed.confirmedShodhana || {},
      confirmedInvestigations: parsed.confirmedInvestigations || {},
      confirmedModernMedicines: parsed.confirmedModernMedicines || {},
      prakriti: rx.prakriti || '',
      agni: rx.agni || '',
      kostha: rx.kostha || '',
      openPadInitially: rx.status === 'approved',
    };
  } catch {
    return null;
  }
}

export const ConsultationView: React.FC<ConsultationViewProps> = ({
  appointment,
  pastVisits,
  doctor,
  onBack,
  onApproved,
}) => {
  const [loading, setLoading] = useState(true);
  const [existingRx, setExistingRx] = useState<Prescription | null>(null);
  const [patientMessage, setPatientMessage] = useState('');
  const [followUpAmount, setFollowUpAmount] = useState<string>('');
  const [followUpUnit, setFollowUpUnit] = useState<'days' | 'weeks' | 'months'>('days');
  const [savingFollowUp, setSavingFollowUp] = useState(false);
  const [savingMode, setSavingMode] = useState<'draft' | 'approved' | null>(null);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showPastVisits, setShowPastVisits] = useState(false);
  const [printRx, setPrintRx] = useState<Prescription | null>(null);
  const [isEditingApproved, setIsEditingApproved] = useState(false);

  useEffect(() => {
    if (
      appointment.clinicalImageDataUrl &&
      isClinicalImageExpired(
        appointment.clinicalImageExpiresAt,
        appointment.clinicalImageUploadedAt
      )
    ) {
      void clearExpiredClinicalImage(appointment.appointmentId);
    }
  }, [
    appointment.appointmentId,
    appointment.clinicalImageDataUrl,
    appointment.clinicalImageExpiresAt,
    appointment.clinicalImageUploadedAt,
  ]);

  const previousVisits = pastVisits.filter(
    (v) => v.appointmentId !== appointment.appointmentId
  );

  const isLocalDemo = isLocalDemoAppointment(appointment.appointmentId);

  useEffect(() => {
    let active = true;
    setLoading(true);
    if (isLocalDemo) {
      try {
        const raw = window.localStorage.getItem(`avz_local_demo_rx_${appointment.appointmentId}`);
        const match = raw ? (JSON.parse(raw) as Prescription) : null;
        if (active && match) {
          setExistingRx(match);
          if (match.followUpDays && match.followUpDays > 0) {
            if (match.followUpDays % 30 === 0) {
              setFollowUpAmount(String(match.followUpDays / 30));
              setFollowUpUnit('months');
            } else if (match.followUpDays % 7 === 0) {
              setFollowUpAmount(String(match.followUpDays / 7));
              setFollowUpUnit('weeks');
            } else {
              setFollowUpAmount(String(match.followUpDays));
              setFollowUpUnit('days');
            }
          }
        }
      } catch {
        // ignore storage errors
      } finally {
        if (active) setLoading(false);
      }
      return () => {
        active = false;
      };
    }
    listDoctorPrescriptions(doctor.doctorId)
      .then((list) => {
        if (!active) return;
        const match = list.find((rx) => rx.appointmentId === appointment.appointmentId) || null;
        if (match) {
          setExistingRx(match);
          if (match.followUpDays && match.followUpDays > 0) {
            if (match.followUpDays % 30 === 0) {
              setFollowUpAmount(String(match.followUpDays / 30));
              setFollowUpUnit('months');
            } else if (match.followUpDays % 7 === 0) {
              setFollowUpAmount(String(match.followUpDays / 7));
              setFollowUpUnit('weeks');
            } else {
              setFollowUpAmount(String(match.followUpDays));
              setFollowUpUnit('days');
            }
          }
        }
      })
      .catch(() => {
        if (active) setError('Could not check existing prescription for this visit.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [doctor.doctorId, appointment.appointmentId, isLocalDemo]);

  const computedFollowUp = useMemo(() => {
    const n = Number(followUpAmount);
    if (!Number.isFinite(n) || n <= 0) return { days: 0, label: '', dueIso: '', selectValue: '' };
    const mult = followUpUnit === 'months' ? 30 : followUpUnit === 'weeks' ? 7 : 1;
    const days = Math.min(365, Math.round(n * mult));
    const unitLabel = n === 1 ? followUpUnit.replace(/s$/, '') : followUpUnit;
    const label = `${Math.round(n)} ${unitLabel}`;
    const dueIso = computeFollowUpDateFromLabel(label, existingRx?.date || appointment.date);
    const matchedOpt = FOLLOW_UP_DURATION_OPTIONS.find((o) => o.value === label);
    return { days, label, dueIso, selectValue: matchedOpt ? matchedOpt.value : label };
  }, [followUpAmount, followUpUnit, existingRx?.date, appointment.date]);

  const handleFollowUpSelectChange = (val: string) => {
    if (!val) {
      setFollowUpAmount('');
      setFollowUpUnit('days');
      return;
    }
    const lower = val.toLowerCase();
    const numMatch = lower.match(/(\d+)/);
    const num = numMatch ? numMatch[1] : '7';
    setFollowUpAmount(num);
    if (lower.includes('month')) setFollowUpUnit('months');
    else if (lower.includes('week')) setFollowUpUnit('weeks');
    else setFollowUpUnit('days');
  };

  const handleSendEmailWithPayload = async (
    payload: MedicosPrescriptionActionPayload | null,
    noteOverride: string
  ) => {
    const recipient = (appointment.patientEmail || '').trim();
    if (!recipient) {
      setError('No email address found for this patient on the appointment.');
      return;
    }
    if (isLocalDemo) {
      setNotice(`Demo mode: Email preview prepared for ${recipient} (no live email sent for local demo patients).`);
      return;
    }
    setSendingEmail(true);
    setError(null);
    setNotice(null);
    try {
      let rxToSend = existingRx;
      if ((!rxToSend || isEditingApproved) && payload) {
        const mapped = mapMedicosPayloadToPrescriptionFields(payload);
        rxToSend = await savePrescriptionRecord({
          existingId: existingRx?.prescriptionId,
          appointment,
          doctor,
          notes: mapped.notes,
          chiefComplaint: payload.chiefComplaint || appointment.symptoms || '',
          diagnosis: mapped.diagnosis,
          medicines: mapped.medicines,
          prescribedInvestigations: mapped.prescribedInvestigations,
          dietAdvice: mapped.dietAdvice,
          lifestyleAdvice: mapped.lifestyleAdvice,
          aiDraftUsed: true,
          prakriti: payload.patientPrakriti,
          agni: payload.patientAgni,
          kostha: payload.patientKostha,
          selectedAcharya: payload.selectedAcharya,
          medicosData: mapped.medicosData,
          followUpDays: computedFollowUp.days > 0 ? computedFollowUp.days : undefined,
          followUpDuration: computedFollowUp.label || undefined,
          status: 'approved',
        });
        setExistingRx(rxToSend);
        setIsEditingApproved(false);
        onApproved();
      }
      if (!rxToSend) {
        setError('Please generate the diagnosis first before sending the prescription email.');
        return;
      }
      const rxUrl = buildDoctorPrescriptionLink({
        prescriptionId: rxToSend.prescriptionId,
        doctorSlug: doctor.slug,
        bookingId: appointment.bookingId || appointment.appointmentId,
      });
      const emailResult = await triggerPrescriptionEmail(
        recipient,
        rxToSend,
        noteOverride,
        {
          doctorSlug: doctor.slug,
          bookingId: appointment.bookingId || appointment.appointmentId,
          followUpDuration: computedFollowUp.label,
          followUpDate: computedFollowUp.dueIso ? formatDisplayDate(computedFollowUp.dueIso) : '',
          prescriptionUrl: rxUrl,
          investigations:
            rxToSend.prescribedInvestigations ||
            (payload ? extractTickedInvestigations(payload) : []),
          chiefComplaint: rxToSend.chiefComplaint || payload?.chiefComplaint || appointment.symptoms || '',
        }
      );
      if (emailResult.sent) {
        setNotice(
          `Prescription & recovery plan emailed to ${recipient} from ayurveez@gmail.com.`
        );
      } else if (!emailResult.configured) {
        setNotice(
          'Prescription saved in the app. Live email sending requires SMTP_APP_PASSWORD to be configured on the server.'
        );
      } else {
        setError(`Could not send email: ${emailResult.message}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send email.');
    } finally {
      setSendingEmail(false);
    }
  };

  const handleSaveApprovedFollowUp = async () => {
    if (!existingRx) return;
    setSavingFollowUp(true);
    setError(null);
    try {
      if (isLocalDemo) {
        const updated: Prescription = {
          ...existingRx,
          followUpDays: computedFollowUp.days,
          followUpDuration: computedFollowUp.label,
        };
        try {
          window.localStorage.setItem(
            `avz_local_demo_rx_${appointment.appointmentId}`,
            JSON.stringify(updated)
          );
        } catch {
          // ignore storage errors
        }
        setExistingRx(updated);
      } else {
        await updatePrescriptionFollowUp(
          existingRx.prescriptionId,
          computedFollowUp.days,
          computedFollowUp.label
        );
        setExistingRx((prev) =>
          prev
            ? {
                ...prev,
                followUpDays: computedFollowUp.days,
                followUpDuration: computedFollowUp.label,
              }
            : null
        );
      }
      setNotice(
        computedFollowUp.days > 0
          ? `Re-consultation reminder saved: after ${computedFollowUp.label}.`
          : 'Re-consultation duration cleared.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update follow-up duration.');
    } finally {
      setSavingFollowUp(false);
    }
  };

  const isApproved = existingRx?.status === 'approved';
  const isQueueDone = appointment.status === 'done';
  const initialSnapshot = useMemo(() => parseInitialSnapshot(existingRx), [existingRx]);
  const editorInitialSnapshot = useMemo(
    () => (initialSnapshot ? { ...initialSnapshot, openPadInitially: false } : null),
    [initialSnapshot]
  );

  const doctorInfo = useMemo(
    () => ({
      name: doctor.name,
      degree: doctor.degree,
      regNumber: doctor.registrationNumber,
      clinicName: appointment.clinicName || doctor.clinics[0]?.name || '',
      clinicAddress: appointment.clinicAddress || doctor.clinics[0]?.address || '',
      clinicPhone: appointment.clinicPhone || doctor.clinics[0]?.phone || '',
    }),
    [doctor, appointment]
  );

  const handleMedicosSave = async (
    payload: MedicosPrescriptionActionPayload,
    status: 'draft' | 'approved'
  ) => {
    setError(null);
    setNotice(null);

    const mapped = mapMedicosPayloadToPrescriptionFields(payload);

    const effectiveStatus: 'draft' | 'approved' =
      existingRx?.status === 'approved' ? 'approved' : status;

    if (effectiveStatus === 'approved' && !mapped.diagnosis.trim()) {
      setError('Please select or enter a diagnosis before approving and sending to the patient.');
      return;
    }

    if (effectiveStatus === 'approved' && mapped.medicines.length === 0) {
      setError('Please keep at least one medicine ticked before approving the prescription.');
      return;
    }

    setSavingMode(effectiveStatus);
    try {
      if (isLocalDemo) {
        const nowIso = new Date().toISOString();
        const savedLocal: Prescription = {
          prescriptionId: existingRx?.prescriptionId || `rx_demo_local_${Date.now()}`,
          appointmentId: appointment.appointmentId,
          doctorId: doctor.doctorId,
          doctorName: doctor.name,
          doctorDegree: doctor.degree,
          doctorRegNumber: doctor.registrationNumber,
          doctorStateCouncil: doctor.stateCouncil || '',
          clinicName: appointment.clinicName || doctor.clinics[0]?.name || '',
          clinicAddress: appointment.clinicAddress || doctor.clinics[0]?.address || '',
          clinicPhone: appointment.clinicPhone || doctor.clinics[0]?.phone || '',
          patientId: appointment.patientId,
          patientName: appointment.patientName,
          patientAge: appointment.patientAge,
          patientGender: appointment.patientGender,
          date: appointment.date,
          notes: mapped.notes,
          chiefComplaint: payload.chiefComplaint || appointment.symptoms || '',
          diagnosis: mapped.diagnosis,
          medicines: mapped.medicines,
          prescribedInvestigations: mapped.prescribedInvestigations,
          dietAdvice: mapped.dietAdvice,
          lifestyleAdvice: mapped.lifestyleAdvice,
          aiDraftUsed: true,
          prakriti: payload.patientPrakriti,
          agni: payload.patientAgni,
          kostha: payload.patientKostha,
          selectedAcharya: payload.selectedAcharya,
          medicosData: mapped.medicosData,
          followUpDays: computedFollowUp.days > 0 ? computedFollowUp.days : undefined,
          followUpDuration: computedFollowUp.label || undefined,
          status: effectiveStatus,
          createdAt: existingRx?.createdAt || nowIso,
          updatedAt: nowIso,
        };
        try {
          window.localStorage.setItem(
            `avz_local_demo_rx_${appointment.appointmentId}`,
            JSON.stringify(savedLocal)
          );
        } catch {
          // ignore storage errors
        }
        setExistingRx(savedLocal);
        setNotice(
          status === 'draft' && existingRx?.status !== 'approved'
            ? 'Demo draft saved locally. (No email sent for local test cases.)'
            : existingRx?.status === 'approved'
              ? 'Demo prescription updated locally.'
              : 'Demo prescription approved locally. You can print or download the PNG prescription pad now.'
        );
        if (effectiveStatus === 'approved') {
          setIsEditingApproved(false);
          onApproved();
        }
        return;
      }

      const wasAlreadyApproved = existingRx?.status === 'approved';
      const saved = await savePrescriptionRecord({
        existingId: existingRx?.prescriptionId,
        appointment,
        doctor,
        notes: mapped.notes,
        chiefComplaint: payload.chiefComplaint || appointment.symptoms || '',
        diagnosis: mapped.diagnosis,
        medicines: mapped.medicines,
        prescribedInvestigations: mapped.prescribedInvestigations,
        dietAdvice: mapped.dietAdvice,
        lifestyleAdvice: mapped.lifestyleAdvice,
        aiDraftUsed: true,
        prakriti: payload.patientPrakriti,
        agni: payload.patientAgni,
        kostha: payload.patientKostha,
        selectedAcharya: payload.selectedAcharya,
        medicosData: mapped.medicosData,
        followUpDays: computedFollowUp.days > 0 ? computedFollowUp.days : undefined,
        followUpDuration: computedFollowUp.label || undefined,
        status: effectiveStatus,
      });
      setExistingRx(saved);

      if (effectiveStatus === 'draft') {
        setNotice('Draft saved privately. It is not visible to the patient yet.');
      } else if (wasAlreadyApproved && status === 'draft') {
        setNotice('Prescription updated with your medicine & clinical changes.');
      } else {
        setIsEditingApproved(false);
        onApproved();
        const recipient = (appointment.patientEmail || '').trim();
        if (!recipient) {
          setNotice(
            'Prescription approved and saved in patient portal. No email address was found on this appointment.'
          );
        } else {
          const rxUrl = buildDoctorPrescriptionLink({
            prescriptionId: saved.prescriptionId,
            doctorSlug: doctor.slug,
            bookingId: appointment.bookingId || appointment.appointmentId,
          });
          const emailResult = await triggerPrescriptionEmail(recipient, saved, patientMessage, {
            doctorSlug: doctor.slug,
            bookingId: appointment.bookingId || appointment.appointmentId,
            followUpDuration: computedFollowUp.label,
            followUpDate: computedFollowUp.dueIso ? formatDisplayDate(computedFollowUp.dueIso) : '',
            prescriptionUrl: rxUrl,
            investigations:
              saved.prescribedInvestigations || extractTickedInvestigations(payload),
            chiefComplaint:
              saved.chiefComplaint || payload.chiefComplaint || appointment.symptoms || '',
          });
          if (emailResult.sent) {
            setNotice(
              `Prescription approved, saved, and emailed to ${recipient} from ayurveez@gmail.com.`
            );
          } else if (!emailResult.configured) {
            setNotice(
              'Prescription approved and saved for the patient in the app. Email delivery requires SMTP_APP_PASSWORD to be configured on the server.'
            );
          } else {
            setNotice(
              `Prescription approved and saved in the app, but email could not be sent: ${emailResult.message}`
            );
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save prescription.');
    } finally {
      setSavingMode(null);
    }
  };

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-4">
        <div className="h-10 w-40 rounded-xl bg-[#F2EBD9] animate-pulse" />
        <div className="h-44 rounded-2xl bg-[#F2EBD9] animate-pulse border border-[#E4D9BE]" />
        <div className="h-72 rounded-2xl bg-[#F2EBD9] animate-pulse border border-[#E4D9BE]" />
      </div>
    );
  }

  if (!isAppointmentConfirmed(appointment)) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="font-display text-3xl font-semibold text-[#0D3B2E]">
          Booking not confirmed yet
        </h1>
        <p className="text-sm text-[#355248]">
          Consultation and prescription open only after payment is verified by the Ayurveez admin team.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="px-6 py-3 rounded-xl bg-[#0D3B2E] text-[#FAF6EE] text-sm font-semibold cursor-pointer"
        >
          Back to queue
        </button>
      </div>
    );
  }

  const followUpPanel = (
    <div className="inline-flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl bg-[#FDFBF6] border border-[#E4D9BE]">
      <label
        htmlFor="avz-followup-select"
        className="text-[11px] font-bold uppercase tracking-wider text-[#0D3B2E] shrink-0"
      >
        Follow-up:
      </label>
      <select
        id="avz-followup-select"
        value={computedFollowUp.selectValue}
        onChange={(e) => handleFollowUpSelectChange(e.target.value)}
        className="px-2.5 py-1 rounded-lg bg-white border border-[#E4D9BE] text-xs font-semibold text-[#0D3B2E] cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#C49A3B]/40"
      >
        {FOLLOW_UP_DURATION_OPTIONS.map((opt) => (
          <option key={opt.value || 'none'} value={opt.value}>
            {opt.label}
          </option>
        ))}
        {computedFollowUp.selectValue &&
          !FOLLOW_UP_DURATION_OPTIONS.some((o) => o.value === computedFollowUp.selectValue) && (
            <option value={computedFollowUp.selectValue}>{computedFollowUp.selectValue}</option>
          )}
      </select>
      {computedFollowUp.dueIso && (
        <span className="px-2 py-0.5 rounded-md bg-[#E3EFEA] border border-[#1B6650]/30 text-[10.5px] font-semibold text-[#1B6650] tabular-nums">
          {formatDisplayDate(computedFollowUp.dueIso)}
        </span>
      )}
      {isApproved && existingRx && (
        <button
          type="button"
          disabled={savingFollowUp}
          onClick={() => void handleSaveApprovedFollowUp()}
          className="px-2.5 py-1 rounded-lg bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-[11px] font-semibold cursor-pointer disabled:opacity-50"
        >
          {savingFollowUp ? 'Saving...' : 'Save'}
        </button>
      )}
    </div>
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-4">
      {/* Header & Back */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1B6650] hover:text-[#0D3B2E] cursor-pointer mb-1"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to queue</span>
          </button>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#0D3B2E]">
              Consultation &amp; Prescription
            </h1>
            <span className="px-2.5 py-0.5 rounded-md bg-[#E3EFEA] border border-[#1B6650]/30 text-[10px] font-bold uppercase tracking-wider text-[#0D3B2E]">
              {appointment.visitType === 'follow_up' ? 'Follow-up' : 'New Registration'}
            </span>
          </div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#9E7420]">
            {isApproved && isQueueDone
              ? 'Approved & visible to patient'
              : isApproved
                ? 'Approved · Mark Done in Queue Status'
                : existingRx
                  ? 'Draft (private)'
                  : 'Medicos Assistant Checkup'}
          </p>
        </div>

      </div>



      {/* Past Visits with this Doctor */}
      <section className="rounded-2xl bg-[#FDFBF6] border border-[#E4D9BE] overflow-hidden">
        <button
          type="button"
          onClick={() => setShowPastVisits((v) => !v)}
          className="w-full px-5 py-3.5 flex items-center justify-between text-left cursor-pointer hover:bg-[#FAF6EE]"
        >
          <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#0D3B2E]">
            <History className="w-4 h-4 text-[#9E7420]" />
            <span>Past visits with you ({previousVisits.length})</span>
          </span>
          {showPastVisits ? (
            <ChevronUp className="w-4 h-4 text-[#4A645B]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#4A645B]" />
          )}
        </button>
        {showPastVisits && (
          <div className="px-5 pb-4 pt-1 border-t border-[#E4D9BE] space-y-2.5">
            {previousVisits.length === 0 ? (
              <p className="text-xs text-[#4A645B] py-2">
                First recorded visit for this patient with you.
              </p>
            ) : (
              previousVisits.map((visit) => (
                <div
                  key={visit.appointmentId}
                  className="p-3.5 rounded-xl bg-white border border-[#E4D9BE] text-xs space-y-1"
                >
                  <div className="font-semibold text-[#0D3B2E] tabular-nums">
                    {visit.date} · {visit.slot} · {visit.status}
                  </div>
                  <p className="text-[#355248]">{visit.symptoms}</p>
                </div>
              ))
            )}
          </div>
        )}
      </section>



      {/* Status & Error Banners */}
      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-4 rounded-xl bg-[#E3EFEA] border border-[#1B6650]/30 text-sm text-[#0D3B2E] font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#1B6650] shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Approved Read-only Prescription Pad View */}
      {isApproved && existingRx && initialSnapshot && !isEditingApproved ? (
        <div className="space-y-4">
          {isQueueDone && (
            <div className="p-4 rounded-2xl bg-[#E3EFEA] border border-[#1B6650]/30 text-sm text-[#0D3B2E] flex flex-wrap items-center justify-between gap-3">
              <span className="font-medium">
                This prescription is approved and visible in {appointment.patientName}&apos;s portal.
              </span>
            </div>
          )}
          {followUpPanel}
          <PrescriptionPadView
            result={initialSnapshot.result}
            patientName={existingRx.patientName}
            patientAddress={initialSnapshot.patientAddress || ''}
            patientContact={initialSnapshot.patientContact || appointment.patientMobile || ''}
            patientAge={existingRx.patientAge}
            patientGender={existingRx.patientGender}
            patientPrakriti={initialSnapshot.prakriti || existingRx.prakriti || ''}
            patientAgni={initialSnapshot.agni || existingRx.agni || ''}
            patientKostha={initialSnapshot.kostha || existingRx.kostha || ''}
            chiefComplaint={existingRx.chiefComplaint || appointment.symptoms || ''}
            diseaseInput={initialSnapshot.diseaseInput}
            confirmedMedicines={initialSnapshot.confirmedMedicines}
            confirmedShodhana={initialSnapshot.confirmedShodhana}
            confirmedInvestigations={initialSnapshot.confirmedInvestigations}
            confirmedModernMedicines={initialSnapshot.confirmedModernMedicines}
            selectedAcharya={initialSnapshot.selectedAcharya}
            onBack={() => setIsEditingApproved(true)}
            backLabel="Back to Prescription"
            dateOverride={existingRx.date}
            doctorInfo={doctorInfo}
            customFooterNote="Official Ayurvedic teleconsultation prescription verified and approved by the consulting physician. In case of emergency, please visit the nearest hospital."
            isEmbedded
          />
        </div>
      ) : isApproved && existingRx && !initialSnapshot ? (
        <div className="space-y-4">
          {followUpPanel}
          <div className="p-6 rounded-2xl bg-[#FDFBF6] border border-[#E4D9BE] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl font-semibold text-[#0D3B2E]">
                  {existingRx.diagnosis}
                </h2>
                <p className="text-xs text-[#4A645B] mt-0.5">
                  Approved prescription · {existingRx.medicines.length} medicine(s)
                </p>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Full Exact Medicos Assistant Clinical Checkup Flow */
        <RaviAssistantView
          key={appointment.appointmentId}
          initialPatient={{
            name: appointment.patientName,
            contact: appointment.patientMobile || appointment.whatsappNumber || '',
            email: appointment.patientEmail || '',
            age: appointment.patientAge,
            gender: appointment.patientGender,
            symptoms: appointment.symptoms,
            duration: appointment.symptomDuration || '',
            notes: appointment.medicalHistory || '',
            visitType: appointment.visitType,
            consultationMode: appointment.consultationMode,
            onlineCallType: appointment.onlineCallType,
            date: appointment.date,
            slot: appointment.slot,
            bookingId: appointment.bookingId,
            weightKg: appointment.patientWeightKg,
            heightCm: appointment.patientHeightCm,
            bmi: appointment.patientBmi,
            driveRecordsUrl: appointment.driveRecordsUrl,
            clinicalImageDataUrl:
              appointment.clinicalImageDataUrl &&
              !isClinicalImageExpired(
                appointment.clinicalImageExpiresAt,
                appointment.clinicalImageUploadedAt
              )
                ? appointment.clinicalImageDataUrl
                : undefined,
            clinicalImageName: appointment.clinicalImageName,
            clinicalImageUploadedAt: appointment.clinicalImageUploadedAt,
            clinicalImageExpiresAt: appointment.clinicalImageExpiresAt,
          }}
          initialSnapshot={isEditingApproved ? editorInitialSnapshot : initialSnapshot}
          doctorInfo={doctorInfo}
          dateOverride={appointment.date}
          customFooterNote="Official Ayurvedic teleconsultation prescription verified and approved by the consulting physician. In case of emergency, please visit the nearest hospital."
          onSaveDraftPrescription={(p) => handleMedicosSave(p, 'draft')}
          saveDraftBusy={savingMode !== null}
          followUpSlot={followUpPanel}
          followUpDurationLabel={computedFollowUp.label}
          followUpDateIso={computedFollowUp.dueIso}
          doctorSlug={doctor.slug}
          bookingId={appointment.bookingId || appointment.appointmentId}
          prescriptionId={existingRx?.prescriptionId}
          patientEmailNote={patientMessage}
          onPatientEmailNoteChange={setPatientMessage}
          patientEmailAddress={appointment.patientEmail || ''}
          onSendPatientEmail={handleSendEmailWithPayload}
          sendEmailBusy={sendingEmail}
          patientPhoneForWhatsApp={appointment.whatsappNumber || appointment.patientMobile || ''}
          medicineFulfillmentMode={doctor.medicineFulfillmentMode || 'ayurveez'}
          doctorWhatsapp={doctor.publicWhatsappNumber || doctor.clinics[0]?.phone || ''}
          hideHeading
        />
      )}

      {printRx && (
        <PrescriptionPrintModal prescription={printRx} onClose={() => setPrintRx(null)} />
      )}
    </div>
  );
};
