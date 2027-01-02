import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Mail,
  MessageCircle,
  Clock,
  Send,
  ShieldCheck,
  HeartHandshake,
  Sparkles,
  Stethoscope,
  UserCheck,
  Users,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useSiteConfig } from '../contexts/SiteConfigContext';
import { AYURVEEZ_SUPPORT_EMAIL, AYURVEEZ_SUPPORT_WHATSAPP } from '../lib/types';

interface FaqItem {
  q: string;
  a: string;
}

const FOUNDER_NAME = 'Dr. Ravi Shankar Sharma';
const FOUNDER_ROLE = 'Founder, Ayurveez';
const FOUNDER_WHATSAPP = '8271890090';
const FOUNDER_EMAIL = 'rk867000@gmail.com';

const VISION_POINTS: { en: string; hi: string }[] = [
  {
    en: 'Make verified, classical Ayurvedic consultations accessible to every home across India.',
    hi: 'भारत के हर घर तक सत्यापित और प्रामाणिक आयुर्वेदिक परामर्श पहुँचाना।',
  },
  {
    en: 'Focus on curing the root cause of illness and improving long-term quality of life.',
    hi: 'रोग के मूल कारण का उपचार कर जीवन की गुणवत्ता में स्थायी सुधार लाना।',
  },
  {
    en: 'Organize appointments, digital prescriptions, lab reports, and follow-ups in one calm, private space.',
    hi: 'अपॉइंटमेंट, डिजिटल प्रिस्क्रिप्शन, लैब रिपोर्ट और फॉलो-अप को एक सुरक्षित मंच पर व्यवस्थित रखना।',
  },
  {
    en: 'Empower BAMS/MD Ayurveda doctors with modern tools for teleconsultation, clinic records, and patient care.',
    hi: 'BAMS/MD आयुर्वेद डॉक्टरों को टेलीकंसल्टेशन, क्लिनिक रिकॉर्ड और रोगी देखभाल के आधुनिक साधन देना।',
  },
  {
    en: 'Build a transparent, privacy-first healthcare ecosystem rooted in trust and continuous feedback.',
    hi: 'विश्वास और निरंतर सुधार पर आधारित एक पारदर्शी एवं गोपनीयता-सुरक्षित स्वास्थ्य तंत्र बनाना।',
  },
];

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
  const { language } = useAuth();
  const [openIdx, setOpenIdx] = useState<number | null>(0);

  // Contact form state (redirects directly to founder WhatsApp 8271890090)
  const [senderName, setSenderName] = useState('');
  const [phoneNum, setPhoneNum] = useState('');
  const [sameAsWhatsapp, setSameAsWhatsapp] = useState(true);
  const [whatsappNum, setWhatsappNum] = useState('');
  const [message, setMessage] = useState('');
  const [formError, setFormError] = useState('');
  const [lastSentWaUrl, setLastSentWaUrl] = useState('');

  useEffect(() => {
    try {
      if (sessionStorage.getItem('ayurveez_scroll_contact_form') === '1') {
        sessionStorage.removeItem('ayurveez_scroll_contact_form');
        setTimeout(() => {
          const el = document.getElementById('contact-form');
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 80);
      }
    } catch {
      // Ignore storage access errors in restricted iframes
    }
  }, []);

  const waNum =
    (config.adminWhatsappNumber || AYURVEEZ_SUPPORT_WHATSAPP).replace(/\D/g, '').slice(-10) ||
    AYURVEEZ_SUPPORT_WHATSAPP;
  const email = (config.supportEmail || '').trim() || AYURVEEZ_SUPPORT_EMAIL;
  const hours = (config.contactHours || '').trim() || 'Mon – Sun · 9:00 AM – 8:00 PM IST';
  const supportWaUrl = `https://wa.me/91${waNum}?text=${encodeURIComponent(
    `Namaste ${config.websiteName || 'Ayurveez Connect'} Team, I need help with my consultation / account.`
  )}`;

  const handleContactSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = senderName.trim();
    const cleanPhone = phoneNum.replace(/\D/g, '').slice(-10);
    const cleanWa = sameAsWhatsapp ? cleanPhone : whatsappNum.replace(/\D/g, '').slice(-10);
    const cleanMsg = message.trim();

    if (!cleanName) {
      setFormError(language === 'hi' ? 'कृपया अपना नाम लिखें।' : 'Please enter your name.');
      return;
    }
    if (cleanPhone.length < 10) {
      setFormError(
        language === 'hi'
          ? 'कृपया सही 10 अंकों का फोन नंबर लिखें।'
          : 'Please enter a valid 10-digit phone number.'
      );
      return;
    }
    if (!sameAsWhatsapp && cleanWa.length < 10) {
      setFormError(
        language === 'hi'
          ? 'कृपया सही 10 अंकों का WhatsApp नंबर लिखें।'
          : 'Please enter a valid 10-digit WhatsApp number.'
      );
      return;
    }
    if (!cleanMsg) {
      setFormError(language === 'hi' ? 'कृपया अपना संदेश लिखें।' : 'Please enter your message.');
      return;
    }

    setFormError('');
    const text = [
      `Namaste ${FOUNDER_NAME},`,
      '',
      `I am reaching out via ${config.websiteName || 'Ayurveez Connect'} Contact Us page.`,
      `👤 *Name:* ${cleanName}`,
      `📞 *Phone:* +91 ${cleanPhone}`,
      `💬 *WhatsApp:* +91 ${cleanWa}${sameAsWhatsapp ? ' (Same as phone)' : ''}`,
      '',
      `📝 *Message:*`,
      cleanMsg,
    ].join('\n');

    const url = `https://wa.me/91${FOUNDER_WHATSAPP}?text=${encodeURIComponent(text)}`;
    setLastSentWaUrl(url);

    // Open WhatsApp via anchor element to avoid popup blockers
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-10">
      {/* 1. Header */}
      <section className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#9E7420]">
          {language === 'hi' ? 'संपर्क एवं सहायता' : 'Contact Us & Help'}
        </p>
        <h1 className="font-display text-3xl sm:text-5xl font-semibold text-[#0D3B2E] leading-tight">
          {language === 'hi' ? 'हमसे संपर्क करें' : 'Contact Us'}
        </h1>
      </section>

      {/* 2. About Ayurveez Connect, Point-wise Vision & Founder */}
      <section className="p-6 sm:p-8 rounded-2xl bg-[#F2EBD9]/65 border border-[#E4D9BE] space-y-7">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#9E7420]">
            {language === 'hi' ? 'हमारे बारे में' : 'About Ayurveez Connect'}
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#0D3B2E]">
            {language === 'hi'
              ? 'आधुनिक परिवारों के लिए सरल एवं विश्वसनीय आयुर्वेदिक उपचार'
              : 'Trusted Ayurvedic care, simplified for modern families'}
          </h2>
          <p className="text-sm text-[#2C4A3F] leading-relaxed">
            {language === 'hi'
              ? 'Ayurveez Connect सत्यापित आयुर्वेदिक चिकित्सकों (वैद्यों) को उन रोगियों से जोड़ता है जो घर बैठे या क्लिनिक में समग्र, मूल-कारण उपचार चाहते हैं। पारदर्शी बुकिंग और डिजिटल प्रिस्क्रिप्शन से लेकर लैब रिपोर्ट ट्रैकिंग और दवा ऑर्डर तक सब कुछ एक सुरक्षित स्थान पर रहता है।'
              : 'Ayurveez Connect bridges authentic, council-verified Ayurvedic physicians (Vaidyas) with patients seeking holistic, root-cause care from home or in clinic. From transparent booking and digital prescriptions to lab report tracking and doorstep medicine ordering, every step stays organized in one calm, private space.'}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 pt-4 border-t border-[#E4D9BE]">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-sm font-bold text-[#0D3B2E]">
              <HeartHandshake className="w-4 h-4 text-[#1B6650]" />
              <span>Why It Exists</span>
            </div>
            <p className="text-xs text-[#355248] leading-relaxed">
              Finding genuine Ayurvedic doctors and keeping follow-ups, prescriptions, lab reports,
              and medicines organized shouldn’t be fragmented across scattered chats and paper slips.
            </p>
          </div>
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-sm font-bold text-[#0D3B2E]">
              <Users className="w-4 h-4 text-[#1B6650]" />
              <span>Who It Is For</span>
            </div>
            <p className="text-xs text-[#355248] leading-relaxed">
              Built for patients and families seeking accessible classical Ayurvedic care, as well as
              verified BAMS/MD Ayurveda doctors managing online, clinic, and Panchkarma practices.
            </p>
          </div>
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-sm font-bold text-[#0D3B2E]">
              <ShieldCheck className="w-4 h-4 text-[#1B6650]" />
              <span>Our Purpose</span>
            </div>
            <p className="text-xs text-[#355248] leading-relaxed">
              Deliver transparent, trustworthy Ayurvedic healthcare—verified doctors, structured
              digital prescriptions, safe report sharing, and dependable follow-up continuity.
            </p>
          </div>
        </div>

        {/* Our Vision (Point-wise) */}
        <div className="space-y-3 pt-4 border-t border-[#E4D9BE]">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#9E7420]" />
            <h3 className="font-display text-xl sm:text-2xl font-semibold text-[#0D3B2E]">
              {language === 'hi' ? 'हमारा विज़न (Our Vision)' : 'Our Vision'}
            </h3>
          </div>
          <ul className="space-y-2.5">
            {VISION_POINTS.map((point, idx) => (
              <li
                key={idx}
                className="flex items-start gap-2.5 text-sm text-[#2C4A3F] leading-relaxed"
              >
                <CheckCircle2 className="w-4 h-4 text-[#1B6650] shrink-0 mt-0.5" />
                <span>{language === 'hi' ? point.hi : point.en}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Feedback Note + Founder Contact Details */}
        <div className="rounded-2xl bg-[#FDFBF6] border border-[#E4D9BE] p-5 sm:p-6 space-y-4">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#9E7420]">
              {language === 'hi'
                ? 'आपके सुझाव और सहयोग का स्वागत है'
                : 'Suggestions, Feedback & Collaboration'}
            </p>
            <p className="text-sm text-[#2C4A3F] leading-relaxed">
              {language === 'hi'
                ? 'हम हमेशा आपके सुझावों, फीडबैक और सार्थक सहयोग के लिए खुले हैं — ताकि हम इस मंच को और बेहतर बना सकें और साथ मिलकर अधिक लोगों को स्वस्थ जीवन की ओर ले जा सकें। कृपया हमसे सीधे जुड़ने में संकोच न करें।'
                : 'We are always open to your suggestions, honest feedback to improve our platform, and meaningful collaborations to build a healthier future together. Whether you are a user, doctor, researcher, or partner — we would love to hear from you.'}
            </p>
          </div>

          <div className="pt-3 border-t border-[#E4D9BE] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="h-11 w-11 rounded-xl bg-[#0D3B2E] text-[#D8B45F] flex items-center justify-center shrink-0">
                <UserCheck className="w-5 h-5" />
              </div>
              <div>
                <div className="font-display text-lg font-bold text-[#0D3B2E]">
                  {FOUNDER_NAME}
                </div>
                <div className="text-xs font-semibold uppercase tracking-wider text-[#9E7420]">
                  {FOUNDER_ROLE}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <a
                href={`https://wa.me/91${FOUNDER_WHATSAPP}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-xs font-semibold transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5 text-[#D8B45F]" />
                <span>WhatsApp: {FOUNDER_WHATSAPP}</span>
              </a>
              <a
                href={`mailto:${FOUNDER_EMAIL}`}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FAF6EE] hover:bg-[#F2EBD9] border border-[#E4D9BE] text-[#0D3B2E] text-xs font-semibold transition-colors"
              >
                <Mail className="w-3.5 h-3.5 text-[#1B6650]" />
                <span>{FOUNDER_EMAIL}</span>
              </a>
            </div>
          </div>
        </div>

        <div className="flex items-start gap-2.5 text-xs text-[#4A645B] pt-1">
          <Stethoscope className="w-4 h-4 text-[#9E7420] shrink-0 mt-0.5" />
          <p>
            Every practitioner on Ayurveez Connect undergoes manual registration and certificate
            verification before accepting consultations.
          </p>
        </div>
      </section>

      {/* 3. Contact Us Form (Redirects directly to WhatsApp 8271890090) */}
      <section
        id="contact-form"
        className="scroll-mt-24 p-6 sm:p-8 rounded-2xl bg-[#FDFBF6] border border-[#E4D9BE] space-y-5"
      >
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#9E7420]">
            {language === 'hi' ? 'संदेश भेजें' : 'Send a Direct Message'}
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#0D3B2E]">
            {language === 'hi' ? 'संपर्क फ़ॉर्म (WhatsApp)' : 'Contact Form'}
          </h2>
          <p className="text-xs sm:text-sm text-[#4A645B]">
            {language === 'hi'
              ? `अपना विवरण भरें और सीधे WhatsApp (${FOUNDER_WHATSAPP}) पर संदेश भेजें।`
              : `Fill in your details below — clicking Send will open WhatsApp directly to ${FOUNDER_NAME} (${FOUNDER_WHATSAPP}) with your message ready.`}
          </p>
        </div>

        <form onSubmit={handleContactSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#0D3B2E] mb-1.5">
                {language === 'hi' ? 'आपका नाम *' : 'Full Name *'}
              </label>
              <input
                type="text"
                required
                value={senderName}
                onChange={(e) => setSenderName(e.target.value)}
                placeholder={language === 'hi' ? 'अपना पूरा नाम लिखें' : 'Enter your full name'}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E4D9BE] text-sm text-[#0D3B2E] placeholder:text-[#8A9890] focus:outline-none focus:border-[#1B6650]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#0D3B2E] mb-1.5">
                {language === 'hi' ? 'फोन नंबर *' : 'Phone Number *'}
              </label>
              <input
                type="tel"
                required
                maxLength={14}
                value={phoneNum}
                onChange={(e) => setPhoneNum(e.target.value)}
                placeholder="e.g. 9876543210"
                className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E4D9BE] text-sm text-[#0D3B2E] font-mono placeholder:font-sans placeholder:text-[#8A9890] focus:outline-none focus:border-[#1B6650]"
              />
            </div>
          </div>

          <div className="space-y-2.5">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#2C4A3F] cursor-pointer">
              <input
                type="checkbox"
                checked={sameAsWhatsapp}
                onChange={(e) => setSameAsWhatsapp(e.target.checked)}
                className="rounded border-[#C8BEAA] text-[#0D3B2E]"
              />
              <span>
                {language === 'hi'
                  ? 'मेरा WhatsApp नंबर यही है'
                  : 'My WhatsApp number is the same as my phone number'}
              </span>
            </label>

            {!sameAsWhatsapp && (
              <div className="max-w-sm">
                <label className="block text-xs font-bold uppercase tracking-wider text-[#0D3B2E] mb-1.5">
                  {language === 'hi' ? 'WhatsApp नंबर *' : 'WhatsApp Number *'}
                </label>
                <input
                  type="tel"
                  required
                  maxLength={14}
                  value={whatsappNum}
                  onChange={(e) => setWhatsappNum(e.target.value)}
                  placeholder="10-digit WhatsApp number"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E4D9BE] text-sm text-[#0D3B2E] font-mono placeholder:font-sans placeholder:text-[#8A9890] focus:outline-none focus:border-[#1B6650]"
                />
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#0D3B2E] mb-1.5">
              {language === 'hi' ? 'संदेश / सुझाव / सहयोग *' : 'Message *'}
            </label>
            <textarea
              rows={4}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={
                language === 'hi'
                  ? 'अपना प्रश्न, सुझाव, फीडबैक या सहयोग का संदेश लिखें...'
                  : 'Write your question, suggestion, feedback, or collaboration message...'
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E4D9BE] text-sm text-[#0D3B2E] placeholder:text-[#8A9890] focus:outline-none focus:border-[#1B6650]"
            />
          </div>

          {formError && (
            <p className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2 rounded-xl">
              {formError}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-xs sm:text-sm font-bold uppercase tracking-wider transition-colors cursor-pointer"
            >
              <Send className="w-4 h-4 text-[#D8B45F]" />
              <span>{language === 'hi' ? 'WhatsApp पर भेजें' : 'Send on WhatsApp'}</span>
            </button>

            {lastSentWaUrl && (
              <a
                href={lastSentWaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-semibold text-[#1B6650] underline"
              >
                {language === 'hi'
                  ? 'WhatsApp नहीं खुला? यहाँ क्लिक करें →'
                  : 'WhatsApp didn’t open? Tap here →'}
              </a>
            )}
          </div>
        </form>
      </section>

      {/* 4. Support Channels (Below Contact Form) */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <a
          href={supportWaUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="p-5 rounded-2xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] space-y-2 transition-colors"
        >
          <MessageCircle className="w-6 h-6 text-[#D8B45F]" />
          <div className="text-xs text-[#C8DBD3]">WhatsApp Support</div>
          <div className="font-display text-xl font-semibold tabular-nums">+91 {waNum}</div>
          <div className="text-xs text-[#D8B45F] underline">Chat with us</div>
        </a>

        <a
          href={`mailto:${email}`}
          className="p-5 rounded-2xl bg-[#FDFBF6] hover:bg-[#FAF3E3] border border-[#E4D9BE] text-[#0D3B2E] space-y-2 transition-colors"
        >
          <Mail className="w-6 h-6 text-[#1B6650]" />
          <div className="text-xs text-[#4A645B]">Email &amp; Grievance Desk</div>
          <div className="font-display text-lg sm:text-xl font-semibold break-all">{email}</div>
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

      {/* 5. Patient FAQ Accordion */}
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
