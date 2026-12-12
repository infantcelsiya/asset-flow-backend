const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');
const asyncHandler = require('../utils/asyncHandler');
const { AppError } = require('../utils/apiResponse');

const authenticate = asyncHandler(async (req, res, next) => {
  let token = req.cookies?.[env.cookieName];

  if (!token && req.headers.authorization?.startsWith('Bearer ')) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    throw new AppError('Authentication required', 401);
  }

  const decoded = jwt.verify(token, env.jwtSecret);
  const user = await User.findById(decoded.id)
    .populate('organization', 'name code settings isActive')
    .populate('department', 'name code');

  if (!user) {
    throw new AppError('User account no longer exists', 401);
  }

  if (user.status === 'Pending') {
    throw new AppError('Your account is pending administrator approval', 403);
  }

  if (user.status !== 'Active') {
    throw new AppError('Your account is inactive', 403);
  }

  if (!user.organization || !user.organization.isActive) {
    throw new AppError('Organization is inactive or unavailable', 403);
  }

  req.user = user;
  next();
});

module.exports = { authenticate };
