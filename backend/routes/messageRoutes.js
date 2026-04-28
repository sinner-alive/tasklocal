const express = require("express");
const router  = express.Router();
const Message = require("../models/Message");
const Job     = require("../models/Job");
const User    = require("../models/User");
const Notification = require("../models/Notification");
const auth    = require("../middleware/auth");
const { chatUpload } = require("../middleware/upload");

function isJobParticipant(job, userId) {
  return (
    job?.poster?.toString() === userId ||
    job?.worker?.toString() === userId
  );
}

/* ── UPLOAD CHAT IMAGE (returns URL, no base64 in DB) ── */
router.post("/upload/chat", auth, chatUpload.single("image"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ message: "No image uploaded." });
    res.json({
      url: `/uploads/chat/${req.file.filename}`,
    });
  } catch (err) {
    console.error("Chat image upload error:", err);
    res.status(500).json({ message: "Failed to upload image." });
  }
});

/* ── SAVE MESSAGE ── */
router.post("/messages", auth, async (req, res) => {
  try {
    const { jobId, message, image, senderName } = req.body;
    const trimmedMessage = message?.trim();
    if (!jobId) return res.status(400).json({ message: "jobId is required." });
    if (!trimmedMessage && !image) return res.status(400).json({ message: "Message or image required." });

    const [job, sender] = await Promise.all([
      Job.findById(jobId).select("poster worker"),
      User.findById(req.user.id).select("name"),
    ]);

    if (!job) return res.status(404).json({ message: "Job not found." });
    if (!isJobParticipant(job, req.user.id)) {
      return res.status(403).json({ message: "You are not allowed to message for this job." });
    }

    // FIX: images are now stored as URL paths (e.g. /uploads/chat/xyz.jpg), not base64
    // Accept a URL string; reject oversized base64 blobs (backwards compat guard)
    let safeImage = null;
    if (image) {
      const imgStr = String(image);
      if (imgStr.startsWith("data:")) {
        // Legacy base64 sent directly — still accept but slice to safe size
        safeImage = imgStr.slice(0, 500_000);
      } else {
        // Proper URL path — store as-is
        safeImage = imgStr.slice(0, 500);
      }
    }

    const msg = new Message({
      jobId,
      sender:     req.user.id,
      senderName: sender?.name || senderName || "User",
      message:    trimmedMessage,
      image:      safeImage,
      type:       safeImage ? "image" : "text",
    });
    await msg.save();

    const recipientId = job.poster?.toString() === req.user.id
      ? job.worker
      : job.poster;

    if (recipientId) {
      await Notification.create({
        user:  recipientId,
        type:  "chat",
        title: "New job message",
        body:  `${sender?.name || "User"} sent you a message on a job chat.`,
        link:  `chat.html?jobId=${jobId}`,
      });
    }

    res.status(201).json(msg);
  } catch (err) {
    console.error("Save message error:", err);
    res.status(500).json({ message: "Failed to save message." });
  }
});

/* ── GET HISTORY (auth required, must be poster or worker) ── */
router.get("/messages/:jobId", auth, async (req, res) => {
  try {
    const job = await Job.findById(req.params.jobId).select("poster worker");
    if (!job) return res.status(404).json({ message: "Job not found." });

    if (!isJobParticipant(job, req.user.id)) {
      return res.status(403).json({ message: "Not authorized to view these messages." });
    }

    const msgs = await Message.find({ jobId: req.params.jobId })
      .sort({ createdAt: 1 })
      .limit(200)
      .populate("sender", "name");
    res.json(msgs);
  } catch (err) {
    res.status(500).json({ message: "Failed to load messages." });
  }
});

module.exports = router;
