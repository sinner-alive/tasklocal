require("dotenv").config();

const bcrypt = require("bcryptjs");
const cors = require("cors");
const crypto = require("crypto");
const express = require("express");
const path = require("path");
const http = require("http");
const socketIo = require("socket.io");
const jwt = require("jsonwebtoken");

const { requireAuth, authPayload } = require("./src/auth");
const { sendOtpEmail } = require("./src/mailer");
const {
  buildJobNotifications,
  inferJobSignals,
  previewTaskRoute,
  rankJobsForUser,
  skillSuggestionsForUser
} = require("./src/aiRouter");
const { makeId, publicUser, readStore, toTagList, withStore } = require("./src/store");

const app = express();
const httpServer = http.createServer(app);
const PORT = process.env.PORT || 5001;
const frontendPath = path.join(__dirname, "../frontend");
const JWT_SECRET = process.env.JWT_SECRET || "tasklocal-local-development-secret";
const OTP_TTL_MS = 5 * 60 * 1000;
const requestBuckets = new Map();
const allowedOrigins = String(process.env.ALLOWED_ORIGIN || "*")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
const corsOrigin = (origin, callback) => {
  if (!origin || allowedOrigins.includes("*") || allowedOrigins.includes(origin)) {
    callback(null, true);
    return;
  }
  callback(new Error(`Origin ${origin} is not allowed by CORS`));
};
const io = socketIo(httpServer, { cors: { origin: corsOrigin } });

app.use(cors({ origin: corsOrigin }));
app.use(express.json({ limit: "4mb" }));
app.disable("x-powered-by");

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(self)");
  if (process.env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  next();
});

if (process.env.NODE_ENV === "production" && (!process.env.JWT_SECRET || JWT_SECRET === "tasklocal-local-development-secret")) {
  throw new Error("JWT_SECRET must be set to a strong private value in production.");
}

app.use(express.static(frontendPath));

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function hashOtp(email, otp) {
  return crypto
    .createHash("sha256")
    .update(`${normalizeEmail(email)}:${String(otp).trim()}:${JWT_SECRET}`)
    .digest("hex");
}

function generateOtp() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

function checkRateLimit(key, max, windowMs) {
  const now = Date.now();
  const bucket = requestBuckets.get(key) || [];
  const recent = bucket.filter((time) => now - time < windowMs);
  recent.push(now);
  requestBuckets.set(key, recent);
  return recent.length <= max;
}

function isProfilePhoto(value) {
  if (value === "" || value === null) return true;
  return typeof value === "string"
    && /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(value)
    && value.length <= 1_500_000;
}

function isImageDataUrl(value) {
  return typeof value === "string"
    && /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(value)
    && value.length <= 2_500_000;
}

function notification(userId, type, title, body, link, meta = {}) {
  return {
    id: makeId("n"),
    userId,
    type,
    title,
    body,
    link,
    read: false,
    createdAt: new Date().toISOString(),
    meta
  };
}

function findApprovedApplication(job, userId) {
  return (job?.applicants || []).find((item) => item.userId === userId && item.status === "approved");
}

function isBlockedBetween(store, leftUserId, rightUserId) {
  if (!leftUserId || !rightUserId) return false;
  const left = store.users.find((user) => user.id === leftUserId);
  const right = store.users.find((user) => user.id === rightUserId);
  return Boolean(
    left?.blockedUsers?.includes(rightUserId)
    || right?.blockedUsers?.includes(leftUserId)
    || left?.deletedAt
    || right?.deletedAt
  );
}

function jobChatId(jobId, workerId) {
  return `job:${jobId}:${workerId}`;
}

function swapChatId(offerId) {
  return `swap:${offerId}`;
}

function sameTag(a, b) {
  return String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
}

function intersect(left = [], right = []) {
  return left.filter((item) => right.some((candidate) => sameTag(item, candidate)));
}

function decorateJob(job, users, viewerId = "") {
  const poster = users.find((user) => user.id === job.createdBy);
  const isPoster = viewerId && job.createdBy === viewerId;
  const approvedWorker = viewerId && findApprovedApplication(job, viewerId);
  const showExactLocation = Boolean(isPoster || approvedWorker);
  const reviews = readStore().reviews || [];

  return {
    ...job,
    location: showExactLocation ? job.location : "",
    lat: showExactLocation ? job.lat : undefined,
    lng: showExactLocation ? job.lng : undefined,
    locationLocked: !showExactLocation,
    ai: job.ai || inferJobSignals(job),
    poster: publicUser(poster),
    acceptedWorker: publicUser(users.find((user) => user.id === job.acceptedWorkerId)),
    saved: Boolean(viewerId && users.find((user) => user.id === viewerId)?.savedJobs?.includes(job.id)),
    reviewedByViewer: Boolean(viewerId && reviews.some((review) => review.jobId === job.id && review.reviewerId === viewerId)),
    review: reviews.find((review) => review.jobId === job.id) || null,
    applicants: (job.applicants || []).map((applicant) => ({
      ...applicant,
      user: publicUser(users.find((user) => user.id === applicant.userId)),
      chatId: applicant.status === "approved" ? jobChatId(job.id, applicant.userId) : null
    })),
    applicantsCount: job.applicants?.length || 0
  };
}

function computeSkillMatches(currentUser, users) {
  return users
    .filter((user) => user.id !== currentUser.id && !user.deletedAt)
    .map((user) => {
      const youCanTeach = intersect(currentUser.skillsTeach, user.skillsLearn);
      const theyCanTeach = intersect(user.skillsTeach, currentUser.skillsLearn);
      const sameLocation = currentUser.location && sameTag(currentUser.location, user.location);
      const mutual = youCanTeach.length > 0 && theyCanTeach.length > 0;
      const score = (youCanTeach.length * 2) + (theyCanTeach.length * 2) + (mutual ? 4 : 0) + (sameLocation ? 1 : 0);

      return {
        user: publicUser(user),
        mutual,
        score,
        youCanTeach,
        theyCanTeach,
        reasons: [
          youCanTeach.length ? `They want ${youCanTeach[0]}` : null,
          theyCanTeach.length ? `They teach ${theyCanTeach[0]}` : null,
          sameLocation ? "Nearby" : null
        ].filter(Boolean)
      };
    })
    .filter((match) => match.score > 0)
    .sort((a, b) => b.score - a.score);
}

app.get("/api/health", (req, res) => {
  res.json({ status: "ok", app: "TaskLocal", url: `http://localhost:${PORT}`, time: new Date().toISOString() });
});

app.post("/api/auth/register", async (req, res) => {
  res.status(410).json({ message: "Direct signup is disabled. Request and verify the email OTP first." });
});

app.post("/api/auth/signup/request-otp", async (req, res) => {
  try {
    const { name, email, password, location } = req.body;
    const cleanEmail = normalizeEmail(email);
    const limitKey = `signup:${cleanEmail || req.ip}`;

    if (!checkRateLimit(limitKey, 5, 15 * 60 * 1000)) {
      return res.status(429).json({ message: "Too many OTP requests. Try again later." });
    }

    if (!name || !cleanEmail || !password || !location) {
      return res.status(400).json({ message: "Name, email, password and location are required." });
    }

    if (!/^\S+@\S+\.\S+$/.test(cleanEmail)) {
      return res.status(400).json({ message: "Enter a valid email address." });
    }

    if (String(password).length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters." });
    }

    const otp = generateOtp();
    const passwordHash = await bcrypt.hash(String(password), 10);

    const result = withStore((store) => {
      if (store.users.some((item) => normalizeEmail(item.email) === cleanEmail)) {
        return { status: 409, message: "Email is already registered. Please sign in." };
      }

      const now = Date.now();
      store.signupOtpRequests = (store.signupOtpRequests || [])
        .filter((item) => item.email !== cleanEmail && Number(item.expiresAt) > now);
      store.signupOtpRequests.push({
        email: cleanEmail,
        codeHash: hashOtp(cleanEmail, otp),
        attempts: 0,
        expiresAt: now + OTP_TTL_MS,
        createdAt: new Date().toISOString(),
        draftUser: {
          name: String(name).trim(),
          email: cleanEmail,
          passwordHash,
          phone: "",
          location: String(location).trim(),
          headline: "New TaskLocal member",
          bio: "",
          avatarColor: "#176B87",
          rating: 0,
          completedJobs: 0,
          availability: "Flexible",
          skillsTeach: toTagList(req.body.skillsTeach),
          skillsLearn: toTagList(req.body.skillsLearn),
          profilePhoto: ""
        }
      });

      return { status: 200, message: "Signup OTP sent to your email.", expiresInSeconds: OTP_TTL_MS / 1000 };
    });

    if (result.status === 200) {
      try {
        await sendOtpEmail(cleanEmail, otp, true);
      } catch (mailError) {
        withStore((store) => {
          store.signupOtpRequests = (store.signupOtpRequests || []).filter((item) => item.email !== cleanEmail);
        });
        throw mailError;
      }
    }

    res.status(result.status).json(result);
  } catch (err) {
    console.error("Signup OTP error:", err);
    res.status(500).json({ message: "Could not send signup OTP. Check your Gmail env values." });
  }
});

app.post("/api/auth/signup/verify-otp", (req, res) => {
  const email = normalizeEmail(req.body.email);
  const otp = String(req.body.otp || "").trim();

  if (!email || !otp) {
    return res.status(400).json({ message: "Email and OTP are required." });
  }

  const result = withStore((store) => {
    const now = Date.now();
    store.signupOtpRequests = (store.signupOtpRequests || []).filter((item) => Number(item.expiresAt) > now);
    const record = store.signupOtpRequests.find((item) => item.email === email);
    if (!record) return { status: 400, message: "Signup OTP expired. Request a new code." };

    record.attempts += 1;
    if (record.attempts > 5) {
      store.signupOtpRequests = store.signupOtpRequests.filter((item) => item.email !== email);
      return { status: 429, message: "Too many OTP attempts. Request a new code." };
    }

    if (record.codeHash !== hashOtp(email, otp)) {
      return { status: 400, message: "Invalid OTP." };
    }

    if (store.users.some((item) => normalizeEmail(item.email) === email)) {
      store.signupOtpRequests = store.signupOtpRequests.filter((item) => item.email !== email);
      return { status: 409, message: "Email is already registered. Please sign in." };
    }

    const user = {
      id: makeId("u"),
      ...record.draftUser
    };
    store.users.push(user);
    store.signupOtpRequests = store.signupOtpRequests.filter((item) => item.email !== email);
    return { status: 201, payload: authPayload(user) };
  });

  if (result.payload) return res.status(result.status).json(result.payload);
  res.status(result.status).json({ message: result.message });
});

app.post("/api/auth/login", async (req, res) => {
  const email = normalizeEmail(req.body.email);
  const password = String(req.body.password || "");
  if (!checkRateLimit(`login:${email || req.ip}`, 12, 15 * 60 * 1000)) {
    return res.status(429).json({ message: "Too many login attempts. Try again later." });
  }

  const user = readStore().users.find((item) => normalizeEmail(item.email) === email);

  if (!user || user.deletedAt || !user.passwordHash) {
    return res.status(401).json({ message: "No account found for that email." });
  }

  const ok = await bcrypt.compare(password, user.passwordHash);

  if (!ok) return res.status(401).json({ message: "Incorrect password." });

  res.json(authPayload(user));
});

app.post("/api/auth/request-otp", async (req, res) => {
  const email = normalizeEmail(req.body.email);
  if (!checkRateLimit(`otp:${email || req.ip}`, 5, 15 * 60 * 1000)) {
    return res.status(429).json({ message: "Too many OTP requests. Try again later." });
  }

  if (!email || !/^\S+@\S+\.\S+$/.test(email)) {
    return res.status(400).json({ message: "Enter a valid email address." });
  }

  let otp = "";
  const result = withStore((store) => {
    const user = store.users.find((item) => normalizeEmail(item.email) === email);
    if (!user || user.deletedAt) return { status: 404, message: "No account found for that email." };

    otp = generateOtp();
    const now = Date.now();
    store.otpRequests = (store.otpRequests || [])
      .filter((item) => item.email !== email && Number(item.expiresAt) > now);
    store.otpRequests.push({
      email,
      codeHash: hashOtp(email, otp),
      attempts: 0,
      expiresAt: now + OTP_TTL_MS,
      createdAt: new Date().toISOString()
    });

    return {
      status: 200,
      message: "OTP sent to your email.",
      expiresInSeconds: OTP_TTL_MS / 1000
    };
  });

  if (result.status === 200 && otp) {
    try {
      await sendOtpEmail(email, otp, false);
    } catch (e) {
      withStore((store) => {
        store.otpRequests = (store.otpRequests || []).filter((item) => item.email !== email);
      });
      console.error("Failed to send OTP email:", e);
      return res.status(500).json({ message: "Could not send OTP email. Check your Gmail env values." });
    }
  }

  res.status(result.status).json(result);
});

app.post("/api/auth/verify-otp", (req, res) => {
  const email = normalizeEmail(req.body.email);
  const otp = String(req.body.otp || "").trim();

  if (!email || !otp) {
    return res.status(400).json({ message: "Email and OTP are required." });
  }

  const result = withStore((store) => {
    const now = Date.now();
    store.otpRequests = (store.otpRequests || []).filter((item) => Number(item.expiresAt) > now);
    const record = store.otpRequests.find((item) => item.email === email);
    if (!record) return { status: 400, message: "OTP expired. Request a new code." };

    record.attempts += 1;
    if (record.attempts > 5) {
      store.otpRequests = store.otpRequests.filter((item) => item.email !== email);
      return { status: 429, message: "Too many OTP attempts. Request a new code." };
    }

    if (record.codeHash !== hashOtp(email, otp)) {
      return { status: 400, message: "Invalid OTP." };
    }

    store.otpRequests = store.otpRequests.filter((item) => item.email !== email);
    const user = store.users.find((item) => normalizeEmail(item.email) === email);
    if (!user) return { status: 404, message: "Account not found." };
    return { status: 200, payload: authPayload(user) };
  });

  if (result.payload) return res.json(result.payload);
  res.status(result.status).json({ message: result.message });
});

app.get("/api/me", requireAuth, (req, res) => {
  res.json({ user: publicUser(req.currentUser, { includePrivate: true }) });
});

app.patch("/api/me", requireAuth, (req, res) => {
  const allowed = ["name", "phone", "location", "headline", "bio", "availability"];
  if (req.body.profilePhoto !== undefined && !isProfilePhoto(req.body.profilePhoto)) {
    return res.status(400).json({ message: "Profile photo must be a PNG, JPG, or WEBP image under 1.5 MB." });
  }

  const updated = withStore((store) => {
    const user = store.users.find((item) => item.id === req.userId);
    for (const field of allowed) {
      if (req.body[field] !== undefined) user[field] = String(req.body[field]).trim();
    }
    if (req.body.skillsTeach !== undefined) user.skillsTeach = toTagList(req.body.skillsTeach);
    if (req.body.skillsLearn !== undefined) user.skillsLearn = toTagList(req.body.skillsLearn);
    if (req.body.profilePhoto !== undefined) user.profilePhoto = req.body.profilePhoto || "";
    return user;
  });

  res.json({ user: publicUser(updated, { includePrivate: true }), message: "Profile updated." });
});

app.get("/api/feed", requireAuth, (req, res) => {
  const store = readStore();
  const openJobs = store.jobs
    .filter((job) => job.status === "open" && job.createdBy !== req.userId)
    .filter((job) => !isBlockedBetween(store, req.userId, job.createdBy))
    .map((job) => decorateJob(job, store.users, req.userId));
  const jobs = rankJobsForUser(openJobs, req.currentUser).slice(0, 5);
  const matches = computeSkillMatches(req.currentUser, store.users).slice(0, 3);
  const offers = store.exchangeOffers
    .filter((offer) => offer.fromUserId === req.userId || offer.toUserId === req.userId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 4);
  const notifications = (store.notifications || [])
    .filter((notification) => notification.userId === req.userId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 6);

  res.json({
    stats: {
      openJobs: store.jobs.filter((job) => job.status === "open").length,
      members: store.users.filter((user) => !user.deletedAt).length,
      swaps: store.exchangeOffers.length,
      mutualMatches: computeSkillMatches(req.currentUser, store.users).filter((match) => match.mutual).length,
      unreadAlerts: notifications.filter((notification) => !notification.read).length,
      savedJobs: req.currentUser.savedJobs?.length || 0
    },
    jobs,
    matches,
    offers,
    notifications,
    skillSuggestions: skillSuggestionsForUser(req.currentUser, store.users)
  });
});

app.get("/api/jobs", (req, res) => {
  const store = readStore();
  const search = String(req.query.search || "").trim().toLowerCase();
  const category = String(req.query.category || "").trim().toLowerCase();
  const urgency = String(req.query.urgency || "").trim().toLowerCase();
  const savedOnly = String(req.query.saved || "") === "1";
  let viewer = null;

  const authHeader = req.headers.authorization || "";
  if (authHeader.startsWith("Bearer ")) {
    try {
      const token = authHeader.slice(7);
      const decoded = jwt.verify(token, process.env.JWT_SECRET || "tasklocal-local-development-secret");
      viewer = store.users.find((user) => user.id === decoded.id) || null;
    } catch {}
  }

  const rawJobs = store.jobs
    .filter((job) => {
      if (job.status === "open") return true;
      if (!viewer) return false;
      return job.createdBy === viewer.id || (job.applicants || []).some((item) => item.userId === viewer.id);
    })
    .filter((job) => !viewer || !isBlockedBetween(store, viewer.id, job.createdBy))
    .filter((job) => !category || job.category.toLowerCase() === category)
    .filter((job) => !urgency || String(job.urgency || "").toLowerCase() === urgency)
    .filter((job) => !savedOnly || viewer?.savedJobs?.includes(job.id))
    .filter((job) => {
      if (!search) return true;
      return [job.title, job.description, job.location, job.category].some((value) => String(value).toLowerCase().includes(search));
    });

  if (viewer) {
    const jobs = rawJobs.map((job) => decorateJob(job, store.users, viewer.id));
    return res.json({ jobs: rankJobsForUser(jobs, viewer) });
  }

  const jobs = rawJobs.map((job) => decorateJob(job, store.users));
  res.json({ jobs: jobs.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)) });
});

app.post("/api/jobs", requireAuth, (req, res) => {
  const { title, category, description, budget, location, urgency, image, lat, lng } = req.body;

  if (!title || !description || !budget || !location || !image) {
    return res.status(400).json({ message: "Title, description, budget, exact location, and job image are required." });
  }

  const amount = Number(budget);
  if (!Number.isFinite(amount) || amount < 1) {
    return res.status(400).json({ message: "Budget must be a positive amount." });
  }

  if (!isImageDataUrl(image)) {
    return res.status(400).json({ message: "Job image must be a PNG, JPG, or WEBP image under 2.5 MB." });
  }

  const job = withStore((store) => {
    const nextJob = {
      id: makeId("j"),
      title: String(title).trim(),
      category: String(category || "General").trim(),
      description: String(description).trim(),
      budget: amount,
      location: String(location).trim(),
      lat: lat ? Number(lat) : undefined,
      lng: lng ? Number(lng) : undefined,
      urgency: String(urgency || "Flexible").trim(),
      image: image,
      status: "open",
      createdBy: req.userId,
      createdAt: new Date().toISOString(),
      applicants: []
    };
    nextJob.ai = inferJobSignals(nextJob);
    store.jobs.push(nextJob);
    store.notifications ||= [];
    store.notifications.push(...buildJobNotifications(nextJob, store.users));
    return decorateJob(nextJob, store.users, req.userId);
  });

  res.status(201).json({ job, message: "Task posted." });
});

app.post("/api/ai/task-preview", requireAuth, (req, res) => {
  const { title, description } = req.body;

  if (!title || !description) {
    return res.status(400).json({ message: "Add a title and details first." });
  }

  const store = readStore();
  res.json({ preview: previewTaskRoute(req.body, req.currentUser, store.users) });
});

app.post("/api/jobs/:id/apply", requireAuth, (req, res) => {
  const result = withStore((store) => {
    const job = store.jobs.find((item) => item.id === req.params.id);
    if (!job) return { status: 404, message: "Task not found." };
    if (job.status !== "open") return { status: 400, message: "This task is not accepting new requests." };
    if (job.createdBy === req.userId) return { status: 400, message: "You cannot apply to your own task." };

    job.applicants ||= [];
    if (job.applicants.some((item) => item.userId === req.userId)) {
      return { status: 409, message: "You already applied to this task." };
    }

    job.applicants.push({
      userId: req.userId,
      note: String(req.body.note || "I can help with this.").trim(),
      status: "pending",
      createdAt: new Date().toISOString()
    });

    store.notifications ||= [];
    store.notifications.push(notification(
      job.createdBy,
      "job-acceptance-request",
      "New job acceptance request",
      `${req.currentUser.name} wants to accept "${job.title}".`,
      "#/jobs",
      { jobId: job.id, applicantId: req.userId }
    ));

    return { status: 200, message: "Application sent." };
  });

  res.status(result.status).json({ message: result.message });
});

app.patch("/api/jobs/:id/applicants/:userId", requireAuth, (req, res) => {
  const { status } = req.body;
  if (!["approved", "rejected"].includes(status)) {
    return res.status(400).json({ message: "Invalid status." });
  }

  const result = withStore((store) => {
    const job = store.jobs.find((item) => item.id === req.params.id);
    if (!job) return { status: 404, message: "Task not found." };
    if (job.createdBy !== req.userId) return { status: 403, message: "Only the task poster can manage applicants." };

    const applicant = (job.applicants || []).find((item) => item.userId === req.params.userId);
    if (!applicant) return { status: 404, message: "Applicant not found." };

    applicant.status = status;
    applicant.updatedAt = new Date().toISOString();

    store.notifications ||= [];
    if (status === "approved") {
      job.status = "assigned";
      job.acceptedWorkerId = applicant.userId;
      job.assignedAt = new Date().toISOString();
      for (const other of job.applicants || []) {
        if (other.userId !== applicant.userId && other.status === "pending") {
          other.status = "rejected";
          other.updatedAt = new Date().toISOString();
        }
      }
      store.notifications.push(notification(
        applicant.userId,
        "job-approved",
        "Job request approved",
        `You can now view the exact location and chat for "${job.title}".`,
        "#/jobs",
        { jobId: job.id, chatId: jobChatId(job.id, applicant.userId) }
      ));
    } else {
      store.notifications.push(notification(
        applicant.userId,
        "job-rejected",
        "Job request declined",
        `Your request for "${job.title}" was declined.`,
        "#/jobs",
        { jobId: job.id }
      ));
    }

    return { status: 200, message: `Applicant ${status}.`, job: decorateJob(job, store.users, req.userId) };
  });

  res.status(result.status).json({ message: result.message, job: result.job });
});

app.post("/api/jobs/:id/save", requireAuth, (req, res) => {
  const result = withStore((store) => {
    const job = store.jobs.find((item) => item.id === req.params.id);
    const user = store.users.find((item) => item.id === req.userId);
    if (!job) return { status: 404, message: "Task not found." };
    if (isBlockedBetween(store, req.userId, job.createdBy)) return { status: 403, message: "This job is not available." };

    user.savedJobs ||= [];
    const existing = user.savedJobs.indexOf(job.id);
    if (existing >= 0) {
      user.savedJobs.splice(existing, 1);
      return { status: 200, saved: false, message: "Job removed from saved list." };
    }

    user.savedJobs.push(job.id);
    return { status: 200, saved: true, message: "Job saved." };
  });

  res.status(result.status).json(result);
});

app.patch("/api/jobs/:id/status", requireAuth, (req, res) => {
  const status = String(req.body.status || "").trim();
  if (status !== "completed") return res.status(400).json({ message: "Unsupported status update." });

  const result = withStore((store) => {
    const job = store.jobs.find((item) => item.id === req.params.id);
    if (!job) return { status: 404, message: "Task not found." };
    const approved = findApprovedApplication(job, job.acceptedWorkerId);
    const canComplete = job.status === "assigned" && (job.createdBy === req.userId || job.acceptedWorkerId === req.userId);
    if (!approved || !canComplete) return { status: 403, message: "Only the poster or approved worker can complete this job." };

    job.status = "completed";
    job.completedAt = new Date().toISOString();
    job.completedBy = req.userId;
    const worker = store.users.find((user) => user.id === job.acceptedWorkerId);
    if (worker && !job.completedCounted) {
      worker.completedJobs = Number(worker.completedJobs || 0) + 1;
      job.completedCounted = true;
    }

    const notifyUserId = req.userId === job.createdBy ? job.acceptedWorkerId : job.createdBy;
    store.notifications ||= [];
    store.notifications.push(notification(
      notifyUserId,
      "job-completed",
      "Job marked complete",
      `"${job.title}" has been marked complete.`,
      "#/profile",
      { jobId: job.id }
    ));

    return { status: 200, message: "Job marked complete.", job: decorateJob(job, store.users, req.userId) };
  });

  res.status(result.status).json({ message: result.message, job: result.job });
});

app.post("/api/jobs/:id/review", requireAuth, (req, res) => {
  const rating = Number(req.body.rating);
  const comment = String(req.body.comment || "").trim().slice(0, 500);
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ message: "Rating must be between 1 and 5." });
  }

  const result = withStore((store) => {
    const job = store.jobs.find((item) => item.id === req.params.id);
    if (!job) return { status: 404, message: "Task not found." };
    if (job.createdBy !== req.userId) return { status: 403, message: "Only the poster can review the worker." };
    if (job.status !== "completed" || !job.acceptedWorkerId) {
      return { status: 400, message: "Complete the job before leaving a review." };
    }
    store.reviews ||= [];
    if (store.reviews.some((review) => review.jobId === job.id && review.reviewerId === req.userId)) {
      return { status: 409, message: "You already reviewed this job." };
    }

    const review = {
      id: makeId("rev"),
      jobId: job.id,
      reviewerId: req.userId,
      workerId: job.acceptedWorkerId,
      rating: Math.round(rating * 10) / 10,
      comment,
      createdAt: new Date().toISOString()
    };
    store.reviews.push(review);

    const worker = store.users.find((user) => user.id === job.acceptedWorkerId);
    if (worker) {
      const workerReviews = store.reviews.filter((item) => item.workerId === worker.id);
      const average = workerReviews.reduce((sum, item) => sum + Number(item.rating || 0), 0) / workerReviews.length;
      worker.rating = Math.round(average * 10) / 10;
      worker.reviewCount = workerReviews.length;
    }

    store.notifications ||= [];
    store.notifications.push(notification(
      job.acceptedWorkerId,
      "job-review",
      "New rating received",
      `You received ${review.rating}/5 for "${job.title}".`,
      "#/profile",
      { jobId: job.id, reviewId: review.id }
    ));

    return { status: 201, message: "Review posted.", review };
  });

  res.status(result.status).json({ message: result.message, review: result.review });
});

app.get("/api/jobs/history", requireAuth, (req, res) => {
  const store = readStore();
  const visible = (job) => !isBlockedBetween(store, req.userId, job.createdBy);
  const decorate = (job) => decorateJob(job, store.users, req.userId);
  const posted = store.jobs.filter((job) => job.createdBy === req.userId).map(decorate);
  const worked = store.jobs
    .filter((job) => (job.applicants || []).some((item) => item.userId === req.userId))
    .filter(visible)
    .map(decorate);
  const saved = store.jobs
    .filter((job) => req.currentUser.savedJobs?.includes(job.id))
    .filter(visible)
    .map(decorate);
  const reviews = (store.reviews || [])
    .filter((review) => review.reviewerId === req.userId || review.workerId === req.userId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  res.json({
    posted,
    worked,
    saved,
    completed: [...posted, ...worked].filter((job, index, list) => job.status === "completed" && list.findIndex((item) => item.id === job.id) === index),
    reviews
  });
});

app.get("/api/exchanges/matches", requireAuth, (req, res) => {
  const store = readStore();
  res.json({
    matches: computeSkillMatches(req.currentUser, store.users)
      .filter((match) => !isBlockedBetween(store, req.userId, match.user.id))
  });
});

app.get("/api/exchanges/offers", requireAuth, (req, res) => {
  const store = readStore();
  const offers = store.exchangeOffers
    .filter((offer) => offer.fromUserId === req.userId || offer.toUserId === req.userId)
    .filter((offer) => !isBlockedBetween(store, offer.fromUserId, offer.toUserId))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .map((offer) => ({
      ...offer,
      fromUser: publicUser(store.users.find((user) => user.id === offer.fromUserId)),
      toUser: publicUser(store.users.find((user) => user.id === offer.toUserId))
    }));

  res.json({ offers });
});

app.get("/api/notifications", requireAuth, (req, res) => {
  const notifications = (readStore().notifications || [])
    .filter((notification) => notification.userId === req.userId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  res.json({ notifications });
});

app.post("/api/notifications/read-all", requireAuth, (req, res) => {
  withStore((store) => {
    for (const notice of store.notifications || []) {
      if (notice.userId === req.userId) notice.read = true;
    }
  });

  res.json({ message: "Notifications marked read." });
});

app.patch("/api/notifications/:id/read", requireAuth, (req, res) => {
  const result = withStore((store) => {
    const notification = (store.notifications || []).find((item) => item.id === req.params.id);
    if (!notification) return { status: 404, message: "Notification not found." };
    if (notification.userId !== req.userId) return { status: 403, message: "This notification is not yours." };
    notification.read = true;
    return { status: 200, message: "Notification marked read." };
  });

  res.status(result.status).json({ message: result.message });
});

app.post("/api/reports", requireAuth, (req, res) => {
  const targetType = String(req.body.targetType || "").trim();
  const targetId = String(req.body.targetId || "").trim();
  const reason = String(req.body.reason || "").trim().slice(0, 800);
  const details = String(req.body.details || "").trim().slice(0, 800);
  if (!["job", "user", "chat", "message"].includes(targetType) || !targetId || !reason) {
    return res.status(400).json({ message: "Report target and reason are required." });
  }

  const report = withStore((store) => {
    const nextReport = {
      id: makeId("rep"),
      reporterId: req.userId,
      targetType,
      targetId,
      reason,
      details,
      status: "open",
      createdAt: new Date().toISOString()
    };
    store.reports ||= [];
    store.reports.push(nextReport);
    return nextReport;
  });

  res.status(201).json({ report, message: "Report submitted." });
});

app.post("/api/users/:id/block", requireAuth, (req, res) => {
  if (req.params.id === req.userId) return res.status(400).json({ message: "You cannot block yourself." });

  const result = withStore((store) => {
    const target = store.users.find((user) => user.id === req.params.id);
    const currentUser = store.users.find((user) => user.id === req.userId);
    if (!target || target.deletedAt) return { status: 404, message: "User not found." };
    currentUser.blockedUsers ||= [];
    if (!currentUser.blockedUsers.includes(target.id)) currentUser.blockedUsers.push(target.id);
    return { status: 200, message: "User blocked." };
  });

  res.status(result.status).json({ message: result.message });
});

app.delete("/api/me", requireAuth, (req, res) => {
  withStore((store) => {
    const user = store.users.find((item) => item.id === req.userId);
    if (!user) return;
    user.deletedAt = new Date().toISOString();
    user.name = "Deleted user";
    user.email = `deleted-${req.userId}@tasklocal.local`;
    user.phone = "";
    user.headline = "";
    user.bio = "";
    user.location = "";
    user.skillsTeach = [];
    user.skillsLearn = [];
    user.profilePhoto = "";
    user.savedJobs = [];
    user.blockedUsers = [];
    delete user.password;
    delete user.passwordHash;

    store.otpRequests = (store.otpRequests || []).filter((item) => item.email !== req.currentUser.email);
    store.signupOtpRequests = (store.signupOtpRequests || []).filter((item) => item.email !== req.currentUser.email);
    store.notifications = (store.notifications || []).filter((item) => item.userId !== req.userId);
    store.messages = (store.messages || []).filter((item) => item.fromId !== req.userId && item.toId !== req.userId);
    for (const job of store.jobs || []) {
      if (job.createdBy === req.userId && ["open", "assigned"].includes(job.status)) {
        job.status = "cancelled";
        job.cancelledAt = new Date().toISOString();
      }
      job.applicants = (job.applicants || []).filter((item) => item.userId !== req.userId);
    }
  });

  res.json({ message: "Account deleted." });
});

app.post("/api/exchanges/offers", requireAuth, (req, res) => {
  const { toUserId, teachSkill, learnSkill, note } = req.body;

  if (!toUserId || !teachSkill || !learnSkill) {
    return res.status(400).json({ message: "Choose who to swap with and both skills." });
  }

  const offer = withStore((store) => {
    const target = store.users.find((user) => user.id === toUserId);
    if (!target) {
      return { status: 404, message: "Member not found." };
    }
    if (isBlockedBetween(store, req.userId, toUserId)) {
      return { status: 403, message: "You cannot send an offer to this member." };
    }

    const nextOffer = {
      id: makeId("x"),
      fromUserId: req.userId,
      toUserId,
      teachSkill: String(teachSkill).trim(),
      learnSkill: String(learnSkill).trim(),
      note: String(note || "").trim(),
      status: "pending",
      createdAt: new Date().toISOString()
    };
    store.exchangeOffers.push(nextOffer);
    return { status: 201, offer: nextOffer };
  });

  res.status(offer.status || 201).json({ offer: offer.offer, message: offer.message || "Skill swap request sent." });
});

app.patch("/api/exchanges/offers/:id", requireAuth, (req, res) => {
  const status = String(req.body.status || "").trim();
  if (!["accepted", "declined", "completed", "pending"].includes(status)) {
    return res.status(400).json({ message: "Unsupported status." });
  }

  const result = withStore((store) => {
    const offer = store.exchangeOffers.find((item) => item.id === req.params.id);
    if (!offer) return { status: 404, message: "Offer not found." };
    if (![offer.fromUserId, offer.toUserId].includes(req.userId)) {
      return { status: 403, message: "You cannot update this offer." };
    }
    offer.status = status;
    offer.updatedAt = new Date().toISOString();
    return { status: 200, message: "Offer updated.", offer };
  });

  res.status(result.status).json({ message: result.message, offer: result.offer });
});

function chatAccess(store, chatId, userId) {
  const [kind, id, workerId] = String(chatId || "").split(":");

  if (kind === "job") {
    const job = store.jobs.find((item) => item.id === id);
    if (!job || !workerId) return null;
    const approved = findApprovedApplication(job, workerId);
    if (!approved) return null;
    if (userId !== job.createdBy && userId !== workerId) return null;
    if (isBlockedBetween(store, job.createdBy, workerId)) return null;
    return {
      kind,
      title: job.title,
      peerId: userId === job.createdBy ? workerId : job.createdBy
    };
  }

  if (kind === "swap") {
    const offer = store.exchangeOffers.find((item) => item.id === id);
    if (!offer || offer.status !== "accepted") return null;
    if (userId !== offer.fromUserId && userId !== offer.toUserId) return null;
    if (isBlockedBetween(store, offer.fromUserId, offer.toUserId)) return null;
    return {
      kind,
      title: `${offer.teachSkill} for ${offer.learnSkill}`,
      peerId: userId === offer.fromUserId ? offer.toUserId : offer.fromUserId
    };
  }

  return null;
}

app.get("/api/chat/:chatId", requireAuth, (req, res) => {
  const store = readStore();
  const access = chatAccess(store, req.params.chatId, req.userId);
  if (!access) return res.status(403).json({ message: "Chat is available only after approval." });

  const messages = (store.messages || [])
    .filter((msg) => msg.chatId === req.params.chatId)
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  const peer = publicUser(store.users.find((user) => user.id === access.peerId));
  res.json({ messages, peer, chat: access });
});

// Real-time Chat logic
io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  if (!token) return next(new Error("Authentication required"));
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = readStore().users.find((item) => item.id === decoded.id);
    if (!user) return next(new Error("Account not found"));
    socket.userId = user.id;
    next();
  } catch {
    next(new Error("Invalid token"));
  }
});

io.on("connection", (socket) => {
  socket.join(`user:${socket.userId}`);

  socket.on("joinChat", (chatId, ack) => {
    const access = chatAccess(readStore(), chatId, socket.userId);
    if (!access) {
      if (typeof ack === "function") ack({ ok: false, message: "Chat is available only after approval." });
      return;
    }
    socket.join(`chat:${chatId}`);
    if (typeof ack === "function") ack({ ok: true, chat: access });
  });

  socket.on("sendMessage", (data, ack) => {
    const chatId = String(data?.chatId || "");
    const text = String(data?.text || "").trim().slice(0, 1000);
    const store = readStore();
    const access = chatAccess(store, chatId, socket.userId);
    if (!access || !text) {
      if (typeof ack === "function") ack({ ok: false, message: "Cannot send this message." });
      return;
    }

    const message = {
      id: makeId("msg"),
      chatId,
      fromId: socket.userId,
      toId: access.peerId,
      text,
      createdAt: new Date().toISOString()
    };

    withStore((store) => {
      store.messages ||= [];
      store.messages.push(message);
      return message;
    });

    io.to(`chat:${chatId}`).emit("newMessage", message);
    io.to(`user:${access.peerId}`).emit("chatNotification", message);
    if (typeof ack === "function") ack({ ok: true, message });
  });
});

app.use((req, res) => {
  res.sendFile(path.join(frontendPath, "index.html"));
});

httpServer.listen(PORT, () => {
  console.log(`TaskLocal running at http://localhost:${PORT}`);
});
