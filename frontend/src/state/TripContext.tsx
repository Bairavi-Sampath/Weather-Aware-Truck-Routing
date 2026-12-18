import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'

import {
  planTrip,
  type PlanPlaceInput,
  type PlanResponse,
  type PlanRoute,
} from '../lib/api'
import { initialRouteId } from '../lib/mapDisplay'
import type { LivePosition } from '../lib/liveTracking'
import {
  defaultDepartureLocalValue,
  getBrowserTimeZone,
  validatePlanForm,
  type CheckpointInterval,
  type ExampleTrip,
  type PlanFormField,
} from '../lib/planForm'

export type PlanState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; data: PlanResponse }
  | { status: 'error'; error: unknown }

interface TripContextValue {
  origin: PlanPlaceInput | null
  destination: PlanPlaceInput | null
  departureLocal: string
  loadInput: string
  interval: CheckpointInterval
  fieldErrors: Partial<Record<PlanFormField, string>>
  planState: PlanState
  formExpanded: boolean
  selectedRouteId: string | null
  selectedHour: number
  timeZone: string
  loading: boolean
  planData: PlanResponse | null
  showSummary: boolean
  selectedRoute: PlanRoute | null
  trackingRouteId: string | null
  livePosition: LivePosition | null
  followLivePosition: boolean
  setOrigin: (place: PlanPlaceInput | null) => void
  setDestination: (place: PlanPlaceInput | null) => void
  setDepartureLocal: (value: string) => void
  setLoadInput: (value: string) => void
  setInterval: (value: CheckpointInterval) => void
  setFormExpanded: (value: boolean) => void
  setSelectedRouteId: (routeId: string | null) => void
  setSelectedHour: (hour: number) => void
  startTracking: (routeId: string) => void
  stopTracking: () => void
  setLivePosition: (position: LivePosition | null) => void
  setFollowLivePosition: (follow: boolean) => void
  clearFieldError: (field: PlanFormField) => void
  handleOriginSelect: (place: PlanPlaceInput | null) => void
  handleDestinationSelect: (place: PlanPlaceInput | null) => void
  applyExampleTrip: (trip: ExampleTrip) => void
  runPlan: () => void
  handleSubmit: (event: FormEvent<HTMLFormElement>) => void
}

const TripContext = createContext<TripContextValue | null>(null)

export function useTripState(): TripContextValue {
  const value = useContext(TripContext)
  if (!value) {
    throw new Error('useTripState must be used inside TripStateProvider.')
  }
  return value
}

export function TripStateProvider({ children }: { children: ReactNode }) {
  const [origin, setOrigin] = useState<PlanPlaceInput | null>(null)
  const [destination, setDestination] = useState<PlanPlaceInput | null>(null)
  const [departureLocal, setDepartureLocal] = useState(() =>
    defaultDepartureLocalValue(),
  )
  const [loadInput, setLoadInput] = useState('')
  const [interval, setInterval] = useState<CheckpointInterval>(25)
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<PlanFormField, string>>
  >({})
  const [planState, setPlanState] = useState<PlanState>({ status: 'idle' })
  const [formExpanded, setFormExpanded] = useState(true)
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null)
  const [selectedHour, setSelectedHour] = useState(0)
  const [trackingRouteId, setTrackingRouteId] = useState<string | null>(null)
  const [livePosition, setLivePosition] = useState<LivePosition | null>(null)
  const [followLivePosition, setFollowLivePosition] = useState(true)
  const [timeZone] = useState(getBrowserTimeZone)
  const requestRef = useRef<AbortController | null>(null)

  useEffect(() => {
    return () => requestRef.current?.abort()
  }, [])

  const loading = planState.status === 'loading'
  const planData = planState.status === 'success' ? planState.data : null
  const showSummary = planState.status === 'success' && !formExpanded
  const selectedRoute = planData
    ? (planData.routes.find(
        (route) => route.route_id === selectedRouteId,
      ) ??
      planData.routes.find(
        (route) => route.route_id === planData.recommended_route_id,
      ) ??
      planData.routes[0] ??
      null)
    : null

  const clearFieldError = (field: PlanFormField) => {
    setFieldErrors((current) => {
      if (!(field in current)) return current
      const next = { ...current }
      delete next[field]
      return next
    })
  }

  const handleOriginSelect = (place: PlanPlaceInput | null) => {
    setOrigin(place)
    setFieldErrors((current) => {
      const next = { ...current }
      delete next.origin
      delete next.destination
      return next
    })
  }

  const handleDestinationSelect = (place: PlanPlaceInput | null) => {
    setDestination(place)
    clearFieldError('destination')
  }

  const applyExampleTrip = (trip: ExampleTrip) => {
    setOrigin(trip.origin)
    setDestination(trip.destination)
    setDepartureLocal(defaultDepartureLocalValue())
    setLoadInput(trip.loadInput)
    setInterval(trip.interval)
    setFieldErrors({})
    setFormExpanded(true)
  }

  const runPlan = () => {
    const validation = validatePlanForm({
      origin,
      destination,
      departureLocal,
      loadInput,
      interval,
    })
    setFieldErrors(validation.errors)
    if (!validation.request) return

    requestRef.current?.abort()
    const controller = new AbortController()
    requestRef.current = controller
    setFormExpanded(true)
    setTrackingRouteId(null)
    setLivePosition(null)
    setPlanState({ status: 'loading' })

    planTrip(validation.request, controller.signal)
      .then((data) => {
        if (requestRef.current !== controller) return
        setSelectedRouteId(
          initialRouteId(data.routes, data.recommended_route_id),
        )
        setSelectedHour(0)
        setPlanState({ status: 'success', data })
        setFormExpanded(false)
      })
      .catch((error: unknown) => {
        if (requestRef.current !== controller) return
        if (error instanceof Error && error.name === 'AbortError') return
        setPlanState({ status: 'error', error })
        setFormExpanded(true)
      })
  }

  const startTracking = (routeId: string) => {
    setSelectedRouteId(routeId)
    setTrackingRouteId(routeId)
  }

  const stopTracking = () => {
    setTrackingRouteId(null)
    setLivePosition(null)
  }

  const handleSelectRoute = (routeId: string | null) => {
    setSelectedRouteId(routeId)
    if (trackingRouteId && routeId !== trackingRouteId) {
      setTrackingRouteId(null)
      setLivePosition(null)
    }
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    runPlan()
  }

  return (
    <TripContext.Provider
      value={{
        origin,
        destination,
        departureLocal,
        loadInput,
        interval,
        fieldErrors,
        planState,
        formExpanded,
        selectedRouteId,
        selectedHour,
        timeZone,
        loading,
        planData,
        showSummary,
        selectedRoute,
        trackingRouteId,
        livePosition,
        followLivePosition,
        setOrigin,
        setDestination,
        setDepartureLocal,
        setLoadInput,
        setInterval,
        setFormExpanded,
        setSelectedRouteId: handleSelectRoute,
        setSelectedHour,
        startTracking,
        stopTracking,
        setLivePosition,
        setFollowLivePosition,
        clearFieldError,
        handleOriginSelect,
        handleDestinationSelect,
        applyExampleTrip,
        runPlan,
        handleSubmit,
      }}
    >
      {children}
    </TripContext.Provider>
  )
}
