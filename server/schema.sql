CREATE DATABASE IF NOT EXISTS examspot
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE examspot;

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
);

CREATE TABLE IF NOT EXISTS admins (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(180) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS rooms (
  id INT AUTO_INCREMENT PRIMARY KEY,
  room_number VARCHAR(20) NOT NULL UNIQUE,
  capacity INT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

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
);

INSERT INTO rooms (room_number, capacity)
VALUES
  ('A-203', 30),
  ('A-204', 30),
  ('B-101', 40),
  ('B-102', 40)
ON DUPLICATE KEY UPDATE capacity = VALUES(capacity);
