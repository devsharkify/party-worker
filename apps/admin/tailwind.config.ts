import type { Config } from "tailwindcss";

export default {
  content: ["./app/**/*.{ts,tsx}", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // TRS official brand palette (matches apps/app/src/theme.ts)
        navy: "#1A3580",
        navydark: "#0F1F4E",
        saffron: "#E8A820", // legacy name — value is TRS gold
        trsgreen: "#2B5216",
        paper: "#F6F6F3",
        // Neutrals shared with the worker app. 400 and darker are readable on white.
        slate: {
          50: "#F8F8F5",
          100: "#F0F1EC",
          200: "#E4E6EB",
          300: "#CBD0DB",
          400: "#656E82",
          500: "#565F73",
          600: "#434C61",
          700: "#2E3850",
          800: "#1B2745",
          900: "#0F1F4E",
        },
      },
      fontFamily: { sans: ['"Anek Telugu"', '"Noto Sans Telugu"', "system-ui", "sans-serif"] },
      boxShadow: { sm: "0 1px 2px rgba(15,31,78,0.05)" },
    },
  },
  plugins: [],
} satisfies Config;
