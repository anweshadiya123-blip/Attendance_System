FROM python:3.9-slim

# Set the timezone to match local time (IST)
ENV TZ="Asia/Kolkata"
RUN apt-get update && apt-get install -y tzdata && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy the rest of the application code
COPY . .

# Expose the port the app runs on
EXPOSE 5001

# Command to run the app
CMD ["python", "app.py"]
