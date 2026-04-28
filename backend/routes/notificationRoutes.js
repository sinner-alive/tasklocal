const express = require("express");
const router = express.Router();

const Notification = require("../models/Notification");
const auth = require("../middleware/auth");

router.get("/notifications", auth, async (req, res) => {
  try {
    const notifications = await Notification.find({ user: req.user.id })
      .sort({ createdAt: -1 })
      .limit(50);

    const unread = notifications.filter(item => !item.read).length;
    res.json({ notifications, unread });
  } catch (err) {
    res.status(500).json({ message: "Failed to load notifications." });
  }
});

router.patch("/notifications/:id/read", auth, async (req, res) => {
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, user: req.user.id },
      { read: true },
      { new: true }
    );

    if (!notification) {
      return res.status(404).json({ message: "Notification not found." });
    }

    res.json({ message: "Notification marked as read.", notification });
  } catch (err) {
    res.status(500).json({ message: "Failed to update notification." });
  }
});

router.post("/notifications/read-all", auth, async (req, res) => {
  try {
    await Notification.updateMany(
      { user: req.user.id, read: false },
      { $set: { read: true } }
    );

    res.json({ message: "All notifications marked as read." });
  } catch (err) {
    res.status(500).json({ message: "Failed to mark notifications as read." });
  }
});

module.exports = router;
