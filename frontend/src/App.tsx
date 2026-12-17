import { AppHeader } from './components/AppHeader'
import { useHashRoute } from './lib/hashRoute'
import { useTheme } from './lib/theme'
import { HomePage } from './pages/HomePage'
import { RoutingGuidePage } from './pages/RoutingGuidePage'
import { TripPlannerPage } from './pages/TripPlannerPage'
import { WeatherDetailsPage } from './pages/WeatherDetailsPage'
import { TripStateProvider } from './state/TripContext'

function AppShell() {
  const page = useHashRoute()
  const { preference: themePreference, setPreference: setThemePreference } =
    useTheme()

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground lg:h-screen lg:overflow-hidden">
      <AppHeader
        page={page}
        themePreference={themePreference}
        onThemeChange={setThemePreference}
      />
      <div className="flex min-h-0 flex-1 flex-col">
        {page === 'home' && <HomePage />}
        {page === 'planner' && <TripPlannerPage />}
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
