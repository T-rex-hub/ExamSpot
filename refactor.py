import re

with open('src/App.jsx', 'r') as f:
    content = f.read()

# 1. Update routing logic in App()
app_routes_pattern = re.compile(r'  if \(bootstrapping\) \{.*?return \(\n    <div className="app-shell">\n', re.DOTALL)
new_routes = """  let page

  if (bootstrapping) {
    page = <LoadingScreen />
  } else {
    switch (route) {
      case '/':
      case '/admin/login':
        if (session && session.role === 'admin') {
          setTimeout(() => navigate('/admin/dashboard'), 0)
        } else {
          page = <AdminLoginPage navigate={navigate} onSubmit={handleAdminLogin} />
        }
        break
      case '/admin/dashboard':
        page = (
          <AdminDashboardPage
            dashboardData={dashboardData}
            loading={dashboardLoading}
            navigate={navigate}
            onLogout={handleLogout}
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
      default:
        page = <NotFoundPage navigate={navigate} />
    }
  }

  return (
    <div className="app-shell">
"""
content = app_routes_pattern.sub(new_routes, content)


# 2. Update STUDENT_PROTECTED_ROUTES and ADMIN_PROTECTED_ROUTES
content = content.replace(
    "const STUDENT_PROTECTED_ROUTES = new Set(['/student/scan', '/student/result'])",
    ""
)
content = content.replace(
    "const ADMIN_PROTECTED_ROUTES = new Set(['/admin/dashboard', '/admin/reports'])",
    "const ADMIN_PROTECTED_ROUTES = new Set(['/admin/dashboard', '/admin/reports', '/admin/register', '/admin/scanner'])"
)

# 3. Update App useEffects for protection and allocation logic
use_effect_protect = """  useEffect(() => {
    if (bootstrapping) {
      return
    }

    if (STUDENT_PROTECTED_ROUTES.has(route) && session?.role !== 'student') {
      navigate('/student/login')
      return
    }

    if (ADMIN_PROTECTED_ROUTES.has(route) && session?.role !== 'admin') {
      navigate('/admin/login')
    }
  }, [bootstrapping, navigate, route, session])"""
new_use_effect_protect = """  useEffect(() => {
    if (bootstrapping) {
      return
    }

    if (ADMIN_PROTECTED_ROUTES.has(route) && session?.role !== 'admin') {
      navigate('/admin/login')
    }
  }, [bootstrapping, navigate, route, session])"""
content = content.replace(use_effect_protect, new_use_effect_protect)

# Remove the student allocation check effect
alloc_effect = re.compile(r'  useEffect\(\(\) => \{\n    if \(route !== \'/student/result\'.*?    \}\n  \}, \[allocation, route, session\]\)', re.DOTALL)
content = alloc_effect.sub('', content)

# 4. Modify handleStudentRegister to use session.token and not expect a student session response
reg_old = """  async function handleStudentRegister(payload) {
    const response = await api.registerStudent(payload)
    setSession(response.session)
    setAllocation(response.allocation ?? null)
    setNotice({
      type: 'success',
      message: 'Registration complete. Continue to the face scan step.',
    })
    navigate('/student/scan')
  }"""
reg_new = """  async function handleStudentRegister(payload) {
    if (!session?.token) throw new Error('Admin session missing.')
    const response = await api.registerStudent(session.token, payload)
    
    setNotice({
      type: 'success',
      message: 'Student registered successfully in the system.',
    })
    navigate('/admin/dashboard')
  }"""
content = content.replace(reg_old, reg_new)

# 5. Modify handleFaceScan to accept rollNumber and scanImage
scan_old = """  async function handleFaceScan(scanImage) {
    if (!session?.token) {
      throw new Error('Student session missing. Please log in again.')
    }

    const response = await api.markAttendance(session.token, { scanImage })
    setAllocation(response.allocation)
    setNotice({ type: 'success', message: response.message })
    navigate('/student/result')
    return response
  }"""
scan_new = """  async function handleFaceScan(rollNumber, scanImage) {
    if (!session?.token) {
      throw new Error('Admin session missing.')
    }

    const response = await api.markAttendance(session.token, { rollNumber, scanImage })
    return response
  }"""
content = content.replace(scan_old, scan_new)

# 6. Delete LandingPage, StudentLoginPage, FaceScanPage, RoomAllocationPage components
# It's safer to just let them be orphaned, but lets define AdminScannerPage and AdminRegistrationPage
# at the bottom of the script. Or rather, let's inject them just before export default App

scanner_page = """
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
  const [rollNumber, setRollNumber] = useState('')
  const [resultData, setResultData] = useState(null)

  const statusText = pending
    ? 'Verifying face and marking attendance...'
    : error || cameraError
      ? error || cameraError
      : capturedImage
        ? 'Live frame captured. Submit to mark attendance.'
        : 'Align student face with the camera.'

  async function handleScan() {
    setError('')
    setResultData(null)
    
    if (!rollNumber.trim()) {
      setError('Roll number is required.')
      return
    }

    let snapshot = capturedImage

    if (!snapshot) {
      snapshot = captureFrame()
    }

    if (!snapshot) {
      return
    }

    setPending(true)

    try {
      const response = await onScan(rollNumber.trim(), snapshot)
      setResultData(response)
      setNotice({ type: 'success', message: response.message })
      resetCapture()
      setRollNumber('')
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
      subtitle="Manually verify students, capture their face, and instantly assign their room and seat number."
      title="Live Attendance Scanner"
    >
      <section className="student-grid">
        <div className="panel scan-panel">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Teacher Interface</p>
              <h3>Face Capture &amp; Verify</h3>
            </div>
          </div>
          
          <div className="form-grid" style={{ marginBottom: '1.5rem' }}>
            <Field
              label="Student Roll Number"
              name="rollNumber"
              onChange={setRollNumber}
              value={rollNumber}
              placeholder="e.g. 102345"
            />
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
              {pending ? 'Marking...' : 'Mark Present'}
            </button>
            <button
              className="button ghost"
              onClick={resetCapture}
              type="button"
            >
              Reset Frame
            </button>
          </div>
        </div>

        <div className="panel guide-panel">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Allocation Result</p>
              <h3>Student Pass Details</h3>
            </div>
            <span className={`pill ${resultData ? 'success' : 'neutral'}`}>
              {resultData ? 'Seat Allocated' : 'Awaiting Scan'}
            </span>
          </div>
          
          {resultData ? (
             <div className="info-stack">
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
          ) : (
            <div className="status-card">
              <h4>Scanner Instructions</h4>
              <p>
                1. Enter the student's Roll Number.
                <br />2. Start camera and point at the student's face.
                <br />3. Click "Mark Present" to generate their Seat Number.
                <br />4. Verbally share the assigned Room and Seat with the student.
              </p>
            </div>
          )}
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
      <form className="stack-lg panel auth-card" onSubmit={handleSubmit} style={{maxWidth: '800px', margin: '0 auto'}}>
        <div className="form-grid">
          <Field label="Full Name" name="fullName" onChange={setForm} placeholder="Enter full name" value={form.fullName} />
          <Field label="Roll Number" name="rollNumber" onChange={setForm} placeholder="Enter roll number" value={form.rollNumber} />
          <Field label="Department" name="department" onChange={setForm} options={DEPARTMENT_OPTIONS} value={form.department} />
          <Field label="Year" name="year" onChange={setForm} options={YEAR_OPTIONS} value={form.year} />
          <Field label="Email" name="email" onChange={setForm} placeholder="student@college.edu" type="email" value={form.email} />
          <Field label="Password" name="password" onChange={setForm} placeholder="Create password" type="password" value={form.password} />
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
            <button className="button secondary" onClick={startCamera} type="button">Start Camera</button>
            <button className="button" onClick={captureFrame} type="button">Capture Face</button>
            <button className="button ghost" onClick={resetCapture} type="button">Retake</button>
          </div>
          <StatusMessage
            message={error || cameraError || (capturedImage ? 'Face preview captured.' : 'Start the camera and capture the student face image.')}
            tone={error || cameraError ? 'error' : 'neutral'}
          />
        </div>

        <div className="form-actions">
          <button className="button" disabled={pending} type="submit">
            {pending ? 'Registering...' : 'Complete Registration'}
          </button>
        </div>
      </form>
    </AdminLayout>
  )
}
"""

content = content.replace("export default App", scanner_page + "\nexport default App")

# 7. Update AdminLayout navItems
nav_old = """  const navItems = [
    { label: 'Dashboard', route: '/admin/dashboard' },
    { label: 'Students', section: 'students-section' },
    { label: 'Face Data', section: 'face-section' },
    { label: 'Rooms', section: 'rooms-section' },
    { label: 'Attendance Records', section: 'attendance-section' },
    { label: 'Reports', route: '/admin/reports' },
  ]"""
  
nav_new = """  const navItems = [
    { label: 'Dashboard', route: '/admin/dashboard' },
    { label: 'Take Attendance', route: '/admin/scanner' },
    { label: 'Add Student', route: '/admin/register' },
    { label: 'Rooms', section: 'rooms-section' },
    { label: 'Reports', route: '/admin/reports' },
  ]"""
content = content.replace(nav_old, nav_new)

# 8. AdminDashboard action buttons mapping
quick_actions_old = """      <section className="panel quick-actions">
        <button className="button" onClick={() => navigate('/student/register')}>
          Add Student
        </button>
        <button className="button secondary" onClick={() => jumpToSection('face-section')}>
          Upload Face Data
        </button>
        <button
          className="button ghost"
          onClick={() => downloadCsv('attendance-dashboard.csv', attendanceExportRows)}
        >
          Export Attendance CSV
        </button>
      </section>"""
      
quick_actions_new = """      <section className="panel quick-actions">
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
      </section>"""
content = content.replace(quick_actions_old, quick_actions_new)

# 9. Update AdminLoginPage backAction logic to not point to LandingPage or Student login
admin_login_old = """    <AuthFrame
      accentLabel="Admin Access"
      backAction={() => navigate('/')}"""
admin_login_new = """    <AuthFrame
      accentLabel="Admin Access"
      backAction={() => {}}"""
content = content.replace(admin_login_old, admin_login_new)

admin_login_old_2 = """          <button
            className="button secondary"
            onClick={() => navigate('/student/login')}
            type="button"
          >
            Student Login
          </button>"""
content = content.replace(admin_login_old_2, "")

# 10. Update the Field component because we're passing objects and strings interchangeably
# Wait, Field component works fine based on standard behavior.
# Wait, in the AdminScannerPage, onChange={setRollNumber} is used but setRollNumber is just a setState(string). 
# However, Field expects onChange to receive a callback function `onChange((currentValues) => ({ ...currentValues, [name]: event.target.value }))`.
# Let's fix Field in App.jsx to handle both object and primitive cases.
field_old = """  const handleChange = (event) => {
    onChange((currentValues) => ({
      ...currentValues,
      [name]: event.target.value,
    }))
  }"""
field_new = """  const handleChange = (event) => {
    if (typeof currentValues === 'function') {
      onChange(event.target.value)
      return
    }
    onChange((currentValues) => {
      if (typeof currentValues === 'object' && currentValues !== null) {
        return { ...currentValues, [name]: event.target.value }
      }
      return event.target.value
    })
  }"""
content = content.replace(field_old, field_new)

with open('src/App.jsx', 'w') as f:
    f.write(content)

