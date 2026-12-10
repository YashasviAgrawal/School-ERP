/** Deterministic demo data (same output every run). */
export function rng(seed = 42) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const BOY_NAMES = ["Aarav", "Vivaan", "Aditya", "Vihaan", "Arjun", "Sai", "Reyansh", "Ayaan", "Krishna", "Ishaan", "Shaurya", "Atharv", "Advik", "Pranav", "Advait", "Dhruv", "Kabir", "Ritvik", "Aniket", "Rohan", "Yash", "Kartik", "Arnav", "Laksh", "Om", "Parth", "Rudra", "Siddharth", "Tanmay", "Vedant", "Harsh", "Nikhil", "Dev", "Manav", "Rehaan", "Samar"];
export const GIRL_NAMES = ["Saanvi", "Aanya", "Aadhya", "Diya", "Ananya", "Pari", "Anika", "Navya", "Myra", "Sara", "Ira", "Kiara", "Avni", "Riya", "Prisha", "Meera", "Tara", "Ishita", "Kavya", "Siya", "Nisha", "Aditi", "Shreya", "Pooja", "Sneha", "Tanvi", "Vanya", "Zoya", "Mahi", "Khushi", "Jiya", "Anvi", "Riddhi", "Trisha", "Neha", "Radhika"];
export const SURNAMES = ["Sharma", "Verma", "Gupta", "Singh", "Kumar", "Patel", "Mishra", "Agarwal", "Jain", "Yadav", "Srivastava", "Tiwari", "Pandey", "Chauhan", "Saxena", "Rastogi", "Bansal", "Mehta", "Joshi", "Kapoor", "Malhotra", "Nair", "Iyer", "Reddy", "Das", "Bose", "Khan", "Siddiqui", "Dubey", "Tripathi"];
export const FATHER_NAMES = ["Rajesh", "Sanjay", "Amit", "Vikas", "Rakesh", "Sunil", "Manoj", "Deepak", "Anil", "Pankaj", "Ashok", "Vinod", "Rahul", "Sandeep", "Alok", "Nitin", "Gaurav", "Ajay", "Vivek", "Rajiv"];
export const MOTHER_NAMES = ["Anita", "Sunita", "Priya", "Neha", "Pooja", "Kavita", "Ritu", "Swati", "Shalini", "Rekha", "Meena", "Seema", "Asha", "Nidhi", "Shweta", "Komal", "Payal", "Divya", "Jyoti", "Archana"];
export const BLOOD = ["A+", "B+", "O+", "AB+", "A-", "B-", "O-"];

export const CLASS_DEFS = [
  { name: "Nursery", short: "Nur", order: 1, wing: "pre_primary" as const },
  { name: "LKG", short: "LKG", order: 2, wing: "pre_primary" as const },
  { name: "UKG", short: "UKG", order: 3, wing: "pre_primary" as const },
  ...Array.from({ length: 12 }, (_, i) => ({
    name: `Class ${i + 1}`,
    short: String(i + 1),
    order: 4 + i,
    wing: (i < 5 ? "primary" : i < 8 ? "middle" : i < 10 ? "secondary" : "senior_secondary") as "primary" | "middle" | "secondary" | "senior_secondary",
  })),
];

export const SUBJECT_COLORS: Record<string, string> = {
  English: "#2563eb",
  Hindi: "#ea580c",
  Mathematics: "#7c3aed",
  Numbers: "#7c3aed",
  Science: "#059669",
  EVS: "#16a34a",
  "Social Science": "#b45309",
  Sanskrit: "#db2777",
  Computer: "#0891b2",
  Art: "#e11d48",
};

export function subjectsFor(order: number) {
  if (order <= 3) return ["English", "Hindi", "Numbers", "EVS", "Art"];
  if (order <= 8) return ["English", "Hindi", "Mathematics", "EVS", "Computer", "Art"];
  if (order <= 11) return ["English", "Hindi", "Mathematics", "Science", "Social Science", "Sanskrit", "Computer"];
  return ["English", "Hindi", "Mathematics", "Science", "Social Science", "Computer"];
}
