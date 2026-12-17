/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        side: '#1c3549',
        sideHover: '#264963',
        amo: { blue: '#4c8bf7', link: '#1f5eb5', bg: '#f5f5f5', border: '#dfe3e6', text: '#2e3640', muted: '#92989b' },
      },
      fontFamily: { sans: ['"PT Sans"', 'Arial', 'sans-serif'] },
    },
  },
  plugins: [],
};
