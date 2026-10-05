const nodemailer = require("nodemailer");

const emailUser = process.env.EMAIL_USER || process.env.GMAIL_USER;
const emailPass = process.env.EMAIL_PASS || process.env.GMAIL_APP_PASSWORD || process.env.GMAIL_PASS;

const transporter = nodemailer.createTransport({
  service: process.env.EMAIL_SERVICE || "gmail",
  auth: {
    user: emailUser,
    pass: emailPass
  }
});

async function sendOtpEmail(toEmail, otp, isSignup = false) {
  if (!emailUser || !emailPass) {
    throw new Error("EMAIL_USER and EMAIL_PASS are required to send OTP email.");
  }

  const subject = isSignup
    ? "TaskLocal – Verify your email to complete sign-up"
    : "TaskLocal – Your login OTP code";

  const html = `
    <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;background:#0f172a;color:#f1f5f9;border-radius:16px">
      <div style="text-align:center;margin-bottom:24px">
        <div style="display:inline-block;background:#0d9488;border-radius:12px;padding:12px 20px">
          <span style="font-size:24px;font-weight:900;color:#fff;letter-spacing:-1px">TL</span>
        </div>
        <h2 style="color:#f1f5f9;margin:16px 0 4px">TaskLocal</h2>
        <p style="color:#94a3b8;margin:0;font-size:13px">Local work &amp; skill exchange</p>
      </div>
      <hr style="border:none;border-top:1px solid #1e293b;margin:24px 0">
      <h3 style="color:#f1f5f9;font-size:18px;margin:0 0 8px">${isSignup ? "Confirm your email" : "Your one-time code"}</h3>
      <p style="color:#94a3b8;font-size:14px;line-height:1.6;margin:0 0 24px">
        ${isSignup ? "Enter the code below to verify your email and create your TaskLocal account." : "Use this code to sign in to your TaskLocal account. It expires in 5 minutes."}
      </p>
      <div style="background:#1e293b;border-radius:12px;padding:24px;text-align:center;margin-bottom:24px">
        <span style="font-size:40px;font-weight:900;letter-spacing:12px;color:#0d9488">${otp}</span>
      </div>
      <p style="color:#64748b;font-size:12px;text-align:center;margin:0">
        This code expires in 5 minutes. Do not share it with anyone.
      </p>
    </div>
  `;

  await transporter.sendMail({
    from: `"TaskLocal" <${emailUser}>`,
    to: toEmail,
    subject,
    html
  });
}

module.exports = { sendOtpEmail };
