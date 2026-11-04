import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        ink: "#17241f",
        forest: "#254b3c",
        paper: "#f7f8f4",
        lime: "#d9f27b",
        "dark-bg": "#121614",
        "dark-surface": "#1a211c",
        "dark-subtle": "#232c26",
        "dark-border": "#2a362f",
        "dark-ink": "#eef3f0",
        "dark-muted": "#9aa8a0",
      },
      fontFamily: {
        sans: ["Arial", "Helvetica", "sans-serif"],
      },
    },
  },
  plugins: [],
};

export default config;
