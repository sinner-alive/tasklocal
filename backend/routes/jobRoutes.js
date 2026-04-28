const express = require("express");
const router  = express.Router();

const Job          = require("../models/Job");
const User         = require("../models/User");
const Notification = require("../models/Notification");
const Report       = require("../models/Report");
const { jobUpload } = require("../middleware/upload");
const auth         = require("../middleware/auth");

function isPoster(job, userId) {
  return job?.poster?.toString() === userId;
}

function isAssignedWorker(job, userId) {
  return job?.worker?.toString() === userId;
}

function toDateOrNull(value) {
  if (!value) return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function buildPayout(price) {
  const subtotal   = Math.max(0, Number(price) || 0);
  const serviceFee = Math.round(subtotal * 0.08);
  return {
    subtotal,
    serviceFee,
    total: subtotal + serviceFee,
    method: "pending",
  };
}

function pushStatusHistory(job, status, userId, note) {
  job.statusHistory.push({
    status,
    updatedBy: userId,
    note,
    at: new Date(),
  });
}

async function createNotification(userId, type, title, body, link) {
  if (!userId) return;
  try {
    await Notification.create({ user: userId, type, title, body, link });
  } catch (err) {
    console.warn("Notification creation failed:", err.message);
  }
}

async function populateJob(jobId) {
  return Job.findById(jobId)
    .populate("poster", "name verified trustScore location availabilityStatus skills profilePic")
    .populate("worker", "name verified trustScore location availabilityStatus skills profilePic")
    .populate("applications.worker", "name verified trustScore availabilityStatus skills location profilePic")
    .populate("statusHistory.updatedBy", "name");
}

function recalcTrustScore(user) {
  if (!user.reviews.length) {
    user.trustScore = 0;
    return;
  }
  const avg = user.reviews.reduce((sum, r) => sum + r.rating, 0) / user.reviews.length;
  user.trustScore = Math.round(avg * 10) / 10;
}

/* ── POST JOB ── */
router.post("/jobs", auth, jobUpload.single("image"), async (req, res) => {
  try {
    const {
      title, category, description, price,
      location, lat, lng, urgency, preferredTime, deadline,
    } = req.body;

    if (!title || !description || !price) {
      return res.status(400).json({ message: "Title, description and price are required." });
    }
    if (isNaN(price) || Number(price) <= 0) {
      return res.status(400).json({ message: "Price must be a positive number." });
    }

    const amount = Number(price);
    const job = new Job({
      title: title.trim(),
      category: category || "General",
      description: description.trim(),
      price: amount,
      urgency: urgency || "normal",
      preferredTime: preferredTime || "any",
      deadline: toDateOrNull(deadline),
      payout: buildPayout(amount),
      location: location?.trim(),
      lat: lat ? Number(lat) : undefined,
      lng: lng ? Number(lng) : undefined,
      image: req.file ? `jobs/${req.file.filename}` : null,
      poster: req.user.id,
      status: "open",
      statusHistory: [{ status: "open", updatedBy: req.user.id, note: "Job posted" }],
    });

    await job.save();
    const fullJob = await populateJob(job._id);
    res.status(201).json({ message: "Job posted successfully.", job: fullJob });
  } catch (err) {
    console.error("Post job error:", err);
    res.status(500).json({ message: "Failed to post job." });
  }
});

/* ── GET JOBS (public) ── */
router.get("/jobs", async (req, res) => {
  try {
    const {
      search, category, status, urgency, preferredTime,
      minPrice, maxPrice, page = 1, limit = 50,
    } = req.query;
    const query = {};

    if (status) {
      query.status = status;
    } else {
      query.status = "open";
    }
    if (category)      query.category      = category;
    if (urgency)       query.urgency       = urgency;
    if (preferredTime) query.preferredTime = preferredTime;
    if (minPrice || maxPrice) {
      query.price = {};
      if (minPrice) query.price.$gte = Number(minPrice);
      if (maxPrice) query.price.$lte = Number(maxPrice);
    }
    if (search) {
      query.$or = [
        { title:       { $regex: search, $options: "i" } },
        { description: { $regex: search, $options: "i" } },
        { location:    { $regex: search, $options: "i" } },
      ];
    }

    const skip  = (Number(page) - 1) * Number(limit);
    const total = await Job.countDocuments(query);
    const jobs  = await Job.find(query)
      .select("-applications -statusHistory")
      .populate("poster", "name verified trustScore availabilityStatus profilePic")
      .populate("worker",  "name verified trustScore availabilityStatus profilePic")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit));

    res.json({ jobs, total, page: Number(page), pages: Math.ceil(total / Number(limit)) });
  } catch (err) {
    console.error("Get jobs error:", err);
    res.status(500).json({ message: "Failed to fetch jobs." });
  }
});

/* ── GET SINGLE JOB ── */
router.get("/jobs/:id", auth, async (req, res) => {
  try {
    const job = await populateJob(req.params.id);
    if (!job) return res.status(404).json({ message: "Job not found." });
    res.json(job);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch job." });
  }
});

/* ── EDIT JOB (poster only, open jobs only) ── */
router.put("/jobs/:id", auth, jobUpload.single("image"), async (req, res) => {
  try {
    const job = await Job.findById(req.params.id);
    if (!job) return res.status(404).json({ message: "Job not found." });
    if (!isPoster(job, req.user.id)) {
      return res.status(403).json({ message: "Only the poster can edit this job." });
    }
    if (job.status !== "open") {
      return res.status(400).json({ message: "Only open jobs can be edited." });
    }

    const {
      title, description, price, category,
      urgency, preferredTime, deadline, location, lat, lng,
    } = req.body;

    if (title)       job.title       = title.trim();
    if (description) job.description = description.trim();
    if (category)    job.category    = category;
    if (urgency)     job.urgency     = urgency;
    if (preferredTime) job.preferredTime = preferredTime;
    if (deadline !== undefined) job.deadline = toDateOrNull(deadline);
    if (location !== undefined) job.location = location?.trim();
    if (lat !== undefined) job.lat = lat ? Number(lat) : undefined;
    if (lng !== undefined) job.lng = lng ? Number(lng) : undefined;

    if (price && !isNaN(price) && Number(price) > 0) {
      job.price  = Number(price);
      job.payout = buildPayout(Number(price));
    }

    if (req.file) job.image = `jobs/${req.file.filename}`;

    await job.save();
    const fullJob = await populateJob(job._id);
    res.json({ message: "Job updated successfully.", job: fullJob });
  } catch (err) {
    console.error("Edit job error:", err);
    res.status(500).json({ message: "Failed to update job." });
  }
});

/* ── SAVE / UNSAVE JOB ── */
router.post("/jobs/:id/save", auth, async (req, res) => {
  try {
    const [job, user] = await Promise.all([
      Job.findById(req.params.id).select("_id"),
      User.findById(req.user.id).select("savedJobs"),
    ]);
    if (!job) return res.status(404).json({ message: "Job not found." });

    const alreadySaved = user.savedJobs.some(id => id.toString() === req.params.id);
    user.savedJobs = alreadySaved
      ? user.savedJobs.filter(id => id.toString() !== req.params.id)
      : [...user.savedJobs, job._id];

    await user.save();
    res.json({
      message: alreadySaved ? "Job removed from saved." : "Job saved.",
      saved: !alreadySaved,
      savedJobsCount: user.savedJobs.length,
    });
  } catch (err) {
    res.status(500).json({ message: "Failed to update saved jobs." });
  }
});

/* ── GET SAVED JOBS ── */
router.get("/saved-jobs", auth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).populate({
      path: "savedJobs",
      options: { sort: { createdAt: -1 } },
      populate: [
        { path: "poster", select: "name verified trustScore availabilityStatus profilePic" },
        { path: "worker", select: "name verified trustScore availabilityStatus profilePic" },
      ],
    });
    res.json(user?.savedJobs || []);
  } catch (err) {
    res.status(500).json({ message: "Failed to load saved jobs." });
  }
});

/* ── APPLY TO JOB ── */
router.post("/jobs/:id/apply", auth, async (req, res) => {
  try {
    const { message, proposedPrice, eta } = req.body;
    const job = await Job.findById(req.params.id);
    if (!job) return res.status(404).json({ message: "Job not found." });
    if (job.status !== "open") return res.status(400).json({ message: "This job is no longer accepting applications." });
    if (isPoster(job, req.user.id)) return res.status(400).json({ message: "You cannot apply to your own job." });

    const existing = job.applications.find(a => a.worker?.toString() === req.user.id && a.status !== "withdrawn");
    if (existing) return res.status(400).json({ message: "You have already applied to this job." });

    job.applications.push({
      worker: req.user.id,
      message: message?.trim(),
      proposedPrice: proposedPrice ? Number(proposedPrice) : undefined,
      eta: eta?.trim(),
      status: "pending",
    });

    await job.save();

    const worker = await User.findById(req.user.id).select("name");
    await createNotification(
      job.poster,
      "application",
      "New application received",
      `${worker?.name || "A worker"} applied to "${job.title}".`,
      `job.html?id=${job._id}`
    );

    res.json({ message: "Application sent successfully." });
  } catch (err) {
    res.status(500).json({ message: "Failed to apply to this job." });
  }
});

/* ── WITHDRAW APPLICATION ── */
router.delete("/jobs/:id/apply", auth, async (req, res) => {
  try {
    const job = await Job.findById(req.params.id);
    if (!job) return res.status(404).json({ message: "Job not found." });
    if (job.status !== "open") return res.status(400).json({ message: "Applications can only be withdrawn while the job is open." });

    const application = job.applications.find(a => a.worker?.toString() === req.user.id && a.status !== "withdrawn");
    if (!application) return res.status(404).json({ message: "Application not found." });

    application.status = "withdrawn";
    await job.save();
    res.json({ message: "Application withdrawn." });
  } catch (err) {
    res.status(500).json({ message: "Failed to withdraw application." });
  }
});

/* ── SELECT WORKER ── */
router.post("/jobs/:id/select/:applicationId", auth, async (req, res) => {
  try {
    const job = await Job.findById(req.params.id);
    if (!job) return res.status(404).json({ message: "Job not found." });
    if (!isPoster(job, req.user.id)) return res.status(403).json({ message: "Only the poster can choose a worker." });
    if (job.status !== "open") return res.status(400).json({ message: "Worker selection is only available while the job is open." });

    const application = job.applications.id(req.params.applicationId);
    if (!application || application.status === "withdrawn") return res.status(404).json({ message: "Application not found." });

    job.applications.forEach(a => {
      if (a.status !== "withdrawn") {
        a.status = a._id.toString() === req.params.applicationId ? "selected" : "pending";
      }
    });
    job.worker     = application.worker;
    job.status     = "accepted";
    job.selectedAt = new Date();
    pushStatusHistory(job, "accepted", req.user.id, "Worker selected from applications");
    await job.save();

    await createNotification(
      application.worker,
      "job",
      "You were selected",
      `You were selected for "${job.title}". Open the job to start coordinating.`,
      `job.html?id=${job._id}`
    );

    const fullJob = await populateJob(job._id);
    res.json({ message: "Worker selected successfully.", job: fullJob });
  } catch (err) {
    res.status(500).json({ message: "Failed to select worker." });
  }
});

/* ── DELETE JOB ── */
router.delete("/jobs/:id", auth, async (req, res) => {
  try {
    const job = await Job.findById(req.params.id);
    if (!job) return res.status(404).json({ message: "Job not found." });
    if (!isPoster(job, req.user.id)) return res.status(403).json({ message: "Not authorized to delete this job." });
    if (["accepted", "in_progress"].includes(job.status)) {
      return res.status(400).json({ message: "Cannot delete a job that is in progress." });
    }

    await Job.findByIdAndDelete(req.params.id);

    // Notify socket layer so the chat room is cleaned up
    if (req.app.get("io") && req.app.get("jobRooms")) {
      const io       = req.app.get("io");
      const jobRooms = req.app.get("jobRooms");
      const jobId    = req.params.id;
      if (jobRooms[jobId]) {
        io.to(jobId).emit("chatError", { message: "This job has been deleted." });
        delete jobRooms[jobId];
      }
    }

    res.json({ message: "Job deleted." });
  } catch (err) {
    res.status(500).json({ message: "Failed to delete job." });
  }
});

/* ── DIRECT ACCEPT (legacy) ── */
router.post("/jobs/:id/accept", auth, async (req, res) => {
  try {
    const job = await Job.findById(req.params.id);
    if (!job) return res.status(404).json({ message: "Job not found." });
    if (job.status !== "open") return res.status(400).json({ message: "Job is no longer open." });
    if (isPoster(job, req.user.id)) return res.status(400).json({ message: "You cannot accept your own job." });

    const existing = job.applications.find(a => a.worker?.toString() === req.user.id);
    if (existing) existing.status = "selected";
    else job.applications.push({ worker: req.user.id, status: "selected" });

    job.worker     = req.user.id;
    job.status     = "accepted";
    job.selectedAt = new Date();
    pushStatusHistory(job, "accepted", req.user.id, "Job accepted directly");
    await job.save();

    await createNotification(
      job.poster,
      "job",
      "Your job was accepted",
      `A worker accepted "${job.title}". Open the job to continue.`,
      `job.html?id=${job._id}`
    );

    res.json({ message: "Job accepted. Contact the poster to coordinate." });
  } catch (err) {
    res.status(500).json({ message: "Failed to accept job." });
  }
});

/* ── UPDATE STATUS ── */
router.patch("/jobs/:id/status", auth, async (req, res) => {
  try {
    const { status } = req.body;
    const validStatuses = ["open", "in_progress", "completed", "paid", "cancelled"];
    if (!validStatuses.includes(status)) return res.status(400).json({ message: "Invalid status." });

    const job = await Job.findById(req.params.id);
    if (!job) return res.status(404).json({ message: "Job not found." });

    const owner  = isPoster(job, req.user.id);
    const worker = isAssignedWorker(job, req.user.id);
    if (!owner && !worker) return res.status(403).json({ message: "Not authorized." });

    const current = job.status;
    const transitions = {
      open:        () => owner && current === "accepted",
      in_progress: () => (owner || worker) && current === "accepted",
      completed:   () => (owner || worker) && !!job.worker && ["accepted", "in_progress"].includes(current),
      paid:        () => owner && !!job.worker && current === "completed",
      cancelled:   () => owner && ["open", "accepted"].includes(current),
    };

    if (!transitions[status]?.()) {
      return res.status(400).json({ message: `Cannot change job from "${current}" to "${status}".` });
    }

    if (status === "open") {
      job.worker     = undefined;
      job.selectedAt = undefined;
      job.applications.forEach(a => { if (a.status === "selected") a.status = "pending"; });
    }
    if (status === "completed") job.completedAt = new Date();

    // FIX: only the dedicated /pay route handles payment & jobsCompleted increment.
    // This route no longer increments jobsCompleted to prevent double counting.
    if (status === "paid") {
      job.paidAt = new Date();
      job.payout = {
        ...(job.payout?.toObject?.() || job.payout || buildPayout(job.price)),
        releasedAt: new Date(),
        method: "upi",
      };
      // Note: jobsCompleted increment is intentionally NOT done here — use POST /pay instead.
    }

    job.status = status;
    pushStatusHistory(job, status, req.user.id, `Status changed to ${status.replace("_", " ")}`);
    await job.save();

    const recipient = owner ? job.worker : job.poster;
    await createNotification(
      recipient,
      status === "paid" ? "payment" : "job",
      `Job updated: ${status.replace("_", " ")}`,
      `"${job.title}" is now marked as ${status.replace("_", " ")}.`,
      `job.html?id=${job._id}`
    );

    const fullJob = await populateJob(job._id);
    res.json({ message: `Job status updated to ${status}.`, job: fullJob });
  } catch (err) {
    res.status(500).json({ message: "Failed to update status." });
  }
});

/* ── COMPLETE JOB ── */
router.post("/jobs/:id/complete", auth, async (req, res) => {
  try {
    const job = await Job.findById(req.params.id);
    if (!job) return res.status(404).json({ message: "Job not found." });
    if (!isPoster(job, req.user.id) && !isAssignedWorker(job, req.user.id)) return res.status(403).json({ message: "Not authorized." });
    if (!job.worker) return res.status(400).json({ message: "This job has not been accepted yet." });
    if (!["accepted", "in_progress"].includes(job.status)) {
      return res.status(400).json({ message: "Only accepted or in-progress jobs can be completed." });
    }

    job.status      = "completed";
    job.completedAt = new Date();
    pushStatusHistory(job, "completed", req.user.id, "Job marked as completed");
    await job.save();

    const recipient = isPoster(job, req.user.id) ? job.worker : job.poster;
    await createNotification(
      recipient,
      "job",
      "Job completed",
      `"${job.title}" was marked as completed. Review and payment can happen now.`,
      `job.html?id=${job._id}`
    );

    res.json({ message: "Job marked as completed." });
  } catch (err) {
    res.status(500).json({ message: "Failed to complete job." });
  }
});

/* ── RELEASE PAYMENT (single canonical payment route) ── */
router.post("/jobs/:id/pay", auth, async (req, res) => {
  try {
    const job = await Job.findById(req.params.id);
    if (!job) return res.status(404).json({ message: "Job not found." });
    if (!isPoster(job, req.user.id)) return res.status(403).json({ message: "Only the poster can release payment." });
    if (job.status !== "completed") return res.status(400).json({ message: "Job must be completed before payment." });

    job.status = "paid";
    job.paidAt = new Date();
    job.payout = {
      ...(job.payout?.toObject?.() || job.payout || buildPayout(job.price)),
      releasedAt: new Date(),
      method: "upi",
    };
    pushStatusHistory(job, "paid", req.user.id, "Payment released");
    await job.save();

    if (job.worker) {
      // FIX: jobsCompleted is only incremented here — not also in PATCH /status
      await User.findByIdAndUpdate(job.worker, { $inc: { jobsCompleted: 1 } });
      await createNotification(
        job.worker,
        "payment",
        "Payment released",
        `Payment for "${job.title}" was marked as released.`,
        `job.html?id=${job._id}`
      );
    }

    res.json({ message: "Payment released. Worker notified." });
  } catch (err) {
    res.status(500).json({ message: "Failed to release payment." });
  }
});

/* ── REVIEW JOB ── */
router.post("/jobs/:id/review", auth, async (req, res) => {
  try {
    const { rating, comment } = req.body;
    if (!rating) return res.status(400).json({ message: "Rating is required." });
    if (Number(rating) < 1 || Number(rating) > 5) return res.status(400).json({ message: "Rating must be between 1 and 5." });

    const job = await Job.findById(req.params.id);
    if (!job) return res.status(404).json({ message: "Job not found." });
    if (!["completed", "paid"].includes(job.status)) return res.status(400).json({ message: "Reviews are available after the job is completed." });
    if (!job.worker) return res.status(400).json({ message: "This job does not have an assigned worker yet." });

    let targetUserId, role;
    if (isPoster(job, req.user.id)) {
      if (job.reviewedByPoster) return res.status(400).json({ message: "You already reviewed this worker." });
      targetUserId = job.worker;
      role = "poster";
    } else if (isAssignedWorker(job, req.user.id)) {
      if (job.reviewedByWorker) return res.status(400).json({ message: "You already reviewed this poster." });
      targetUserId = job.poster;
      role = "worker";
    } else {
      return res.status(403).json({ message: "Not authorized to review this job." });
    }

    const user = await User.findById(targetUserId);
    if (!user) return res.status(404).json({ message: "User not found." });

    const already = user.reviews.find(r => r.reviewer?.toString() === req.user.id && r.job?.toString() === job._id.toString());
    if (already) return res.status(400).json({ message: "You already reviewed this job." });

    user.reviews.push({ reviewer: req.user.id, job: job._id, role, rating: Number(rating), comment: comment?.trim() });
    recalcTrustScore(user);

    if (role === "poster") job.reviewedByPoster = true;
    if (role === "worker") job.reviewedByWorker = true;

    await Promise.all([
      user.save(),
      job.save(),
      createNotification(
        targetUserId,
        "review",
        "New review received",
        `You received a ${Number(rating).toFixed(1)}★ review on "${job.title}".`,
        `job.html?id=${job._id}`
      ),
    ]);

    res.json({ message: "Review added.", trustScore: user.trustScore });
  } catch (err) {
    res.status(500).json({ message: "Failed to add review." });
  }
});

/* ── REPORT JOB (FIX: actually saves to DB) ── */
router.post("/report", auth, async (req, res) => {
  try {
    const { jobId, reason, description } = req.body;
    if (!jobId || !reason) return res.status(400).json({ message: "Job ID and reason are required." });

    const job = await Job.findById(jobId).select("_id");
    if (!job) return res.status(404).json({ message: "Job not found." });

    // Prevent duplicate reports from the same user for the same job
    const existing = await Report.findOne({ job: jobId, reporter: req.user.id });
    if (existing) return res.status(409).json({ message: "You have already reported this job." });

    await Report.create({
      job: jobId,
      reporter: req.user.id,
      reason: reason.trim(),
      description: description?.trim(),
    });

    res.json({ message: "Report submitted. Our team will review it." });
  } catch (err) {
    console.error("Report error:", err);
    res.status(500).json({ message: "Failed to submit report." });
  }
});

/* ── USER STATS (public) ── */
router.get("/stats/:userId", async (req, res) => {
  try {
    const user = await User.findById(req.params.userId).select("-password -isAdmin");
    if (!user) return res.status(404).json({ message: "User not found." });

    const [jobsPosted, jobsAccepted, openJobs, activeJobs] = await Promise.all([
      Job.countDocuments({ poster: user._id }),
      Job.countDocuments({ worker: user._id }),
      Job.countDocuments({ poster: user._id, status: "open" }),
      Job.countDocuments({ worker: user._id, status: { $in: ["accepted", "in_progress"] } }),
    ]);

    res.json({
      jobsPosted,
      jobsAccepted,
      jobsCompleted:      user.jobsCompleted,
      openJobs,
      activeJobs,
      savedJobs:          user.savedJobs.length,
      availabilityStatus: user.availabilityStatus,
      rating:             user.trustScore,
      reviews:            user.reviews.length,
    });
  } catch (err) {
    res.status(500).json({ message: "Failed to load stats." });
  }
});

/* ── MY JOBS (posted) ── */
router.get("/my-jobs", auth, async (req, res) => {
  try {
    const jobs = await Job.find({ poster: req.user.id })
      .sort({ createdAt: -1 })
      .populate("worker", "name verified trustScore availabilityStatus profilePic")
      .populate("applications.worker", "name verified trustScore availabilityStatus profilePic");
    res.json(jobs);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch jobs." });
  }
});

/* ── MY WORKBOARD ── */
router.get("/my-work", auth, async (req, res) => {
  try {
    const userId = req.user.id;

    // FIX: removed duplicate User.findById — use the single "user" query's savedJobs.length
    const [
      posted, applied, active, completed, paid, user,
      unreadNotifications,
      postedCount, appliedCount, activeCount, completedCount, paidCount,
    ] = await Promise.all([
      Job.find({ poster: userId }).sort({ createdAt: -1 }).limit(6).populate("worker", "name verified trustScore profilePic"),
      Job.find({ "applications.worker": userId }).sort({ createdAt: -1 }).limit(6).populate("poster", "name verified trustScore profilePic"),
      Job.find({ worker: userId, status: { $in: ["accepted", "in_progress"] } }).sort({ createdAt: -1 }).limit(6).populate("poster", "name verified trustScore profilePic"),
      Job.find({ $or: [{ worker: userId }, { poster: userId }], status: "completed" }).sort({ completedAt: -1, createdAt: -1 }).limit(6).populate("poster worker", "name verified trustScore profilePic"),
      Job.find({ $or: [{ worker: userId }, { poster: userId }], status: "paid" }).sort({ paidAt: -1, createdAt: -1 }).limit(6).populate("poster worker", "name verified trustScore profilePic"),
      User.findById(userId).populate({
        path: "savedJobs",
        options: { sort: { createdAt: -1 }, limit: 6 },
        populate: { path: "poster", select: "name verified trustScore profilePic" },
      }),
      require("../models/Notification").countDocuments({ user: userId, read: false }),
      Job.countDocuments({ poster: userId }),
      Job.countDocuments({ "applications.worker": userId }),
      Job.countDocuments({ worker: userId, status: { $in: ["accepted", "in_progress"] } }),
      Job.countDocuments({ $or: [{ worker: userId }, { poster: userId }], status: "completed" }),
      Job.countDocuments({ $or: [{ worker: userId }, { poster: userId }], status: "paid" }),
    ]);

    res.json({
      counts: {
        posted: postedCount,
        applied: appliedCount,
        active: activeCount,
        completed: completedCount,
        paid: paidCount,
        saved: user?.savedJobs?.length || 0, // FIX: use the already-fetched user object
        unreadNotifications,
      },
      posted, applied, active, completed, paid,
      saved: user?.savedJobs || [],
    });
  } catch (err) {
    res.status(500).json({ message: "Failed to load your workboard." });
  }
});

module.exports = router;
