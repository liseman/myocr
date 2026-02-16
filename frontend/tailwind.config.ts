import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        primary: {
          50: "#f0f7ff",
          100: "#e0efff",
          200: "#b9dfff",
          300: "#7cc4ff",
          400: "#36a6ff",
          500: "#0c8cff",
          600: "#006ddb",
          700: "#0057b3",
          800: "#004a94",
          900: "#003d7a",
        },
      },
    },
  },
  plugins: [],
};

export default config;
