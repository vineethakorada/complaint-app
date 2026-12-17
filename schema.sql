CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,name TEXT NOT NULL,email TEXT NOT NULL UNIQUE,password TEXT NOT NULL,role TEXT NOT NULL DEFAULT 'user');
CREATE TABLE IF NOT EXISTS departments(id INTEGER PRIMARY KEY,name TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS complaints(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),title TEXT NOT NULL,description TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'Submitted',department_id INTEGER REFERENCES departments(id),created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS attachments(id INTEGER PRIMARY KEY,complaint_id INTEGER NOT NULL REFERENCES complaints(id),original_name TEXT,stored_name TEXT);
CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY,complaint_id INTEGER NOT NULL REFERENCES complaints(id),status TEXT,note TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
INSERT OR IGNORE INTO departments(name) VALUES ('Public Works'),('Water Supply'),('Electricity'),('Sanitation'),('IT Support'),('General');
