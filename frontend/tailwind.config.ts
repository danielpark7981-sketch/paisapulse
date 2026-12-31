import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-inter)", "Inter", "system-ui", "sans-serif"],
        display: ["var(--font-jakarta)", "Plus Jakarta Sans", "system-ui", "sans-serif"],
      },
      colors: {
        groww: {
          mint: "#00D09C",
          mintHover: "#00B386",
          text: "#44475B",
          subtext: "#7C7E8C",
          border: "#ECEDF0",
          surface: "#F8F9FA",
          coral: "#EB5B3C",
          amber: "#FFB61B",
          darkBg: "#121212",
          darkCard: "#1B1B1B",
          darkBorder: "#2C2C2E",
          darkText: "#F1F2F6",
        },
      },
    },
  },
  plugins: [],
};

export default config;
