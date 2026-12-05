import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        glass: "rgba(18,25,23,0.72)",
        line: "rgba(255,255,255,0.09)",
        ink: { 1: "#e9f0ec", 2: "#b9c7c1", 3: "#8ea19a" },
        mint: "#9ff0cd",
        lemon: "#ffd9a0",
        rose: "#ff9c8f",
      },
      fontFamily: { display: ["Inter", "Segoe UI", "system-ui", "sans-serif"] },
      boxShadow: { glass: "0 24px 60px rgba(0,0,0,0.45)" },
    },
  },
  plugins: [],
};
export default config;
