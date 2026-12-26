/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'system-ui', '-apple-system', 'sans-serif'],
      },
      colors: {
        'teal-deep': '#0F4C5C',
        'teal-mid': '#1B6B7D',
        'teal-soft': '#E6F2F4',
        coral: '#E07A5F',
        'coral-dark': '#C96348',
        'coral-soft': '#FCECE7',
        cream: '#FBF8F3',
        'cream-2': '#F4EFE6',
        sage: '#5E8C6A',
        'dark-bg': '#0F171A',
        'dark-card': '#162227',
        'dark-border': '#22333A',
      },
      boxShadow: {
        soft: '0 4px 20px -6px rgba(15, 76, 92, 0.12)',
        nav: '0 -8px 30px -10px rgba(15, 76, 92, 0.14)',
      },
    },
  },
  plugins: [],
};
