const multer = require("multer");
const path   = require("path");
const fs     = require("fs");

// ── Ensure upload directories exist ──
const dirs = {
  jobs:    path.join(__dirname, "../uploads/jobs"),
  profile: path.join(__dirname, "../uploads/profile"),
  verify:  path.join(__dirname, "../uploads/verify"),
  chat:    path.join(__dirname, "../uploads/chat"),   // FIX: added for chat image uploads
};
Object.values(dirs).forEach(dir => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

function makeStorage(subdir) {
  return multer.diskStorage({
    destination: (req, file, cb) => cb(null, dirs[subdir]),
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
    },
  });
}

const imageFilter = (req, file, cb) => {
  if (["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error("Only JPEG, PNG and WebP images are allowed."), false);
  }
};

// Job image upload (single, up to 6 MB)
const jobUpload = multer({
  storage: makeStorage("jobs"),
  fileFilter: imageFilter,
  limits: { fileSize: 6 * 1024 * 1024 },
});

// Profile picture upload (single, up to 4 MB)
const profileUpload = multer({
  storage: makeStorage("profile"),
  fileFilter: imageFilter,
  limits: { fileSize: 4 * 1024 * 1024 },
});

// Verification docs: idPhoto + selfie (2 files, up to 8 MB each)
const verifyUpload = multer({
  storage: makeStorage("verify"),
  fileFilter: imageFilter,
  limits: { fileSize: 8 * 1024 * 1024 },
});

// Chat image upload (single, up to 4 MB)
const chatUpload = multer({
  storage: makeStorage("chat"),
  fileFilter: imageFilter,
  limits: { fileSize: 4 * 1024 * 1024 },
});

module.exports = {
  jobUpload,
  profileUpload,
  verifyUpload,
  chatUpload,
};
