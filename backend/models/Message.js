const mongoose = require("mongoose");

const messageSchema = new mongoose.Schema({

  jobId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Job",
    required: true,
    index: true,
  },

  sender: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },

  senderName: String, // denormalized for quick access

  message: {
    type: String,
    trim: true,
    maxlength: [1000, "Message too long"],
  },

  image: String, // base64 or URL

  type: {
    type: String,
    enum: ["text", "image", "system"],
    default: "text",
  },

}, { timestamps: true });

messageSchema.index({ jobId: 1, createdAt: 1 });

module.exports = mongoose.model("Message", messageSchema);
