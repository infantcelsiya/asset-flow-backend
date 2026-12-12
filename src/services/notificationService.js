const Notification = require('../models/Notification');
const User = require('../models/User');
const { emitToUser } = require('../sockets');

const createNotification = async ({
  organization,
  recipient,
  title,
  message,
  type = 'info',
  module = 'system',
  recordId = '',
}) => {
  if (!recipient) return null;

  const notification = await Notification.create({
    organization,
    recipient,
    title,
    message,
    type,
    module,
    recordId: recordId ? recordId.toString() : '',
  });

  emitToUser(recipient, 'notification:new', notification);
  return notification;
};

const notifyRoles = async ({
  organization,
  roles = [],
  departmentId = null,
  excludeUserId = null,
  title,
  message,
  type = 'info',
  module = 'system',
  recordId = '',
}) => {
  const query = {
    organization,
    role: { $in: roles },
    status: 'Active',
  };
  if (departmentId) {
    query.department = departmentId;
  }
  if (excludeUserId) {
    query._id = { $ne: excludeUserId };
  }

  const users = await User.find(query).select('_id').lean();
  if (!users.length) return [];

  const docs = await Notification.insertMany(
    users.map((u) => ({
      organization,
      recipient: u._id,
      title,
      message,
      type,
      module,
      recordId: recordId ? recordId.toString() : '',
    }))
  );

  docs.forEach((doc) => {
    emitToUser(doc.recipient, 'notification:new', doc);
  });

  return docs;
};

module.exports = {
  createNotification,
  notifyRoles,
};
