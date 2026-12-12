const Notification = require('../models/Notification');
const ActivityLog = require('../models/ActivityLog');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess, AppError } = require('../utils/apiResponse');

const listNotifications = asyncHandler(async (req, res) => {
  const [notifications, unreadCount] = await Promise.all([
    Notification.find({
      organization: req.user.organization._id,
      recipient: req.user._id,
    })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean(),
    Notification.countDocuments({
      organization: req.user.organization._id,
      recipient: req.user._id,
      isRead: false,
    }),
  ]);

  return sendSuccess(res, 200, 'Notifications retrieved', { notifications, unreadCount });
});

const markAsRead = asyncHandler(async (req, res) => {
  const notification = await Notification.findOneAndUpdate(
    {
      _id: req.params.id,
      recipient: req.user._id,
      organization: req.user.organization._id,
    },
    { $set: { isRead: true, readAt: new Date() } },
    { new: true }
  );

  if (!notification) throw new AppError('Notification not found', 404);
  return sendSuccess(res, 200, 'Notification marked as read', { notification });
});

const markAllAsRead = asyncHandler(async (req, res) => {
  await Notification.updateMany(
    {
      recipient: req.user._id,
      organization: req.user.organization._id,
      isRead: false,
    },
    { $set: { isRead: true, readAt: new Date() } }
  );

  return sendSuccess(res, 200, 'All notifications marked as read');
});

const listActivityLogs = asyncHandler(async (req, res) => {
  const orgId = req.user.organization._id;
  const { module = '', page = 1, limit = 30 } = req.query;

  const query = { organization: orgId };
  if (module) query.module = module;

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 30));

  const [logs, total] = await Promise.all([
    ActivityLog.find(query)
      .populate('user', 'fullName email role')
      .sort({ createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .lean(),
    ActivityLog.countDocuments(query),
  ]);

  return sendSuccess(
    res,
    200,
    'Activity logs retrieved',
    { logs },
    { total, page: pageNum, totalPages: Math.ceil(total / limitNum) || 1 }
  );
});

module.exports = {
  listNotifications,
  markAsRead,
  markAllAsRead,
  listActivityLogs,
};
