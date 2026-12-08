/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          dark: "#0f0f1a",
          card: "#1a1a2e",
          accent: "#7c3aed",
          soft: "#a78bfa",
        },
        ink: {
          950: "#07080c",
          900: "#0b0d12",
          850: "#0f1218",
          800: "#12151c",
          750: "#161a23",
          700: "#1c212c",
          600: "#262c3a",
          500: "#3a4255",
        },
      },
      fontFamily: {
        display: ['"Syne"', "sans-serif"],
        body: ['"DM Sans"', "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "monospace"],
      },
      boxShadow: {
        glow: "0 0 0 1px rgba(139,124,246,.25), 0 8px 40px -8px rgba(139,124,246,.35)",
        soft: "0 10px 30px -12px rgba(0,0,0,.6)",
      },
      keyframes: {
        "fade-up": { "0%": { opacity: 0, transform: "translateY(8px)" }, "100%": { opacity: 1, transform: "none" } },
        "fade-in": { "0%": { opacity: 0 }, "100%": { opacity: 1 } },
        "slide-in-right": { "0%": { transform: "translateX(100%)" }, "100%": { transform: "none" } },
        blink: { "0%,100%": { opacity: 1 }, "50%": { opacity: 0 } },
        shimmer: { "0%": { backgroundPosition: "-400px 0" }, "100%": { backgroundPosition: "400px 0" } },
      },
      animation: {
        "fade-up": "fade-up .35s ease-out both",
        "fade-in": "fade-in .25s ease-out both",
        "slide-in-right": "slide-in-right .28s cubic-bezier(.2,.8,.2,1) both",
        blink: "blink 1s step-end infinite",
        shimmer: "shimmer 1.4s linear infinite",
      },
    },
  },
  plugins: [],
};
