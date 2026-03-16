# Smart Exam Attendance System

A connected exam attendance portal built with React, Vite, Node.js, and MySQL.

Student flow:
- Register or log in
- Capture a live face scan
- Receive room number and seat number

Admin flow:
- Log in with the seeded admin account
- View student registrations, face data coverage, room usage, attendance records, and reports

## Stack

- Frontend: React 19 + Vite
- Backend: Node.js HTTP server
- Database: MySQL via `mysql2`

## Setup

1. Install dependencies:

```bash
npm install
```

2. Copy the environment template:

```bash
cp .env.example .env
```

3. Update `.env` with your MySQL credentials.

The server will create the configured database automatically if the MySQL user has permission.

## Run

Start the API server:

```bash
npm run server
```

In a second terminal, start the frontend:

```bash
npm run dev
```

Frontend: [http://localhost:5173](http://localhost:5173)  
API: [http://localhost:4000/api/health](http://localhost:4000/api/health)

## Default Admin Login

- Email: `admin@examspot.edu`
- Password: `Admin@123`

Change these in `.env` before first run if needed.

## Database

- The backend creates `students`, `admins`, `rooms`, and `attendance_records`
- Seed rooms are added automatically
- A manual schema file is included at [server/schema.sql](/Users/giteshgoyal/Desktop/DTI/ExamSpot/server/schema.sql)

## Scripts

- `npm run dev` starts the Vite client
- `npm run server` starts the Node/MySQL API
- `npm run server:watch` starts the API in watch mode
- `npm run build` builds the frontend
- `npm run lint` runs ESLint on frontend and backend files

## Notes

- Student signup and login are stored in MySQL
- Admin login is seeded in MySQL on first backend startup
- Attendance marking automatically allocates room and seat data
- The face scan step uses webcam capture UI for the project workflow; it is not a biometric ML model
