/* config.js — TaskLocal frontend configuration */
const API = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1"
  ? "http://localhost:5001"
  : window.location.origin;   // in production the backend is served from the same origin
