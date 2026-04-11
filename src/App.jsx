import { useEffect, useState } from 'react'
import { api } from './api'
import { useCameraCapture } from './useCameraCapture'
import { useHashRoute } from './useHashRoute'
import './App.css'

const SESSION_STORAGE_KEY = 'examspot.session'
const ALLOCATION_STORAGE_KEY = 'examspot.allocation'
const DEFAULT_EXAM_NAME = 'Mid Semester Examination'
const REPORT_FILTER_DEFAULTS = {
  examName: DEFAULT_EXAM_NAME,
  department: 'All Departments',
  date: '',
}
const DEPARTMENT_OPTIONS = [
  'Computer Science',
  'Information Technology',
  'Electronics',
  'Mechanical',
  'Civil',
  'MBA',
]
const YEAR_OPTIONS = ['1st Year', '2nd Year', '3rd Year', '4th Year']
const ADMIN_PROTECTED_ROUTES = new Set(['/admin/dashboard', '/admin/reports', '/admin/register', '/admin/scanner'])

function readStoredJson(key) {
  if (typeof window === 'undefined') {
    return null
  }

  try {
    const rawValue = window.localStorage.getItem(key)
    return rawValue ? JSON.parse(rawValue) : null
  } catch {
    return null
  }
}

function persistStoredJson(key, value) {
  if (typeof window === 'undefined') {
    return
  }

  if (value === null || value === undefined) {
    window.localStorage.removeItem(key)
    return
  }

  window.localStorage.setItem(key, JSON.stringify(value))
}

function formatDateTime(value) {
  if (!value) {
    return '--'
  }

  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

function escapeCsvCell(value) {
  return `"${String(value ?? '').replaceAll('"', '""')}"`
}

function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType })
  const objectUrl = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = objectUrl
  link.download = filename
  link.click()
  URL.revokeObjectURL(objectUrl)
}

function downloadCsv(filename, rows) {
  if (!rows.length) {
    return
  }

  const headers = Object.keys(rows[0])
  const csvContent = [
    headers.join(','),
    ...rows.map((row) => headers.map((key) => escapeCsvCell(row[key])).join(',')),
  ].join('\n')

  downloadFile(filename, csvContent, 'text/csv;charset=utf-8')
}

function downloadHallTicket(user, allocation) {
  const content = [
    'Smart Exam Attendance System',
    'Hall Ticket',
    '',
    `Name: ${user.fullName}`,
    `Roll Number: ${user.rollNumber}`,
    `Department: ${user.department}`,
    `Year: ${user.year}`,
    `Exam: ${allocation.examName}`,
    `Room Number: ${allocation.roomNumber}`,
    `Seat Number: ${allocation.seatNumber}`,
    `Attendance Status: ${allocation.status}`,
    `Generated At: ${formatDateTime(new Date().toISOString())}`,
  ].join('\n')

  downloadFile(
    `hall-ticket-${user.rollNumber}.txt`,
    content,
    'text/plain;charset=utf-8',
  )
}

function jumpToSection(sectionId) {
  document.getElementById(sectionId)?.scrollIntoView({
    behavior: 'smooth',
    block: 'start',
  })
}

function App() {
  const [route, navigate] = useHashRoute()
  const [session, setSession] = useState(() => readStoredJson(SESSION_STORAGE_KEY))
  const [allocation, setAllocation] = useState(() =>
    readStoredJson(ALLOCATION_STORAGE_KEY),
  )
  const [bootstrapping, setBootstrapping] = useState(() =>
    Boolean(readStoredJson(SESSION_STORAGE_KEY)),
  )
  const [notice, setNotice] = useState(null)
  const [dashboardData, setDashboardData] = useState(null)
  const [dashboardLoading, setDashboardLoading] = useState(false)
  const [reports, setReports] = useState([])
  const [reportsLoading, setReportsLoading] = useState(false)

  useEffect(() => {
    if (!notice) {
      return undefined
    }

    const timer = window.setTimeout(() => {
      setNotice(null)
    }, 4200)

    return () => {
      window.clearTimeout(timer)
    }
  }, [notice])

  useEffect(() => {
    persistStoredJson(SESSION_STORAGE_KEY, session)
  }, [session])

  useEffect(() => {
    persistStoredJson(ALLOCATION_STORAGE_KEY, allocation)
  }, [allocation])

  useEffect(() => {
    const storedSession = readStoredJson(SESSION_STORAGE_KEY)

    if (!storedSession?.token) {
      setBootstrapping(false)
      return undefined
    }

    let ignore = false

    api
      .getSession(storedSession.token)
      .then((response) => {
        if (ignore) {
          return
        }

        setSession(response.session)
        setAllocation(response.allocation ?? null)
      })
      .catch((error) => {
        if (ignore) {
          return
        }

        setSession(null)
        setAllocation(null)
        setNotice({ type: 'error', message: error.message })
      })
      .finally(() => {
        if (!ignore) {
          setBootstrapping(false)
        }
      })

    return () => {
      ignore = true
    }
  }, [])

  useEffect(() => {
    if (bootstrapping) {
      return
    }

    if (ADMIN_PROTECTED_ROUTES.has(route) && session?.role !== 'admin') {
      navigate('/admin/login')
    }
  }, [bootstrapping, navigate, route, session])

  useEffect(() => {
    if (route !== '/admin/dashboard' || session?.role !== 'admin') {
      return undefined
    }

    let ignore = false
    setDashboardLoading(true)

    api
      .getDashboard(session.token)
      .then((response) => {
        if (!ignore) {
          setDashboardData(response)
        }
      })
      .catch((error) => {
        if (!ignore) {
          setNotice({ type: 'error', message: error.message })
        }
      })
      .finally(() => {
        if (!ignore) {
          setDashboardLoading(false)
        }
      })

    return () => {
      ignore = true
    }
  }, [route, session])

  useEffect(() => {
    if (route !== '/admin/reports' || session?.role !== 'admin') {
      return undefined
    }

    let ignore = false
    setReportsLoading(true)

    api
      .getReports(session.token, REPORT_FILTER_DEFAULTS)
      .then((response) => {
        if (!ignore) {
          setReports(response.reports)
        }
      })
      .catch((error) => {
        if (!ignore) {
          setNotice({ type: 'error', message: error.message })
        }
      })
      .finally(() => {
        if (!ignore) {
          setReportsLoading(false)
        }
      })

    return () => {
      ignore = true
    }
  }, [route, session])

  async function handleStudentRegister(payload) {
    if (!session?.token) throw new Error('Admin session missing.')
    await api.registerStudent(session.token, payload)
    
    setNotice({
      type: 'success',
      message: 'Student registered successfully in the system.',
    })
    navigate('/admin/dashboard')
  }

  async function handleAdminLogin(payload) {
    const response = await api.loginAdmin(payload)
    setSession(response.session)
    setAllocation(null)
    setNotice({
      type: 'success',
      message: 'Admin authenticated. Dashboard ready.',
    })
    navigate('/admin/dashboard')
  }

  async function handleFaceScan(scanImage) {
    if (!session?.token) {
      throw new Error('Admin session missing.')
    }

    const response = await api.markAttendance(session.token, { scanImage })
    return response
  }

  async function handleLoadReports(filters) {
    if (!session?.token) {
      return
    }

    setReportsLoading(true)

    try {
      const response = await api.getReports(session.token, filters)
      setReports(response.reports)
    } catch (error) {
      setNotice({ type: 'error', message: error.message })
    } finally {
      setReportsLoading(false)
    }
  }

  async function handleDeleteAttendance(rollNumber) {
    if (!session?.token) return
    if (!window.confirm(`Are you sure you want to revoke attendance for Roll Number: ${rollNumber}?`)) return
    
    try {
      setDashboardLoading(true)
      const response = await api.deleteAttendance(session.token, rollNumber)
      setNotice({ type: 'success', message: response.message })

      // Refresh Dashboard
      const freshDashboard = await api.getDashboard(session.token)
      setDashboardData(freshDashboard)
    } catch (error) {
      setNotice({ type: 'error', message: error.message })
    } finally {
      setDashboardLoading(false)
    }
  }

  async function handleLogout(nextRoute = '/') {
    const activeToken = session?.token

    setSession(null)
    setAllocation(null)
    setDashboardData(null)
    setReports([])
    navigate(nextRoute)

    if (activeToken) {
      try {
        await api.logout(activeToken)
      } catch {
        // Local session state is already cleared.
      }
    }
  }

  let page

  if (bootstrapping) {
    page = <LoadingScreen />
  } else {
    switch (route) {
      case '/':
      case '/admin/login':
        if (session && session.role === 'admin') {
          setTimeout(() => navigate('/admin/dashboard'), 0)
        } else {
          page = <AdminLoginPage onSubmit={handleAdminLogin} />
        }
        break
      case '/admin/register':
        page = <AdminRegistrationPage navigate={navigate} onSubmit={handleStudentRegister} session={session} onLogout={handleLogout} />
        break
      case '/admin/scanner':
        page = (
          <AdminScannerPage
            navigate={navigate}
            onLogout={handleLogout}
            onScan={handleFaceScan}
            session={session}
            setNotice={setNotice}
          />
        )
        break
      case '/admin/dashboard':
        page = (
          <AdminDashboardPage
            dashboardData={dashboardData}
            loading={dashboardLoading}
            navigate={navigate}
            onLogout={handleLogout}
            onDeleteAttendance={handleDeleteAttendance}
            session={session}
          />
        )
        break
      case '/admin/reports':
        page = (
          <AttendanceReportsPage
            loading={reportsLoading}
            navigate={navigate}
            onLoadReports={handleLoadReports}
            onLogout={handleLogout}
            reports={reports}
            session={session}
          />
        )
        break
      default:
        page = <NotFoundPage navigate={navigate} />
    }
  }

  return (
    <div className="app-shell">
      <div className="ambient ambient-one"></div>
      <div className="ambient ambient-two"></div>
      <div className="ambient-grid"></div>
      <NoticeToast notice={notice} />
      {page}
    </div>
  )
}

function LoadingScreen() {
  return (
    <main className="page-shell loading-shell">
      <div className="panel loading-card">
        <BrandLockup />
        <h1>Connecting Smart Exam Attendance System</h1>
        <p>Checking saved sessions and preparing the exam portal.</p>
        <div className="loading-bar">
          <span></span>
        </div>
      </div>
    </main>
  )
}

function NoticeToast({ notice }) {
  if (!notice) {
    return null
  }

  return (
    <div className={`notice-toast ${notice.type}`}>
      <span className="notice-indicator"></span>
      <div>
        <strong>{notice.type === 'error' ? 'Action failed' : 'Updated'}</strong>
        <p>{notice.message}</p>
      </div>
    </div>
  )
}

function BrandLockup() {
  return (
    <div className="brand-lockup">
      <div className="brand-mark">
        <span>SE</span>
      </div>
      <div>
        <p className="eyebrow">University Portal</p>
        <h2>Smart Exam Attendance System</h2>
      </div>
    </div>
  )
}

function LandingPage({ allocation, navigate, session }) {
  const studentDestination =
    session?.role === 'student'
      ? allocation
        ? '/student/result'
        : '/student/scan'
      : '/student/login'
  const studentActionLabel =
    session?.role === 'student'
      ? allocation
        ? 'View Entry Pass'
        : 'Continue Scan'
      : 'Student Login'
  const adminActionLabel =
    session?.role === 'admin' ? 'Open Dashboard' : 'Admin Login'

  return (
    <main className="page-shell landing-shell">
      <header className="panel topbar">
        <BrandLockup />
        <div className="topbar-actions">
          <button className="button secondary" onClick={() => navigate(studentDestination)}>
            {studentActionLabel}
          </button>
          <button
            className="button"
            onClick={() =>
              navigate(session?.role === 'admin' ? '/admin/dashboard' : '/admin/login')
            }
          >
            {adminActionLabel}
          </button>
        </div>
      </header>

      <section className="landing-grid">
        <div className="panel hero-panel">
          <p className="eyebrow">AI Powered Exam Attendance</p>
          <h1>Login, scan face, and walk directly to the right seat.</h1>
          <p className="hero-copy">
            Students authenticate once, complete a live scan, and receive room
            and seat details instantly. Admins track registrations, face data,
            attendance records, and reports from one connected portal.
          </p>
          <div className="hero-actions">
            <button className="button" onClick={() => navigate(studentDestination)}>
              {studentActionLabel}
            </button>
            <button className="button secondary" onClick={() => navigate('/student/register')}>
              Register Student
            </button>
          </div>
          <div className="hero-stats">
            <div className="mini-stat">
              <span>Flow</span>
              <strong>Login → Scan → Seat</strong>
            </div>
            <div className="mini-stat">
              <span>Storage</span>
              <strong>MySQL Auth + Attendance</strong>
            </div>
            <div className="mini-stat">
              <span>Access</span>
              <strong>Student + Admin Roles</strong>
            </div>
          </div>
        </div>

        <div className="panel visual-panel">
          <div className="scan-illustration">
            <div className="scan-ring ring-one"></div>
            <div className="scan-ring ring-two"></div>
            <div className="scan-screen">
              <div className="scan-screen-header">
                <span className="status-dot"></span>
                Live recognition checkpoint
              </div>
              <div className="scan-avatar">
                <div className="scan-frame">
                  <div className="scan-sweep"></div>
                </div>
              </div>
              <div className="scan-steps">
                <div>
                  <span>01</span>
                  Student login
                </div>
                <div>
                  <span>02</span>
                  Face scan
                </div>
                <div>
                  <span>03</span>
                  Room and seat issued
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="feature-grid">
        <article className="panel feature-card">
          <span className="feature-icon">01</span>
          <h3>Face Recognition Attendance</h3>
          <p>
            Capture and verify student presence in a guided camera interface with
            clear scanning feedback.
          </p>
        </article>
        <article className="panel feature-card">
          <span className="feature-icon">02</span>
          <h3>Automatic Room Allocation</h3>
          <p>
            Generate room and seat assignments instantly when the attendance scan
            is marked successfully.
          </p>
        </article>
        <article className="panel feature-card">
          <span className="feature-icon">03</span>
          <h3>Hassle-Free Exam Entry</h3>
          <p>
            Reduce manual queues with a direct student flow and a dedicated admin
            monitoring dashboard.
          </p>
        </article>
      </section>

      <footer className="panel footer-bar">
        <span>College Name</span>
        <span>Project Team</span>
        <span>{new Date().getFullYear()}</span>
      </footer>
    </main>
  )
}

function AuthFrame({
  accentLabel,
  backAction,
  children,
  description,
  highlights,
  title,
}) {
  return (
    <main className="page-shell auth-shell">
      <button className="inline-link" onClick={backAction}>
        ← Back
      </button>
      <section className="auth-grid">
        <aside className="panel auth-aside">
          <BrandLockup />
          <p className="eyebrow">{accentLabel}</p>
          <h1>{title}</h1>
          <p className="support-copy">{description}</p>
          <div className="highlight-list">
            {highlights.map((highlight) => (
              <div className="highlight-item" key={highlight}>
                <span className="highlight-dot"></span>
                <p>{highlight}</p>
              </div>
            ))}
          </div>
        </aside>
        <section className="panel auth-card">{children}</section>
      </section>
    </main>
  )
}

function StudentRegistrationPage({ navigate, onSubmit }) {
  const {
    cameraError,
    cameraState,
    captureFrame,
    capturedImage,
    resetCapture,
    startCamera,
    videoRef,
  } = useCameraCapture()
  const [form, setForm] = useState({
    fullName: '',
    rollNumber: '',
    department: DEPARTMENT_OPTIONS[0],
    year: YEAR_OPTIONS[0],
    email: '',
    password: '',
  })
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')

    if (!capturedImage) {
      setError('Capture a face image before creating the student account.')
      return
    }

    setPending(true)

    try {
      await onSubmit({ ...form, faceImage: capturedImage })
    } catch (submitError) {
      setError(submitError.message)
    } finally {
      setPending(false)
    }
  }

  return (
    <AuthFrame
      accentLabel="Student Registration"
      backAction={() => navigate('/')}
      description="Register a student profile, capture a face image, and store the full record in MySQL so the student can move directly into the scan flow."
      highlights={[
        'Centered registration card with glassmorphism treatment',
        'Live webcam preview and face image capture controls',
        'MySQL-backed signup with immediate login into scan mode',
      ]}
      title="Create student access"
    >
      <form className="stack-lg" onSubmit={handleSubmit}>
        <div className="form-grid">
          <Field
            label="Full Name"
            name="fullName"
            onChange={setForm}
            placeholder="Enter full name"
            value={form.fullName}
          />
          <Field
            label="Roll Number"
            name="rollNumber"
            onChange={setForm}
            placeholder="Enter roll number"
            value={form.rollNumber}
          />
          <Field
            label="Department"
            name="department"
            onChange={setForm}
            options={DEPARTMENT_OPTIONS}
            value={form.department}
          />
          <Field
            label="Year"
            name="year"
            onChange={setForm}
            options={YEAR_OPTIONS}
            value={form.year}
          />
          <Field
            label="Email"
            name="email"
            onChange={setForm}
            placeholder="student@college.edu"
            type="email"
            value={form.email}
          />
          <Field
            label="Password"
            name="password"
            onChange={setForm}
            placeholder="Create password"
            type="password"
            value={form.password}
          />
        </div>

        <div className="camera-card">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Face Capture</p>
              <h3>Webcam registration</h3>
            </div>
            <span className={`pill ${cameraState === 'live' ? 'success' : 'neutral'}`}>
              {cameraState === 'live' ? 'Camera Active' : 'Ready'}
            </span>
          </div>
          <CameraViewport
            cameraState={cameraState}
            capturedImage={capturedImage}
            videoRef={videoRef}
          />
          <div className="camera-actions">
            <button
              className="button secondary"
              onClick={() => {
                startCamera()
              }}
              type="button"
            >
              Start Camera
            </button>
            <button
              className="button"
              onClick={() => {
                captureFrame()
              }}
              type="button"
            >
              Capture Face
            </button>
            <button
              className="button ghost"
              onClick={() => {
                resetCapture()
              }}
              type="button"
            >
              Retake Image
            </button>
          </div>
          <StatusMessage
            message={
              error ||
              cameraError ||
              (capturedImage
                ? 'Face preview captured and ready for registration.'
                : 'Start the camera and capture the student face image.')
            }
            tone={error || cameraError ? 'error' : 'neutral'}
          />
        </div>

        <div className="form-actions">
          <button className="button" disabled={pending} type="submit">
            {pending ? 'Registering...' : 'Register'}
          </button>
          <button
            className="button secondary"
            onClick={() => navigate('/student/login')}
            type="button"
          >
            Back to Login
          </button>
        </div>
      </form>
    </AuthFrame>
  )
}

function StudentLoginPage({ navigate, onSubmit }) {
  const [form, setForm] = useState({ identifier: '', password: '' })
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [helpVisible, setHelpVisible] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setPending(true)

    try {
      await onSubmit(form)
    } catch (submitError) {
      setError(submitError.message)
    } finally {
      setPending(false)
    }
  }

  return (
    <AuthFrame
      accentLabel="Student Login"
      backAction={() => navigate('/')}
      description="Students only need one clean path: authenticate, scan, and receive room plus seat assignment instantly."
      highlights={[
        'Roll number or email based login',
        'Direct redirect into live attendance scan',
        'No student dashboard in the flow',
      ]}
      title="Access the attendance scan"
    >
      <form className="stack-lg" onSubmit={handleSubmit}>
        <BrandLockup />
        <Field
          label="Roll Number or Email"
          name="identifier"
          onChange={setForm}
          placeholder="Enter roll number or email"
          value={form.identifier}
        />
        <Field
          label="Password"
          name="password"
          onChange={setForm}
          placeholder="Enter password"
          type="password"
          value={form.password}
        />
        <div className="row-between">
          <button
            className="inline-link"
            onClick={() => {
              setHelpVisible((visible) => !visible)
            }}
            type="button"
          >
            Forgot password?
          </button>
          <button
            className="inline-link"
            onClick={() => navigate('/student/register')}
            type="button"
          >
            New student? Register
          </button>
        </div>
        {helpVisible ? (
          <StatusMessage
            message="Password reset is handled by the exam office in this project flow."
            tone="neutral"
          />
        ) : null}
        {error ? <StatusMessage message={error} tone="error" /> : null}
        <div className="form-actions">
          <button className="button" disabled={pending} type="submit">
            {pending ? 'Signing in...' : 'Login'}
          </button>
          <button
            className="button secondary"
            onClick={() => navigate('/student/register')}
            type="button"
          >
            Register
          </button>
        </div>
      </form>
    </AuthFrame>
  )
}

function AdminLoginPage({ onSubmit }) {
  const [form, setForm] = useState({ email: '', password: '' })
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setPending(true)

    try {
      await onSubmit(form)
    } catch (submitError) {
      setError(submitError.message)
    } finally {
      setPending(false)
    }
  }

  return (
    <AuthFrame
      accentLabel="Admin Access"
      backAction={() => {}}
      description="The admin side manages registrations, room usage, attendance records, and exportable reports from a single dark-glass control panel."
      highlights={[
        'Seeded admin account stored in MySQL',
        'Real registration and attendance tables',
        'Dashboard plus reporting workflow',
      ]}
      title="Open the control dashboard"
    >
      <form className="stack-lg" onSubmit={handleSubmit}>
        <BrandLockup />
        <Field
          label="Admin Email"
          name="email"
          onChange={setForm}
          placeholder="admin@examspot.edu"
          type="email"
          value={form.email}
        />
        <Field
          label="Password"
          name="password"
          onChange={setForm}
          placeholder="Enter admin password"
          type="password"
          value={form.password}
        />
        <StatusMessage
          message="Default demo admin: admin@examspot.edu / Admin@123"
          tone="neutral"
        />
        {error ? <StatusMessage message={error} tone="error" /> : null}
        <div className="form-actions">
          <button className="button" disabled={pending} type="submit">
            {pending ? 'Opening dashboard...' : 'Admin Login'}
          </button>
        </div>
      </form>
    </AuthFrame>
  )
}

function StudentTopbar({ navigate, onLogout, session, subtitle, title }) {
  return (
    <header className="panel student-topbar">
      <div>
        <p className="eyebrow">Student Portal</p>
        <h1>{title}</h1>
        <p className="support-copy">{subtitle}</p>
      </div>
      <div className="topbar-actions">
        <div className="identity-chip">
          <strong>{session?.user?.fullName}</strong>
          <span>{session?.user?.rollNumber}</span>
        </div>
        <button className="button secondary" onClick={() => navigate('/')}>
          Home
        </button>
        <button className="button ghost" onClick={() => onLogout('/student/login')}>
          Logout
        </button>
      </div>
    </header>
  )
}

function FaceScanPage({ allocation, navigate, onLogout, onScan, session }) {
  const {
    cameraError,
    cameraState,
    captureFrame,
    capturedImage,
    resetCapture,
    startCamera,
    videoRef,
  } = useCameraCapture()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  const statusText = pending
    ? 'Verifying identity...'
    : error || cameraError
      ? error || cameraError
      : capturedImage
        ? 'Live frame captured. Review and scan face now.'
        : 'Align your face with the camera.'

  async function handleScan() {
    setError('')
    let snapshot = capturedImage

    if (!snapshot) {
      snapshot = captureFrame()
    }

    if (!snapshot) {
      return
    }

    setPending(true)

    try {
      await onScan(snapshot)
    } catch (scanError) {
      setError(scanError.message)
    } finally {
      setPending(false)
    }
  }

  return (
    <main className="page-shell student-shell">
      <StudentTopbar
        navigate={navigate}
        onLogout={onLogout}
        session={session}
        subtitle="Use the live camera once to mark attendance and unlock your exam entry details."
        title="Face Scan Attendance"
      />

      <section className="student-grid">
        <div className="panel scan-panel">
          <div className="section-heading">
            <div>
              <p className="eyebrow">AI Scanning Interface</p>
              <h3>Live webcam verification</h3>
            </div>
            <span className={`pill ${pending ? 'warning' : 'neutral'}`}>
              {pending ? 'Scanning' : 'Ready'}
            </span>
          </div>
          <CameraViewport
            cameraState={cameraState}
            capturedImage={capturedImage}
            scanning={pending}
            videoRef={videoRef}
          />
          <StatusMessage
            message={statusText}
            tone={error || cameraError ? 'error' : pending ? 'warning' : 'neutral'}
          />
          <div className="camera-actions">
            <button
              className="button secondary"
              onClick={() => {
                startCamera()
              }}
              type="button"
            >
              Start Camera
            </button>
            <button
              className="button"
              disabled={pending}
              onClick={handleScan}
              type="button"
            >
              {pending ? 'Scanning...' : 'Scan Face'}
            </button>
            <button
              className="button ghost"
              onClick={() => {
                resetCapture()
              }}
              type="button"
            >
              Reset Frame
            </button>
          </div>
        </div>

        <div className="panel guide-panel">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Attendance Status</p>
              <h3>Student exam checkpoint</h3>
            </div>
            <span className={`pill ${allocation ? 'success' : 'neutral'}`}>
              {allocation ? 'Already Marked' : 'Pending'}
            </span>
          </div>
          <div className="info-stack">
            <InfoRow label="Student Name" value={session?.user?.fullName} />
            <InfoRow label="Roll Number" value={session?.user?.rollNumber} />
            <InfoRow label="Department" value={session?.user?.department} />
            <InfoRow label="Exam" value={allocation?.examName ?? DEFAULT_EXAM_NAME} />
          </div>
          {allocation ? (
            <div className="status-card success-card">
              <h4>Attendance already marked</h4>
              <p>
                This student already has a confirmed room and seat assignment for
                the current exam session.
              </p>
              <button className="button" onClick={() => navigate('/student/result')}>
                Open Room &amp; Seat
              </button>
            </div>
          ) : (
            <div className="status-card">
              <h4>Scan instructions</h4>
              <p>
                Keep your face centered inside the animated frame, then submit
                the live scan to confirm attendance.
              </p>
            </div>
          )}
        </div>
      </section>
    </main>
  )
}

function RoomAllocationPage({ allocation, navigate, onLogout, session }) {
  const [confirmed, setConfirmed] = useState(false)

  if (!allocation) {
    return (
      <main className="page-shell student-shell">
        <StudentTopbar
          navigate={navigate}
          onLogout={onLogout}
          session={session}
          subtitle="No room allocation was found yet for this student session."
          title="Exam Entry Confirmation"
        />
        <section className="panel empty-state">
          <h3>Attendance is not marked yet</h3>
          <p>Complete the face scan first to generate room and seat details.</p>
          <button className="button" onClick={() => navigate('/student/scan')}>
            Go to Face Scan
          </button>
        </section>
      </main>
    )
  }

  return (
    <main className="page-shell student-shell">
      <StudentTopbar
        navigate={navigate}
        onLogout={onLogout}
        session={session}
        subtitle="Your attendance has been recorded. Use these details to enter the exam hall."
        title="Exam Entry Confirmation"
      />

      <section className="student-grid">
        <div className="panel result-card">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Exam Entry Confirmation</p>
              <h3>Student exam pass</h3>
            </div>
            <span className="pill success glow">Attendance Marked</span>
          </div>
          <div className="info-stack">
            <InfoRow label="Name" value={session?.user?.fullName} />
            <InfoRow label="Roll Number" value={session?.user?.rollNumber} />
            <InfoRow label="Department" value={session?.user?.department} />
            <InfoRow label="Exam" value={allocation.examName} />
            <InfoRow label="Marked At" value={formatDateTime(allocation.markedAt)} />
          </div>
          <div className="seat-highlight">
            <div>
              <span>Room Number</span>
              <strong>{allocation.roomNumber}</strong>
            </div>
            <div>
              <span>Seat Number</span>
              <strong>{allocation.seatNumber}</strong>
            </div>
          </div>
          <div className="form-actions">
            <button
              className="button"
              onClick={() => downloadHallTicket(session.user, allocation)}
            >
              Download Hall Ticket
            </button>
            <button
              className="button secondary"
              onClick={() => {
                setConfirmed(true)
              }}
            >
              Proceed to Exam Hall
            </button>
          </div>
          {confirmed ? (
            <StatusMessage
              message={`Proceed to Room ${allocation.roomNumber}, Seat ${allocation.seatNumber}.`}
              tone="success"
            />
          ) : null}
        </div>

        <div className="panel guide-panel">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Entry Snapshot</p>
              <h3>Exam hall readiness</h3>
            </div>
            <span className="pill success">Cleared</span>
          </div>
          <div className="hall-illustration">
            <div className="hall-grid">
              {Array.from({ length: 40 }).map((_, index) => (
                <span
                  className={index + 1 === allocation.seatNumber ? 'selected-seat' : ''}
                  key={`seat-${index}`}
                ></span>
              ))}
            </div>
          </div>
          <p className="support-copy">
            Show the hall ticket if requested and move directly to the assigned
            position without manual verification.
          </p>
        </div>
      </section>
    </main>
  )
}

function AdminLayout({ children, currentRoute, navigate, onLogout, session, subtitle, title }) {
  const navItems = [
    { label: 'Dashboard', route: '/admin/dashboard' },
    { label: 'Take Attendance', route: '/admin/scanner' },
    { label: 'Add Student', route: '/admin/register' },
    { label: 'Rooms', section: 'rooms-section' },
    { label: 'Reports', route: '/admin/reports' },
  ]

  return (
    <main className="page-shell admin-shell">
      <aside className="panel admin-sidebar">
        <BrandLockup />
        <div className="sidebar-nav">
          {navItems.map((item) => (
            <button
              className={`sidebar-link ${
                item.route === currentRoute ? 'active' : ''
              }`}
              key={item.label}
              onClick={() => {
                if (item.route) {
                  navigate(item.route)
                  return
                }

                if (currentRoute === '/admin/dashboard') {
                  jumpToSection(item.section)
                  return
                }

                navigate('/admin/dashboard')
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="sidebar-footer">
          <div className="identity-chip stacked">
            <strong>{session?.user?.name}</strong>
            <span>{session?.user?.email}</span>
          </div>
          <button className="button ghost" onClick={() => onLogout('/admin/login')}>
            Logout
          </button>
        </div>
      </aside>

      <section className="admin-content">
        <header className="panel admin-header">
          <div>
            <p className="eyebrow">Admin Dashboard</p>
            <h1>{title}</h1>
            <p className="support-copy">{subtitle}</p>
          </div>
          <button className="button secondary" onClick={() => navigate('/')}>
            Back to Landing
          </button>
        </header>
        {children}
      </section>
    </main>
  )
}

function AdminDashboardPage({ dashboardData, loading, navigate, onLogout, onDeleteAttendance, session }) {
  const data = dashboardData ?? {
    stats: {
      totalStudents: 0,
      attendanceToday: 0,
      roomsAvailable: 0,
      seatsAllocated: 0,
    },
    faceData: {
      registeredStudents: 0,
      pendingFaceRegistrations: 0,
    },
    students: [],
    attendance: [],
    rooms: [],
  }

  const attendanceExportRows = data.attendance.map((entry) => ({
    rollNumber: entry.rollNumber,
    studentName: entry.studentName,
    roomNumber: entry.roomNumber,
    seatNumber: entry.seatNumber,
    status: entry.status,
    markedAt: formatDateTime(entry.markedAt),
  }))

  return (
    <AdminLayout
      currentRoute="/admin/dashboard"
      navigate={navigate}
      onLogout={onLogout}
      session={session}
      subtitle="Monitor student onboarding, face data, room capacity, and live attendance from one place."
      title="System overview"
    >
      <section className="stats-grid">
        <StatCard label="Total Students" value={data.stats.totalStudents} />
        <StatCard label="Attendance Today" value={data.stats.attendanceToday} />
        <StatCard label="Rooms Available" value={data.stats.roomsAvailable} />
        <StatCard label="Seats Allocated" value={data.stats.seatsAllocated} />
      </section>

      <section className="panel quick-actions">
        <button className="button" onClick={() => navigate('/admin/scanner')}>
          Take Live Attendance
        </button>
        <button className="button secondary" onClick={() => navigate('/admin/register')}>
          Add New Student
        </button>
        <button
          className="button ghost"
          onClick={() => downloadCsv('attendance-dashboard.csv', attendanceExportRows)}
        >
          Export Attendance CSV
        </button>
      </section>

      <section className="admin-section-grid">
        <div className="panel table-panel" id="students-section">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Students</p>
              <h3>Student list</h3>
            </div>
            <span className="pill neutral">
              {loading ? 'Loading...' : `${data.students.length} shown`}
            </span>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Roll No</th>
                  <th>Department</th>
                  <th>Registered Face</th>
                </tr>
              </thead>
              <tbody>
                {data.students.length ? (
                  data.students.map((student) => (
                    <tr key={student.rollNumber}>
                      <td>{student.fullName}</td>
                      <td>{student.rollNumber}</td>
                      <td>{student.department}</td>
                      <td>
                        <span
                          className={`pill ${
                            student.registeredFace ? 'success' : 'neutral'
                          }`}
                        >
                          {student.registeredFace ? 'Captured' : 'Missing'}
                        </span>
                      </td>
                    </tr>
                  ))
                ) : (
                  <EmptyTableRow colSpan={4} label="No student records yet." />
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel table-panel" id="attendance-section">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Attendance Records</p>
              <h3>Recent attendance</h3>
            </div>
            <span className="pill neutral">
              {loading ? 'Updating...' : `${data.attendance.length} shown`}
            </span>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Roll Number</th>
                  <th>Name</th>
                  <th>Room</th>
                  <th>Seat</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.attendance.length ? (
                  data.attendance.map((entry) => (
                    <tr key={`${entry.rollNumber}-${entry.markedAt}`}>
                      <td>{entry.rollNumber}</td>
                      <td>{entry.studentName}</td>
                      <td>{entry.roomNumber}</td>
                      <td>{entry.seatNumber}</td>
                      <td>
                        <span className="pill success">{entry.status}</span>
                      </td>
                      <td>
                        <button
                          className="button ghost"
                          style={{ padding: '0.25rem 0.5rem', minHeight: 'auto', fontSize: '0.75rem', borderColor: 'var(--red)', color: 'var(--red)' }}
                          onClick={() => onDeleteAttendance(entry.rollNumber)}
                          type="button"
                        >
                          Revoke
                        </button>
                      </td>
                    </tr>
                  ))
                ) : (
                  <EmptyTableRow colSpan={6} label="Attendance records will appear here." />
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="admin-section-grid lower-grid">
        <div className="panel info-panel" id="face-section">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Face Data</p>
              <h3>Registration coverage</h3>
            </div>
          </div>
          <div className="dual-stat-grid">
            <StatCard
              compact
              label="Registered Faces"
              value={data.faceData.registeredStudents}
            />
            <StatCard
              compact
              label="Pending Face Data"
              value={data.faceData.pendingFaceRegistrations}
            />
          </div>
          <p className="support-copy">
            Face data is captured during student registration and stored alongside
            login credentials in MySQL.
          </p>
        </div>

        <div className="panel info-panel" id="rooms-section">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Rooms</p>
              <h3>Room allocation status</h3>
            </div>
          </div>
          <div className="room-grid">
            {data.rooms.length ? (
              data.rooms.map((room) => (
                <article className="room-card" key={room.roomNumber}>
                  <strong>{room.roomNumber}</strong>
                  <span>{room.occupiedSeats} occupied</span>
                  <span>{room.availableSeats} available</span>
                </article>
              ))
            ) : (
              <p className="support-copy">Room occupancy will appear after attendance scans.</p>
            )}
          </div>
        </div>
      </section>
    </AdminLayout>
  )
}

function AttendanceReportsPage({
  loading,
  navigate,
  onLoadReports,
  onLogout,
  reports,
  session,
}) {
  const [filters, setFilters] = useState(REPORT_FILTER_DEFAULTS)

  const reportExportRows = reports.map((entry) => ({
    examName: entry.examName,
    rollNumber: entry.rollNumber,
    studentName: entry.studentName,
    department: entry.department,
    roomNumber: entry.roomNumber,
    seatNumber: entry.seatNumber,
    attendanceStatus: entry.status,
    time: formatDateTime(entry.markedAt),
  }))

  async function handleSubmit(event) {
    event.preventDefault()
    await onLoadReports(filters)
  }

  return (
    <AdminLayout
      currentRoute="/admin/reports"
      navigate={navigate}
      onLogout={onLogout}
      session={session}
      subtitle="Filter attendance by exam name, department, and date, then export the results for review."
      title="Attendance Reports"
    >
      <section className="panel report-filter-panel">
        <form className="form-grid" onSubmit={handleSubmit}>
          <Field
            label="Exam Name"
            name="examName"
            onChange={setFilters}
            placeholder={DEFAULT_EXAM_NAME}
            value={filters.examName}
          />
          <Field
            label="Department"
            name="department"
            onChange={setFilters}
            options={['All Departments', ...DEPARTMENT_OPTIONS]}
            value={filters.department}
          />
          <Field
            label="Date"
            name="date"
            onChange={setFilters}
            type="date"
            value={filters.date}
          />
          <div className="report-actions">
            <button className="button" disabled={loading} type="submit">
              {loading ? 'Filtering...' : 'Apply Filters'}
            </button>
            <button
              className="button secondary"
              onClick={() => downloadCsv('attendance-reports.csv', reportExportRows)}
              type="button"
            >
              Download CSV
            </button>
            <button
              className="button ghost"
              onClick={() => window.print()}
              type="button"
            >
              Download PDF
            </button>
          </div>
        </form>
      </section>

      <section className="panel table-panel">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Reports</p>
            <h3>Attendance report table</h3>
          </div>
          <span className="pill neutral">
            {loading ? 'Loading...' : `${reports.length} records`}
          </span>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Roll Number</th>
                <th>Student Name</th>
                <th>Department</th>
                <th>Room Number</th>
                <th>Seat Number</th>
                <th>Status</th>
                <th>Time</th>
              </tr>
            </thead>
            <tbody>
              {reports.length ? (
                reports.map((entry) => (
                  <tr key={`${entry.rollNumber}-${entry.markedAt}`}>
                    <td>{entry.rollNumber}</td>
                    <td>{entry.studentName}</td>
                    <td>{entry.department}</td>
                    <td>{entry.roomNumber}</td>
                    <td>{entry.seatNumber}</td>
                    <td>
                      <span className="pill success">{entry.status}</span>
                    </td>
                    <td>{formatDateTime(entry.markedAt)}</td>
                  </tr>
                ))
              ) : (
                <EmptyTableRow colSpan={7} label="No attendance report rows match these filters." />
              )}
            </tbody>
          </table>
        </div>
      </section>
    </AdminLayout>
  )
}

function NotFoundPage() {
  return (
    <main className="page-shell loading-shell">
      <div className="panel loading-card">
        <BrandLockup />
        <h1>Page not found</h1>
        <p>This route is not part of the exam portal.</p>
      </div>
    </main>
  )
}

function CameraViewport({ cameraState, capturedImage, scanning = false, videoRef }) {
  return (
    <div className={`camera-viewport ${cameraState === 'live' ? 'live' : ''}`}>
      <video
        autoPlay
        className="camera-feed"
        muted
        playsInline
        ref={videoRef}
      ></video>
      {capturedImage ? (
        <img alt="Captured face preview" className="capture-preview" src={capturedImage} />
      ) : null}
      {!capturedImage && cameraState !== 'live' ? (
        <div className="camera-placeholder">
          <span>Camera preview</span>
          <p>Start the webcam to begin face capture.</p>
        </div>
      ) : null}
      <div className={`camera-overlay ${scanning ? 'scanning' : ''}`}>
        <div className="camera-frame"></div>
        <div className="camera-line"></div>
      </div>
    </div>
  )
}

function Field({
  label,
  name,
  onChange,
  options,
  placeholder,
  type = 'text',
  value,
}) {
  const handleChange = (event) => {
    if (!name) {
      onChange(event.target.value)
      return
    }
    onChange((currentValues) => {
      if (typeof currentValues === 'object' && currentValues !== null) {
        return { ...currentValues, [name]: event.target.value }
      }
      return event.target.value
    })
  }

  return (
    <label className="field">
      <span>{label}</span>
      {options ? (
        <select name={name} onChange={handleChange} value={value}>
          {options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      ) : (
        <input
          name={name}
          onChange={handleChange}
          placeholder={placeholder}
          type={type}
          value={value}
        />
      )}
    </label>
  )
}

function StatusMessage({ message, tone }) {
  return <div className={`status-message ${tone}`}>{message}</div>
}

function InfoRow({ label, value }) {
  return (
    <div className="info-row">
      <span>{label}</span>
      <strong>{value || '--'}</strong>
    </div>
  )
}

function StatCard({ compact = false, label, value }) {
  return (
    <article className={`panel stat-card ${compact ? 'compact' : ''}`}>
      <span>{label}</span>
      <strong>{value}</strong>
    </article>
  )
}

function EmptyTableRow({ colSpan, label }) {
  return (
    <tr>
      <td className="empty-row" colSpan={colSpan}>
        {label}
      </td>
    </tr>
  )
}

export default App

function AdminScannerPage({ navigate, onLogout, onScan, session, setNotice }) {
  const {
    cameraError,
    cameraState,
    captureFrame,
    capturedImage,
    resetCapture,
    startCamera,
    videoRef,
  } = useCameraCapture()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [resultData, setResultData] = useState(null)

  const statusText = pending
    ? 'AI analyzing face and marking attendance...'
    : error || cameraError
      ? error || cameraError
      : capturedImage
        ? 'Live frame captured. Submit to mark attendance.'
        : 'Align student face with the camera for AI recognition.'

  async function handleScan() {
    setError('')
    setResultData(null)
    
    let snapshot = capturedImage

    if (!snapshot) {
      snapshot = captureFrame()
    }

    if (!snapshot) {
      return
    }

    setPending(true)

    try {
      const response = await onScan(snapshot)
      setResultData(response)
      setNotice({ type: 'success', message: response.message })
      resetCapture()
    } catch (scanError) {
      setError(scanError.message)
    } finally {
      setPending(false)
    }
  }

  return (
    <AdminLayout
      currentRoute="/admin/scanner"
      navigate={navigate}
      onLogout={onLogout}
      session={session}
      subtitle="Just capture their face. The AI matches it with the database and instantly assigns their room and seat number."
      title="Live Face Recognition"
    >
      <section className="student-grid" style={{ gridTemplateColumns: '1fr', maxWidth: '800px', margin: '0 auto' }}>
        <div className="panel scan-panel">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Teacher Interface</p>
              <h3>Face Capture &amp; Auto-Verify</h3>
            </div>
          </div>

          <CameraViewport
            cameraState={cameraState}
            capturedImage={capturedImage}
            scanning={pending}
            videoRef={videoRef}
          />
          <StatusMessage
            message={statusText}
            tone={error || cameraError ? 'error' : pending ? 'warning' : 'neutral'}
          />
          <div className="camera-actions">
            <button
              className="button secondary"
              onClick={startCamera}
              type="button"
            >
              Start Camera
            </button>
            <button
              className="button"
              disabled={pending}
              onClick={handleScan}
              type="button"
            >
              {pending ? 'Marking...' : 'Mark Present & Allocate Room'}
            </button>
            <button
              className="button ghost"
              onClick={resetCapture}
              type="button"
            >
              Reset Capture
            </button>
          </div>
          
          {resultData ? (
             <div className="info-stack" style={{ marginTop: '2rem' }}>
              <div className="status-card success-card" style={{ marginBottom: '1rem' }}>
                 <p>{resultData.message}</p>
              </div>
              <InfoRow label="Student Name" value={resultData.studentName} />
              <InfoRow label="Exam" value={resultData.allocation.examName} />
              <div className="seat-highlight">
                <div>
                  <span>Room Number</span>
                  <strong>{resultData.allocation.roomNumber}</strong>
                </div>
                <div>
                  <span>Seat Number</span>
                  <strong>{resultData.allocation.seatNumber}</strong>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </section>
    </AdminLayout>
  )
}

function AdminRegistrationPage({ navigate, onSubmit, session, onLogout }) {
  const {
    cameraError,
    cameraState,
    captureFrame,
    capturedImage,
    resetCapture,
    startCamera,
    videoRef,
  } = useCameraCapture()
  const [form, setForm] = useState({
    fullName: '',
    rollNumber: '',
    department: DEPARTMENT_OPTIONS[0],
    year: YEAR_OPTIONS[0],
    email: '',
    password: '',
  })
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')

    if (!capturedImage) {
      setError('Capture a face image before creating the student account.')
      return
    }

    setPending(true)

    try {
      await onSubmit({ ...form, faceImage: capturedImage })
    } catch (submitError) {
      setError(submitError.message)
    } finally {
      setPending(false)
    }
  }

  return (
    <AdminLayout
      currentRoute="/admin/register"
      navigate={navigate}
      onLogout={onLogout}
      session={session}
      subtitle="Register a new student into the system with their facial data."
      title="Add New Student"
    >
      <form className="stack-lg panel auth-card" onSubmit={handleSubmit} style={{maxWidth: '800px', margin: '0 auto', boxShadow: 'none' }}>
        <div className="form-grid">
          <Field label="Full Name" name="fullName" onChange={setForm} placeholder="Enter full name" value={form.fullName} />
          <Field label="Roll Number" name="rollNumber" onChange={setForm} placeholder="Enter roll number" value={form.rollNumber} />
          <Field label="Department" name="department" onChange={setForm} options={DEPARTMENT_OPTIONS} value={form.department} />
          <Field label="Year" name="year" onChange={setForm} options={YEAR_OPTIONS} value={form.year} />
          <Field label="Email" name="email" onChange={setForm} placeholder="student@college.edu" type="email" value={form.email} />
          <Field label="Password" name="password" onChange={setForm} placeholder="Create password" type="password" value={form.password} />
        </div>

        <div className="camera-card" style={{ marginTop: '2rem' }}>
          <div className="section-heading">
            <div>
              <p className="eyebrow">Face Capture</p>
              <h3>Webcam registration</h3>
            </div>
            <span className={`pill ${cameraState === 'live' ? 'success' : 'neutral'}`}>
              {cameraState === 'live' ? 'Camera Active' : 'Ready'}
            </span>
          </div>
          <CameraViewport
            cameraState={cameraState}
            capturedImage={capturedImage}
            videoRef={videoRef}
          />
          <div className="camera-actions">
            <button className="button secondary" onClick={startCamera} type="button">Start Camera</button>
            <button className="button" onClick={captureFrame} type="button">Capture Face</button>
            <button className="button ghost" onClick={resetCapture} type="button">Retake</button>
          </div>
          <StatusMessage
            message={error || cameraError || (capturedImage ? 'Face preview captured.' : 'Start the camera and capture the student face image.')}
            tone={error || cameraError ? 'error' : 'neutral'}
          />
        </div>

        <div className="form-actions" style={{ marginTop: '2rem' }}>
          <button className="button" disabled={pending} type="submit">
            {pending ? 'Registering...' : 'Complete Registration'}
          </button>
        </div>
      </form>
    </AdminLayout>
  )
}

