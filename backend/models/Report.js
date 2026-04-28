const mongoose = require("mongoose");

const reportSchema = new mongoose.Schema({
  job: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Job",
    required: true,
    index: true,
  },
  reporter: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  reason: {
    type: String,
    required: [true, "Reason is required"],
    trim: true,
    maxlength: [120, "Reason too long"],
  },
  description: {
    type: String,
    trim: true,
    maxlength: [1000, "Description too long"],
  },
  status: {
    type: String,
    enum: ["pending", "reviewed", "dismissed"],
    default: "pending",
  },
  reviewNote: {
    type: String,
    trim: true,
    maxlength: 300,
  },
}, { timestamps: true });

reportSchema.index({ job: 1, reporter: 1 });

module.exports = mongoose.model("Report", reportSchema);
