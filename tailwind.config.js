/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Түстер CSS айнымалыларынан (globals.css): ашық және amo-дағыдай қараңғы тақырып
        side: 'rgb(var(--side) / <alpha-value>)',
        sideHover: 'rgb(var(--side-hover) / <alpha-value>)',
        amo: {
          blue: 'rgb(var(--amo-blue) / <alpha-value>)',
          link: 'rgb(var(--amo-link) / <alpha-value>)',
          bg: 'rgb(var(--amo-bg) / <alpha-value>)',
          border: 'rgb(var(--amo-border) / <alpha-value>)',
          text: 'rgb(var(--amo-text) / <alpha-value>)',
          muted: 'rgb(var(--amo-muted) / <alpha-value>)',
          panel: 'rgb(var(--amo-panel) / <alpha-value>)',
        },
      },
      fontFamily: { sans: ['Montserrat', 'Inter', '"PT Sans"', 'system-ui', 'Arial', 'sans-serif'] },
    },
  },
  plugins: [],
};
