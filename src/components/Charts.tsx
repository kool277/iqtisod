import {
  ArcElement,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
} from 'chart.js'
import type { ReactNode } from 'react'
import { Bar, Doughnut, Line } from 'react-chartjs-2'
import { useI18n } from '../context/I18nContext'
import { useTheme } from '../context/ThemeContext'
import { useVault } from '../context/VaultContext'
import type { DashboardData } from '../domain/types'
import type { Locale } from '../i18n'
import { chartTheme } from '../lib/chart-theme'
import { intlLocale, toMajor } from '../lib/money'

ChartJS.register(CategoryScale, LinearScale, BarElement, ArcElement, PointElement, LineElement, Tooltip, Legend)

function monthLabel(month: string, locale: Locale): string {
  const [year, mon] = month.split('-').map(Number)
  return new Date(year, mon - 1, 1).toLocaleDateString(intlLocale(locale), { month: 'short' })
}

export function FinanceCharts({ data }: { data: DashboardData }) {
  const { t, locale } = useI18n()
  const { resolved } = useTheme()
  const { currency } = useVault()
  const major = (minor: number) => toMajor(minor, currency)
  const { ink, grid, surface, income, expense, accent, legend, sliceColors } = chartTheme(resolved)
  const labels = data.months.map((month) => monthLabel(month, locale))
  const hasFlow = data.incomeByMonth.some((value) => value > 0) || data.expenseByMonth.some((value) => value > 0)
  const compact = new Intl.NumberFormat(intlLocale(locale), { notation: 'compact', maximumFractionDigits: 1 })
  const scales = {
    x: { ticks: { color: ink, maxRotation: 0, autoSkip: true }, grid: { display: false }, border: { color: grid } },
    y: {
      ticks: { color: ink, callback: (value: number | string) => compact.format(Number(value)) },
      grid: { color: grid },
      border: { display: false },
      beginAtZero: true,
    },
  }

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <ChartCard title={t('chart.incomeVsExpense')} testId="chart-monthly">
        {hasFlow ? (
          <Bar
            data={{
              labels,
              datasets: [
                { label: t('chart.income'), data: data.incomeByMonth.map(major), backgroundColor: income, borderRadius: 6, maxBarThickness: 28 },
                { label: t('chart.expense'), data: data.expenseByMonth.map(major), backgroundColor: expense, borderRadius: 6, maxBarThickness: 28 },
              ],
            }}
            options={{ responsive: true, maintainAspectRatio: false, plugins: { legend }, scales }}
          />
        ) : (
          <Empty label={t('chart.noData')} />
        )}
      </ChartCard>
      <ChartCard title={t('chart.byCategory')} testId="chart-category">
        {data.categories.length > 0 ? (
          <Doughnut
            data={{
              labels: data.categories.map((item) => item.label),
              datasets: [{ data: data.categories.map((item) => major(item.total)), backgroundColor: sliceColors(data.categories.length), borderColor: surface, borderWidth: 2, borderRadius: 4 }],
            }}
            options={{ responsive: true, maintainAspectRatio: false, plugins: { legend }, cutout: '68%' }}
          />
        ) : (
          <Empty label={t('chart.noData')} />
        )}
      </ChartCard>
      <ChartCard title={t('chart.trend')} testId="chart-trend">
        {data.trend.length > 0 ? (
          <Line
            data={{
              labels: data.trend.map((item) => item.date),
              datasets: [
                {
                  label: t('chart.expense'),
                  data: data.trend.map((item) => major(item.total)),
                  borderColor: expense,
                  backgroundColor: expense,
                  borderWidth: 2,
                  tension: 0.3,
                  pointRadius: 3,
                },
              ],
            }}
            options={{ responsive: true, maintainAspectRatio: false, plugins: { legend }, scales }}
          />
        ) : (
          <Empty label={t('chart.noData')} />
        )}
      </ChartCard>
      <ChartCard
        title={data.breakdownMode === 'group' ? t('chart.breakdownGroups') : t('chart.breakdown')}
        testId="chart-breakdown"
      >
        {data.breakdown.length > 0 ? (
          <Bar
            data={{
              labels: data.breakdown.map((item) => item.label),
              datasets: [{ label: t('chart.expense'), data: data.breakdown.map((item) => major(item.total)), backgroundColor: accent, borderRadius: 6, maxBarThickness: 40 }],
            }}
            options={{ responsive: true, maintainAspectRatio: false, plugins: { legend }, scales }}
          />
        ) : (
          <Empty label={t('chart.noData')} />
        )}
      </ChartCard>
    </div>
  )
}

function ChartCard({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  return (
    <section data-testid={testId} className="min-w-0 rounded-[20px] bg-card shadow-card p-5" aria-label={title}>
      <h2 className="mb-4 break-words font-display text-xl">{title}</h2>
      <div className="relative h-64 min-w-0">{children}</div>
    </section>
  )
}

function Empty({ label }: { label: string }) {
  return <p className="grid h-full place-items-center text-sm text-muted">{label}</p>
}
