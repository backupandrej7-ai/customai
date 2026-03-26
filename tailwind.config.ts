import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}"
  ],
  theme: {
    extend: {
      colors: {
        ink: "#09090b",
        mist: "#e2e8f0",
        signal: "#f97316",
        pine: "#0f766e",
        /** Dark theme — charcoal / slate / teal / off-white */
        void: "#222831",
        panel: "#31363F",
        aqua: "#76ABAE",
        frost: "#EEEEEE"
      }
    }
  },
  plugins: []
};

export default config;
