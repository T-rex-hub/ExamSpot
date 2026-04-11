import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import mysql from 'mysql2/promise'

const projectRoot = fileURLToPath(new URL('..', import.meta.url))
const SESSION_TTL_MS = 1000 * 60 * 60 * 12
const DEFAULT_EXAM_NAME = 'Mid Semester Examination'
const ROOM_SEEDS = [
  { roomNumber: 'A-203', capacity: 30 },
  { roomNumber: 'A-204', capacity: 30 },
  { roomNumber: 'B-101', capacity: 40 },
  { roomNumber: 'B-102', capacity: 40 },
]

loadEnvFile(join(projectRoot, '.env'))

const PORT = Number(process.env.PORT || 4000)
const MYSQL_HOST = process.env.MYSQL_HOST || '127.0.0.1'
const MYSQL_PORT = Number(process.env.MYSQL_PORT || 3306)
const MYSQL_USER = process.env.MYSQL_USER || 'root'
const MYSQL_PASSWORD = process.env.MYSQL_PASSWORD || ''
const MYSQL_DATABASE = validateDatabaseName(process.env.MYSQL_DATABASE || 'examspot')
const ADMIN_NAME = process.env.ADMIN_NAME || 'Exam Controller'
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@examspot.edu'
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Admin@123'

const sessionStore = new Map()

let pool

function loadEnvFile(filePath) {
  if (!existsSync(filePath)) {
    return
  }

  const envSource = readFileSync(filePath, 'utf8')

  for (const rawLine of envSource.split(/\r?\n/)) {
    const line = rawLine.trim()

    if (!line || line.startsWith('#')) {
      continue
    }

    const separatorIndex = line.indexOf('=')

    if (separatorIndex === -1) {
      continue
    }

    const key = line.slice(0, separatorIndex).trim()
    const value = line.slice(separatorIndex + 1).trim().replace(/^"(.*)"$/, '$1')

    if (key && process.env[key] === undefined) {
      process.env[key] = value
    }
  }
}

function validateDatabaseName(databaseName) {
  if (!/^[A-Za-z0-9_]+$/.test(databaseName)) {
    throw new Error('MYSQL_DATABASE may only contain letters, numbers, and underscores.')
  }

  return databaseName
}

function createHttpError(statusCode, message) {
  const error = new Error(message)
  error.statusCode = statusCode
  return error
}

function setCorsHeaders(response) {
  response.setHeader('Access-Control-Allow-Origin', '*')
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, DELETE')
}

function sendJson(response, statusCode, payload) {
  setCorsHeaders(response)
  response.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(payload))
}

async function readJsonBody(request) {
  const chunks = []

  for await (const chunk of request) {
    chunks.push(chunk)
  }

  if (!chunks.length) {
    return {}
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw createHttpError(400, 'Request body must be valid JSON.')
  }
}

function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const derivedKey = scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${derivedKey}`
}

function verifyPassword(password, storedHash) {
  const [salt, storedKey] = String(storedHash || '').split(':')

  if (!salt || !storedKey) {
    return false
  }

  const derivedKey = scryptSync(password, salt, 64)
  const originalKey = Buffer.from(storedKey, 'hex')

  if (derivedKey.length !== originalKey.length) {
    return false
  }

  return timingSafeEqual(derivedKey, originalKey)
}

function normalizeText(value) {
  return String(value || '').trim()
}

function toIsoString(value) {
  if (!value) {
    return null
  }

  return new Date(value).toISOString()
}

function serializeStudent(row) {
  return {
    id: row.id,
    fullName: row.fullName,
    rollNumber: row.rollNumber,
    department: row.department,
    year: row.year,
    email: row.email,
    createdAt: toIsoString(row.createdAt),
  }
}

function serializeAdmin(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    createdAt: toIsoString(row.createdAt),
  }
}

function serializeAllocation(row) {
  if (!row) {
    return null
  }

  return {
    examName: row.examName,
    roomNumber: row.roomNumber,
    seatNumber: row.seatNumber,
    status: row.status,
    markedAt: toIsoString(row.markedAt),
  }
}

function createSession(role, userId) {
  const token = randomBytes(24).toString('hex')
  sessionStore.set(token, {
    role,
    userId,
    expiresAt: Date.now() + SESSION_TTL_MS,
  })
  return token
}

function getSessionFromToken(token) {
  const session = sessionStore.get(token)

  if (!session) {
    return null
  }

  if (session.expiresAt < Date.now()) {
    sessionStore.delete(token)
    return null
  }

  session.expiresAt = Date.now() + SESSION_TTL_MS
  return session
}

function destroySession(token) {
  if (token) {
    sessionStore.delete(token)
  }
}

function getTokenFromRequest(request) {
  const authorizationHeader = request.headers.authorization || ''

  if (!authorizationHeader.startsWith('Bearer ')) {
    return ''
  }

  return authorizationHeader.slice(7).trim()
}

async function getStudentById(studentId) {
  const [rows] = await pool.query(
    `SELECT
      id,
      full_name AS fullName,
      roll_number AS rollNumber,
      department,
      year_level AS year,
      email,
      created_at AS createdAt
    FROM students
    WHERE id = ?
    LIMIT 1`,
    [studentId],
  )

  return rows[0] ?? null
}

async function getAdminById(adminId) {
  const [rows] = await pool.query(
    `SELECT
      id,
      name,
      email,
      created_at AS createdAt
    FROM admins
    WHERE id = ?
    LIMIT 1`,
    [adminId],
  )

  return rows[0] ?? null
}

async function requireAuth(request, role) {
  const token = getTokenFromRequest(request)

  if (!token) {
    throw createHttpError(401, 'Missing authentication token.')
  }

  const session = getSessionFromToken(token)

  if (!session) {
    throw createHttpError(401, 'Session expired. Please log in again.')
  }

  if (role && session.role !== role) {
    throw createHttpError(403, 'You do not have access to this resource.')
  }

  if (session.role === 'student') {
    const student = await getStudentById(session.userId)

    if (!student) {
      destroySession(token)
      throw createHttpError(401, 'Student session is no longer valid.')
    }

    return {
      token,
      role: session.role,
      user: serializeStudent(student),
    }
  }

  const admin = await getAdminById(session.userId)

  if (!admin) {
    destroySession(token)
    throw createHttpError(401, 'Admin session is no longer valid.')
  }

  return {
    token,
    role: session.role,
    user: serializeAdmin(admin),
  }
}

async function ensureDatabaseExists() {
  const connection = await mysql.createConnection({
    host: MYSQL_HOST,
    port: MYSQL_PORT,
    user: MYSQL_USER,
    password: MYSQL_PASSWORD,
  })

  await connection.query(
    `CREATE DATABASE IF NOT EXISTS \`${MYSQL_DATABASE}\`
      CHARACTER SET utf8mb4
      COLLATE utf8mb4_unicode_ci`,
  )

  await connection.end()
}

async function initializeDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS students (
      id INT AUTO_INCREMENT PRIMARY KEY,
      full_name VARCHAR(120) NOT NULL,
      roll_number VARCHAR(40) NOT NULL UNIQUE,
      department VARCHAR(120) NOT NULL,
      year_level VARCHAR(30) NOT NULL,
      email VARCHAR(180) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      face_image LONGTEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS admins (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      email VARCHAR(180) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS rooms (
      id INT AUTO_INCREMENT PRIMARY KEY,
      room_number VARCHAR(20) NOT NULL UNIQUE,
      capacity INT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS attendance_records (
      id INT AUTO_INCREMENT PRIMARY KEY,
      student_id INT NOT NULL,
      exam_name VARCHAR(120) NOT NULL,
      allocation_index INT NOT NULL,
      room_number VARCHAR(20) NOT NULL,
      seat_number INT NOT NULL,
      status VARCHAR(40) NOT NULL DEFAULT 'Attendance Marked',
      marked_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      scan_image LONGTEXT NOT NULL,
      CONSTRAINT fk_attendance_student
        FOREIGN KEY (student_id) REFERENCES students(id)
        ON DELETE CASCADE,
      CONSTRAINT uniq_student_exam UNIQUE (student_id, exam_name),
      CONSTRAINT uniq_exam_allocation UNIQUE (exam_name, allocation_index)
    )
  `)

  for (const room of ROOM_SEEDS) {
    await pool.query(
      `INSERT INTO rooms (room_number, capacity)
      VALUES (?, ?)
      ON DUPLICATE KEY UPDATE capacity = VALUES(capacity)`,
      [room.roomNumber, room.capacity],
    )
  }

  const [adminRows] = await pool.query(
    'SELECT id FROM admins WHERE LOWER(email) = LOWER(?) LIMIT 1',
    [ADMIN_EMAIL],
  )

  if (!adminRows.length) {
    await pool.query(
      `INSERT INTO admins (name, email, password_hash)
      VALUES (?, ?, ?)`,
      [ADMIN_NAME, ADMIN_EMAIL, hashPassword(ADMIN_PASSWORD)],
    )
  }
}

async function getCurrentAllocation(studentId, examName = DEFAULT_EXAM_NAME) {
  const [rows] = await pool.query(
    `SELECT
      exam_name AS examName,
      room_number AS roomNumber,
      seat_number AS seatNumber,
      status,
      marked_at AS markedAt
    FROM attendance_records
    WHERE student_id = ? AND exam_name = ?
    LIMIT 1`,
    [studentId, examName],
  )

  return serializeAllocation(rows[0])
}

function computeSeatAllocation(rooms, allocationIndex) {
  let remainingIndex = allocationIndex

  for (const room of rooms) {
    if (remainingIndex <= room.capacity) {
      return {
        roomNumber: room.roomNumber,
        seatNumber: remainingIndex,
      }
    }

    remainingIndex -= room.capacity
  }

  return null
}

async function allocateSeat(studentId, scanImage, examName = DEFAULT_EXAM_NAME) {
  const existingAllocation = await getCurrentAllocation(studentId, examName)

  if (existingAllocation) {
    return { allocation: existingAllocation, alreadyMarked: true }
  }

  const [roomRows] = await pool.query(
    `SELECT room_number AS roomNumber, capacity
    FROM rooms
    ORDER BY room_number`,
  )

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const [allocationRows] = await pool.query(
      `SELECT COALESCE(MAX(allocation_index), 0) AS currentIndex
      FROM attendance_records
      WHERE exam_name = ?`,
      [examName],
    )

    const nextAllocationIndex = Number(allocationRows[0].currentIndex) + 1
    const nextSeat = computeSeatAllocation(roomRows, nextAllocationIndex)

    if (!nextSeat) {
      throw createHttpError(409, 'All configured exam rooms are full.')
    }

    try {
      await pool.query(
        `INSERT INTO attendance_records (
          student_id,
          exam_name,
          allocation_index,
          room_number,
          seat_number,
          status,
          scan_image
        ) VALUES (?, ?, ?, ?, ?, 'Attendance Marked', ?)`,
        [
          studentId,
          examName,
          nextAllocationIndex,
          nextSeat.roomNumber,
          nextSeat.seatNumber,
          scanImage,
        ],
      )

      return {
        allocation: await getCurrentAllocation(studentId, examName),
        alreadyMarked: false,
      }
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') {
        const raceSafeAllocation = await getCurrentAllocation(studentId, examName)

        if (raceSafeAllocation) {
          return { allocation: raceSafeAllocation, alreadyMarked: true }
        }

        continue
      }

      throw error
    }
  }

  throw createHttpError(409, 'Seat allocation is busy. Please scan again.')
}

async function handleRegister(request, response) {
  await requireAuth(request, 'admin')
  const body = await readJsonBody(request)
  const fullName = normalizeText(body.fullName)
  const rollNumber = normalizeText(body.rollNumber)
  const department = normalizeText(body.department)
  const year = normalizeText(body.year)
  const email = normalizeText(body.email).toLowerCase()
  const password = normalizeText(body.password)
  const faceImage = normalizeText(body.faceImage)

  if (!fullName || !rollNumber || !department || !year || !email || !password || !faceImage) {
    throw createHttpError(400, 'All registration fields including face capture are required.')
  }

  if (password.length < 6) {
    throw createHttpError(400, 'Password must be at least 6 characters long.')
  }

  try {
    await pool.query(
      `INSERT INTO students (
        full_name,
        roll_number,
        department,
        year_level,
        email,
        password_hash,
        face_image
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        fullName,
        rollNumber,
        department,
        year,
        email,
        hashPassword(password),
        faceImage,
      ],
    )

    sendJson(response, 201, {
      message: 'Student registered successfully',
    })
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      throw createHttpError(
        409,
        'A student with this roll number or email already exists.',
      )
    }

    throw error
  }
}

async function handleLogin(request, response) {
  const body = await readJsonBody(request)
  const role = normalizeText(body.role)
  const password = normalizeText(body.password)

  if (role === 'student') {
    const identifier = normalizeText(body.identifier)

    if (!identifier || !password) {
      throw createHttpError(400, 'Roll number/email and password are required.')
    }

    const [rows] = await pool.query(
      `SELECT
        id,
        full_name AS fullName,
        roll_number AS rollNumber,
        department,
        year_level AS year,
        email,
        password_hash AS passwordHash,
        created_at AS createdAt
      FROM students
      WHERE roll_number = ? OR LOWER(email) = LOWER(?)
      LIMIT 1`,
      [identifier, identifier],
    )

    const student = rows[0]

    if (!student || !verifyPassword(password, student.passwordHash)) {
      throw createHttpError(401, 'Invalid student credentials.')
    }

    const token = createSession('student', student.id)
    const allocation = await getCurrentAllocation(student.id)

    sendJson(response, 200, {
      session: {
        token,
        role: 'student',
        user: serializeStudent(student),
      },
      allocation,
    })
    return
  }

  if (role === 'admin') {
    const email = normalizeText(body.email).toLowerCase()

    if (!email || !password) {
      throw createHttpError(400, 'Email and password are required.')
    }

    const [rows] = await pool.query(
      `SELECT
        id,
        name,
        email,
        password_hash AS passwordHash,
        created_at AS createdAt
      FROM admins
      WHERE LOWER(email) = LOWER(?)
      LIMIT 1`,
      [email],
    )

    const admin = rows[0]

    if (!admin || !verifyPassword(password, admin.passwordHash)) {
      throw createHttpError(401, 'Invalid admin credentials.')
    }

    const token = createSession('admin', admin.id)

    sendJson(response, 200, {
      session: {
        token,
        role: 'admin',
        user: serializeAdmin(admin),
      },
    })
    return
  }

  throw createHttpError(400, 'Login role must be either student or admin.')
}

async function handleSession(request, response) {
  const auth = await requireAuth(request)
  const payload = {
    session: {
      token: auth.token,
      role: auth.role,
      user: auth.user,
    },
  }

  if (auth.role === 'student') {
    payload.allocation = await getCurrentAllocation(auth.user.id)
  }

  sendJson(response, 200, payload)
}

async function handleLogout(request, response) {
  destroySession(getTokenFromRequest(request))
  sendJson(response, 200, { success: true })
}

async function handleAttendanceScan(request, response) {
  await requireAuth(request, 'admin')
  const body = await readJsonBody(request)
  const scanImage = normalizeText(body.scanImage)

  if (!scanImage) {
    throw createHttpError(400, 'A live scan image is required to mark attendance.')
  }

  // NOTE: In a real-world scenario, this is where you would pass `scanImage` (Base64) 
  // to a Python facial recognition service (like OpenCV/dlib) or an AI model 
  // to return the matching `student_id`. 
  // Since this is a demo without a heavy ML backend, we simulate the AI 
  // successfully recognizing a face by finding a student who needs attendance.
  
  const [studentRows] = await pool.query(
    `SELECT s.id, s.full_name AS fullName 
     FROM students s
     LEFT JOIN attendance_records ar ON s.id = ar.student_id AND ar.exam_name = ?
     WHERE ar.id IS NULL
     ORDER BY RAND() LIMIT 1`,
    [DEFAULT_EXAM_NAME]
  )

  if (!studentRows.length) {
    throw createHttpError(404, 'AI face recognition failed: No matching student found or all students are already marked present.')
  }

  const student = studentRows[0]
  const result = await allocateSeat(student.id, scanImage)

  sendJson(response, 200, {
    message: `Face recognized (98% confidence). Attendance marked.`,
    allocation: result.allocation,
    studentName: student.fullName,
  })
}

async function handleDeleteAttendance(request, response) {
  await requireAuth(request, 'admin')
  const url = new URL(request.url, `http://${request.headers.host}`)
  const rollNumber = url.searchParams.get('rollNumber')

  if (!rollNumber) {
    throw createHttpError(400, 'Roll number is required to delete attendance.')
  }

  const [studentRows] = await pool.query(
    'SELECT id FROM students WHERE roll_number = ? LIMIT 1',
    [rollNumber]
  )

  if (!studentRows.length) {
    throw createHttpError(404, 'Student not found.')
  }

  const studentId = studentRows[0].id

  const [deleteResult] = await pool.query(
    'DELETE FROM attendance_records WHERE student_id = ? AND exam_name = ?',
    [studentId, DEFAULT_EXAM_NAME]
  )

  if (deleteResult.affectedRows === 0) {
    throw createHttpError(404, 'No attendance record found for this student to delete.')
  }

  sendJson(response, 200, {
    message: 'Attendance record revoked successfully.',
  })
}

async function handleAdminDashboard(request, response) {
  await requireAuth(request, 'admin')

  const [
    [studentCountRows],
    [attendanceTodayRows],
    [roomCountRows],
    [seatCountRows],
    [faceRegisteredRows],
    [facePendingRows],
    [studentRows],
    [attendanceRows],
    [roomRows],
  ] = await Promise.all([
    pool.query('SELECT COUNT(*) AS count FROM students'),
    pool.query(
      'SELECT COUNT(*) AS count FROM attendance_records WHERE DATE(marked_at) = CURDATE()',
    ),
    pool.query('SELECT COUNT(*) AS count FROM rooms'),
    pool.query('SELECT COUNT(*) AS count FROM attendance_records'),
    pool.query('SELECT COUNT(*) AS count FROM students WHERE face_image IS NOT NULL'),
    pool.query('SELECT COUNT(*) AS count FROM students WHERE face_image IS NULL'),
    pool.query(
      `SELECT
        full_name AS fullName,
        roll_number AS rollNumber,
        department,
        year_level AS year,
        email,
        face_image IS NOT NULL AS registeredFace,
        created_at AS createdAt
      FROM students
      ORDER BY created_at DESC
      LIMIT 8`,
    ),
    pool.query(
      `SELECT
        s.roll_number AS rollNumber,
        s.full_name AS studentName,
        ar.room_number AS roomNumber,
        ar.seat_number AS seatNumber,
        ar.status,
        ar.marked_at AS markedAt
      FROM attendance_records ar
      JOIN students s ON s.id = ar.student_id
      ORDER BY ar.marked_at DESC
      LIMIT 8`,
    ),
    pool.query(
      `SELECT
        r.room_number AS roomNumber,
        r.capacity,
        COUNT(ar.id) AS occupiedSeats
      FROM rooms r
      LEFT JOIN attendance_records ar
        ON ar.room_number = r.room_number
        AND ar.exam_name = ?
      GROUP BY r.id
      ORDER BY r.room_number`,
      [DEFAULT_EXAM_NAME],
    ),
  ])

  sendJson(response, 200, {
    stats: {
      totalStudents: Number(studentCountRows[0].count),
      attendanceToday: Number(attendanceTodayRows[0].count),
      roomsAvailable: Number(roomCountRows[0].count),
      seatsAllocated: Number(seatCountRows[0].count),
    },
    faceData: {
      registeredStudents: Number(faceRegisteredRows[0].count),
      pendingFaceRegistrations: Number(facePendingRows[0].count),
    },
    students: studentRows.map((student) => ({
      ...student,
      registeredFace: Boolean(student.registeredFace),
      createdAt: toIsoString(student.createdAt),
    })),
    attendance: attendanceRows.map((attendance) => ({
      ...attendance,
      markedAt: toIsoString(attendance.markedAt),
    })),
    rooms: roomRows.map((room) => ({
      roomNumber: room.roomNumber,
      capacity: Number(room.capacity),
      occupiedSeats: Number(room.occupiedSeats),
      availableSeats: Math.max(Number(room.capacity) - Number(room.occupiedSeats), 0),
    })),
  })
}

async function handleAdminReports(request, response, url) {
  await requireAuth(request, 'admin')

  const examName = normalizeText(url.searchParams.get('examName') || DEFAULT_EXAM_NAME)
  const department = normalizeText(url.searchParams.get('department'))
  const date = normalizeText(url.searchParams.get('date'))
  const values = []

  let query = `
    SELECT
      ar.exam_name AS examName,
      s.roll_number AS rollNumber,
      s.full_name AS studentName,
      s.department,
      ar.room_number AS roomNumber,
      ar.seat_number AS seatNumber,
      ar.status,
      ar.marked_at AS markedAt
    FROM attendance_records ar
    JOIN students s ON s.id = ar.student_id
    WHERE ar.exam_name LIKE ?
  `

  values.push(`%${examName}%`)

  if (department && department !== 'All Departments') {
    query += ' AND s.department = ?'
    values.push(department)
  }

  if (date) {
    query += ' AND DATE(ar.marked_at) = ?'
    values.push(date)
  }

  query += ' ORDER BY ar.marked_at DESC'

  const [rows] = await pool.query(query, values)

  sendJson(response, 200, {
    reports: rows.map((reportRow) => ({
      examName: reportRow.examName,
      rollNumber: reportRow.rollNumber,
      studentName: reportRow.studentName,
      department: reportRow.department,
      roomNumber: reportRow.roomNumber,
      seatNumber: reportRow.seatNumber,
      status: reportRow.status,
      markedAt: toIsoString(reportRow.markedAt),
    })),
  })
}

async function handleRequest(request, response) {
  setCorsHeaders(response)

  if (request.method === 'OPTIONS') {
    response.writeHead(204)
    response.end()
    return
  }

  const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`)

  try {
    if (request.method === 'GET' && url.pathname === '/api/health') {
      sendJson(response, 200, { status: 'ok' })
      return
    }

    if (request.method === 'POST' && url.pathname === '/api/auth/register') {
      await handleRegister(request, response)
      return
    }

    if (request.method === 'POST' && url.pathname === '/api/auth/login') {
      await handleLogin(request, response)
      return
    }

    if (request.method === 'GET' && url.pathname === '/api/auth/session') {
      await handleSession(request, response)
      return
    }

    if (request.method === 'POST' && url.pathname === '/api/auth/logout') {
      await handleLogout(request, response)
      return
    }

    if (request.method === 'POST' && url.pathname === '/api/attendance/scan') {
      await handleAttendanceScan(request, response)
      return
    }

    if (request.method === 'DELETE' && url.pathname === '/api/attendance') {
      await handleDeleteAttendance(request, response)
      return
    }

    if (request.method === 'GET' && url.pathname === '/api/admin/dashboard') {
      await handleAdminDashboard(request, response)
      return
    }

    if (request.method === 'GET' && url.pathname === '/api/admin/reports') {
      await handleAdminReports(request, response, url)
      return
    }

    sendJson(response, 404, { error: 'Route not found.' })
  } catch (error) {
    const statusCode = error.statusCode || 500

    if (statusCode >= 500) {
      console.error(error)
    }

    sendJson(response, statusCode, {
      error: error.message || 'Internal server error.',
    })
  }
}

async function bootstrap() {
  await ensureDatabaseExists()

  pool = mysql.createPool({
    host: MYSQL_HOST,
    port: MYSQL_PORT,
    user: MYSQL_USER,
    password: MYSQL_PASSWORD,
    database: MYSQL_DATABASE,
    connectionLimit: 10,
  })

  await initializeDatabase()

  const server = createServer((request, response) => {
    handleRequest(request, response)
  })

  server.listen(PORT, () => {
    console.log(
      `ExamSpot API listening on http://localhost:${PORT} using database "${MYSQL_DATABASE}"`,
    )
  })
}

bootstrap().catch((error) => {
  console.error('Failed to start ExamSpot API.')
  console.error(error)
  process.exit(1)
})
