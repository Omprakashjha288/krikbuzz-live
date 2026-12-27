/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        pitch: {
          50: '#ecfdf5',
          400: '#34d399',
          500: '#10b981',
          600: '#059669',
          700: '#047857',
        },
        surface: {
          950: '#060a14',
          900: '#0b1120',
          800: '#111827',
          700: '#1e293b',
          600: '#334155',
        },
      },
    },
  },
  plugins: [],
};

