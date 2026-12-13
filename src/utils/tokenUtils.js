const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const env = require('../config/env');

const signAuthToken = (user) => {
  return jwt.sign(
    {
      id: user._id.toString(),
      role: user.role,
      organization: user.organization?._id ? user.organization._id.toString() : user.organization?.toString(),
    },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );
};

const isCrossOriginProd = () =>
  env.nodeEnv === 'production' || process.env.RENDER === 'true';

const getCookieOptions = (rememberMe = false) => {
  const isProd = isCrossOriginProd();
  const maxAge = rememberMe ? 30 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;

  return {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    maxAge,
    path: '/',
  };
};

const setAuthCookie = (res, token, rememberMe = false) => {
  res.cookie(env.cookieName, token, getCookieOptions(rememberMe));
};

const clearAuthCookie = (res) => {
  const isProd = isCrossOriginProd();
  res.clearCookie(env.cookieName, {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    path: '/',
  });
};

const hashResetToken = (token) => {
  return crypto.createHash('sha256').update(token).digest('hex');
};

module.exports = {
  signAuthToken,
  setAuthCookie,
  clearAuthCookie,
  hashResetToken,
};
