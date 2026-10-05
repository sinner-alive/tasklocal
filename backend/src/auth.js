const jwt = require("jsonwebtoken");
const { readStore, publicUser } = require("./store");

const JWT_SECRET = process.env.JWT_SECRET || "tasklocal-local-development-secret";
const JWT_EXPIRES = process.env.JWT_EXPIRES || "7d";

function signToken(user) {
  return jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: JWT_EXPIRES });
}

function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";

  if (!token) {
    return res.status(401).json({ message: "Please sign in to continue." });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = readStore().users.find((item) => item.id === decoded.id);
    if (!user || user.deletedAt) return res.status(401).json({ message: "Account not found." });
    req.userId = user.id;
    req.currentUser = user;
    next();
  } catch {
    return res.status(401).json({ message: "Session expired. Please sign in again." });
  }
}

function authPayload(user) {
  return {
    token: signToken(user),
    user: publicUser(user, { includePrivate: true })
  };
}

module.exports = {
  requireAuth,
  signToken,
  authPayload
};
