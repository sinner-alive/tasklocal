# TaskLocal 📍

TaskLocal is a hyperlocal job platform that connects people in the same neighborhood for tasks and services. It includes real-time chat, job posting, and automated notifications.

## 🚀 Getting Started

Follow these steps to get the project running on your local machine.

### 1. Prerequisites
- **Node.js** (v18 or higher)
- **MongoDB** (Running locally or a cloud instance like MongoDB Atlas)

### 2. Clone the Repository
```bash
git clone https://github.com/sinner-alive/tasklocal.git
cd tasklocal
```

### 3. Backend Setup
Go to the backend directory and install dependencies:
```bash
cd backend
npm install
```

### 4. Environment Variables
Create a `.env` file in the `backend` folder and copy the contents from `.env.example`:
```bash
cp .env.example .env
```
Open the `.env` file and update the following:
- `MONGODB_URI`: Your MongoDB connection string.
- `JWT_SECRET`: A secure random string for authentication.
- `EMAIL_USER` & `EMAIL_PASS`: For email notifications (e.g., Gmail App Password).

### 5. Start the Application
First, ensure your MongoDB service is running. Then start the server:
```bash
# In the backend directory
npm run dev
```

The application will be available at: [http://localhost:5001](http://localhost:5001)

## 🛠 Features
- **Job Posting:** Users can post and browse hyperlocal jobs.
- **Real-time Chat:** Built with Socket.io for instant communication.
- **Notifications:** Email alerts for new messages and job updates.
- **User Profiles:** Manage skills and profile information.
- **Responsive Design:** Optimized for both mobile and desktop.

## 📂 Project Structure
- `/backend`: Express.js server, Mongoose models, and API routes.
- `/frontend`: Vanilla JS, CSS, and HTML for the user interface.
