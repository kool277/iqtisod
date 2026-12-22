import { Chart as ChartJS } from 'chart.js'

ChartJS.defaults.font.family = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
ChartJS.defaults.font.size = 12

/** Canvas colors, which cannot read the CSS tokens in index.css. Income and expense stay apart for red-green color blindness by lightness. */
const PALETTES = {
  light: {
    ink: '#6e6e73',
    grid: 'rgba(60,60,67,0.12)',
    surface: '#ffffff',
    income: '#34c759',
    expense: '#d70015',
    accent: '#0071e3',
    slices: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
  },
  dark: {
    ink: '#a1a1a6',
    grid: 'rgba(235,235,245,0.12)',
    surface: '#1c1c1e',
    income: '#30b850',
    expense: '#d70015',
    accent: '#338ced',
    slices: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
  },
} as const

const REST = '#8e8e93'

export function chartTheme(theme: 'light' | 'dark') {
  const palette = PALETTES[theme]
  return {
    ...palette,
    /** One color per slice in a fixed order; past the last distinct one, gray instead of a repeat. */
    sliceColors: (count: number) => Array.from({ length: count }, (_, index) => palette.slices[index] ?? REST),
    legend: { labels: { color: palette.ink, usePointStyle: true, pointStyle: 'circle', boxWidth: 8, boxHeight: 8, padding: 14 } },
  }
}
