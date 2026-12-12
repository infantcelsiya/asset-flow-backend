const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const cookie = require('cookie');
const env = require('../config/env');
const User = require('../models/User');

let ioInstance = null;

const parseCookies = (cookieHeader = '') => {
  const cookies = {};
  cookieHeader.split(';').forEach((pair) => {
    const idx = pair.indexOf('=');
    if (idx > -1) {
      const key = pair.slice(0, idx).trim();
      const val = decodeURIComponent(pair.slice(idx + 1).trim());
      cookies[key] = val;
    }
  });
  return cookies;
};

const initSocket = (httpServer) => {
  ioInstance = new Server(httpServer, {
    cors: {
      origin: env.clientUrl.split(',').map((o) => o.trim()),
      credentials: true,
    },
  });

  ioInstance.use(async (socket, next) => {
    try {
      const cookieHeader = socket.handshake.headers?.cookie || '';
      const cookies = parseCookies(cookieHeader);
      let token = cookies[env.cookieName];

      if (!token && socket.handshake.auth?.token) {
        token = socket.handshake.auth.token;
      }

      if (!token) {
        return next(new Error('Authentication required'));
      }

      const decoded = jwt.verify(token, env.jwtSecret);
      const user = await User.findById(decoded.id).select('_id role organization status');
      if (!user || user.status !== 'Active') {
        return next(new Error('Unauthorized socket user'));
      }

      socket.user = {
        id: user._id.toString(),
        role: user.role,
        organization: user.organization.toString(),
      };
      next();
    } catch (err) {
      next(new Error('Invalid socket authentication'));
    }
  });

  ioInstance.on('connection', (socket) => {
    const { id, organization, role } = socket.user;
    socket.join(`user:${id}`);
    socket.join(`org:${organization}`);
    socket.join(`org:${organization}:role:${role}`);

    socket.on('disconnect', () => {});
  });

  return ioInstance;
};

const getIO = () => ioInstance;

const emitToUser = (userId, event, payload) => {
  if (!ioInstance || !userId) return;
  ioInstance.to(`user:${userId.toString()}`).emit(event, payload);
};

const emitToOrg = (orgId, event, payload) => {
  if (!ioInstance || !orgId) return;
  ioInstance.to(`org:${orgId.toString()}`).emit(event, payload);
};

module.exports = {
  initSocket,
  getIO,
  emitToUser,
  emitToOrg,
};
