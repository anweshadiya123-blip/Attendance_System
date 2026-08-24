document.addEventListener('DOMContentLoaded', () => {
    
    // --- Signup Logic ---
    const signupForm = document.getElementById('signup-form');
    if (signupForm) {
        signupForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const formData = new FormData(signupForm);
            
            try {
                const response = await fetch('/signup', {
                    method: 'POST',
                    body: formData
                });
                
                const result = await response.json();
                const alertEl = document.getElementById('signup-alert');
                
                if (response.ok) {
                    signupForm.classList.add('hidden');
                    alertEl.classList.add('hidden');
                    
                    const resultDiv = document.getElementById('qr-result');
                    resultDiv.classList.remove('hidden');
                    
                    document.getElementById('qr-image').src = result.qr_url;
                    document.getElementById('qr-token-display').textContent = result.qr_token;
                    document.getElementById('qr-download').href = result.qr_url;
                } else {
                    alertEl.textContent = result.error || 'An error occurred';
                    alertEl.className = 'alert alert-error';
                    alertEl.classList.remove('hidden');
                }
            } catch (err) {
                console.error(err);
                const alertEl = document.getElementById('signup-alert');
                alertEl.textContent = 'Network error. Please try again.';
                alertEl.className = 'alert alert-error';
                alertEl.classList.remove('hidden');
            }
        });
    }

    // --- Scanner & Attendance Logic ---
    const readerContainer = document.getElementById('reader-container');
    const actionContainer = document.getElementById('action-container');
    let html5QrCode = null;
    let currentEmployeeToken = null;
    
    // Webcam Elements
    const video = document.getElementById('webcam');
    const canvas = document.getElementById('canvas');
    let webcamStream = null;

    if (document.getElementById('reader')) {
        // Initialize QR Scanner directly using the camera
        html5QrCode = new Html5Qrcode("reader");
        const config = { fps: 10, qrbox: { width: 250, height: 250 } };
        
        // Try environment camera first, fallback to user camera
        html5QrCode.start({ facingMode: "environment" }, config, onScanSuccess, onScanFailure)
            .catch(err => {
                html5QrCode.start({ facingMode: "user" }, config, onScanSuccess, onScanFailure)
                    .catch(e => {
                        const alertEl = document.getElementById('scanner-alert');
                        alertEl.textContent = 'Could not access camera. Please allow camera permissions.';
                        alertEl.className = 'alert alert-error';
                        alertEl.classList.remove('hidden');
                    });
            });
    }

    function onScanSuccess(decodedText, decodedResult) {
        // Stop scanning, hide scanner, show details and webcam
        if (html5QrCode) {
            html5QrCode.pause(true);
        }
        fetchEmployeeDetails(decodedText);
    }

    function onScanFailure(error) {
        // handle scan failure silently
    }

    async function fetchEmployeeDetails(qrToken) {
        const alertEl = document.getElementById('scanner-alert');
        alertEl.classList.add('hidden');
        
        try {
            const response = await fetch(`/api/employee/${qrToken}`);
            const data = await response.json();
            
            if (response.ok) {
                currentEmployeeToken = qrToken;
                
                // Populate details
                document.getElementById('emp-name').textContent = data.name;
                document.getElementById('emp-email').textContent = data.email;
                
                const checkinEl = document.getElementById('status-checkin');
                const checkoutEl = document.getElementById('status-checkout');
                const statusTodayEl = document.getElementById('status-today');
                
                if (data.attendance) {
                    checkinEl.textContent = data.attendance.checkin_time ? formatTime(data.attendance.checkin_time) : 'Not yet';
                    checkoutEl.textContent = data.attendance.checkout_time ? formatTime(data.attendance.checkout_time) : 'Not yet';
                    
                    statusTodayEl.textContent = data.attendance.status || 'N/A';
                    if (data.attendance.status === 'Present') {
                        statusTodayEl.className = 'badge present';
                    } else if (data.attendance.status === 'Absent') {
                        statusTodayEl.className = 'badge absent';
                    } else {
                        statusTodayEl.className = 'badge na';
                    }
                    
                    // Logic to show/hide buttons
                    if (data.attendance.checkin_time) {
                        document.getElementById('btn-checkin').classList.add('hidden');
                        document.getElementById('btn-checkout').classList.remove('hidden');
                    } else {
                        document.getElementById('btn-checkin').classList.remove('hidden');
                        document.getElementById('btn-checkout').classList.add('hidden');
                    }
                } else {
                    checkinEl.textContent = 'Not yet';
                    checkoutEl.textContent = 'Not yet';
                    statusTodayEl.textContent = 'N/A';
                    statusTodayEl.className = 'badge na';
                    
                    document.getElementById('btn-checkin').classList.remove('hidden');
                    document.getElementById('btn-checkout').classList.add('hidden');
                }
                
                // Switch UI
                document.getElementById('reader-container').classList.add('hidden');
                actionContainer.classList.remove('hidden');
                
                // Start webcam
                startWebcam();
            } else {
                alertEl.textContent = data.error || 'Invalid QR Code';
                alertEl.className = 'alert alert-error hidden';
                alertEl.classList.remove('hidden');
                if (html5QrCode) html5QrCode.resume();
            }
        } catch (err) {
            console.error(err);
            alertEl.textContent = 'Network error fetching details.';
            alertEl.className = 'alert alert-error hidden';
            alertEl.classList.remove('hidden');
            if (html5QrCode) html5QrCode.resume();
        }
    }

    async function startWebcam() {
        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
            try {
                webcamStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" } });
                video.srcObject = webcamStream;
            } catch (err) {
                console.error("Error accessing webcam:", err);
                const alertEl = document.getElementById('scanner-alert');
                alertEl.textContent = 'Could not access webcam for photo capture.';
                alertEl.className = 'alert alert-error hidden';
                alertEl.classList.remove('hidden');
            }
        }
    }

    function stopWebcam() {
        if (webcamStream) {
            webcamStream.getTracks().forEach(track => track.stop());
            video.srcObject = null;
        }
    }

    function capturePhoto() {
        const context = canvas.getContext('2d');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/jpeg');
    }

    function formatTime(timestampStr) {
        if (!timestampStr) return '';
        const date = new Date(timestampStr);
        return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }

    async function submitAttendance(action) {
        const photoData = capturePhoto();
        const alertEl = document.getElementById('scanner-alert');
        alertEl.classList.add('hidden');
        
        try {
            const response = await fetch('/api/attendance', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    qr_token: currentEmployeeToken,
                    action: action,
                    photo: photoData
                })
            });
            
            const data = await response.json();
            if (response.ok) {
                alertEl.textContent = data.message;
                alertEl.className = 'alert alert-success hidden';
                alertEl.classList.remove('hidden');
                
                // Reset state after a short delay
                setTimeout(() => {
                    resetScanner();
                }, 2000);
            } else {
                alertEl.textContent = data.error;
                alertEl.className = 'alert alert-error hidden';
                alertEl.classList.remove('hidden');
            }
        } catch (err) {
            console.error(err);
            alertEl.textContent = 'Network error recording attendance.';
            alertEl.className = 'alert alert-error hidden';
            alertEl.classList.remove('hidden');
        }
    }

    function resetScanner() {
        stopWebcam();
        currentEmployeeToken = null;
        actionContainer.classList.add('hidden');
        document.getElementById('reader-container').classList.remove('hidden');
        
        const alertEl = document.getElementById('scanner-alert');
        alertEl.classList.add('hidden');
        
        if (html5QrCode) {
            html5QrCode.resume();
        }
    }

    // Bind action buttons
    const btnCheckin = document.getElementById('btn-checkin');
    if (btnCheckin) {
        btnCheckin.addEventListener('click', () => submitAttendance('checkin'));
    }

    const btnCheckout = document.getElementById('btn-checkout');
    if (btnCheckout) {
        btnCheckout.addEventListener('click', () => submitAttendance('checkout'));
    }

    const btnCancel = document.getElementById('btn-cancel');
    if (btnCancel) {
        btnCancel.addEventListener('click', () => {
            resetScanner();
        });
    }
});
