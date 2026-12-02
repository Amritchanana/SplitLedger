/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
      extend: {
        colors: {
          wine: { 900: '#3d1724', 800: '#581f31', 700: '#702b40', 600: '#8c3850' },
          wood: { 900: '#3f281f', 700: '#6b4938', 300: '#cbb29e', 200: '#dfcdbd', 100: '#eee2d5' },
          cream: { 50: '#fffaf2', 100: '#f7eee3' },
          gold: { 500: '#bd8733', 400: '#d8ab5a' }
        }
      }
  },
  plugins: [],
}

