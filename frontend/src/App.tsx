import { AppSidebar } from './components/AppSidebar'
import { useHashRoute } from './lib/hashRoute'
import { useTheme } from './lib/theme'
import { DashboardPage } from './pages/DashboardPage'
import { RoutingGuidePage } from './pages/RoutingGuidePage'
import { WeatherDetailsPage } from './pages/WeatherDetailsPage'
import { TripStateProvider } from './state/TripContext'

function AppShell() {
  const page = useHashRoute()
  const { preference: themePreference, setPreference: setThemePreference } =
    useTheme()

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground lg:h-screen lg:flex-row lg:overflow-hidden">
      <AppSidebar
        page={page}
        themePreference={themePreference}
        onThemeChange={setThemePreference}
      />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {page === 'dashboard' && <DashboardPage />}
        {page === 'weather' && <WeatherDetailsPage />}
        {page === 'guide' && <RoutingGuidePage />}
      </div>
    </div>
  )
}

export default function App() {
  return (
    <TripStateProvider>
      <AppShell />
    </TripStateProvider>
  )
}
