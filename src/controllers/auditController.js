const Audit = require('../models/Audit');
const Asset = require('../models/Asset');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess, AppError } = require('../utils/apiResponse');
const { createNotification } = require('../services/notificationService');
const { logActivity } = require('../services/activityLogService');

const createAudit = asyncHandler(async (req, res) => {
  const orgId = req.user.organization._id;
  const { title, departmentIds, location, auditorIds } = req.body;

  const assetQuery = {
    organization: orgId,
    status: { $nin: ['Retired', 'Disposed'] },
  };
  if (departmentIds?.length) {
    assetQuery.department = { $in: departmentIds };
  }
  if (location) {
    assetQuery.location = new RegExp(location.trim(), 'i');
  }

  const assets = await Asset.find(assetQuery).select('_id totalQuantity').lean();
  const items = assets.map((a) => ({
    asset: a._id,
    expectedQuantity: a.totalQuantity,
    verifiedQuantity: 0,
    status: 'Pending',
  }));

  const audit = await Audit.create({
    organization: orgId,
    title,
    departments: departmentIds || [],
    location: location || '',
    auditors: auditorIds,
    status: 'In Progress',
    items,
    createdBy: req.user._id,
  });

  await Promise.all(
    auditorIds.map((auditorId) =>
      createNotification({
        organization: orgId,
        recipient: auditorId,
        title: 'Audit Assigned',
        message: `You have been assigned to audit cycle "${title}".`,
        type: 'info',
        module: 'audit',
        recordId: audit._id,
      })
    )
  );

  await logActivity({
    organization: orgId,
    user: req.user._id,
    action: `Created audit cycle "${title}" (${items.length} assets)`,
    module: 'audit',
    recordId: audit._id,
  });

  const populated = await Audit.findById(audit._id)
    .populate('departments', 'name')
    .populate('auditors', 'fullName email');

  return sendSuccess(res, 201, 'Audit cycle created', { audit: populated });
});

const listAudits = asyncHandler(async (req, res) => {
  const orgId = req.user.organization._id;
  const audits = await Audit.find({ organization: orgId })
    .populate('departments', 'name')
    .populate('auditors', 'fullName email')
    .populate('createdBy', 'fullName')
    .sort({ createdAt: -1 })
    .lean();

  return sendSuccess(res, 200, 'Audits retrieved', { audits });
});

const getAuditDetails = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const orgId = req.user.organization._id;

  const audit = await Audit.findOne({ _id: id, organization: orgId })
    .populate('departments', 'name')
    .populate('auditors', 'fullName email')
    .populate('items.asset', 'assetTag name category location status trackingType totalQuantity')
    .populate('items.checkedBy', 'fullName')
    .lean();

  if (!audit) throw new AppError('Audit not found', 404);
  return sendSuccess(res, 200, 'Audit details retrieved', { audit });
});

const verifyAuditItem = asyncHandler(async (req, res) => {
  const { id, itemId } = req.params;
  const { status, verifiedQuantity, remarks } = req.body;
  const orgId = req.user.organization._id;

  const audit = await Audit.findOne({ _id: id, organization: orgId });
  if (!audit) throw new AppError('Audit not found', 404);
  if (audit.status === 'Locked') {
    throw new AppError('This audit is closed and locked', 400);
  }

  const item = audit.items.id(itemId);
  if (!item) throw new AppError('Audit item not found', 404);

  item.status = status;
  if (verifiedQuantity !== undefined) {
    item.verifiedQuantity = verifiedQuantity;
  } else {
    item.verifiedQuantity = status === 'Verified' ? item.expectedQuantity : 0;
  }
  item.remarks = remarks || '';
  if (req.file) {
    item.evidenceUrl = `/uploads/audits/${req.file.filename}`;
  }
  item.checkedBy = req.user._id;
  item.checkedAt = new Date();

  const allChecked = audit.items.every((i) => i.status !== 'Pending');
  if (allChecked && audit.status === 'In Progress') {
    audit.status = 'Completed';
  }

  await audit.save();

  await logActivity({
    organization: orgId,
    user: req.user._id,
    action: `Marked audit item as ${status} in "${audit.title}"`,
    module: 'audit',
    recordId: audit._id,
  });

  return sendSuccess(res, 200, 'Audit item updated', { item, auditStatus: audit.status });
});

const closeAudit = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const orgId = req.user.organization._id;

  const audit = await Audit.findOne({ _id: id, organization: orgId });
  if (!audit) throw new AppError('Audit not found', 404);
  if (audit.status === 'Locked') {
    throw new AppError('Audit is already locked', 400);
  }

  audit.status = 'Locked';
  audit.closedBy = req.user._id;
  audit.closedAt = new Date();
  await audit.save();

  await logActivity({
    organization: orgId,
    user: req.user._id,
    action: `Closed and locked audit "${audit.title}"`,
    module: 'audit',
    recordId: audit._id,
  });

  return sendSuccess(res, 200, 'Audit closed and locked', { audit });
});

const markMissingAssetLost = asyncHandler(async (req, res) => {
  const { id, itemId } = req.params;
  const orgId = req.user.organization._id;

  const audit = await Audit.findOne({ _id: id, organization: orgId });
  if (!audit) throw new AppError('Audit not found', 404);

  const item = audit.items.id(itemId);
  if (!item) throw new AppError('Audit item not found', 404);

  if (!['Missing', 'Not Found'].includes(item.status)) {
    throw new AppError('Only Missing or Not Found items can be marked as Lost', 400);
  }

  const asset = await Asset.findOneAndUpdate(
    { _id: item.asset, organization: orgId },
    { $set: { status: 'Lost' } },
    { new: true }
  );

  await logActivity({
    organization: orgId,
    user: req.user._id,
    action: `Marked missing asset ${asset?.assetTag || item.asset} as Lost from audit`,
    module: 'audit',
    recordId: audit._id,
  });

  return sendSuccess(res, 200, 'Asset marked as Lost', { asset });
});

module.exports = {
  createAudit,
  listAudits,
  getAuditDetails,
  verifyAuditItem,
  closeAudit,
  markMissingAssetLost,
};
