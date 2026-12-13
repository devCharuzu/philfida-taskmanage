/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    screens: {
      'xs': '320px',
      'sm': '640px',
      'md': '768px',
      'lg': '1024px',
      'xl': '1280px',
      '2xl': '1536px',
    },
    extend: {
      fontFamily: {
        sans: ['Inter Variable', 'sans-serif'],
        display: ['Inter Variable', 'sans-serif'],
      },
      colors: {
        green: {
          50: '#eff8f3', 100: '#dcf2e6', 200: '#b6e5cf', 300: '#88d5ae',
          400: '#46b888', 500: '#168057', 600: '#096849', 700: '#06563d',
          800: '#074937', 900: '#053e32', 950: '#032e25',
        },
        slate: {
          50: '#f6f8f7', 100: '#eff3f1', 200: '#dde4e1', 300: '#b4c0bc',
          400: '#64736f', 500: '#566762', 600: '#465650', 700: '#32423c',
          800: '#20332d', 900: '#132820', 950: '#0c201b',
        },
        // Accent: warm gold for highlights
        gold: {
          400: '#f5c842',
          500: '#e6b020',
          600: '#c9940a',
        },
      },
      boxShadow: {
        'card': '0 1px 3px rgba(0,0,0,0.06), 0 4px 16px rgba(0,0,0,0.06)',
        'card-hover': '0 4px 6px rgba(0,0,0,0.07), 0 10px 30px rgba(0,0,0,0.10)',
        'modal': '0 20px 60px rgba(0,0,0,0.18)',
      },
      spacing: {
        '18': '4.5rem',
        '88': '22rem',
        '128': '32rem',
      },
      maxWidth: {
        '8xl': '88rem',
        '9xl': '96rem',
      },
      zIndex: {
        'dropdown': '1000',
        'sticky': '1020',
        'fixed': '1030',
        'modal-backdrop': '1040',
        'modal': '1050',
        'popover': '1060',
        'tooltip': '1070',
        'toast': '1080',
      },
    },
  },
  plugins: [],
}
