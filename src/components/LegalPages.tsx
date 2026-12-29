import React, { useState } from 'react';
import { ArrowLeft, ShieldCheck, Stethoscope, User, MessageCircle, Mail } from 'lucide-react';
import { useSiteConfig } from '../contexts/SiteConfigContext';
import { AYURVEEZ_SUPPORT_EMAIL, AYURVEEZ_SUPPORT_WHATSAPP } from '../lib/types';

interface LegalPageProps {
  type: 'privacy' | 'terms';
  onBack: () => void;
}

interface TermsSection {
  title: string;
  items: string[];
}

const PATIENT_TERMS: TermsSection[] = [
  {
    title: '1. Platform Role & Eligibility',
    items: [
      'Ayurveez Connect is a digital platform connecting patients with independent, council-registered Ayurvedic doctors for online (video/phone), clinic, and Panchkarma consultations.',
      'You must be at least 18 years old to create an account and book consultations. Parents or legal guardians may book on behalf of minors using accurate patient details.',
      'You agree to sign in using your verified Google account and provide truthful name, age, gender, contact email, 10-digit WhatsApp number, and medical history.',
    ],
  },
  {
    title: '2. Booking Rules & Minimum Lead Time',
    items: [
      'All appointments must be booked at least 6 hours in advance of the chosen slot, subject to real-time availability locked atomically for your selected doctor, date, and time.',
      'You must choose the consultation mode (Online Video Call, Online Phone Call, Clinic Visit, or Panchkarma Slot) and provide your chief complaint, duration, and consent before proceeding.',
      'Your booking is reserved once payment is submitted (for paid visits) or immediately confirmed (for eligible free follow-ups).',
    ],
  },
  {
    title: '3. Consultation Fees, Unique Discount & Payments',
    items: [
      'Fees are set independently by each doctor for Clinic Visits, Online Video Calls, and Online Phone Calls. A disclosed platform service fee may apply and is shown clearly before payment.',
      'To enable fast and accurate bank/UPI matching, Ayurveez Connect applies a small unique discount (1–99 paise) to generate an exact payable amount. You must pay the exact displayed amount—never round it up or down.',
      'Payments are accepted via the official UPI / Bank Transfer checkout details shown on Ayurveez Connect. Never transfer consultation fees to unverified personal numbers.',
      'Never share your UPI PIN, OTP, CVV, or bank password with anyone claiming to represent Ayurveez Connect or a doctor.',
    ],
  },
  {
    title: '4. Payment Verification & Confirmation',
    items: [
      'After submitting payment, your appointment status shows "Payment pending" while our admin team verifies receipt against bank records. Verification typically takes 3–4 hours.',
      'Once verified, your status updates to "Confirmed" and your Booking ID and consultation meeting link (for online visits) are shared via email and WhatsApp.',
      'If a payment cannot be matched or was sent incorrectly, the booking may be marked "Payment rejected" with instructions to contact support along with your Booking ID and payment reference.',
    ],
  },
  {
    title: '5. Rescheduling & Cancellations',
    items: [
      'Patients may reschedule an upcoming appointment at least 3 hours prior to the scheduled start time to another available slot with the same doctor, subject to availability.',
      'Rescheduling is closed within 3 hours of the appointment start time and is not available for completed or cancelled visits.',
      'Doctors may also reschedule an upcoming appointment at least 24 hours (1 day) in advance if their availability changes. When a doctor reschedules, they will notify you on WhatsApp with your updated date and time.',
      'For cancellations or duplicate/failed payment refund requests, contact support on WhatsApp or email with your Booking ID and transaction reference. Approved refunds are processed back to the original payment source within 5–7 business days.',
    ],
  },
  {
    title: '6. Follow-up Consultations (Free or Charged)',
    items: [
      'When your doctor records a recommended revisit duration on your approved prescription, you become eligible for a follow-up visit within that window.',
      'Each doctor sets their own follow-up policy: follow-ups within the prescribed window may be Free (₹0) or Charged (same as the regular consultation fee or a discounted lower fee). The applicable fee is displayed before booking.',
      'For follow-ups booked within the prescribed window, the consultation mode (Video Call / Phone Call / Clinic / Panchkarma) and Visit Type ("Follow-up Visit") remain locked to match your previous visit. Your previous complaint and medical history are pre-filled for convenience and may be updated with progress notes.',
      'Eligible free follow-ups are confirmed immediately with ₹0 due; charged follow-ups follow the standard exact-amount payment and verification process.',
    ],
  },
  {
    title: '7. Teleconsultation Consent & Medical Emergencies',
    items: [
      'By booking an online visit, you consent to receive Ayurvedic medical advice via the video or audio call link shared by your assigned doctor.',
      'Ayurveez Connect is NOT an emergency service. For chest pain, severe breathing difficulty, heavy bleeding, stroke symptoms, high fever with confusion, severe injury, or any life-threatening condition, call emergency services or visit the nearest hospital immediately.',
      'Online assessments have inherent limitations compared to physical examination. Always inform your doctor of all ongoing medications, allergies, pregnancy, surgeries, and chronic illnesses.',
    ],
  },
  {
    title: '8. Prescriptions & Clinical Guidance',
    items: [
      'Only council-registered, admin-approved Ayurvedic doctors may approve and issue digital prescriptions on Ayurveez Connect.',
      'Draft notes and AI-assisted suggestions used by doctors are strictly private decision-support aids and are never valid prescriptions until reviewed and formally approved by your doctor.',
      'Approved prescriptions appear in your "My Prescriptions" and "Medications" pages. Follow dosage, timing, dietary, and lifestyle instructions strictly as advised by your doctor.',
    ],
  },
  {
    title: '9. Investigation & Lab Report Uploads',
    items: [
      'When your doctor recommends diagnostic tests or investigations, you may upload shareable HTTPS links (e.g., Google Drive links set to "Anyone with the link can view") through the Health Report page.',
      'You are responsible for ensuring uploaded links point strictly to your own authentic medical reports and contain no malicious content or unauthorized third-party data.',
      'Uploaded reports are visible only to you, your assigned approved doctor, and authorized platform administrators.',
    ],
  },
  {
    title: '10. Medicine Orders, Pricing, Shipping & Returns',
    items: [
      'Doctors choose whether prescribed medicines are fulfilled via the Ayurveez Desk or directly by the doctor’s own clinic ("Managed by doctor themself").',
      'For Ayurveez Desk orders: tapping Buy opens WhatsApp with a prefilled medicine list to receive a quotation and exclusive discount. Once quoted, you receive a secure payment link; after payment verification, your order is marked Paid, processed, packed, and shipped. Tracking details (when available) are shared on WhatsApp and in your Medications portal once shipped.',
      'For doctor-managed orders: you communicate, confirm pricing, pay, and arrange pickup or shipping directly with your doctor’s clinic WhatsApp number. Ayurveez Connect is not a party to direct clinic medicine transactions.',
      'Opened, consumed, or temperature-sensitive Ayurvedic formulations generally cannot be returned once delivered unless damaged or incorrectly supplied during transit; report any issue promptly upon delivery.',
    ],
  },
  {
    title: '11. Privacy, Data Isolation & Communication Consent',
    items: [
      'By booking, you consent to receive your Booking ID, payment verification updates, meeting links, reschedule alerts, and follow-up reminders via email and WhatsApp.',
      'Your medical profile, appointments, reports, and prescriptions are isolated and accessible only to you, your assigned approved doctor (and authorized clinic staff with relevant permissions), and platform administrators.',
      'We use Google authentication only and never store your Google password.',
    ],
  },
  {
    title: '12. Conduct, Suspension & Limitation of Liability',
    items: [
      'Abusive behavior, harassment, fraudulent payment claims, impersonation, or misuse of platform services may result in immediate account suspension or permanent blocking.',
      'Each doctor is independently responsible for their clinical diagnosis, advice, prescriptions, and clinic-managed medicine fulfillment. To the fullest extent permitted by law, Ayurveez Connect’s liability for any platform claim is limited to the platform fee paid for the affected booking.',
      'These terms are governed by the laws of India. Ayurveez Connect may update these terms periodically; continued use constitutes acceptance of the updated terms.',
    ],
  },
];

const DOCTOR_TERMS: TermsSection[] = [
  {
    title: '1. Practitioner Eligibility, Verification & Approval Gate',
    items: [
      'Only qualified Ayurvedic practitioners holding valid registration with a recognized State Council / NCISM / CCIM may register as doctors on Ayurveez Connect.',
      'All doctor profiles undergo manual review of registration credentials and certificates by the Ayurveez Connect admin team. Until approved, doctors cannot appear publicly, accept bookings, view patient data, or issue prescriptions.',
      'You warrant that all uploaded degrees, registration numbers, experience claims, and identity records are genuine and current. Providing false credentials results in permanent removal and potential regulatory reporting.',
    ],
  },
  {
    title: '2. Locked Identity, Clinic & Payout Details',
    items: [
      'For patient trust and payout security, once saved, your name, registration number, registered mobile number, home address, saved clinic name/address/phone, and bank/UPI payout details are locked from self-editing.',
      'To modify any locked field, submit a change request via the official Ayurveez Admin WhatsApp button from your Doctor Profile. Changes take effect only after admin verification.',
    ],
  },
  {
    title: '3. Consultation Fees & Follow-up Policy',
    items: [
      'You independently configure your consultation fees for Clinic / Base visits, Online Video Calls, and Online Phone Calls within platform bounds (₹0–₹50,000).',
      'Under "Follow-up Policy" in your Doctor Profile, you may choose whether follow-up visits within your prescribed revisit duration are Free (₹0) or Charged. If charged, you may set the follow-up fee to either the same as your regular fee or a custom lower amount.',
      'Fee changes apply prospectively to new bookings and do not retroactively alter already-confirmed appointments.',
    ],
  },
  {
    title: '4. Availability, Schedule & Slot Integrity',
    items: [
      'You must keep your Clinic, Online, and Panchkarma available days and time slots accurate inside your Doctor Profile.',
      'Booked time slots are atomically locked to prevent double-booking. You agree to honor all confirmed slots or reschedule promptly within platform rules.',
    ],
  },
  {
    title: '5. Doctor Rescheduling (24-Hour Rule) & Patient Notification',
    items: [
      'If your availability changes, you may reschedule an upcoming appointment at least 24 hours (1 day) prior to its scheduled start time to another open slot in your schedule.',
      'Rescheduling is not allowed less than 24 hours before the appointment, nor for completed, cancelled, or in-consultation visits.',
      'Whenever you reschedule an appointment, you MUST use the "Notify Patient on WhatsApp" button to send the prefilled reschedule notice containing the previous timing, new date/slot, and contact info so the patient stays informed.',
    ],
  },
  {
    title: '6. Payment Verification & View-Only Access',
    items: [
      'Consultation payments are collected centrally by Ayurveez Connect and verified strictly by platform administrators against bank records.',
      'Doctors have view-only access to payment verification status and cannot manually mark payments as verified or rejected. Meeting links and consultation tools unlock automatically once payment is verified (or immediately for eligible ₹0 free follow-ups).',
      'Soliciting patients booked through Ayurveez Connect to bypass platform payments violates these terms and may result in account suspension.',
    ],
  },
  {
    title: '7. Platform Fees, Settlements & Payouts',
    items: [
      'Ayurveez Connect charges a disclosed platform fee on paid consultations (paid by the patient alongside the doctor fee as displayed at checkout).',
      'Your consultation fee earnings for verified and completed consultations are settled to your locked Bank Account or UPI ID. Settlements typically occur the same day or next day, and in some banking cases within 3–5 business days.',
      'You are solely responsible for declaring income, GST (if applicable), and complying with all tax obligations related to your consultation and clinic earnings.',
    ],
  },
  {
    title: '8. Clinical Responsibility, Teleconsultation & Consent',
    items: [
      'You remain solely and independently responsible for all clinical decisions, diagnoses, treatment plans, Panchkarma advice, herb-drug interaction checks, and follow-up guidance delivered to patients.',
      'You must adhere to applicable Telemedicine / Ayurveda teleconsultation practice guidelines issued by NCISM/MoA/competent Indian authorities and advise immediate in-person emergency care whenever warranted.',
      'For online consultations, provide a valid, working Video Call link (e.g., Google Meet/Zoom) or confirm the Phone Call number promptly before the slot time.',
    ],
  },
  {
    title: '9. Prescriptions, Draft Privacy & AI Assistance',
    items: [
      'Draft prescriptions and clinical workspace notes are private to you (and authorized staff/admins) until you explicitly click Approve. Never represent an unapproved draft as a finalized prescription.',
      'AI-powered clinical suggestions, classical protocol references, and differential diagnosis tools provided in the portal are informational decision-support aids only. You must independently verify every formulation, dose, contraindication, and duration before approving any prescription.',
    ],
  },
  {
    title: '10. Medicine Fulfillment (Ayurveez Desk vs Self-Managed)',
    items: [
      'You may configure in your Doctor Profile whether prescribed medicines are fulfilled via the Ayurveez Desk or directly by your clinic ("By Myself").',
      'If you choose Ayurveez Desk, patients order through Ayurveez’s official WhatsApp pharmacy flow with admin-managed quotes, payments, and shipping.',
      'If you choose "By Myself", you must maintain an accurate 10-digit public WhatsApp number for orders. You are solely responsible for medicine quality, authenticity, statutory labeling/licensing, pricing, invoicing, payment collection, dispatch, and patient refunds for direct clinic orders.',
    ],
  },
  {
    title: '11. Clinic Inventory, Billing & Team Management',
    items: [
      'Optional Inventory & Billing tools are provided to help you track clinic stock, expiries, stock movements, and patient slips. You are responsible for accuracy of stock entries, GST percentages, batch/expiry compliance, and tax reporting.',
      'Through Team Manage, you may grant clinic staff scoped permissions (Inventory, Patients/Rx, or Queue). You are strictly responsible for verifying staff identity, supervising their actions, maintaining confidentiality, and promptly revoking access when a team member leaves.',
    ],
  },
  {
    title: '12. Patient Confidentiality, Data Protection & Termination',
    items: [
      'Patient phone numbers, emails, medical histories, reports, and prescriptions accessed via Ayurveez Connect are strictly confidential and may only be used to deliver patient care and authorized follow-up reminders. Selling, exporting, or misusing patient data is strictly prohibited.',
      'Ayurveez Connect may suspend or terminate access for credential misrepresentation, clinical misconduct complaints, payment circumvention, data misuse, or repeated unexcused no-shows.',
      'You agree to indemnify and hold harmless Ayurveez Connect from claims arising from your clinical advice, prescriptions, self-managed medicine sales, clinic staff actions, or breach of applicable laws. These terms are governed by the laws of India.',
    ],
  },
];

export const LegalPage: React.FC<LegalPageProps> = ({ type, onBack }) => {
  const { config } = useSiteConfig();
  const isPrivacy = type === 'privacy';
  const [termsPortal, setTermsPortal] = useState<'patient' | 'doctor'>('patient');

  const activeSections = termsPortal === 'patient' ? PATIENT_TERMS : DOCTOR_TERMS;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0D3B2E] hover:underline cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to Home
      </button>

      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#9E7420]">
          Ayurveez Connect · Legal &amp; Policies
        </p>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#0D3B2E]">
          {isPrivacy ? 'Privacy Policy' : 'Terms & Conditions'}
        </h1>
        {!isPrivacy && (
          <p className="text-xs sm:text-sm text-[#4A645B]">
            Last updated: December 2026. Select your portal below to read the full A–Z terms covering bookings, payments, rescheduling, follow-ups, prescriptions, medicines, payouts, and responsibilities.
          </p>
        )}
      </div>

      {isPrivacy ? (
        <div className="p-6 sm:p-8 rounded-2xl bg-[#FDFBF6] border border-[#E4D9BE] space-y-4 text-sm text-[#2C4A3F] leading-relaxed">
          <div className="flex items-center gap-2 text-[#0D3B2E] font-semibold pb-2 border-b border-[#E4D9BE]">
            <ShieldCheck className="w-5 h-5 text-[#1B6650]" />
            <span>Your Data Protection Commitments</span>
          </div>
          <p>
            <strong>Data isolation:</strong> Patient records, appointments, uploaded investigation reports, and approved prescriptions are accessible only to that patient, their assigned approved doctor (and authorized clinic staff with matching permissions), and authorized platform administrators.
          </p>
          <p>
            <strong>Doctor verification files:</strong> Mobile numbers, home addresses, payout bank/UPI details, and registration certificates are stored separately and visible exclusively to the submitting doctor and admin team.
          </p>
          <p>
            <strong>Draft consultations:</strong> Unapproved consultation drafts and AI sample suggestions are never shown to patients until the doctor explicitly reviews and approves them.
          </p>
          <p>
            <strong>Authentication:</strong> Ayurveez Connect uses Google sign-in only and never stores your Google password.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Portal Switcher Tabs */}
          <div
            role="tablist"
            aria-label="Terms and Conditions by Portal"
            className="grid grid-cols-2 gap-2.5 p-1.5 rounded-2xl bg-[#F2EBD9] border border-[#E4D9BE]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={termsPortal === 'patient'}
              onClick={() => setTermsPortal('patient')}
              className={`flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                termsPortal === 'patient'
                  ? 'bg-[#0D3B2E] text-[#FAF6EE] shadow-sm'
                  : 'text-[#0D3B2E] hover:bg-white/60'
              }`}
            >
              <User className="w-4 h-4 shrink-0 text-[#D8B45F]" />
              <span>Patient Portal Terms</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={termsPortal === 'doctor'}
              onClick={() => setTermsPortal('doctor')}
              className={`flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                termsPortal === 'doctor'
                  ? 'bg-[#0D3B2E] text-[#FAF6EE] shadow-sm'
                  : 'text-[#0D3B2E] hover:bg-white/60'
              }`}
            >
              <Stethoscope className="w-4 h-4 shrink-0 text-[#D8B45F]" />
              <span>Doctor Portal Terms</span>
            </button>
          </div>

          {/* Portal Summary Banner */}
          <div className="p-4 sm:p-5 rounded-2xl bg-[#E3EFEA] border border-[#1B6650]/30 text-xs sm:text-sm text-[#0D3B2E] leading-relaxed">
            {termsPortal === 'patient' ? (
              <>
                <strong>Patient Portal Terms &amp; Conditions:</strong> These terms govern your use of Ayurveez Connect as a patient—including booking, exact-amount payments, verification, patient (3h) &amp; doctor (24h) rescheduling, free &amp; charged follow-ups, teleconsultation consent, prescriptions, lab reports, and medicine orders.
              </>
            ) : (
              <>
                <strong>Doctor Portal Terms &amp; Conditions:</strong> These terms govern verified Ayurvedic practitioners using Ayurveez Connect—including credential approval, locked profile/payout details, fee &amp; follow-up policies, 24-hour rescheduling with WhatsApp notifications, clinical standards, AI decision support, medicine fulfillment, payouts, inventory, and staff permissions.
              </>
            )}
          </div>

          {/* Numbered Terms Cards */}
          <div className="space-y-4">
            {activeSections.map((section) => (
              <section
                key={section.title}
                className="p-5 sm:p-6 rounded-2xl bg-[#FDFBF6] border border-[#E4D9BE] space-y-3"
              >
                <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#0D3B2E]">
                  {section.title}
                </h2>
                <ul className="space-y-2 text-xs sm:text-sm text-[#2C4A3F] leading-relaxed list-disc pl-5">
                  {section.items.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </section>
            ))}
          </div>

          {/* Support Footer */}
          <div className="p-5 rounded-2xl bg-[#FAF6EE] border border-[#E4D9BE] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[#0D3B2E]">Questions about these terms?</p>
              <p className="text-xs text-[#4A645B]">
                Reach the Ayurveez Connect support desk for bookings, payments, refunds, or account requests.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <a
                href={`https://wa.me/91${(config.adminWhatsappNumber || AYURVEEZ_SUPPORT_WHATSAPP).replace(/\D/g, '').slice(-10) || AYURVEEZ_SUPPORT_WHATSAPP}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1B6650] hover:bg-[#0D3B2E] text-[#FAF6EE] text-xs font-bold"
              >
                <MessageCircle className="w-4 h-4 text-[#D8B45F]" />
                <span>WhatsApp Support</span>
              </a>
              <a
                href={`mailto:${(config.supportEmail || '').trim() || AYURVEEZ_SUPPORT_EMAIL}`}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white hover:bg-[#F2EBD9] border border-[#E4D9BE] text-[#0D3B2E] text-xs font-bold"
              >
                <Mail className="w-4 h-4 text-[#9E7420]" />
                <span>{(config.supportEmail || '').trim() || AYURVEEZ_SUPPORT_EMAIL}</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
