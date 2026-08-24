import os
import uuid
import sqlite3
import base64
from datetime import datetime
from flask import Flask, render_template, request, jsonify, url_for
import qrcode
#from io import BytesIO

app = Flask(__name__)
app.config['DATABASE'] = 'attendance.db'
app.config['UPLOAD_FOLDER'] = os.path.join('static', 'uploads')

# Ensure upload directory exists
os.makedirs(app.config['UPLOAD_FOLDER'], exist_ok=True)
os.makedirs(os.path.join(app.config['UPLOAD_FOLDER'], 'qrcodes'), exist_ok=True)
os.makedirs(os.path.join(app.config['UPLOAD_FOLDER'], 'photos'), exist_ok=True)

def get_db_connection():
    conn = sqlite3.connect(app.config['DATABASE'])
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    conn = get_db_connection()
    # Create Employees table
    conn.execute('''
        CREATE TABLE IF NOT EXISTS employee (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            email TEXT UNIQUE NOT NULL,
            qr_token TEXT UNIQUE NOT NULL,
            signup_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    # Create Attendance table
    conn.execute('''
        CREATE TABLE IF NOT EXISTS attendance (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            employee_id INTEGER,
            date DATE NOT NULL,
            checkin_time TIMESTAMP,
            checkout_time TIMESTAMP,
            checkin_photo TEXT,
            checkout_photo TEXT,
            status TEXT,
            FOREIGN KEY (employee_id) REFERENCES employee (id),
            UNIQUE(employee_id, date)
        )
    ''')
    conn.commit()
    conn.close()

# Initialize DB on startup
if not os.path.exists(app.config['DATABASE']):
    init_db()

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/signup', methods=['GET', 'POST'])
def signup():
    if request.method == 'POST':
        name = request.form.get('name')
        email = request.form.get('email')
        
        if not name or not email:
            return jsonify({'error': 'Name and email are required'}), 400
            
        conn = get_db_connection()
        
        # Check if email exists
        cur = conn.execute('SELECT id FROM employee WHERE email = ?', (email,))
        if cur.fetchone() is not None:
            conn.close()
            return jsonify({'error': 'Email already exists'}), 400
            
        # Generate unique token
        qr_token = str(uuid.uuid4())
        
        # Generate QR code image
        qr = qrcode.QRCode(version=1, box_size=10, border=5)
        qr.add_data(qr_token)
        qr.make(fit=True)
        img = qr.make_image(fill_color="black", back_color="white")
        
        qr_filename = f"{qr_token}.png"
        qr_path = os.path.join(app.config['UPLOAD_FOLDER'], 'qrcodes', qr_filename)
        img.save(qr_path)
        
        # Save to DB
        conn.execute('INSERT INTO employee (name, email, qr_token) VALUES (?, ?, ?)', (name, email, qr_token))
        conn.commit()
        conn.close()
        
        qr_url = url_for('static', filename=f'uploads/qrcodes/{qr_filename}')
        return jsonify({
            'success': True,
            'message': 'Employee registered successfully',
            'qr_url': qr_url,
            'qr_token': qr_token
        })
        
    return render_template('signup.html')

@app.route('/scan')
def scan():
    return render_template('scan.html')

@app.route('/api/employee/<qr_token>', methods=['GET'])
def get_employee(qr_token):
    conn = get_db_connection()
    cur = conn.execute('SELECT * FROM employee WHERE qr_token = ?', (qr_token,))
    employee = cur.fetchone()
    
    if employee is None:
        conn.close()
        return jsonify({'error': 'Invalid QR code or employee not found'}), 404
        
    # Get today's attendance
    today = datetime.now().strftime('%Y-%m-%d')
    cur = conn.execute('SELECT * FROM attendance WHERE employee_id = ? AND date = ?', (employee['id'], today))
    attendance = cur.fetchone()
    conn.close()
    
    return jsonify({
        'id': employee['id'],
        'name': employee['name'],
        'email': employee['email'],
        'attendance': dict(attendance) if attendance else None
    })

def save_base64_image(b64_string, prefix):
    # Format: data:image/jpeg;base64,...
    if ',' in b64_string:
        b64_string = b64_string.split(',')[1]
    
    img_data = base64.b64decode(b64_string)
    filename = f"{prefix}_{datetime.now().strftime('%Y%m%d%H%M%S')}_{uuid.uuid4().hex[:6]}.jpg"
    filepath = os.path.join(app.config['UPLOAD_FOLDER'], 'photos', filename)
    
    with open(filepath, 'wb') as f:
        f.write(img_data)
        
    return f'uploads/photos/{filename}'

@app.route('/api/attendance', methods=['POST'])
def record_attendance():
    data = request.json
    qr_token = data.get('qr_token')
    action = data.get('action') # 'checkin' or 'checkout'
    photo_b64 = data.get('photo')
    
    if not all([qr_token, action, photo_b64]):
        return jsonify({'error': 'Missing required fields'}), 400
        
    conn = get_db_connection()
    cur = conn.execute('SELECT id FROM employee WHERE qr_token = ?', (qr_token,))
    employee = cur.fetchone()
    
    if not employee:
        conn.close()
        return jsonify({'error': 'Employee not found'}), 404
        
    employee_id = employee['id']
    now = datetime.now()
    today = now.strftime('%Y-%m-%d')
    current_time_str = now.strftime('%Y-%m-%d %H:%M:%S')
    
    cur = conn.execute('SELECT * FROM attendance WHERE employee_id = ? AND date = ?', (employee_id, today))
    attendance = cur.fetchone()
    
    if action == 'checkin':
        if attendance and attendance['checkin_time']:
            conn.close()
            return jsonify({'error': 'Already checked in for today'}), 400
            
        if now.hour >= 11:
            if attendance:
                conn.execute('''
                    UPDATE attendance 
                    SET status = 'Absent'
                    WHERE id = ?
                ''', (attendance['id'],))
            else:
                conn.execute('''
                    INSERT INTO attendance (employee_id, date, status)
                    VALUES (?, ?, 'Absent')
                ''', (employee_id, today))
            conn.commit()
            conn.close()
            return jsonify({'error': 'Check-in after 11 AM is not allowed. You have been automatically marked absent.'}), 400
            
        status = 'Present'
        photo_path = save_base64_image(photo_b64, 'in')
        
        if attendance:
            # Update existing row if for some reason it exists without checkin
            conn.execute('''
                UPDATE attendance 
                SET checkin_time = ?, checkin_photo = ?, status = ?
                WHERE id = ?
            ''', (current_time_str, photo_path, status, attendance['id']))
        else:
            conn.execute('''
                INSERT INTO attendance (employee_id, date, checkin_time, checkin_photo, status)
                VALUES (?, ?, ?, ?, ?)
            ''', (employee_id, today, current_time_str, photo_path, status))
            
        conn.commit()
        conn.close()
        return jsonify({'success': True, 'message': 'Check-in recorded', 'status': status, 'time': current_time_str})
        
    elif action == 'checkout':
        if not attendance or not attendance['checkin_time']:
            conn.close()
            return jsonify({'error': 'Must check in before checking out'}), 400
            
        photo_path = save_base64_image(photo_b64, 'out')
        
        # If there's an existing checkout photo, we could optionally delete it from disk
        if attendance['checkout_photo']:
            old_path = os.path.join(app.root_path, 'static', attendance['checkout_photo'])
            if os.path.exists(old_path):
                try:
                    os.remove(old_path)
                except:
                    pass
                    
        conn.execute('''
            UPDATE attendance 
            SET checkout_time = ?, checkout_photo = ?
            WHERE id = ?
        ''', (current_time_str, photo_path, attendance['id']))
        conn.commit()
        conn.close()
        
        return jsonify({'success': True, 'message': 'Check-out recorded', 'time': current_time_str})
        
    else:
        conn.close()
        return jsonify({'error': 'Invalid action'}), 400

if __name__ == '__main__':
    app.run(host='0.0.0.0', debug=True, port=5001)
