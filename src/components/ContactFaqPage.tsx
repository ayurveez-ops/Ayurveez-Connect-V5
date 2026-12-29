import React, { useState } from 'react';
import {
  ChevronDown,
  Mail,
  MessageCircle,
  Clock,
  ShieldCheck,
  HeartHandshake,
  Stethoscope,
  Users,
} from 'lucide-react';
import { useSiteConfig } from '../contexts/SiteConfigContext';
import { AYURVEEZ_SUPPORT_EMAIL, AYURVEEZ_SUPPORT_WHATSAPP } from '../lib/types';

interface FaqItem {
  q: string;
  a: string;
}

const PATIENT_FAQS: FaqItem[] = [
  {
    q: 'How do I book an appointment with an Ayurvedic doctor?',
    a: 'Open "Find a doctor" from the menu, choose a verified doctor, pick your preferred consultation mode (Video Call, Phone Call, Clinic Visit, or Panchkarma), select an available date and time slot, fill your basic details and symptoms, and complete payment.',
  },
  {
    q: 'How is my consultation payment verified?',
    a: 'After paying via the exact UPI/bank amount shown at checkout, our team verifies your payment quickly and confirms your slot. You will also receive confirmation on email and can check your status anytime in "My appointments".',
  },
  {
    q: 'Where will I find my video call link or clinic address?',
    a: 'Once your appointment is confirmed and the doctor adds a meeting link or call number, it appears directly inside your booking card in "My appointments". You will also receive a reminder on WhatsApp if provided. Once the consultation is completed, the meeting link is hidden for privacy.',
  },
  {
    q: 'Can I reschedule my appointment after booking?',
    a: 'Yes. You can reschedule an upcoming appointment directly from "My appointments" up to 3 hours before the scheduled consultation time. Pick any open date and time slot for the same doctor—no extra fee is charged.',
  },
  {
    q: 'How do free follow-up consultations work?',
    a: 'When your doctor recommends a follow-up duration on your prescription (for example, 7 days, 14 days, or 1 month), a "Free Follow-up" button appears in "My appointments" until that window expires. Free follow-ups are ₹0 and stay locked to the same consultation mode as your previous visit.',
  },
  {
    q: 'Where can I view or download my digital prescription?',
    a: 'Go to "My prescriptions" from the menu (or check previous consultation reports in "Health Report"). Every doctor-approved prescription can be viewed and printed/saved as a PDF, complete with chief complaint, diagnosis, medicines, Pathya-Apathya diet, and lifestyle guidance.',
  },
  {
    q: 'How do I upload lab or investigation reports prescribed by my doctor?',
    a: 'If your doctor prescribes investigations, open "Health Report" from the menu (or tap the upload link sent in your WhatsApp/email message). You can upload up to 3 Google Drive report links directly against that booking ID. Note: the upload option only appears for appointments where investigations were suggested.',
  },
  {
    q: 'How do I order my prescribed Ayurvedic medicines?',
    a: 'Open "Medications" from the menu to see your medicines grouped consultation-wise. Tap "Buy on WhatsApp" to request the best discounted price from our support desk. If your doctor manages medicines directly from their clinic, the button sends your medicine list straight to the doctor’s WhatsApp instead.',
  },
  {
    q: 'How will I know when my medicine order is paid or shipped?',
    a: 'Once payment is verified, your order status updates to "Paid" in "Medications" and you receive a WhatsApp confirmation. When dispatched, your courier name, tracking number, and tracking link (if provided) appear inside both WhatsApp and your "Medications" page.',
  },
  {
    q: 'Can I edit my personal and health details like blood group or allergies?',
    a: 'Yes. Open "Health Report" from the menu and scroll to "Personal & Health Profile". You can update your address, blood group, allergies, chronic conditions, height, weight, and emergency contact. The Save button activates automatically once you make a change.',
  },
  {
    q: 'Are all doctors on Ayurveez Connect verified?',
    a: 'Yes. Every Ayurvedic practitioner submits their degree credentials, state council registration number, and certificate for manual verification by the Ayurveez Connect admin team before appearing publicly for bookings.',
  },
  {
    q: 'Is my medical data private and secure?',
    a: 'Your personal details, appointments, prescriptions, and uploaded Google Drive report links are strictly scoped to you and your consulting doctor. Only you and your authorized doctor can access your medical records.',
  },
  {
    q: 'What should I do in a medical emergency?',
    a: 'Ayurveez Connect is designed for planned Ayurvedic teleconsultations, chronic care, and clinic visits. In any medical emergency, please visit the nearest hospital or call emergency services immediately.',
  },
  {
    q: 'How do I cancel a medicine order or ask for a refund?',
    a: 'Message our support team on WhatsApp or email us using the contact details above with your Booking ID and registered phone number. We will assist you promptly with order cancellation, rescheduling, or billing queries.',
  },
];

export const ContactFaqPage: React.FC = () => {
  const { config } = useSiteConfig();
  const [openIdx, setOpenIdx] = useState<number | null>(0);
  const waNum = (config.adminWhatsappNumber || AYURVEEZ_SUPPORT_WHATSAPP).replace(/\D/g, '').slice(-10) || AYURVEEZ_SUPPORT_WHATSAPP;
  const email = (config.supportEmail || '').trim() || AYURVEEZ_SUPPORT_EMAIL;
  const hours = (config.contactHours || '').trim() || 'Mon – Sun · 9:00 AM – 8:00 PM IST';
  const supportWaUrl = `https://wa.me/91${waNum}?text=${encodeURIComponent(
    `Namaste ${config.websiteName || 'Ayurveez Connect'} Team, I need help with my consultation / account.`
  )}`;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-10">
      {/* Header */}
      <section className="space-y-3">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#9E7420]">
          Help &amp; Support
        </p>
        <h1 className="font-display text-3xl sm:text-5xl font-semibold text-[#0D3B2E] leading-tight">
          Contact Us &amp; Patient FAQ
        </h1>
        <p className="text-sm sm:text-base text-[#355248] max-w-2xl leading-relaxed">
          Have questions about booking, rescheduling, prescriptions, lab reports, or medicine orders? Reach our team directly or find quick answers below.
        </p>
      </section>

      {/* Contact Channels */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <a
          href={supportWaUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="p-5 rounded-2xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] space-y-2 transition-colors"
        >
          <MessageCircle className="w-6 h-6 text-[#D8B45F]" />
          <div className="text-xs text-[#C8DBD3]">WhatsApp Support</div>
          <div className="font-display text-xl font-semibold tabular-nums">
            +91 {waNum}
          </div>
          <div className="text-xs text-[#D8B45F] underline">Chat with us</div>
        </a>

        <a
          href={`mailto:${email}`}
          className="p-5 rounded-2xl bg-[#FDFBF6] hover:bg-[#FAF3E3] border border-[#E4D9BE] text-[#0D3B2E] space-y-2 transition-colors"
        >
          <Mail className="w-6 h-6 text-[#1B6650]" />
          <div className="text-xs text-[#4A645B]">Email Support</div>
          <div className="font-display text-lg sm:text-xl font-semibold break-all">
            {email}
          </div>
          <div className="text-xs text-[#1B6650] underline">Send an email</div>
        </a>

        <div className="p-5 rounded-2xl bg-[#FDFBF6] border border-[#E4D9BE] text-[#0D3B2E] space-y-2">
          <Clock className="w-6 h-6 text-[#9E7420]" />
          <div className="text-xs text-[#4A645B]">Support Hours</div>
          <div className="font-display text-lg font-semibold leading-snug">{hours}</div>
          {config.contactAddress && (
            <div className="text-xs text-[#355248] line-clamp-2">{config.contactAddress}</div>
          )}
        </div>
      </section>

      {/* About Ayurveez Connect */}
      <section className="p-6 sm:p-8 rounded-2xl bg-[#F2EBD9]/65 border border-[#E4D9BE] space-y-6">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#9E7420]">
            About Ayurveez Connect
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#0D3B2E]">
            Trusted Ayurvedic care, simplified for modern families
          </h2>
          <p className="text-sm text-[#2C4A3F] leading-relaxed">
            Ayurveez Connect bridges authentic, council-verified Ayurvedic physicians (Vaidyas) with patients seeking holistic, root-cause care from home or in clinic. From transparent booking and digital prescriptions to lab report tracking and doorstep medicine ordering, every step stays organized in one calm, private space.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 pt-2 border-t border-[#E4D9BE]">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-sm font-bold text-[#0D3B2E]">
              <HeartHandshake className="w-4 h-4 text-[#1B6650]" />
              <span>Why It Exists</span>
            </div>
            <p className="text-xs text-[#355248] leading-relaxed">
              Finding genuine Ayurvedic doctors and keeping follow-ups, prescriptions, lab reports, and medicines organized shouldn’t be fragmented across scattered chats and paper slips.
            </p>
          </div>
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-sm font-bold text-[#0D3B2E]">
              <Users className="w-4 h-4 text-[#1B6650]" />
              <span>Who It Is For</span>
            </div>
            <p className="text-xs text-[#355248] leading-relaxed">
              Built for patients and families seeking accessible classical Ayurvedic care, as well as verified BAMS/MD Ayurveda doctors managing online, clinic, and Panchkarma practices.
            </p>
          </div>
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-sm font-bold text-[#0D3B2E]">
              <ShieldCheck className="w-4 h-4 text-[#1B6650]" />
              <span>Our Purpose</span>
            </div>
            <p className="text-xs text-[#355248] leading-relaxed">
              Deliver transparent, trustworthy Ayurvedic healthcare—verified doctors, structured digital prescriptions, safe report sharing, and dependable follow-up continuity.
            </p>
          </div>
        </div>

        <div className="flex items-start gap-2.5 text-xs text-[#4A645B] pt-2 border-t border-[#E4D9BE]">
          <Stethoscope className="w-4 h-4 text-[#9E7420] shrink-0 mt-0.5" />
          <p>
            Every practitioner on Ayurveez Connect undergoes manual registration and certificate verification before accepting consultations.
          </p>
        </div>
      </section>

      {/* Patient FAQ Accordion */}
      <section className="space-y-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#9E7420]">
            Frequently Asked Questions
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#0D3B2E]">
            Answers for patients
          </h2>
        </div>

        <div className="divide-y divide-[#E4D9BE] rounded-2xl bg-[#FDFBF6] border border-[#E4D9BE] overflow-hidden">
          {PATIENT_FAQS.map((item, idx) => {
            const isOpen = openIdx === idx;
            return (
              <div key={item.q}>
                <button
                  type="button"
                  onClick={() => setOpenIdx(isOpen ? null : idx)}
                  aria-expanded={isOpen}
                  className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 hover:bg-[#FAF3E3]/70 transition-colors cursor-pointer"
                >
                  <span className="text-sm font-semibold text-[#0D3B2E] leading-snug">
                    {item.q}
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-[#9E7420] shrink-0 transition-transform duration-200 ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-5 pb-4 text-xs sm:text-sm text-[#355248] leading-relaxed">
                    {item.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
