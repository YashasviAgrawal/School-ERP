import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "VPS School",
    short_name: "VPS",
    description: "Attendance, homework, results and notices for your school.",
    start_url: "/family",
    display: "standalone",
    background_color: "#f8f9fb",
    theme_color: "#4f46e5",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
