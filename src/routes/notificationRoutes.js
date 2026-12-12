const express = require('express');
const {
  listNotifications,
  markAsRead,
  markAllAsRead,
  listActivityLogs,
} = require('../controllers/notificationController');
const { authenticate } = require('../middleware/authMiddleware');
const { authorizeRoles } = require('../middleware/roleMiddleware');

const router = express.Router();

router.use(authenticate);

router.get('/notifications', listNotifications);
router.patch('/notifications/read-all', markAllAsRead);
router.patch('/notifications/:id/read', markAsRead);

router.get(
  '/activity-logs',
  authorizeRoles('Admin', 'Asset Manager'),
  listActivityLogs
);

module.exports = router;
