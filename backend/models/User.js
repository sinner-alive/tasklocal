const mongoose = require("mongoose");

const reviewSchema = new mongoose.Schema({
  reviewer: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  job:      { type: mongoose.Schema.Types.ObjectId, ref: "Job" },
  role:     { type: String, enum: ["poster", "worker"] },
  rating:   { type: Number, min: 1, max: 5 },
  comment:  { type: String, trim: true, maxlength: 500 },
}, { timestamps: true });

const userSchema = new mongoose.Schema({

  name: {
    type: String,
    required: [true, "Name is required"],
    trim: true,
    maxlength: [80, "Name too long"],
  },

  email: {
    type: String,
    required: [true, "Email is required"],
    unique: true,
    lowercase: true,
    trim: true,
  },

  password: {
    type: String,
    required: [true, "Password is required"],
    select: false,
  },

  phone: {
    type: String,
    trim: true,
  },

  bio: {
    type: String,
    trim: true,
    maxlength: [300, "Bio too long"],
  },

  headline: {
    type: String,
    trim: true,
    maxlength: [120, "Headline too long"],
  },

  location: {
    type: String,
    trim: true,
  },

  serviceAreas: [{
    type: String,
    trim: true,
    maxlength: [80, "Service area too long"],
  }],

  skills: [{
    type: String,
    trim: true,
    maxlength: [40, "Skill name too long"],
  }],

  // Profile picture (filename stored in /uploads)
  profilePic: String,

  // ── Verification ──
  verified: {
    type: Boolean,
    default: false,
  },

  verificationStatus: {
    type: String,
    enum: ["none", "pending", "approved", "rejected"],
    default: "none",
  },

  verificationIdPhoto: String,  // filename of uploaded govt ID image
  verificationSelfie: String,   // filename of uploaded selfie with ID
  verificationNote: String,     // admin rejection reason
  verificationSubmittedAt: Date,
  verificationReviewedAt: Date,

  // ── Scores & stats ──
  trustScore: {
    type: Number,
    default: 0,
    min: 0,
    max: 5,
  },

  jobsCompleted: {
    type: Number,
    default: 0,
  },

  savedJobs: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: "Job",
  }],

  availabilityStatus: {
    type: String,
    enum: ["available", "busy", "offline"],
    default: "available",
  },

  reviews: [reviewSchema],

  isActive: {
    type: Boolean,
    default: true,
  },

  // Admin flag — set manually or via env seed
  isAdmin: {
    type: Boolean,
    default: false,
    select: false,
  },

}, { timestamps: true });

userSchema.virtual("reviewCount").get(function () {
  return this.reviews.length;
});

module.exports = mongoose.model("User", userSchema);
