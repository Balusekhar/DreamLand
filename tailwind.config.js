/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./App.{js,jsx,ts,tsx}",
    "./app/**/*.{js,jsx,ts,tsx}",
    "./components/**/*.{js,jsx,ts,tsx}",
    "./screens/**/*.{js,jsx,ts,tsx}",
  ],
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      colors: {
        dream: {
          bg: "#0F1B2D",
          surface: "#162447",
          card: "#1B2E4A",
          accent: "#3B63FB",
          "accent-pressed": "#2E50D4",
          muted: "#8E9BB3",
          subtle: "#3A4A6B",
        },
      },
    },
  },
  plugins: [],
};
