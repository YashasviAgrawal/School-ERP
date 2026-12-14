/**
 * The privacy notice a parent sees on first login (doc: "a privacy notice on a
 * parent's first login", under India's DPDP Act). Bump `version` whenever the
 * wording changes in a way parents must see again: every parent is shown the
 * new notice once more on their next visit.
 */
export const PRIVACY_NOTICE_VERSION = "2026-12";

export type NoticeLanguage = "en" | "hi";
export type NoticeSection = { heading: string; points: string[] };
export type NoticeContact = { school: string; phone: string | null; email: string | null };
export type PrivacyNotice = {
  version: string;
  language: NoticeLanguage;
  title: string;
  intro: string;
  sections: NoticeSection[];
  contactHeading: string;
  contacts: NoticeContact[];
  accept: string;
};

/** The notice in one language, naming the schools this parent's children study in. */
export function privacyNotice(language: NoticeLanguage, schools: NoticeContact[]): PrivacyNotice {
  const names = schools.map((s) => s.school);
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} ${language === "hi" ? "और" : "and"} ${names.at(-1)}` : names[0] ?? "";
  const many = names.length > 1;
  return language === "hi" ? hindi(list, schools, many) : english(list, schools, many);
}

function english(schools: string, contacts: NoticeContact[], many: boolean): PrivacyNotice {
  return {
    version: PRIVACY_NOTICE_VERSION,
    language: "en",
    title: "How we look after your child's information",
    intro: `${schools} ${many ? "use" : "uses"} this app to share your child's school life with you. Please read this once. It takes about two minutes.`,
    sections: [
      {
        heading: "Who is responsible",
        points: [
          `${schools} ${many ? "decide" : "decides"} what information is kept and why. ${many ? "Each school is" : "The school is"} responsible for it under India's Digital Personal Data Protection Act, 2023.`,
          "The app is run for the school by its software provider, who only handles the information on the school's instructions.",
        ],
      },
      {
        heading: "What the school keeps",
        points: [
          "Your child's name, photo, date of birth, admission number, class and section.",
          "Attendance, timetable, homework, marks, report cards and notices from the school.",
          "Your name, mobile number and relation to the child, so the school can reach you.",
          "Requests you send the school, such as leave applications, and what the school replied.",
        ],
      },
      {
        heading: "Why it is kept",
        points: [
          "To run the school: attendance, classes, exams and report cards.",
          "To keep you informed: alerts, notices and messages about your child.",
          "To keep accounts safe: we record logins and changes so mistakes and misuse can be traced.",
        ],
      },
      {
        heading: "What never happens",
        points: [
          "No advertising, no tracking for marketing, and your information is never sold.",
          "Other parents never see your mobile number, and you never see theirs.",
          "Information from one school is never shown to another school.",
        ],
      },
      {
        heading: "Who can see it",
        points: [
          "You see only your own children.",
          "Teachers see only the classes they teach. Office staff see only what their role needs.",
          "Every change to marks, attendance and records is logged with who made it and when.",
        ],
      },
      {
        heading: "Where it is kept",
        points: [
          "On servers in India, with encrypted daily backups.",
          "Photos and report cards open through links that expire after a short time.",
          "When your child leaves the school, their records are kept only as long as the law requires.",
        ],
      },
      {
        heading: "Your rights",
        points: [
          "Ask for a copy of your child's information, or for a correction. You can send a request from the Requests screen.",
          "Withdraw your consent or ask for your information to be erased, where the law allows.",
          "If anything goes wrong, such as a data breach, the school will tell you and the Data Protection Board of India without delay.",
        ],
      },
    ],
    contactHeading: "Questions or complaints",
    contacts,
    accept: "I understand",
  };
}

function hindi(schools: string, contacts: NoticeContact[], many: boolean): PrivacyNotice {
  return {
    version: PRIVACY_NOTICE_VERSION,
    language: "hi",
    title: "हम आपके बच्चे की जानकारी कैसे संभालते हैं",
    intro: `${schools} इस ऐप से आपको आपके बच्चे की स्कूल की जानकारी ${many ? "देते हैं" : "देता है"}। कृपया इसे एक बार पढ़ लें। इसमें लगभग दो मिनट लगेंगे।`,
    sections: [
      {
        heading: "ज़िम्मेदारी किसकी है",
        points: [
          `कौन सी जानकारी रखी जाए और क्यों, यह ${schools} ${many ? "तय करते हैं" : "तय करता है"}। भारत के डिजिटल व्यक्तिगत डेटा संरक्षण अधिनियम, 2023 के तहत इसकी ज़िम्मेदारी ${many ? "हर स्कूल" : "स्कूल"} की है।`,
          "ऐप को स्कूल की ओर से उसका सॉफ़्टवेयर प्रदाता चलाता है, जो जानकारी को केवल स्कूल के निर्देश पर ही संभालता है।",
        ],
      },
      {
        heading: "स्कूल क्या जानकारी रखता है",
        points: [
          "आपके बच्चे का नाम, फ़ोटो, जन्म तिथि, प्रवेश संख्या, कक्षा और सेक्शन।",
          "उपस्थिति, समय-सारणी, गृहकार्य, अंक, रिपोर्ट कार्ड और स्कूल की सूचनाएँ।",
          "आपका नाम, मोबाइल नंबर और बच्चे से संबंध, ताकि स्कूल आपसे संपर्क कर सके।",
          "आपके द्वारा भेजे गए अनुरोध, जैसे छुट्टी का आवेदन, और स्कूल का उत्तर।",
        ],
      },
      {
        heading: "यह जानकारी क्यों रखी जाती है",
        points: [
          "स्कूल चलाने के लिए: उपस्थिति, कक्षाएँ, परीक्षाएँ और रिपोर्ट कार्ड।",
          "आपको सूचित रखने के लिए: आपके बच्चे से जुड़े अलर्ट, सूचनाएँ और संदेश।",
          "खातों को सुरक्षित रखने के लिए: हम लॉगिन और बदलाव दर्ज करते हैं ताकि गलती या दुरुपयोग का पता चल सके।",
        ],
      },
      {
        heading: "जो कभी नहीं होता",
        points: [
          "कोई विज्ञापन नहीं, मार्केटिंग के लिए कोई ट्रैकिंग नहीं, और आपकी जानकारी कभी बेची नहीं जाती।",
          "दूसरे अभिभावक आपका मोबाइल नंबर कभी नहीं देखते, और आप उनका नहीं देखते।",
          "एक स्कूल की जानकारी कभी किसी दूसरे स्कूल को नहीं दिखाई जाती।",
        ],
      },
      {
        heading: "इसे कौन देख सकता है",
        points: [
          "आप केवल अपने बच्चों की जानकारी देखते हैं।",
          "शिक्षक केवल अपनी कक्षाओं को देखते हैं। कार्यालय के कर्मचारी केवल उतना ही देखते हैं जितना उनके काम के लिए ज़रूरी है।",
          "अंक, उपस्थिति और रिकॉर्ड में हर बदलाव दर्ज होता है कि किसने और कब किया।",
        ],
      },
      {
        heading: "यह कहाँ रखी जाती है",
        points: [
          "भारत में स्थित सर्वरों पर, रोज़ के एन्क्रिप्टेड बैकअप के साथ।",
          "फ़ोटो और रिपोर्ट कार्ड ऐसे लिंक से खुलते हैं जो थोड़े समय बाद समाप्त हो जाते हैं।",
          "बच्चे के स्कूल छोड़ने के बाद रिकॉर्ड केवल उतने समय तक रखे जाते हैं जितना कानून के अनुसार ज़रूरी है।",
        ],
      },
      {
        heading: "आपके अधिकार",
        points: [
          "अपने बच्चे की जानकारी की प्रति या उसमें सुधार माँगें। आप अनुरोध स्क्रीन से अनुरोध भेज सकते हैं।",
          "जहाँ कानून अनुमति देता है, अपनी सहमति वापस लें या जानकारी मिटाने का अनुरोध करें।",
          "अगर कुछ गलत होता है, जैसे डेटा का लीक होना, तो स्कूल आपको और भारतीय डेटा संरक्षण बोर्ड को बिना देरी के सूचित करेगा।",
        ],
      },
    ],
    contactHeading: "प्रश्न या शिकायत",
    contacts,
    accept: "मैं समझ गया/गई",
  };
}
