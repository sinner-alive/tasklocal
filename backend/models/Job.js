const mongoose = require("mongoose");

const applicationSchema = new mongoose.Schema({
  worker: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  message: { type: String, trim: true, maxlength: 500 },
  proposedPrice: { type: Number, min: 1 },
  eta: { type: String, trim: true, maxlength: 120 },
  status: {
    type: String,
    enum: ["pending", "selected", "withdrawn"],
    default: "pending",
  },
  appliedAt: { type: Date, default: Date.now },
}, { _id: true });

const statusHistorySchema = new mongoose.Schema({
  status: {
    type: String,
    enum: ["open", "accepted", "in_progress", "completed", "paid", "cancelled"],
    required: true,
  },
  note: {
    type: String,
    trim: true,
    maxlength: 220,
  },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  at: { type: Date, default: Date.now },
}, { _id: true });

const payoutSchema = new mongoose.Schema({
  subtotal: { type: Number, default: 0 },
  serviceFee: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  releasedAt: Date,
  method: {
    type: String,
    enum: ["cash", "upi", "bank_transfer", "pending"],
    default: "pending",
  },
}, { _id: false });

const jobSchema = new mongoose.Schema({

  title: {
    type: String,
    required: [true, "Title is required"],
    trim: true,
    maxlength: [120, "Title too long"],
  },

  category: {
    type: String,
    enum: ["General","Electrician","Plumber","Cleaning","Delivery","Painting","Carpenter"],
    default: "General",
  },

  description: {
    type: String,
    required: [true, "Description is required"],
    trim: true,
    maxlength: [2000, "Description too long"],
  },

  price: {
    type: Number,
    required: [true, "Price is required"],
    min: [1, "Price must be at least 1"],
  },

  urgency: {
    type: String,
    enum: ["normal", "urgent", "asap"],
    default: "normal",
  },

  preferredTime: {
    type: String,
    enum: ["any", "morning", "afternoon", "evening", "night"],
    default: "any",
  },

  deadline: Date,

  image: String,

  location: {
    type: String,
    trim: true,
  },

  lat: Number,
  lng: Number,

  poster: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },

  worker: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
  },

  status: {
    type: String,
    enum: ["open","accepted","in_progress","completed","paid","cancelled"],
    default: "open",
  },

  applications: [applicationSchema],

  statusHistory: [statusHistorySchema],

  payout: {
    type: payoutSchema,
    default: () => ({ subtotal: 0, serviceFee: 0, total: 0, method: "pending" }),
  },

  selectedAt: Date,
  completedAt: Date,
  paidAt: Date,

  reviewedByPoster: {
    type: Boolean,
    default: false,
  },

  reviewedByWorker: {
    type: Boolean,
    default: false,
  },

}, { timestamps: true });

// Text search index
jobSchema.index({ title: "text", description: "text", location: "text" });
// Geo index
jobSchema.index({ lat: 1, lng: 1 });

module.exports = mongoose.model("Job", jobSchema);
