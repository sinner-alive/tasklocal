const nodemailer = require("nodemailer");

if (!process.env.EMAIL_USER) throw new Error("EMAIL_USER environment variable not set");
if (!process.env.EMAIL_PASS) throw new Error("EMAIL_PASS environment variable not set");

const transporter = nodemailer.createTransport({
  service: process.env.EMAIL_SERVICE || "gmail",
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

// Verify connection on startup
transporter.verify((err) => {
  if (err) console.warn("⚠ Mailer not configured properly:", err.message);
  else console.log("✓ Mailer ready");
});

module.exports = transporter;
