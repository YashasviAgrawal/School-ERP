export const INDIAN_STATES = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat", "Haryana", "Himachal Pradesh",
  "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha",
  "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal",
  "Andaman and Nicobar Islands", "Chandigarh", "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Jammu and Kashmir", "Ladakh",
  "Lakshadweep", "Puducherry",
];

export const BOARDS = ["CBSE", "ICSE", "State board", "IB", "Cambridge (IGCSE)", "NIOS"];

export const BRAND_COLORS = ["#2952e3", "#4f46e5", "#7c3aed", "#0f8a5f", "#0891b2", "#b45309", "#be123c", "#1e293b"];

/** "Sunrise International School" → "SUNRISE", "Green Valley Academy" → "GREENVALLEY". */
export function suggestCode(name: string) {
  const STOP = ["THE", "SCHOOL", "PUBLIC", "ACADEMY", "SR", "SEC", "SENIOR", "SECONDARY", "HIGH", "CONVENT", "OF", "INTERNATIONAL", "MODEL", "VIDYALAYA"];
  const words = name
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, "")
    .split(/\s+/)
    .filter((w) => w && !STOP.includes(w));
  if (!words.length) return name.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
  const code = words[0].length >= 6 ? words[0] : words.slice(0, 2).join("");
  return code.slice(0, 12);
}
