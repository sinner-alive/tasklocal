# TaskLocal

TaskLocal is a web platform for local jobs and no-money skill exchange. It now runs only from the local web server at:

```text
http://localhost:5001
```

The Android/Capacitor/emulator setup has been removed.

## Features

- Real Gmail OTP signup and login.
- JWT sessions and bcrypt password hashing.
- Profile photo upload.
- Job posting with required image and location.
- AI-style job routing for relevant workers.
- Search, category filters, urgency filters, and saved jobs.
- Worker apply flow with poster approval or rejection.
- Exact job location reveal only after approval.
- Real-time Socket.IO chat for approved jobs and accepted skill swaps.
- Skill exchange where users trade skills without money.
- Previous jobs, saved jobs, completed jobs, ratings, and reviews.
- Report, block, safety pages, privacy page, and account deletion.

## Run Locally

```bash
cd /Users/vinay/Desktop/Tasklocal/backend
npm install
npm start
```

Then open:

```text
http://localhost:5001
```

## API URL

The frontend uses same-origin API calls. In [frontend/config.js](./frontend/config.js), `apiBaseUrl` is intentionally empty:

```js
window.TASKLOCAL_CONFIG = {
  apiBaseUrl: ""
};
```

That means if the page is opened at `http://localhost:5001`, all API calls also go to `http://localhost:5001`.

## Environment

Copy/edit backend environment values in:

```text
backend/.env
```

Important local value:

```env
ALLOWED_ORIGIN=http://localhost:5001
```

Read [PROJECT_REPORT.md](./PROJECT_REPORT.md) for the full workflow and file-by-file explanation.
