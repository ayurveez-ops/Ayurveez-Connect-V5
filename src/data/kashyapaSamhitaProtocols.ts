import type { AcharyaClinicalProtocol } from './acharyaProtocols';

/**
 * Kashyapa Samhita (Vriddhajivakiya Tantra) — Kaumarabhritya (Ayurvedic Pediatrics)
 * Structured across Sutra Sthana (Lehadhyaya, Vedanadhyaya), Chikitsa Sthana (Phakka,
 * Balashosha, Parigarbhika, Jwara, Atisara, Kasa, Krimi), Siddhi Sthana (pediatric
 * Panchakarma/Basti rules), Kalpa Sthana (Dhoopa Kalpa), and Khila Sthana (Amlapitta,
 * Kushtha, Mutrakrichra, Prameha, Balagraha).
 *
 * Clinical Note: Primarily applied for patients up to 18 years of age (Kaumarabhritya).
 */
export function buildKashyapaSamhitaProtocol(
  diseaseName: string,
  symptoms: string = ''
): AcharyaClinicalProtocol {
  const q = `${diseaseName} ${symptoms}`.toLowerCase();
  const label = diseaseName.trim() || 'Pediatric Vyadhi';

  // 1. FEVER / JWARA
  if (q.includes('jwara') || q.includes('fever') || q.includes('pyrexia') || q.includes('malaria') || q.includes('dengue') || q.includes('typhoid')) {
    return {
      acharyaId: 'kashyapa',
      acharyaName: 'Acharya Kashyapa',
      sourceTextbook: 'Kashyapa Samhita (Chikitsa Sthana — Bala Jwara & Kalpa Sthana — Dhoopa Kalpa)',
      isDirectlyMentioned: true,
      diseaseReference: 'Kashyapa Samhita, Chikitsa Sthana (Jwara Chikitsa) & Sutra Sthana Ch. 25 (Vedanadhyaya)',
      mentionStatusNote:
        'Directly referenced in Kashyapa Samhita (Kaumarabhritya) under Bala Jwara, Vedanadhyaya (pre-verbal fever signs: excessive forehead heat, refusal of breastmilk, irritability), and Dhoopa Kalpa (room fumigation to halt febrile spread).',
      clinicalPhilosophy:
        'In children (≤18 yrs), protect Agni and Bala; avoid harsh fasting (Langhana) or strong Tikshna purgatives. Prioritize Mridu Deepana-Pachana, breastmilk/mother purification, Lehana, and antimicrobial herbal fumigation (Dhoopana).',
      shlokaReference: {
        shlokaSanskrit: 'रक्षार्थं बालरोगाणां ज्वरातिसारनाशनम् । धूपकल्पं प्रवक्ष्यामि कश्यपेन प्रकीर्तितम् ॥',
        shlokaTransliteration: 'Rakṣārthaṁ bālarogāṇāṁ jvarātisāranāśanam | Dhūpakalpaṁ pravakṣyāmi kaśyapena prakīrtitam ||',
        meaning:
          'For the protection of children against diseases and to eradicate pediatric fevers (Jwara) and diarrhea (Atisara), I expound the classical herbal fumigation regimen (Dhupa Kalpa) taught by Acharya Kashyapa.',
        sourceBook: 'Kashyapa Samhita',
        chapterAndVerse: 'Kalpa Sthana, Dhupa Kalpa Adhyaya, Verse 1–2',
      },
      chikitsaSutra:
        'मृदुभिर्दीपनैर्द्रव्यैर्बालस्य ज्वरमाचरेत् । न तीव्रं लङ्घनं शस्तं स्तन्यशोधनमेव च ॥ (Treat childhood Jwara with gentle Deepana-Pachana formulations, age-adjusted dosing, Dhoopana, and purification of breastmilk where nursing; avoid aggressive fasting.)',
      chikitsaSutraReference: 'Kashyapa Samhita, Chikitsa Sthana (Jwara) & Sutra Sthana (Lehadhyaya)',
      chikitsaShlokas: [
        {
          title: 'Shloka 1: Dhupa Kalpa for Pediatric Jwara & Atisara',
          reference: 'Kashyapa Samhita, Kalpa Sthana (Dhupa Kalpa Adhyaya)',
          shlokaSanskrit: 'रक्षार्थं बालरोगाणां ज्वरातिसारनाशनम् । धूपकल्पं प्रवक्ष्यामि कश्यपेन प्रकीर्तितम् ॥',
          shlokaTransliteration: 'Rakṣārthaṁ bālarogāṇāṁ jvarātisāranāśanam | Dhūpakalpaṁ pravakṣyāmi kaśyapena prakīrtitam ||',
          meaning: 'Herbal fumigation (Dashanga/Aparajita Dhupa) purifies the pediatric room (Kumaragara) and mitigates fever and diarrheal infections.',
        },
        {
          title: 'Shloka 2: Swarnaprashana Immunity & Recovery Support',
          reference: 'Kashyapa Samhita, Sutra Sthana (Lehadhyaya)',
          shlokaSanskrit: 'सुवर्णप्राशनं ह्येतद् मेधाग्निबलवर्धनम् । आयुष्यं मङ्गलं पुण्यं वृष्यं वर्ण्यं ग्रहापहम् ॥',
          shlokaTransliteration: 'Suvarṇaprāśanaṁ hyetad medhāgnibalavardhanam | Āyuṣyaṁ maṅgalaṁ puṇyaṁ vṛṣyaṁ varṇyaṁ grahāpaham ||',
          meaning: 'Swarnaprashana builds intellect, digestive fire, and immune strength (Vyadhikshamatva), guarding children against recurrent fevers and microbial afflictions.',
        },
      ],
      shamanaChikitsa: [
        {
          category: 'Pediatric Churna / Lehana',
          medicineName: 'Balachaturbhadra Churna (Musta, Pippali, Ativisha, Karkatashringi)',
          dosage: 'Age-adjusted: 125 mg–500 mg BD–TDS with honey (infants via mother/gentle lick; children >5 yrs up to 1 g)',
          anupana: 'Madhu (honey) or warm water (avoid raw honey under 1 year)',
          timing: 'After feeds / meals',
          indications: 'First-line classical pediatric formula for Jwara, Atisara, Kasa, and Chhardi.',
          reference: 'Kashyapa Samhita / Chakradatta Balaroga Chikitsa',
        },
        {
          category: 'Medicated Paniya / Decoction',
          medicineName: 'Guduchi-Musta Mridu Kwatha (Gentle pediatric decoction)',
          dosage: '5 mL–15 mL BD (age-titrated)',
          anupana: 'Warm boiled cooled water (Shrita-Shita Jala)',
          timing: 'Before meals',
          indications: 'Reduces Ama, clears heat and thirst without weakening pediatric Dhatus.',
          reference: 'Kashyapa Samhita, Chikitsa Sthana (Bala Jwara Chikitsa)',
        },
        {
          category: 'Immune Rasayana (Convalescent)',
          medicineName: 'Swarnaprashana / Samvardhana Ghrita',
          dosage: 'Age-specific micro-dose once daily in morning',
          anupana: 'Warm milk or ghee-honey base (>1 yr)',
          timing: 'Morning empty stomach',
          indications: 'Restores Bala, Agni, and prevents recurrent infections after fever recovery.',
          reference: 'Kashyapa Samhita, Sutra Sthana, Lehadhyaya',
        },
      ],
      shodhanaChikitsa: [
        {
          procedure: 'Aparajita / Rakshoghna Dhupana (Pediatric Room Fumigation)',
          indication: 'Infectious childhood fever, cough, and Kumaragara hygiene.',
          details: 'Gentle herbal smoke of Guggulu, Vacha, Nimba, Sarshapa, and Haridra inside well-ventilated room.',
          reference: 'Kashyapa Samhita, Kalpa Sthana (Dhupa Kalpa Adhyaya)',
        },
        {
          procedure: 'Mridu Parisheka / Sheetala Lepa (Over Forehead)',
          indication: 'High fever discomfort in young children without harsh Shodhana.',
          details: 'Tepid herbal water sponging (Chandana/Ushira) and maternal/pediatric gentle diet.',
          reference: 'Kashyapa Samhita, Siddhi Sthana & Chikitsa Sthana',
        },
      ],
    };
  }

  // 2. DIARRHEA / ATISARA / GRAHANI / MALABSORPTION / PARIGARBHIKA
  if (q.includes('atisara') || q.includes('diarr') || q.includes('grahani') || q.includes('loose') || q.includes('dysentery') || q.includes('parigarbhika') || q.includes('ibs')) {
    return {
      acharyaId: 'kashyapa',
      acharyaName: 'Acharya Kashyapa',
      sourceTextbook: 'Kashyapa Samhita (Chikitsa Sthana — Atisara/Parigarbhika & Kalpa Sthana)',
      isDirectlyMentioned: true,
      diseaseReference: 'Kashyapa Samhita, Chikitsa Sthana (Atisara & Parigarbhika Chikitsa)',
      mentionStatusNote:
        'Directly described in Kashyapa Samhita for childhood diarrhea, breastmilk-vitiation stools (Stanya-dosha Atisara), and Parigarbhika (growth faltering with vomiting, diarrhea, and abdominal distension).',
      clinicalPhilosophy:
        'Focus on Deepana-Pachana, Sangrahi gentle herbs (Ativisha, Musta), preventing dehydration (Udaka-kshaya), and correcting maternal/child diet.',
      shlokaReference: {
        shlokaSanskrit: 'मातुः कुमारो गर्भिण्याः स्तन्यं प्रायः पिबन्नपि । कायाग्निसादवमथुतन्द्राकार्श्यारुचिभ्रमैः युज्यते कोष्ठवृद्ध्या च तमाहुः पारिगर्भिकम् ॥',
        shlokaTransliteration: 'Mātuḥ kumāro garbhiṇyāḥ stanyaṁ prāyaḥ pibannapi | Kāyāgnisāda-vamathu-tandrā-kārśyāruci-bhramaiḥ yujyate koṣṭhavṛddhyā ca tamāhuḥ pārigarbhikam ||',
        meaning:
          'When a child develops weak digestive fire, vomiting, drowsiness, emaciation, anorexia, and abdominal distension due to altered/pregnant mother’s milk, Kashyapa names that syndrome Parigarbhika.',
        sourceBook: 'Kashyapa Samhita',
        chapterAndVerse: 'Chikitsa Sthana, Parigarbhika Chikitsa',
      },
      chikitsaSutra:
        'अतिविषा मुस्तं चैव दीपनं पाचनं लघु । बालस्य कोष्ठशुद्ध्यर्थं दद्यात् संग्राहि भेषजम् ॥ (Administer light Deepana-Pachana and gentle Sangrahi herbs like Ativisha and Musta while protecting hydration and gut Agni.)',
      chikitsaSutraReference: 'Kashyapa Samhita, Chikitsa Sthana (Atisara & Parigarbhika)',
      chikitsaShlokas: [
        {
          title: 'Shloka 1: Parigarbhika Syndrome Recognition',
          reference: 'Kashyapa Samhita, Chikitsa Sthana (Parigarbhika)',
          shlokaSanskrit: 'मातुः कुमारो गर्भिण्याः स्तन्यं प्रायः पिबन्नपि । कायाग्निसादवमथुतन्द्राकार्श्यारुचिभ्रमैः युज्यते कोष्ठवृद्ध्या च तमाहुः पारिगर्भिकम् ॥',
          shlokaTransliteration: 'Mātuḥ kumāro garbhiṇyāḥ stanyaṁ prāyaḥ pibannapi | Kāyāgnisāda-vamathu-tandrā-kārśyāruci-bhramaiḥ yujyate koṣṭhavṛddhyā ca tamāhuḥ pārigarbhikam ||',
          meaning: 'Identifies infant digestive collapse, loose stools, and wasting requiring gentle Agni restoration and nutritious weaning.',
        },
        {
          title: 'Shloka 2: Dhupa Kalpa for Diarrheal Control',
          reference: 'Kashyapa Samhita, Kalpa Sthana (Dhupa Kalpa)',
          shlokaSanskrit: 'रक्षार्थं बालरोगाणां ज्वरातिसारनाशनम् । धूपकल्पं प्रवक्ष्यामि कश्यपेन प्रकीर्तितम् ॥',
          shlokaTransliteration: 'Rakṣārthaṁ bālarogāṇāṁ jvarātisāranāśanam | Dhūpakalpaṁ pravakṣyāmi kaśyapena prakīrtitam ||',
          meaning: 'Fumigation protects pediatric wards and infants from recurring enteric/diarrheal morbidity.',
        },
      ],
      shamanaChikitsa: [
        {
          category: 'Pediatric Churna',
          medicineName: 'Balachaturbhadra Churna (Ativisha-Musta-Pippali-Karkatashringi)',
          dosage: '125 mg–500 mg TDS (age-adjusted)',
          anupana: 'Warm water or pomegranate juice (>6 months)',
          timing: 'After feeds',
          indications: 'Checks loose watery/mucoid stools, colic, and vomiting in children.',
          reference: 'Kashyapa Samhita, Chikitsa Sthana (Atisara) & Bhaishajya Ratnavali',
        },
        {
          category: 'Deepana-Sangrahi Kwatha',
          medicineName: 'Kutaja-Musta-Bilva Mridu Kwatha',
          dosage: '5 mL–15 mL BD–TDS (older children)',
          anupana: 'Warm rice-water (Manda) + ORS support',
          timing: 'Before food',
          indications: 'Restores mucosal tone and corrects Agnimandya.',
          reference: 'Kashyapa Samhita, Chikitsa Sthana (Atisara)',
        },
      ],
      shodhanaChikitsa: [
        {
          procedure: 'Mridu Deepana & Stanya-Shodhana (Nursing Mother Purification)',
          indication: 'Infant diarrhea linked to breastmilk vitiation (Stanya-dosha).',
          details: 'Administer Musta-Indrayava-Guduchi Kashaya to lactating mother alongside infant supportive care.',
          reference: 'Kashyapa Samhita, Sutra Sthana & Chikitsa Sthana (Stanya Shodhana)',
        },
      ],
    };
  }

  // 3. AMLAPITTA / HYPERACIDITY / GERD
  if (q.includes('amlapitta') || q.includes('acid') || q.includes('gerd') || q.includes('reflux') || q.includes('gastr')) {
    return {
      acharyaId: 'kashyapa',
      acharyaName: 'Acharya Kashyapa',
      sourceTextbook: 'Kashyapa Samhita (Khila Sthana Ch. 16 — Amlapitta Chikitsa Adhyaya)',
      isDirectlyMentioned: true,
      diseaseReference: 'Kashyapa Samhita, Khila Sthana Ch. 16 (Amlapitta Adhyaya)',
      mentionStatusNote:
        'Kashyapa Samhita is one of the earliest extant Ayurvedic treatises with a dedicated standalone chapter on Amlapitta (Khila Sthana Ch. 16), detailing Tridoshic etiology, Nidana, dietary rules, and Desha-parivartana (climate/habitat shift).',
      clinicalPhilosophy:
        'Earliest classical description of Amlapitta: emphasizes gentle Vamana (only if strong), Laghu-Tikta Pathya, cooling Pitta-pacifying regimens, and avoiding sour/fermented/spicy foods.',
      shlokaReference: {
        shlokaSanskrit: 'देशं चान्यं समाश्रित्य सेवेत पथ्यभोजनम् । अम्लपित्तात् प्रमुच्येत शीघ्रमन्नरसक्रमेण ॥',
        shlokaTransliteration: 'Deśaṁ cānyaṁ samāśritya seveta pathyabhojanam | Amlapittāt pramucyeta śīghram annarasakrameṇa ||',
        meaning:
          'By shifting away from triggering damp/Anupa environment (where chronic) and adhering strictly to Laghu Pathya food, the patient recovers rapidly from Amlapitta.',
        sourceBook: 'Kashyapa Samhita',
        chapterAndVerse: 'Khila Sthana, Ch. 16 (Amlapitta Chikitsa)',
      },
      chikitsaSutra:
        'वान्तस्य लङ्घितस्याथ पाचनीयैर्भिषग्वरैः । शीतलैर्मधुरैस्तिक्तैर्हन्तव्यमम्लपित्तकम् ॥ (After gentle clearing where appropriate, manage Amlapitta using Pachana, cooling, sweet, and bitter medications plus strict Pathya.)',
      chikitsaSutraReference: 'Kashyapa Samhita, Khila Sthana Ch. 16 (Amlapitta Adhyaya)',
      chikitsaShlokas: [
        {
          title: 'Shloka 1: Pathya & Desha-Parivartana in Amlapitta',
          reference: 'Kashyapa Samhita, Khila Sthana Ch. 16',
          shlokaSanskrit: 'देशं चान्यं समाश्रित्य सेवेत पथ्यभोजनम् । अम्लपित्तात् प्रमुच्येत शीघ्रमन्नरसक्रमेण ॥',
          shlokaTransliteration: 'Deśaṁ cānyaṁ samāśritya seveta pathyabhojanam | Amlapittāt pramucyeta śīghram annarasakrameṇa ||',
          meaning: 'Highlights environmental/lifestyle modification and disciplined diet as central pillars in stubborn Amlapitta.',
        },
        {
          title: 'Shloka 2: Tridosha Assessment in Childhood Acid Dyspepsia',
          reference: 'Kashyapa Samhita, Khila Sthana Ch. 16',
          shlokaSanskrit: 'वान्तस्य लङ्घितस्याथ पाचनीयैर्भिषग्वरैः । शीतलैर्मधुरैस्तिक्तैर्हन्तव्यमम्लपित्तकम् ॥',
          shlokaTransliteration: 'Vāntasya laṅghitasyātha pācanīyair bhiṣagvaraiḥ | Śītalair madhurais tiktair hantavyam amlapittakam ||',
          meaning: 'Employs cooling Madhura-Tikta soothing therapy to calm gastric mucosal acidity.',
        },
      ],
      shamanaChikitsa: [
        {
          category: 'Cooling Churna',
          medicineName: 'Amalaki-Yashtimadhu-Sharkara Churna (Pediatric / Gentle)',
          dosage: '1 g–3 g BD (age-adjusted)',
          anupana: 'Cool milk or boiled-cooled water',
          timing: 'Before meals',
          indications: 'Soothes throat burning, sour belching, and mucosal hyperacidity.',
          reference: 'Kashyapa Samhita, Khila Sthana Ch. 16 (Amlapitta)',
        },
        {
          category: 'Tikta Kwatha',
          medicineName: 'Patola-Guduchi-Dhanyaka Mridu Kwatha',
          dosage: '10 mL–20 mL BD (adolescents)',
          anupana: 'Cool water',
          timing: 'Before breakfast and dinner',
          indications: 'Neutralizes Vidagdha Pitta and improves appetite.',
          reference: 'Kashyapa Samhita, Khila Sthana Ch. 16',
        },
      ],
      shodhanaChikitsa: [
        {
          procedure: 'Mridu Virechana / Anulomana (Draksha-Haritaki)',
          indication: 'Persistent hyperacidity with constipation in older children/adolescents.',
          details: 'Gentle cooling laxation with soaked raisins (Draksha) and Haritaki — avoid strong Tikshna purgatives.',
          reference: 'Kashyapa Samhita, Siddhi Sthana & Khila Sthana Ch. 16',
        },
      ],
    };
  }

  // 4. COUGH / ASTHMA / KASA / SHWASA
  if (q.includes('kasa') || q.includes('shwasa') || q.includes('asthma') || q.includes('cough') || q.includes('bronch') || q.includes('wheez')) {
    return {
      acharyaId: 'kashyapa',
      acharyaName: 'Acharya Kashyapa',
      sourceTextbook: 'Kashyapa Samhita (Chikitsa Sthana — Kasa/Shwasa & Sutra Sthana — Lehadhyaya)',
      isDirectlyMentioned: true,
      diseaseReference: 'Kashyapa Samhita, Chikitsa Sthana (Bala Kasa/Shwasa) & Kalpa Sthana',
      mentionStatusNote:
        'Directly addressed in Kashyapa Samhita with gentle expectorant Lehanas, Karkatashringi/Pushkaramoola licks, and medicated Dhoopa for respiratory protection in children ≤18 yrs.',
      clinicalPhilosophy:
        'Clear Pranavaha Srotas gently without drying delicate pediatric tissues; support Vyadhikshamatva with Lehana & Rasayana Ghritas.',
      shlokaReference: {
        shlokaSanskrit: 'कासे श्वासे च बालानां मृदुलेहनमाचरेत् । कर्कटशृङ्गीमध्वक्ता प्रणादं कफमाशु नुत् ॥',
        shlokaTransliteration: 'Kāse śvāse ca bālānāṁ mṛdulehanam ācaret | Karkaṭaśṛṅgī madhvaktā praṇādaṁ kapham āśu nut ||',
        meaning:
          'In pediatric cough (Kasa) and dyspnea (Shwasa), gentle medicinal licks (Lehana) with Karkatashringi mixed appropriately pacify sticky airway Kapha rapidly.',
        sourceBook: 'Kashyapa Samhita',
        chapterAndVerse: 'Chikitsa Sthana (Bala Kasa Chikitsa Context)',
      },
      chikitsaSutra:
        'मृदुलेहनधूपैश्च बालकासप्रशमनम् । बलं चाग्निं च संरक्ष्य प्राणवातं प्रसादयेत् ॥ (Soothe pediatric Kasa-Shwasa using gentle Lehanas and Dhoopana while preserving immunity and digestive fire.)',
      chikitsaSutraReference: 'Kashyapa Samhita, Chikitsa Sthana & Kalpa Sthana (Dhupa Kalpa)',
      chikitsaShlokas: [
        {
          title: 'Shloka 1: Pediatric Lehana in Kasa-Shwasa',
          reference: 'Kashyapa Samhita, Sutra Sthana (Lehadhyaya) & Chikitsa Sthana',
          shlokaSanskrit: 'सुवर्णप्राशनं ह्येतद् मेधाग्निबलवर्धनम् । आयुष्यं मङ्गलं पुण्यं वृष्यं वर्ण्यं ग्रहापहम् ॥',
          shlokaTransliteration: 'Suvarṇaprāśanaṁ hyetad medhāgnibalavardhanam | Āyuṣyaṁ maṅgalaṁ puṇyaṁ vṛṣyaṁ varṇyaṁ grahāpaham ||',
          meaning: 'Builds mucosal immunity to prevent recurrent viral wheeze and childhood respiratory infections.',
        },
      ],
      shamanaChikitsa: [
        {
          category: 'Pediatric Lehana / Churna',
          medicineName: 'Sitopaladi / Karkatashringi-Pippali Churna (Pediatric dose)',
          dosage: '250 mg–1 g BD–TDS (age-adjusted)',
          anupana: 'Warm water or ghee (honey only if >1 yr)',
          timing: 'Between or after feeds',
          indications: 'Expectorant and broncho-soothing support in cough and wheeze.',
          reference: 'Kashyapa Samhita, Sutra Sthana (Lehadhyaya) & Sharangadhara',
        },
        {
          category: 'Rasayana Avaleha',
          medicineName: 'Dashamoola / Vasavaleha (Adolescent / older child)',
          dosage: '2.5 g–5 g BD',
          anupana: 'Warm water or milk',
          timing: 'Morning and evening',
          indications: 'Calms airway hyper-reactivity and clears tenacious Kapha.',
          reference: 'Kashyapa Samhita / Chikitsa Sthana context',
        },
      ],
      shodhanaChikitsa: [
        {
          procedure: 'Mridu Uras Snehana & Nadi Sweda (Warm Chest Rub)',
          indication: 'Congested chest and productive cough in children.',
          details: 'Gentle warm sesame/Karpooradi oil massage over chest and back followed by mild cloth fomentation.',
          reference: 'Kashyapa Samhita, Siddhi Sthana & Chikitsa Sthana',
        },
        {
          procedure: 'Aparajita / Vacha-Haridra Dhupana',
          indication: 'Environmental airway clearance and infection prevention.',
          details: 'Mild ambient herbal fumigation away from direct face inhalation.',
          reference: 'Kashyapa Samhita, Kalpa Sthana (Dhupa Kalpa)',
        },
      ],
    };
  }

  // 5. PHAKKA / BALASHOSHA / NUTRITIONAL / GROWTH / ANEMIA (PANDU)
  if (q.includes('phakka') || q.includes('balashosha') || q.includes('rickets') || q.includes('malnutri') || q.includes('pandu') || q.includes('anemia') || q.includes('growth') || q.includes('kamala') || q.includes('jaundice')) {
    return {
      acharyaId: 'kashyapa',
      acharyaName: 'Acharya Kashyapa',
      sourceTextbook: 'Kashyapa Samhita (Chikitsa Sthana Ch. 17 — Phakka Roga & Balashosha Chikitsa)',
      isDirectlyMentioned: true,
      diseaseReference: 'Kashyapa Samhita, Chikitsa Sthana Ch. 17 (Phakka Roga Adhyaya)',
      mentionStatusNote:
        'Uniquely codified in Kashyapa Samhita! Describes Phakka (failure to walk past 1 yr — Kshiraja, Garbhaja, Vyadhija), Balashosha (marasmic wasting), and pediatric Pandu/Kamala.',
      clinicalPhilosophy:
        'Restore Jatharagni and Dhatvagni first, then institute Brimhana with specialized medicated Ghritas (Kalyanaka, Samvardhana, Amrita Ghrita), nutritious Kshirapaka, and gentle Abhyanga.',
      shlokaReference: {
        shlokaSanskrit: 'बालः संवत्सरापन्नः पादाभ्यां यो न गच्छति । स फक्क इति विज्ञेयो बालकानामचेतसाम् ॥',
        shlokaTransliteration: 'Bālaḥ saṁvatsarāpannaḥ pādābhyāṁ yo na gacchati | Sa phakka iti vijñeyo bālakānām acetasām ||',
        meaning:
          'A child who has completed one year of age yet cannot walk on his own feet due to nutritional/developmental depletion is diagnosed as Phakka Roga.',
        sourceBook: 'Kashyapa Samhita',
        chapterAndVerse: 'Chikitsa Sthana, Ch. 17 (Phakka Roga Chikitsa), Verse 1–2',
      },
      chikitsaSutra:
        'दीपनं बृंहणं स्निग्धं घृतं क्षीरं च योजयेत् । बालशोषे तथा फक्के शस्तं संवर्धनं घृतम् ॥ (Combine gentle Deepana with nourishing Ghritas like Samvardhana/Kalyanaka Ghrita, milk preparations, and strengthening oil massage.)',
      chikitsaSutraReference: 'Kashyapa Samhita, Chikitsa Sthana Ch. 17 (Phakka & Balashosha)',
      chikitsaShlokas: [
        {
          title: 'Shloka 1: Definition of Phakka Roga',
          reference: 'Kashyapa Samhita, Chikitsa Sthana Ch. 17',
          shlokaSanskrit: 'बालः संवत्सरापन्नः पादाभ्यां यो न गच्छति । स फक्क इति विज्ञेयो बालकानामचेतसाम् ॥',
          shlokaTransliteration: 'Bālaḥ saṁvatsarāpannaḥ pādābhyāṁ yo na gacchati | Sa phakka iti vijñeyo bālakānām acetasām ||',
          meaning: 'Identifies delayed motor milestones/rickets-like nutritional depletion requiring aggressive dietary & Brimhana care.',
        },
      ],
      shamanaChikitsa: [
        {
          category: 'Brimhana Ghrita',
          medicineName: 'Samvardhana Ghrita / Kalyanaka Ghrita',
          dosage: '2.5 mL–10 mL OD/BD (age-adjusted)',
          anupana: 'Warm cow milk',
          timing: 'Morning empty stomach',
          indications: 'Nourishes all Dhatus, supports bone strength, motor milestones, and immunity.',
          reference: 'Kashyapa Samhita, Chikitsa Sthana Ch. 17 & Sutra Sthana',
        },
        {
          category: 'Rakta-Poshaka Yoga',
          medicineName: 'Punarnavadi Mandura / Drakshadi Avaleha (pediatric dose)',
          dosage: '125 mg–250 mg or 2.5 g–5 g BD',
          anupana: 'Warm water or Amalaki juice',
          timing: 'After meals',
          indications: 'Corrects nutritional anemia (Pandu), weakness, and low appetite.',
          reference: 'Kashyapa Samhita, Chikitsa Sthana (Balashosha / Pandu context)',
        },
      ],
      shodhanaChikitsa: [
        {
          procedure: 'Bala / Ashwagandha Taila Abhyanga & Mridu Sweda',
          indication: 'Muscular weakness, wasting, and delayed walking (Phakka).',
          details: 'Daily gentle warm oil massage supporting peripheral circulation and bone-muscle tone.',
          reference: 'Kashyapa Samhita, Chikitsa Sthana Ch. 17 (Phakka Roga)',
        },
      ],
    };
  }

  // 6. SKIN / KUSHTHA / ECZEMA / URINARY / DEFAULT KASHYAPA KAUMARABHRITYA PROTOCOL
  const isSkin = q.includes('kushtha') || q.includes('skin') || q.includes('eczema') || q.includes('psoriasis') || q.includes('vicharchika') || q.includes('dadru') || q.includes('tinea');
  const isUrinary = q.includes('mutra') || q.includes('uti') || q.includes('stone') || q.includes('ashmari') || q.includes('prameha') || q.includes('diabet');

  return {
    acharyaId: 'kashyapa',
    acharyaName: 'Acharya Kashyapa',
    sourceTextbook: `Kashyapa Samhita (Vriddhajivakiya Tantra — ${
      isSkin ? 'Khila Sthana (Kushtha) & Sutra Sthana' : isUrinary ? 'Khila Sthana (Mutrakrichra / Prameha)' : 'Sutra Sthana (Lehadhyaya / Vedanadhyaya) & Siddhi Sthana'
    })`,
    isDirectlyMentioned: isSkin || isUrinary,
    diseaseReference: isSkin
      ? 'Kashyapa Samhita, Khila Sthana (Pediatric Kushtha / Twak Vikara)'
      : isUrinary
        ? 'Kashyapa Samhita, Khila Sthana (Mutrakrichra / Prameha)'
        : 'Kashyapa Samhita, Sutra Sthana (Vedanadhyaya & Lehadhyaya) — General Kaumarabhritya Principles',
    mentionStatusNote:
      isSkin || isUrinary
        ? `Referenced in Kashyapa Samhita Khila Sthana with age-sensitive gentle protocols specifically tailored for patients up to 18 years old.`
        : `General Kaumarabhritya treatment framework from Kashyapa Samhita applied to ${label} (strictly age-adjusted dosing, gentle Mridu Chikitsa, Agni preservation, and Swarnaprashana immunity support for patients ≤18 yrs).`,
    clinicalPhilosophy:
      'Acharya Kashyapa pioneers age-specific pediatric dosing, gentle non-depleting therapeutics (Mridu Chikitsa), Vedanadhyaya symptom recognition, and Vyadhikshamatva building through Lehana & Swarnaprashana.',
    shlokaReference: {
      shlokaSanskrit: 'सुवर्णप्राशनं ह्येतद् मेधाग्निबलवर्धनम् । आयुष्यं मङ्गलं पुण्यं वृष्यं वर्ण्यं ग्रहापहम् ॥',
      shlokaTransliteration: 'Suvarṇaprāśanaṁ hyetad medhāgnibalavardhanam | Āyuṣyaṁ maṅgalaṁ puṇyaṁ vṛṣyaṁ varṇyaṁ grahāpaham ||',
      meaning:
        'Swarnaprashana enhances intellect, digestive fire, physical strength, longevity, complexion, and immunity against pediatric diseases and infections.',
      sourceBook: 'Kashyapa Samhita',
      chapterAndVerse: 'Sutra Sthana, Lehadhyaya (Pediatric Immunity & General Principle)',
    },
    chikitsaSutra:
      'वयोऽनुसारेण भिषग् बालानां भेषजं नयेत् । मृदुभिः स्निग्धमधुरैर्दीपनैश्च चिकित्सयेत् ॥ (Always calibrate drug dose strictly to the child’s age and weight; prefer gentle, nourishing, palatable formulations that protect Agni and growth.)',
    chikitsaSutraReference: 'Kashyapa Samhita, Sutra Sthana (Lehadhyaya & Vedanadhyaya) & Siddhi Sthana',
    chikitsaShlokas: [
      {
        title: 'Shloka 1: Swarnaprashana & Lehana Principle',
        reference: 'Kashyapa Samhita, Sutra Sthana (Lehadhyaya)',
        shlokaSanskrit: 'मासात्परममेधावी व्याधिभिर्न च धृष्यते । षड्भिर्मासैः श्रुतधरः सुवर्णप्राशनाद् भवेत् ॥',
        shlokaTransliteration: 'Māsāt paramamedhāvī vyādhibhir na ca dhṛṣyate | Ṣaḍbhir māsaiḥ śrutadharaḥ suvarṇaprāśanād bhavet ||',
        meaning: 'Consistent Swarnaprashana supports resilience against disease (Vyadhikshamatva) and healthy neuro-cognitive development in youth.',
      },
    ],
    shamanaChikitsa: [
      {
        category: 'Pediatric Rasayana / Lehana',
        medicineName: 'Swarnaprashana / Brahmi-Shankhapushpi Ghrita (Age-titrated)',
        dosage: '2.5 mL–5 mL OD in morning (≤18 yrs age-adjusted)',
        anupana: 'Warm milk or water',
        timing: 'Morning empty stomach',
        indications: 'Supports immunity, resilience, and recovery during pediatric illness.',
        reference: 'Kashyapa Samhita, Sutra Sthana (Lehadhyaya)',
      },
      {
        category: isSkin ? 'Blood Purifier / Lepa' : isUrinary ? 'Mutrala Kwatha' : 'Mridu Deepana',
        medicineName: isSkin
          ? 'Haridra-Nimba-Manjishtha Mridu Kwatha / External Lepa'
          : isUrinary
            ? 'Gokshura-Punarnava-Dhanyaka Mridu Kwatha'
            : 'Balachaturbhadra / Musta-Guduchi Mridu Kwatha',
        dosage: '5 mL–15 mL BD (age-titrated)',
        anupana: 'Warm water',
        timing: 'After or before meals as tolerated',
        indications: isSkin
          ? 'Gentle Rakta-prasadana and itch relief for delicate skin.'
          : isUrinary
            ? 'Soothes Mutravaha Srotas and supports comfortable urination.'
            : `Gentle Agni-Deepana and symptom modulation in ${label}.`,
        reference: isSkin
          ? 'Kashyapa Samhita, Khila Sthana (Kushtha Chikitsa)'
          : isUrinary
            ? 'Kashyapa Samhita, Khila Sthana (Mutrakrichra)'
            : 'Kashyapa Samhita, Chikitsa Sthana',
      },
    ],
    shodhanaChikitsa: [
      {
        procedure: 'Mridu Abhyanga & Gentle Basti/Anulomana (Siddhi Sthana Rules)',
        indication: 'Strict pediatric Panchakarma moderation — aggressive Shodhana is avoided in young children.',
        details: 'Use mild warm oil massage (Bala/Dhanwantaram Taila) and age-appropriate mild Anuvasana Basti only when clinically indicated in older children.',
        reference: 'Kashyapa Samhita, Siddhi Sthana (Pediatric Panchakarma Adhyaya)',
      },
      {
        procedure: 'Rakshoghna Dhupana (Protective Herbal Fumigation)',
        indication: 'Supports hygiene and prevents secondary infection around pediatric patients.',
        details: 'Gentle fumigation using Vacha, Haridra, Guggulu, and Sarshapa.',
        reference: 'Kashyapa Samhita, Kalpa Sthana (Dhupa Kalpa Adhyaya)',
      },
    ],
  };
}
