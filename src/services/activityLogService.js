const ActivityLog = require('../models/ActivityLog');
const { emitToOrg } = require('../sockets');

const logActivity = async ({
  organization,
  user,
  action,
  module,
  recordId = '',
  details = {},
}) => {
  if (!organization || !user) return null;

  const log = await ActivityLog.create({
    organization,
    user,
    action,
    module,
    recordId: recordId ? recordId.toString() : '',
    details,
  });

  emitToOrg(organization, 'dashboard:update', { module, action });
  return log;
};

module.exports = { logActivity };
