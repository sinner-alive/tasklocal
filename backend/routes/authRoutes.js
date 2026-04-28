const express  = require("express");
const router   = express.Router();
const bcrypt   = require("bcryptjs");
const jwt      = require("jsonwebtoken");
const crypto   = require("crypto");
const fs       = require("fs");
const path     = require("path");

const User        = require("../models/User");
const Job         = require("../models/Job");
const transporter = require("../config/mailer");
const auth        = require("../middleware/auth");
const { profileUpload, verifyUpload } = require("../middleware/upload");

if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET environment variable not set");
const JWT_SECRET  = process.env.JWT_SECRET;
const JWT_EXPIRES = process.env.JWT_EXPIRES || "7d";

// ── In-memory OTP store (use Redis in production) ──
const otpStore   = new Map();
const OTP_TTL    = 10 * 60 * 1000; // 10 minutes

// FIX: in-memory password reset store
const resetStore = new Map();
const RESET_TTL  = 15 * 60 * 1000; // 15 minutes

const hashToken = (token) => crypto.createHash("sha256").update(String(token)).digest("hex");

const toTagList = (value) => {
  if (!value) return [];
  const list = Array.isArray(value) ? value : String(value).split(",");
  return [...new Set(list.map(item => String(item).trim()).filter(Boolean))].slice(0, 12);
};

function serializeUser(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    phone: user.phone || "",
    location: user.location || "",
    trustScore: user.trustScore || 0,
    jobsCompleted: user.jobsCompleted || 0,
    bio: user.bio || "",
    headline: user.headline || "",
    skills: user.skills || [],
    serviceAreas: user.serviceAreas || [],
    availabilityStatus: user.availabilityStatus || "available",
    savedJobsCount: user.savedJobs?.length || 0,
    profilePic: user.profilePic || null,
    verified: user.verified || false,
    verificationStatus: user.verificationStatus || "none",
  };
}

function cleanExpiredOTPs() {
  const now = Date.now();
  for (const [key, val] of otpStore.entries()) {
    if (now > val.expiresAt) otpStore.delete(key);
  }
  for (const [key, val] of resetStore.entries()) {
    if (now > val.expiresAt) resetStore.delete(key);
  }
}
setInterval(cleanExpiredOTPs, 5 * 60 * 1000);

// ── Helper: delete old file safely ──
function removeFile(subdir, filename) {
  if (!filename) return;
  const filePath = path.join(__dirname, "../uploads", subdir, filename);
  fs.unlink(filePath, () => {});
}


// ═══════════════════════════════════════════════════
// AUTH ROUTES
// ═══════════════════════════════════════════════════

/* ── REGISTER: Send OTP ── */
router.post("/register", async (req, res) => {
  try {
    const { name, email, password, location } = req.body;

    if (!name || !email || !password || !location) {
      return res.status(400).json({ message: "All fields are required." });
    }
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      return res.status(400).json({ message: "Invalid email address." });
    }
    if (password.length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters." });
    }

    const existing = await User.findOne({ email: email.toLowerCase() });
    if (existing) {
      return res.status(409).json({ message: "Email is already registered. Please sign in." });
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();

    otpStore.set(email.toLowerCase(), {
      name: name.trim(),
      email: email.toLowerCase(),
      password,
      location: location.trim(),
      otp: hashToken(otp),
      expiresAt: Date.now() + OTP_TTL,
      attempts: 0,
    });

    await transporter.sendMail({
      from: `"TaskLocal" <${process.env.EMAIL_USER || "noreply@tasklocal.in"}>`,
      to: email,
      subject: "Your TaskLocal Verification Code",
      html: `
        <div style="font-family:sans-serif;max-width:480px;margin:0 auto;background:#07070F;color:#EEEAF8;border-radius:16px;overflow:hidden;">
          <div style="background:#FF4F1F;padding:28px 32px;">
            <h1 style="margin:0;font-size:1.4rem;color:#fff;letter-spacing:-0.03em;">TaskLocal</h1>
            <p style="margin:4px 0 0;font-size:0.85rem;color:rgba(255,255,255,0.75);">Hyperlocal work platform</p>
          </div>
          <div style="padding:32px;">
            <p style="font-size:1rem;color:#EEEAF8;margin-bottom:8px;">Hi ${name.trim()},</p>
            <p style="color:#8A8699;margin-bottom:24px;">Use the code below to verify your TaskLocal account. It expires in 10 minutes.</p>
            <div style="background:#111120;border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:28px;text-align:center;margin-bottom:24px;">
              <span style="font-size:2.8rem;font-weight:700;letter-spacing:0.22em;color:#FF4F1F;font-family:monospace;">${otp}</span>
            </div>
            <p style="font-size:0.8rem;color:#4E4A60;">If you didn't request this, you can ignore this email.</p>
          </div>
        </div>
      `,
    });

    res.json({ message: "OTP sent to your email." });

  } catch (err) {
    console.error("Register error:", err);
    res.status(500).json({ message: "Failed to send OTP. Please try again." });
  }
});


/* ── VERIFY OTP & CREATE USER ── */
router.post("/verify", async (req, res) => {
  try {
    const { email, otp } = req.body;
    if (!email || !otp) return res.status(400).json({ message: "Email and OTP are required." });

    const record = otpStore.get(email.toLowerCase());
    if (!record) return res.status(400).json({ message: "OTP expired or not found. Please register again." });
    if (Date.now() > record.expiresAt) {
      otpStore.delete(email.toLowerCase());
      return res.status(400).json({ message: "OTP has expired. Please register again." });
    }

    record.attempts++;
    if (record.attempts > 5) {
      otpStore.delete(email.toLowerCase());
      return res.status(429).json({ message: "Too many attempts. Please register again." });
    }

    if (record.otp !== hashToken(otp.toString())) {
      return res.status(400).json({ message: "Invalid OTP. Please try again." });
    }

    const hash = await bcrypt.hash(record.password, 12);
    const user = new User({
      name:     record.name,
      email:    record.email,
      password: hash,
      location: record.location,
    });

    await user.save();
    otpStore.delete(email.toLowerCase());

    const token = jwt.sign({ id: user._id }, JWT_SECRET, { expiresIn: JWT_EXPIRES });
    res.json({ token, user: serializeUser(user) });

  } catch (err) {
    // FIX: handle MongoDB duplicate key error gracefully
    if (err.code === 11000) {
      return res.status(409).json({ message: "This email was already registered. Please sign in." });
    }
    console.error("Verify error:", err);
    res.status(500).json({ message: "Verification failed. Please try again." });
  }
});


/* ── LOGIN ── */
router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ message: "Email and password are required." });

    const user = await User.findOne({ email: email.toLowerCase() }).select("+password");
    if (!user) return res.status(401).json({ message: "No account found with that email." });

    const match = await bcrypt.compare(password, user.password);
    if (!match) return res.status(401).json({ message: "Incorrect password." });

    const token = jwt.sign({ id: user._id }, JWT_SECRET, { expiresIn: JWT_EXPIRES });
    res.json({ token, user: serializeUser(user) });

  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ message: "Login failed. Please try again." });
  }
});


/* ── AUTH CHECK ── */
router.get("/auth/check", auth, (req, res) => {
  res.json({ status: "ok", userId: req.user.id });
});


/* ── FORGOT PASSWORD ── */
router.post("/forgot-password", async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ message: "Email is required." });

    const user = await User.findOne({ email: email.toLowerCase() }).select("name email");

    // Always respond the same way to prevent user enumeration
    if (!user) {
      return res.json({ message: "If that email is registered, a reset code has been sent." });
    }

    // Generate a secure random token
    const rawToken = crypto.randomBytes(32).toString("hex");
    const hashed   = hashToken(rawToken);

    resetStore.set(email.toLowerCase(), {
      hashed,
      expiresAt: Date.now() + RESET_TTL,
    });

    await transporter.sendMail({
      from: `"TaskLocal" <${process.env.EMAIL_USER || "noreply@tasklocal.in"}>`,
      to: email,
      subject: "Reset your TaskLocal password",
      html: `
        <div style="font-family:sans-serif;max-width:480px;margin:0 auto;background:#07070F;color:#EEEAF8;border-radius:16px;overflow:hidden;">
          <div style="background:#FF4F1F;padding:28px 32px;">
            <h1 style="margin:0;font-size:1.4rem;color:#fff;">TaskLocal</h1>
            <p style="margin:4px 0 0;font-size:0.85rem;color:rgba(255,255,255,0.75);">Password reset</p>
          </div>
          <div style="padding:32px;">
            <p style="font-size:1rem;color:#EEEAF8;margin-bottom:8px;">Hi ${user.name},</p>
            <p style="color:#8A8699;margin-bottom:24px;">Use the code below to reset your password. It expires in 15 minutes.</p>
            <div style="background:#111120;border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:24px;text-align:center;margin-bottom:24px;word-break:break-all;">
              <span style="font-size:1.1rem;font-weight:700;color:#FF4F1F;font-family:monospace;letter-spacing:0.05em;">${rawToken}</span>
            </div>
            <p style="font-size:0.8rem;color:#4E4A60;">If you didn't request this, you can safely ignore this email.</p>
          </div>
        </div>
      `,
    });

    res.json({ message: "If that email is registered, a reset code has been sent." });
  } catch (err) {
    console.error("Forgot password error:", err);
    res.status(500).json({ message: "Failed to process request. Please try again." });
  }
});


/* ── RESET PASSWORD ── */
router.post("/reset-password", async (req, res) => {
  try {
    const { email, token, newPassword } = req.body;

    if (!email || !token || !newPassword) {
      return res.status(400).json({ message: "Email, reset code, and new password are all required." });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ message: "New password must be at least 6 characters." });
    }

    const record = resetStore.get(email.toLowerCase());
    if (!record) {
      return res.status(400).json({ message: "Reset code not found or expired. Please request a new one." });
    }
    if (Date.now() > record.expiresAt) {
      resetStore.delete(email.toLowerCase());
      return res.status(400).json({ message: "Reset code has expired. Please request a new one." });
    }

    if (hashToken(token) !== record.hashed) {
      return res.status(400).json({ message: "Invalid reset code." });
    }

    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user) return res.status(404).json({ message: "User not found." });

    user.password = await bcrypt.hash(newPassword, 12);
    await user.save();
    resetStore.delete(email.toLowerCase());

    res.json({ message: "Password reset successfully. You can now sign in." });
  } catch (err) {
    console.error("Reset password error:", err);
    res.status(500).json({ message: "Failed to reset password. Please try again." });
  }
});


// ═══════════════════════════════════════════════════
// PROFILE ROUTES
// ═══════════════════════════════════════════════════

/* ── GET CURRENT USER (full, with stats) ── */
router.get("/me", auth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select("-password -isAdmin");
    if (!user) return res.status(404).json({ message: "User not found." });
    res.json(user);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch profile." });
  }
});


/* ── FULL PROFILE DASHBOARD ── */
router.get("/me/dashboard", auth, async (req, res) => {
  try {
    const userId = req.user.id;

    const [
      user,
      postedJobs,
      activeJobs,
      completedJobs,
      paidJobs,
      appliedJobs,
    ] = await Promise.all([
      User.findById(userId).select("-password -isAdmin -verificationIdPhoto -verificationSelfie"),
      Job.find({ poster: userId })
        .sort({ createdAt: -1 })
        .select("title status price category createdAt worker urgency location image")
        .populate("worker", "name verified trustScore profilePic"),
      Job.find({ worker: userId, status: { $in: ["accepted", "in_progress"] } })
        .sort({ createdAt: -1 })
        .select("title status price category createdAt poster urgency location image")
        .populate("poster", "name verified trustScore profilePic"),
      Job.find({ $or: [{ worker: userId }, { poster: userId }], status: "completed" })
        .sort({ completedAt: -1, createdAt: -1 })
        .select("title status price category completedAt poster worker location image")
        .populate("poster", "name verified trustScore profilePic")
        .populate("worker", "name verified trustScore profilePic"),
      Job.find({ $or: [{ worker: userId }, { poster: userId }], status: "paid" })
        .sort({ paidAt: -1, createdAt: -1 })
        .select("title status price category paidAt payout poster worker location image")
        .populate("poster", "name verified trustScore profilePic")
        .populate("worker", "name verified trustScore profilePic"),
      Job.find({ "applications.worker": userId })
        .sort({ createdAt: -1 })
        .select("title status price category createdAt poster urgency location image applications")
        .populate("poster", "name verified trustScore profilePic"),
    ]);

    if (!user) return res.status(404).json({ message: "User not found." });

    const appliedWithMyApp = appliedJobs.map(job => {
      const myApp = job.applications.find(a => a.worker?.toString() === userId);
      return {
        _id: job._id,
        title: job.title,
        status: job.status,
        price: job.price,
        category: job.category,
        createdAt: job.createdAt,
        location: job.location,
        image: job.image,
        poster: job.poster,
        urgency: job.urgency,
        myApplication: myApp
          ? {
              status: myApp.status,
              message: myApp.message,
              proposedPrice: myApp.proposedPrice,
              eta: myApp.eta,
              appliedAt: myApp.appliedAt,
            }
          : null,
      };
    });

    const totalEarned = paidJobs
      .filter(j => j.worker?.toString() === userId)
      .reduce((sum, j) => sum + (j.payout?.subtotal || j.price || 0), 0);

    const totalSpent = paidJobs
      .filter(j => j.poster?.toString() === userId)
      .reduce((sum, j) => sum + (j.payout?.total || j.price || 0), 0);

    res.json({
      profile: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone || "",
        bio: user.bio || "",
        headline: user.headline || "",
        location: user.location || "",
        skills: user.skills || [],
        serviceAreas: user.serviceAreas || [],
        profilePic: user.profilePic || null,
        verified: user.verified,
        verificationStatus: user.verificationStatus,
        verificationNote: user.verificationStatus === "rejected" ? user.verificationNote : undefined,
        availabilityStatus: user.availabilityStatus,
        trustScore: user.trustScore,
        jobsCompleted: user.jobsCompleted,
        reviewCount: user.reviews.length,
        reviews: user.reviews,
        savedJobsCount: user.savedJobs?.length || 0,
        createdAt: user.createdAt,
      },
      stats: {
        posted: postedJobs.length,
        active: activeJobs.length,
        completed: completedJobs.length,
        paid: paidJobs.length,
        applied: appliedJobs.length,
        totalEarned,
        totalSpent,
      },
      jobs: {
        posted: postedJobs,
        active: activeJobs,
        completed: completedJobs,
        paid: paidJobs,
        applied: appliedWithMyApp,
      },
    });

  } catch (err) {
    console.error("Dashboard error:", err);
    res.status(500).json({ message: "Failed to load dashboard." });
  }
});


/* ── GET PUBLIC PROFILE (by user ID) ── */
router.get("/users/:id/profile", async (req, res) => {
  try {
    const user = await User.findById(req.params.id)
      .select("name bio headline location skills serviceAreas profilePic verified verificationStatus trustScore jobsCompleted availabilityStatus reviews createdAt");
    if (!user) return res.status(404).json({ message: "User not found." });

    const [jobsPosted, jobsCompleted] = await Promise.all([
      Job.countDocuments({ poster: user._id }),
      Job.countDocuments({ worker: user._id, status: { $in: ["completed", "paid"] } }),
    ]);

    res.json({
      ...user.toObject(),
      stats: { jobsPosted, jobsCompleted },
    });
  } catch (err) {
    res.status(500).json({ message: "Failed to load profile." });
  }
});


/* ── UPDATE PROFILE (text fields) ── */
router.put("/me", auth, async (req, res) => {
  try {
    const { name, location, bio, headline, availabilityStatus, skills, serviceAreas, phone } = req.body;
    const updates = {};
    if (name)     updates.name     = name.trim();
    if (location) updates.location = location.trim();
    if (typeof bio === "string")      updates.bio      = bio.trim();
    if (typeof headline === "string") updates.headline = headline.trim();
    if (typeof phone === "string")    updates.phone    = phone.trim();
    if (availabilityStatus) updates.availabilityStatus = availabilityStatus;
    if (skills !== undefined)       updates.skills       = toTagList(skills);
    if (serviceAreas !== undefined) updates.serviceAreas = toTagList(serviceAreas);

    const user = await User.findByIdAndUpdate(
      req.user.id,
      updates,
      { new: true, runValidators: true }
    ).select("-password -isAdmin");

    res.json({ message: "Profile updated.", user: serializeUser(user) });
  } catch (err) {
    res.status(500).json({ message: "Update failed." });
  }
});


/* ── UPLOAD / CHANGE PROFILE PICTURE ── */
router.post("/me/profile-pic", auth, profileUpload.single("profilePic"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: "No image uploaded." });
    }

    const user = await User.findById(req.user.id).select("profilePic");
    if (!user) return res.status(404).json({ message: "User not found." });

    if (user.profilePic) removeFile("profile", user.profilePic);

    user.profilePic = req.file.filename;
    await user.save();

    res.json({
      message: "Profile picture updated.",
      profilePic: req.file.filename,
      profilePicUrl: `/uploads/profile/${req.file.filename}`,
    });
  } catch (err) {
    console.error("Profile pic upload error:", err);
    res.status(500).json({ message: "Failed to upload profile picture." });
  }
});

/* ── DELETE PROFILE PICTURE ── */
router.delete("/me/profile-pic", auth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select("profilePic");
    if (!user) return res.status(404).json({ message: "User not found." });

    if (!user.profilePic) return res.status(400).json({ message: "No profile picture to remove." });

    removeFile("profile", user.profilePic);
    user.profilePic = null;
    await user.save();

    res.json({ message: "Profile picture removed." });
  } catch (err) {
    res.status(500).json({ message: "Failed to remove profile picture." });
  }
});


// ═══════════════════════════════════════════════════
// VERIFICATION ROUTES
// ═══════════════════════════════════════════════════

router.post(
  "/me/verify-identity",
  auth,
  verifyUpload.fields([
    { name: "idPhoto", maxCount: 1 },
    { name: "selfie",  maxCount: 1 },
  ]),
  async (req, res) => {
    try {
      const user = await User.findById(req.user.id)
        .select("verificationStatus verificationIdPhoto verificationSelfie");
      if (!user) return res.status(404).json({ message: "User not found." });

      if (user.verificationStatus === "approved") {
        return res.status(400).json({ message: "Your identity is already verified." });
      }
      if (user.verificationStatus === "pending") {
        return res.status(400).json({ message: "Your verification is already under review." });
      }

      const idFile     = req.files?.idPhoto?.[0];
      const selfieFile = req.files?.selfie?.[0];

      if (!idFile)     return res.status(400).json({ message: "ID photo is required." });
      if (!selfieFile) return res.status(400).json({ message: "Selfie with ID is required." });

      if (user.verificationIdPhoto) removeFile("verify", user.verificationIdPhoto);
      if (user.verificationSelfie)  removeFile("verify", user.verificationSelfie);

      user.verificationIdPhoto     = idFile.filename;
      user.verificationSelfie      = selfieFile.filename;
      user.verificationStatus      = "pending";
      user.verificationNote        = undefined;
      user.verificationSubmittedAt = new Date();
      user.verificationReviewedAt  = undefined;

      await user.save();

      res.json({
        message: "Verification documents submitted. We will review and update your status within 24–48 hours.",
        verificationStatus: "pending",
      });
    } catch (err) {
      console.error("Verification submit error:", err);
      res.status(500).json({ message: "Failed to submit verification." });
    }
  }
);

router.get("/me/verification-status", auth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id)
      .select("verificationStatus verificationNote verificationSubmittedAt verificationReviewedAt verified");
    if (!user) return res.status(404).json({ message: "User not found." });

    res.json({
      status: user.verificationStatus,
      verified: user.verified,
      note: user.verificationStatus === "rejected" ? user.verificationNote : undefined,
      submittedAt: user.verificationSubmittedAt,
      reviewedAt: user.verificationReviewedAt,
    });
  } catch (err) {
    res.status(500).json({ message: "Failed to load verification status." });
  }
});


// ═══════════════════════════════════════════════════
// ADMIN VERIFICATION REVIEW ROUTES
// ═══════════════════════════════════════════════════

function adminOnly(req, res, next) {
  User.findById(req.user.id).select("+isAdmin").then(user => {
    if (!user?.isAdmin) return res.status(403).json({ message: "Admin access required." });
    next();
  }).catch(() => res.status(500).json({ message: "Auth check failed." }));
}

router.get("/admin/verifications", auth, adminOnly, async (req, res) => {
  try {
    const { status = "pending", page = 1, limit = 20 } = req.query;
    const skip = (Number(page) - 1) * Number(limit);

    const [users, total] = await Promise.all([
      User.find({ verificationStatus: status })
        .select("name email location profilePic verificationStatus verificationIdPhoto verificationSelfie verificationSubmittedAt verificationNote")
        .sort({ verificationSubmittedAt: 1 })
        .skip(skip)
        .limit(Number(limit)),
      User.countDocuments({ verificationStatus: status }),
    ]);

    const mapped = users.map(u => ({
      ...u.toObject(),
      idPhotoUrl:    u.verificationIdPhoto ? `/uploads/verify/${u.verificationIdPhoto}` : null,
      selfieUrl:     u.verificationSelfie  ? `/uploads/verify/${u.verificationSelfie}`  : null,
      profilePicUrl: u.profilePic          ? `/uploads/profile/${u.profilePic}`          : null,
    }));

    res.json({ users: mapped, total, page: Number(page), pages: Math.ceil(total / Number(limit)) });
  } catch (err) {
    res.status(500).json({ message: "Failed to load verifications." });
  }
});

router.post("/admin/verifications/:userId/approve", auth, adminOnly, async (req, res) => {
  try {
    const user = await User.findById(req.params.userId).select("verificationStatus name verified");
    if (!user) return res.status(404).json({ message: "User not found." });
    if (user.verificationStatus !== "pending") {
      return res.status(400).json({ message: "User does not have a pending verification." });
    }

    user.verificationStatus     = "approved";
    user.verified               = true;
    user.verificationReviewedAt = new Date();
    await user.save();

    res.json({ message: `${user.name} is now verified.` });
  } catch (err) {
    res.status(500).json({ message: "Failed to approve verification." });
  }
});

router.post("/admin/verifications/:userId/reject", auth, adminOnly, async (req, res) => {
  try {
    const { note } = req.body;
    const user = await User.findById(req.params.userId)
      .select("verificationStatus verificationIdPhoto verificationSelfie name");
    if (!user) return res.status(404).json({ message: "User not found." });
    if (user.verificationStatus !== "pending") {
      return res.status(400).json({ message: "User does not have a pending verification." });
    }

    if (user.verificationIdPhoto) removeFile("verify", user.verificationIdPhoto);
    if (user.verificationSelfie)  removeFile("verify", user.verificationSelfie);

    user.verificationStatus     = "rejected";
    user.verified               = false;
    user.verificationIdPhoto    = undefined;
    user.verificationSelfie     = undefined;
    user.verificationNote       = note?.trim() || "Documents did not meet our requirements.";
    user.verificationReviewedAt = new Date();
    await user.save();

    res.json({ message: `Verification rejected for ${user.name}.` });
  } catch (err) {
    res.status(500).json({ message: "Failed to reject verification." });
  }
});


// ═══════════════════════════════════════════════════
// ACCOUNT ROUTES
// ═══════════════════════════════════════════════════

router.post("/change-password", auth, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: "Both passwords are required." });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ message: "New password must be at least 6 characters." });
    }

    const user = await User.findById(req.user.id).select("+password");
    const match = await bcrypt.compare(currentPassword, user.password);
    if (!match) return res.status(401).json({ message: "Current password is incorrect." });

    user.password = await bcrypt.hash(newPassword, 12);
    await user.save();

    res.json({ message: "Password changed successfully." });
  } catch (err) {
    res.status(500).json({ message: "Failed to change password." });
  }
});


module.exports = router;
