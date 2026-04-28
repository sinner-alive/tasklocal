require("dotenv").config();
const express    = require("express");
const cors       = require("cors");
const http       = require("http");
const path       = require("path");
const { Server } = require("socket.io");
const jwt        = require("jsonwebtoken");

const connectDB          = require("./config/db");
const authRoutes         = require("./routes/authRoutes");
const jobRoutes          = require("./routes/jobRoutes");
const messageRoutes      = require("./routes/messageRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const Job                = require("./models/Job");
const User               = require("./models/User");

const app = express();
connectDB();

const allowedOrigin = process.env.ALLOWED_ORIGIN || "*";

app.use(cors({ origin: allowedOrigin }));
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));
app.set("trust proxy", 1);

// ── Rate limiting ──
try {
  const rateLimit = require("express-rate-limit");
  app.use("/api/register",        rateLimit({ windowMs: 15 * 60 * 1000, max: 15, message: { message: "Too many requests." } }));
  app.use("/api/verify",          rateLimit({ windowMs: 15 * 60 * 1000, max: 20, message: { message: "Too many requests." } }));
  app.use("/api/login",           rateLimit({ windowMs: 15 * 60 * 1000, max: 20, message: { message: "Too many requests." } }));
  app.use("/api/forgot-password", rateLimit({ windowMs: 15 * 60 * 1000, max: 5,  message: { message: "Too many requests." } }));
  app.use("/api/reset-password",  rateLimit({ windowMs: 15 * 60 * 1000, max: 10, message: { message: "Too many requests." } }));
} catch {
  console.log("express-rate-limit not installed — run: npm i express-rate-limit");
}

// ── Static files ──
const frontendPath = path.join(__dirname, "../frontend");
app.use(express.static(frontendPath));

app.use("/uploads",         express.static(path.join(__dirname, "uploads")));
app.use("/uploads/jobs",    express.static(path.join(__dirname, "uploads/jobs")));
app.use("/uploads/profile", express.static(path.join(__dirname, "uploads/profile")));
app.use("/uploads/verify",  express.static(path.join(__dirname, "uploads/verify")));
app.use("/uploads/chat",    express.static(path.join(__dirname, "uploads/chat")));

// ── Socket.io setup (done BEFORE route registration so io/jobRooms can be attached to app) ──
const server  = http.createServer(app);

// FIX: Socket.io CORS now matches the same policy as Express CORS
const io = new Server(server, {
  cors: { origin: allowedOrigin },
});

// FIX: Attach io and jobRooms to the app so routes can access them (e.g. job deletion cleanup)
const jobRooms = {};
app.set("io", io);
app.set("jobRooms", jobRooms);

// ── API routes (registered AFTER io setup) ──
app.use("/api", authRoutes);
app.use("/api", jobRoutes);
app.use("/api", messageRoutes);
app.use("/api", notificationRoutes);

// ── Utility routes ──
app.get("/health", (req, res) => res.json({ status: "ok", ts: new Date().toISOString() }));
app.get("/",       (req, res) => res.sendFile(path.join(frontendPath, "home.html")));
app.use((req, res) => res.status(404).json({ message: "Route not found" }));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ message: "Internal server error" });
});

// ── JWT auth middleware for sockets ──
io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  if (!token) return next(new Error("Authentication required"));
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    socket.userId = decoded.id;
    next();
  } catch {
    next(new Error("Invalid token"));
  }
});

async function canAccessJobChat(jobId, userId) {
  if (!jobId || !userId) return null;
  const job = await Job.findById(jobId).select("poster worker");
  if (!job) return null;
  const isPoster = job.poster?.toString() === userId;
  const isWorker = job.worker?.toString() === userId;
  return isPoster || isWorker ? job : null;
}

function leaveTrackedJobRoom(socket) {
  const { username, jobId } = socket.data || {};
  if (!jobId || !jobRooms[jobId]) return;
  jobRooms[jobId].delete(username);
  if (!jobRooms[jobId].size) delete jobRooms[jobId];
  else io.to(jobId).emit("onlineUsers", [...jobRooms[jobId]]);
}

io.on("connection", socket => {
  socket.on("joinJob", async ({ jobId }) => {
    try {
      const [job, user] = await Promise.all([
        canAccessJobChat(jobId, socket.userId),
        User.findById(socket.userId).select("name"),
      ]);

      if (!job) {
        socket.emit("chatError", { message: "You can only access chat for jobs you are part of." });
        return;
      }

      leaveTrackedJobRoom(socket);
      if (socket.data?.jobId) socket.leave(socket.data.jobId);

      const username = user?.name || "User";
      socket.join(jobId);
      socket.data.username = username;
      socket.data.jobId    = jobId;

      if (!jobRooms[jobId]) jobRooms[jobId] = new Set();
      jobRooms[jobId].add(username);

      socket.emit("chatReady", { jobId, username });
      io.to(jobId).emit("onlineUsers", [...jobRooms[jobId]]);
    } catch (err) {
      console.error("Socket joinJob error:", err);
      socket.emit("chatError", { message: "Unable to open this chat right now." });
    }
  });

  socket.on("sendMessage", data => {
    const activeJobId = socket.data?.jobId;
    if (!activeJobId || activeJobId !== String(data.jobId || "")) {
      socket.emit("chatError", { message: "Join the job chat before sending messages." });
      return;
    }

    const trimmedMessage = String(data.message || "").trim().slice(0, 1000);
    // FIX: images are now URL strings, not base64 blobs
    const imageData = data.image ? String(data.image).slice(0, 500) : null;

    const safe = {
      sender:   socket.data.username || "User",
      senderId: socket.userId,
      message:  trimmedMessage,
      jobId:    activeJobId,
      image:    imageData,
      time:     new Date().toISOString(),
    };

    if (!safe.message && !safe.image) return;
    io.to(activeJobId).emit("receiveMessage", safe);
  });

  socket.on("typing", () => {
    if (socket.data?.jobId) {
      socket.to(socket.data.jobId).emit("typing", { username: socket.data.username });
    }
  });

  socket.on("stopTyping", () => {
    if (socket.data?.jobId) {
      socket.to(socket.data.jobId).emit("stopTyping", { username: socket.data.username });
    }
  });

  socket.on("disconnect", () => {
    leaveTrackedJobRoom(socket);
  });
});

const PORT = process.env.PORT || 5001;
server.listen(PORT, () => {
  console.log(`✓ TaskLocal running → http://localhost:${PORT}`);
});
