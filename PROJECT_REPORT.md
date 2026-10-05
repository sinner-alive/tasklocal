# TaskLocal - Full Project Report

Prepared on: May 21, 2026  
Project path: `/Users/vinay/Desktop/Tasklocal`  
Launch URL: `http://localhost:5001`  
Project type: Web platform for local jobs, real-time chat, and no-money skill exchange

## 1. Project Summary

TaskLocal is now configured as a local web platform only. The Android, emulator, Capacitor, native wrapper, and bundle setup have been removed. The project launches from the backend server and opens in the browser at:

```text
http://localhost:5001
```

The platform connects people who need local work done with nearby skilled workers. It also includes skill exchange, where users can share skills without money. For example, one user can teach web development and learn DSA, while another user can teach DSA and learn web development.

Main features:

- Real Gmail OTP signup and login.
- Password login with bcrypt password hashing.
- JWT session authentication.
- Profile photo upload.
- Job posting with required job image and required location.
- AI-style routing so relevant jobs appear for relevant workers.
- Job search, category filter, urgency filter, and saved jobs.
- Worker request-to-accept flow.
- Poster approval or rejection of applicants.
- Exact location reveal only after approval.
- Real-time Socket.IO chat after approval.
- Skill exchange matching, offers, accepted swaps, and swap completion.
- Previous jobs, saved jobs, completed jobs, ratings, and reviews.
- Report, block, privacy, safety, support, and account deletion flows.
- Empty production seed data instead of fake/demo users.

## 2. What Was Removed

Removed:

- `android/` native project folder.
- `capacitor.config.json`.
- Root Capacitor `package.json`.
- Root Capacitor `package-lock.json`.
- Root Capacitor `node_modules/`.
- PWA manifest link from `frontend/index.html`.
- Service worker registration from `frontend/js/app.js`.
- `frontend/manifest.json`.
- `frontend/sw.js`.
- Emulator backend URL `http://10.0.2.2:5001`.
- Android/emulator deployment instructions from README and report.

The remaining runnable project is:

```text
backend + frontend served from http://localhost:5001
```

## 3. Tech Stack

### Frontend

- Language: JavaScript.
- Markup: HTML.
- Styling: CSS.
- Architecture: Single page web platform.
- Main file: `frontend/js/app.js`.
- Styling file: `frontend/css/app.css`.
- Runtime config: `frontend/config.js`.
- Realtime client: `frontend/js/socket.io.min.js`.

The frontend uses plain JavaScript rendering. There is no React, Angular, Vue, or build step.

### Backend

- Runtime: Node.js.
- Framework: Express.
- Realtime communication: Socket.IO.
- Authentication: JWT through `jsonwebtoken`.
- Password hashing: `bcryptjs`.
- OTP email: Nodemailer with Gmail SMTP.
- Data storage: JSON file at `backend/data/store.json`.
- Matching/routing: custom rule-based AI-style engine in `backend/src/aiRouter.js`.

## 4. How To Run

Start the backend:

```bash
cd /Users/vinay/Desktop/Tasklocal/backend
npm install
npm start
```

Open the website:

```text
http://localhost:5001
```

Health check:

```text
http://localhost:5001/api/health
```

Expected health response:

```json
{
  "status": "ok",
  "app": "TaskLocal",
  "url": "http://localhost:5001"
}
```

## 5. API URL Setup

The frontend config is:

```js
window.TASKLOCAL_CONFIG = {
  apiBaseUrl: ""
};
```

Empty `apiBaseUrl` means:

- The frontend uses `window.location.origin`.
- If the page is opened at `http://localhost:5001`, all API calls go to `http://localhost:5001`.
- There is no emulator URL.
- There is no native wrapper URL.

This logic is in `frontend/js/app.js`:

```js
const configuredApi = String(APP_CONFIG.apiBaseUrl || "").trim().replace(/\/$/, "");
const API = configuredApi || window.location.origin;
```

## 6. Data Storage

The local database file is:

```text
backend/data/store.json
```

It stores:

- `users`
- `jobs`
- `exchangeOffers`
- `notifications`
- `otpRequests`
- `signupOtpRequests`
- `messages`
- `reports`
- `reviews`

Default shape:

```json
{
  "users": [],
  "jobs": [],
  "exchangeOffers": [],
  "notifications": [],
  "otpRequests": [],
  "signupOtpRequests": [],
  "messages": [],
  "reports": [],
  "reviews": []
}
```

This JSON storage is easy to explain for a project review. For a large production deployment, replace it with PostgreSQL, MongoDB, Firebase, Supabase, or another managed database.

## 7. Main Workflows

### 7.1 Signup With OTP

1. User enters profile details, email, phone, password, location, skills, and learning goals.
2. Frontend calls `POST /api/auth/signup/request-otp`.
3. Backend validates required fields.
4. Backend checks duplicate email.
5. Backend rate-limits OTP request.
6. Backend generates a 6-digit OTP.
7. Backend stores only the hashed OTP.
8. Backend sends OTP through Gmail SMTP.
9. User enters OTP.
10. Frontend calls `POST /api/auth/signup/verify-otp`.
11. Backend verifies OTP and expiry.
12. Backend hashes password with bcrypt.
13. Backend creates user.
14. Backend signs JWT.
15. Frontend stores token and user in local storage.

### 7.2 Login

The platform supports:

- Password login through `POST /api/auth/login`.
- OTP login through `POST /api/auth/request-otp` and `POST /api/auth/verify-otp`.

Deleted users cannot log in.

### 7.3 Posting A Job

1. User fills title, description, category, urgency, budget, image, and location.
2. Browser converts the image into compressed base64.
3. Frontend can call `POST /api/ai/task-preview` to preview category, budget, and matched workers.
4. Frontend calls `POST /api/jobs`.
5. Backend rejects missing image or missing location.
6. Backend creates job.
7. AI router scores users against the job.
8. Relevant workers receive notifications.

### 7.4 AI-Style Routing

The routing engine is transparent and rule-based. It checks:

- Job title.
- Job description.
- Job category.
- Worker skills.
- Worker bio.
- Worker location.
- Urgency.

Example:

- A fan repair job scores higher for electrical/mechanic-style workers.
- A carpentry-only profile scores lower.
- The feed sorts higher scoring jobs first.

### 7.5 Apply And Approve

1. Worker clicks Request to accept.
2. Backend stores pending application.
3. Poster receives notification.
4. Poster approves or rejects.
5. Approved worker gets chat access and exact location.
6. Rejected worker does not get protected details.

### 7.6 Real-Time Chat

Chat uses Socket.IO.

Allowed chat situations:

- Approved job poster and approved worker.
- Accepted skill exchange users.

The backend checks chat permission before:

- Loading chat history.
- Joining a Socket.IO chat room.
- Sending a message.

### 7.7 Skill Exchange

The platform compares:

- Skills a user can teach.
- Skills a user wants to learn.

If two users can help each other, they appear as a match. Users can send exchange offers, accept or decline, chat after acceptance, and mark the swap completed.

### 7.8 Ratings And History

After a job is completed:

- Poster can review approved worker.
- Rating is stored in `reviews`.
- Worker average rating and review count are recalculated.
- Profile history shows posted, worked, saved, completed, and reviewed jobs.

### 7.9 Safety

Implemented safety features:

- Report job/user/chat/message.
- Block another user.
- Delete own account.
- Hide exact location until approval.
- Hide private email/phone from public user objects.
- Deny blocked users from direct chat.

## 8. API Endpoints

### Auth

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Server health check |
| POST | `/api/auth/register` | Compatibility response pointing to OTP signup |
| POST | `/api/auth/signup/request-otp` | Send signup OTP |
| POST | `/api/auth/signup/verify-otp` | Verify signup OTP and create account |
| POST | `/api/auth/login` | Password login |
| POST | `/api/auth/request-otp` | Send login OTP |
| POST | `/api/auth/verify-otp` | Verify login OTP |

### Profile

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/me` | Get current profile |
| PATCH | `/api/me` | Update profile and profile photo |
| DELETE | `/api/me` | Delete/anonymize account |

### Jobs

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/feed` | Dashboard data with ranked jobs |
| GET | `/api/jobs` | Search/filter job list |
| POST | `/api/jobs` | Create a job |
| POST | `/api/ai/task-preview` | Preview AI category, budget, and matched workers |
| POST | `/api/jobs/:id/apply` | Apply for a job |
| PATCH | `/api/jobs/:id/applicants/:userId` | Approve or reject applicant |
| POST | `/api/jobs/:id/save` | Save or unsave job |
| PATCH | `/api/jobs/:id/status` | Mark assigned job completed |
| POST | `/api/jobs/:id/review` | Review worker |
| GET | `/api/jobs/history` | Load previous jobs and reviews |

### Skill Exchange

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/exchanges/matches` | Get mutual skill matches |
| GET | `/api/exchanges/offers` | Get sent/received exchange offers |
| POST | `/api/exchanges/offers` | Send exchange offer |
| PATCH | `/api/exchanges/offers/:id` | Accept, decline, or complete offer |

### Notifications, Chat, Safety

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/notifications` | List notifications |
| POST | `/api/notifications/read-all` | Mark all read |
| PATCH | `/api/notifications/:id/read` | Mark one read |
| GET | `/api/chat/:chatId` | Load chat messages |
| POST | `/api/reports` | Create report |
| POST | `/api/users/:id/block` | Block user |

## 9. Backend File Explanation

### `backend/server.js`

This is the main server file.

Line map:

- Lines 1-21: Import packages and local modules.
- Lines 23-43: Create Express server, HTTP server, CORS allowlist, and Socket.IO server.
- Lines 44-61: Add JSON parser, security headers, and static frontend serving.
- Lines 63-84: Email, OTP, and rate-limit helpers.
- Lines 87-98: Image validation helpers.
- Lines 100-112: Notification helper.
- Lines 114-144: Applicant, blocking, chat id, and tag helpers.
- Lines 146-172: Job decoration before sending to frontend.
- Lines 174-199: Skill match calculation.
- Lines 201-429: Auth routes.
- Lines 432-454: Profile routes.
- Lines 456-529: Feed and job listing routes.
- Lines 531-583: Job creation and AI preview.
- Lines 585-729: Apply, approve/reject, save, and complete job routes.
- Lines 731-809: Reviews and job history.
- Lines 811-832: Skill exchange read routes.
- Lines 834-862: Notification routes.
- Lines 864-940: Report, block, and account deletion routes.
- Lines 942-993: Exchange offer create/update routes.
- Lines 995-1038: Chat access and chat history.
- Lines 1040-1096: Socket.IO auth, room join, message save, and message broadcast.
- Lines 1098-1104: Frontend fallback and server start.

### `backend/src/store.js`

Purpose: JSON database helper.

- `readStore()` reads database file.
- `writeStore()` writes formatted JSON.
- `withStore()` reads, mutates, writes, and returns result.
- `makeId()` creates unique ids.
- `toTagList()` normalizes skills.
- `publicUser()` removes private fields before exposing user data.

### `backend/src/auth.js`

Purpose: JWT authentication.

- `signToken()` creates JWT.
- `requireAuth()` protects routes.
- `authPayload()` returns token and logged-in user data.

### `backend/src/mailer.js`

Purpose: Sends OTP emails through Gmail SMTP using Nodemailer.

### `backend/src/aiRouter.js`

Purpose: Job and skill matching.

- `inferJobSignals()` detects category and required skills.
- `suggestBudget()` suggests budget based on category and urgency.
- `scoreJobForUser()` calculates relevance score.
- `rankJobsForUser()` sorts jobs for feed.
- `buildJobNotifications()` chooses who should be notified.
- `skillSuggestionsForUser()` finds skill exchange matches.
- `previewTaskRoute()` previews routing before job post.

## 10. Frontend File Explanation

### `frontend/index.html`

Loads:

- `frontend/config.js`
- `frontend/js/socket.io.min.js`
- `frontend/js/app.js`
- `frontend/css/app.css`

The browser entry URL is `http://localhost:5001`.

### `frontend/config.js`

Keeps `apiBaseUrl` empty so frontend and backend use the same origin.

### `frontend/js/app.js`

This is the main frontend file.

Line map:

- Lines 1-3: Read API config and default to `window.location.origin`.
- Lines 5-39: Global state and route names.
- Lines 42-79: Session/local storage helpers.
- Lines 81-101: Socket.IO connection.
- Lines 103-175: UI utility helpers.
- Lines 177-198: Central API wrapper.
- Lines 200-206: Main render function.
- Lines 208-302: Auth screen.
- Lines 304-345: Main layout, topbar, and bottom navigation.
- Lines 347-435: Home and notifications.
- Lines 437-587: Jobs screen, search, filters, compose form, and AI preview.
- Lines 589-662: Job cards and applicant UI.
- Lines 664-777: Skill exchange views.
- Lines 779-891: Profile screen.
- Lines 893-940: History and previous jobs.
- Lines 953-1010: Login/signup/OTP request functions.
- Lines 1012-1049: Image conversion and profile photo saving.
- Lines 1051-1108: Data loading functions.
- Lines 1110-1183: Chat overlay.
- Lines 1185-1522: Click handlers.
- Lines 1524-1595: Form submit handlers.
- Lines 1597-1652: Input and change handlers.
- Lines 1654-1689: Route changes, old cache cleanup, and boot.

### `frontend/css/app.css`

This file controls the visual design:

- Auth layout.
- Form inputs.
- Buttons.
- Home dashboard.
- Job cards.
- Search filters.
- Skill exchange cards.
- Profile editor.
- History cards.
- Bottom navigation.
- Toast messages.
- Chat overlay.
- Responsive mobile-friendly layout.

## 11. Environment Variables

Example file:

```text
backend/.env.example
```

Important values:

```env
PORT=5001
JWT_SECRET=replace-with-a-long-random-secret
JWT_EXPIRES=7d
ALLOWED_ORIGIN=http://localhost:5001
EMAIL_SERVICE=gmail
EMAIL_USER=your-gmail-address@gmail.com
EMAIL_PASS=your-16-character-gmail-app-password
```

Explanation:

- `PORT`: local server port.
- `JWT_SECRET`: secret used to sign session tokens.
- `JWT_EXPIRES`: login token lifetime.
- `ALLOWED_ORIGIN`: allowed browser origin.
- `EMAIL_USER`: Gmail account for OTP.
- `EMAIL_PASS`: Gmail app password.

## 12. Security

Implemented:

- Passwords are hashed with bcrypt.
- OTPs are hashed before storage.
- OTPs expire after 5 minutes.
- Signup/login OTP requests are rate-limited.
- Password login is rate-limited.
- JWT protects private routes.
- Deleted users cannot use old tokens.
- Public user objects hide email, phone, password, and password hash.
- Exact location is locked until approval.
- Chat access is checked on REST and Socket.IO.
- Blocked users cannot continue direct chat.
- Account deletion anonymizes sensitive user data.

## 13. How To Explain To Supervisor

Start with:

> TaskLocal is a web platform for local work and skill exchange. I built it with Node.js, Express, Socket.IO, JWT authentication, Gmail OTP, and a plain JavaScript frontend. It lets users post local jobs with images and locations, routes jobs to relevant workers, allows approval before location sharing, supports real-time chat, and includes skill exchange without money.

Then explain the flow:

1. User signs up with OTP.
2. User adds skills and learning goals.
3. Poster creates a job with image and location.
4. AI-style engine ranks the job for relevant workers.
5. Worker requests to accept job.
6. Poster approves or rejects.
7. Exact location and chat unlock after approval.
8. Job can be completed and reviewed.
9. Skill exchange matches users who can teach each other.

## 14. Verification Checklist

Use these commands:

```bash
cd /Users/vinay/Desktop/Tasklocal
node --check backend/server.js
node --check frontend/js/app.js
```

Run server:

```bash
cd /Users/vinay/Desktop/Tasklocal/backend
npm start
```

Open:

```text
http://localhost:5001
```

## 15. Conclusion

TaskLocal is now a clean local web project. The native wrapper and emulator setup have been removed. The website launches from one URL, `http://localhost:5001`, and all frontend API calls go to the same origin automatically.
