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
        // V1 GitHub-style dark palette (black / grey surfaces)
        ink: {
          950: "#010409",
          900: "#0d1117",
          850: "#10151c",
          800: "#161b22",
          750: "#1c2128",
          700: "#21262d",
          600: "#30363d",
          500: "#484f58",
        },
      },
      fontFamily: {
        display: ['"Syne"', "sans-serif"],
        body: ['"DM Sans"', "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "monospace"],
      },
      boxShadow: {
        glow: "0 0 0 1px rgba(46,160,67,.35), 0 8px 30px -10px rgba(46,160,67,.45)",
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
