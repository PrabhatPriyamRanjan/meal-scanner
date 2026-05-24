import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // "Warm appetizing" base — a warm near-black so amber/sage accents feel
        // like food on a kitchen counter, not lab equipment.
        bg: {
          DEFAULT: "#0e0c0a",       // warm near-black
          soft: "#171310",          // toasted brown
          card: "#1c1814",          // warm card
          chip: "#241d18",          // chip bg
        },
        line: "#2a2420",
        ink: {
          DEFAULT: "#f5f1eb",       // warm white (not blue-white)
          dim: "#bfa996",           // muted warm
          faint: "#7a6a5d",
        },
        // Brand stays sage-leaning — herb-coded green, slightly warmer than emerald.
        brand: {
          50:  "#f1faf2",
          100: "#dcf2dd",
          400: "#7cd391",
          500: "#5cb874",
          600: "#449e5b",
          700: "#326f3f",
        },
        sage: {
          400: "#7cd391",
          500: "#5cb874",
          600: "#449e5b",
        },
        // Macro/feature accents, color-coded so users can tell tracks apart.
        kcal:  "#f59e0b",            // amber — calories / energy / fire
        prot:  "#f87171",            // warm red — protein
        carb:  "#84cc16",            // lime — carbs / plants
        fat:   "#eab308",            // yellow — fat / oil
        water: "#38bdf8",            // sky — water (the ONE cool color)
        cream: "#fef3c7",            // headlines / highlights
        warn:  "#f59e0b",
        bad:   "#ef4444",
      },
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"],
        display: ["'Bricolage Grotesque'", "Inter", "ui-sans-serif", "sans-serif"],
      },
      boxShadow: {
        // Warm glow — feels like a stovetop, not a CRT
        glow: "0 0 0 1px rgba(245,158,11,0.25), 0 12px 48px -12px rgba(245,158,11,0.35)",
        "glow-sage": "0 0 0 1px rgba(92,184,116,0.30), 0 12px 48px -12px rgba(92,184,116,0.40)",
        card: "0 1px 0 0 rgba(255,255,255,0.04) inset, 0 12px 36px -18px rgba(0,0,0,0.7)",
        ember: "0 8px 24px -8px rgba(245,158,11,0.45)",
      },
      animation: {
        "pulse-slow": "pulse 3s ease-in-out infinite",
        "shimmer": "shimmer 2.4s linear infinite",
        "float": "float 6s ease-in-out infinite",
        "ember": "ember 2.6s ease-in-out infinite",
        "tick-in": "tickIn 280ms cubic-bezier(.2,.9,.3,1.2)",
      },
      keyframes: {
        shimmer: {
          "0%": { backgroundPosition: "-400px 0" },
          "100%": { backgroundPosition: "400px 0" },
        },
        float: {
          "0%, 100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-6px)" },
        },
        ember: {
          "0%, 100%": { opacity: "0.85", transform: "translateY(0) scale(1)" },
          "50%": { opacity: "1", transform: "translateY(-2px) scale(1.04)" },
        },
        tickIn: {
          "0%": { transform: "scale(0.6)", opacity: "0" },
          "60%": { transform: "scale(1.1)", opacity: "1" },
          "100%": { transform: "scale(1)", opacity: "1" },
        },
      },
    },
  },
  plugins: [],
};

export default config;
