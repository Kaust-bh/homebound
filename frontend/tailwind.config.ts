import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          DEFAULT: "#17251F",
          secondary: "#52615A",
          muted: "#6B7B74",
        },
        forest: {
          DEFAULT: "#245442",
          hover: "#1b3f32",
        },
        paper: "#F6F8F5",
        surface: "#FFFFFF",
        "surface-elevated": "#F1F4EE",
        lime: "#B9E769",
        "dark-bg": "#101713",
        "dark-surface": "#19231D",
        "dark-subtle": "#222F27",
        "dark-border": "#34443A",
        "dark-border-strong": "#45574C",
        "dark-ink": "#F1F5F0",
        "dark-muted": "#B1BDB4",
      },
      fontFamily: {
        sans: ["Arial", "Helvetica", "sans-serif"],
      },
    },
  },
  plugins: [],
};

export default config;
