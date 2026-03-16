const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? ''

async function request(path, options = {}) {
  const { method = 'GET', body, token } = options

  let response

  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new Error('Cannot reach the API server. Start the backend on port 4000.')
  }

  const contentType = response.headers.get('content-type') ?? ''
  const payload = contentType.includes('application/json')
    ? await response.json()
    : await response.text()

  if (!response.ok) {
    throw new Error(payload?.error ?? 'Request failed')
  }

  return payload
}

export const api = {
  registerStudent(payload) {
    return request('/api/auth/register', { method: 'POST', body: payload })
  },
  loginStudent(payload) {
    return request('/api/auth/login', {
      method: 'POST',
      body: { role: 'student', ...payload },
    })
  },
  loginAdmin(payload) {
    return request('/api/auth/login', {
      method: 'POST',
      body: { role: 'admin', ...payload },
    })
  },
  getSession(token) {
    return request('/api/auth/session', { token })
  },
  logout(token) {
    return request('/api/auth/logout', { method: 'POST', token })
  },
  markAttendance(token, payload) {
    return request('/api/attendance/scan', {
      method: 'POST',
      token,
      body: payload,
    })
  },
  getStudentAllocation(token) {
    return request('/api/student/allocation', { token })
  },
  getDashboard(token) {
    return request('/api/admin/dashboard', { token })
  },
  getReports(token, filters) {
    const params = new URLSearchParams()

    if (filters.examName) {
      params.set('examName', filters.examName)
    }

    if (filters.department && filters.department !== 'All Departments') {
      params.set('department', filters.department)
    }

    if (filters.date) {
      params.set('date', filters.date)
    }

    const queryString = params.toString()

    return request(
      `/api/admin/reports${queryString ? `?${queryString}` : ''}`,
      { token },
    )
  },
}
