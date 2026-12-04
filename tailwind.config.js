/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        serif: ['Lora', 'Georgia', 'Cambria', 'serif'],
        sans: ['"Plus Jakarta Sans"', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'Consolas', 'monospace'],
      },
      colors: {
        claude: {
          bg: 'var(--claude-bg)',
          sidebar: 'var(--claude-sidebar)',
          surface: 'var(--claude-surface)',
          subtle: 'var(--claude-subtle)',
          border: 'var(--claude-border)',
          borderStrong: 'var(--claude-border-strong)',
          ink: 'var(--claude-ink)',
          muted: 'var(--claude-muted)',
          faint: 'var(--claude-faint)',
          clay: '#D97757',
          clayHover: '#C46343',
          claySoft: 'var(--claude-clay-soft)',
          sage: '#5E7A48',
          sageSoft: 'var(--claude-sage-soft)',
          ochre: '#B87B28',
          ochreSoft: 'var(--claude-ochre-soft)',
          crimson: '#B83B2E',
          crimsonSoft: 'var(--claude-crimson-soft)',
        },
      },
      boxShadow: {
        claudeCard: '0 1px 2px rgba(20, 20, 19, 0.04)',
        claudeFloat: '0 12px 32px rgba(20, 20, 19, 0.12)',
      },
    },
  },
  plugins: [],
};
