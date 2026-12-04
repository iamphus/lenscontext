/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/**/*.{ts,tsx,html}'],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"Inter"',
          '"Segoe UI"',
          'Roboto',
          'sans-serif',
        ],
        mono: [
          'ui-monospace',
          'SFMono-Regular',
          '"SF Mono"',
          'Menlo',
          'Consolas',
          'monospace',
        ],
      },
      colors: {
        surface: {
          DEFAULT: 'var(--lc-surface)',
          secondary: 'var(--lc-surface-secondary)',
          hover: 'var(--lc-surface-hover)',
        },
        ink: {
          DEFAULT: 'var(--lc-text)',
          muted: 'var(--lc-text-muted)',
          subtle: 'var(--lc-text-subtle)',
        },
        hairline: 'var(--lc-border)',
        accent: {
          DEFAULT: 'var(--lc-accent)',
          fg: 'var(--lc-accent-fg)',
        },
        success: 'var(--lc-success)',
        danger: 'var(--lc-danger)',
      },
      boxShadow: {
        popover: 'var(--lc-shadow-popover)',
        trigger: 'var(--lc-shadow-trigger)',
      },
    },
  },
  plugins: [],
};
