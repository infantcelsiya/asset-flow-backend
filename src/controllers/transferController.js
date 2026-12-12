const Asset = require('../models/Asset');
const Allocation = require('../models/Allocation');
const Transfer = require('../models/Transfer');
const User = require('../models/User');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess, AppError } = require('../utils/apiResponse');
const { createNotification, notifyRoles } = require('../services/notificationService');
const { logActivity } = require('../services/activityLogService');

const requestTransfer = asyncHandler(async (req, res) => {
  const orgId = req.user.organization._id;
  const { assetId, toUserId, toDepartmentId, quantity, reason, notes } = req.body;

  const asset = await Asset.findOne({ _id: assetId, organization: orgId });
  if (!asset) throw new AppError('Asset not found', 404);

  let destDeptId = toDepartmentId || null;
  if (toUserId) {
    const destUser = await User.findOne({ _id: toUserId, organization: orgId });
    if (!destUser) throw new AppError('Destination employee not found', 404);
    if (!destDeptId && destUser.department) destDeptId = destUser.department;
  }

  const transfer = await Transfer.create({
    organization: orgId,
    asset: asset._id,
    fromUser: asset.currentAssignedTo || req.user._id,
    fromDepartment: asset.department || req.user.department?._id || null,
    toUser: toUserId || null,
    toDepartment: destDeptId,
    quantity: asset.trackingType === 'Individual' ? 1 : quantity,
    reason,
    notes,
    status: 'Pending',
    requestedBy: req.user._id,
  });

  await notifyRoles({
    organization: orgId,
    roles: ['Admin', 'Asset Manager', 'Department Head'],
    excludeUserId: req.user._id,
    title: 'New Asset Transfer Request',
    message: `${req.user.fullName} requested transfer for ${asset.name} (${asset.assetTag}).`,
    type: 'info',
    module: 'transfer',
    recordId: transfer._id,
  });

  await logActivity({
    organization: orgId,
    user: req.user._id,
    action: `Requested transfer for ${asset.name} (${asset.assetTag})`,
    module: 'transfer',
    recordId: transfer._id,
  });

  const populated = await Transfer.findById(transfer._id)
    .populate('asset', 'assetTag name category')
    .populate('fromUser', 'fullName email')
    .populate('toUser', 'fullName email')
    .populate('fromDepartment', 'name')
    .populate('toDepartment', 'name')
    .populate('requestedBy', 'fullName');

  return sendSuccess(res, 201, 'Transfer request submitted', { transfer: populated });
});

const listTransfers = asyncHandler(async (req, res) => {
  const orgId = req.user.organization._id;
  const { status = '', page = 1, limit = 20 } = req.query;

  const query = { organization: orgId };
  if (req.user.role === 'Employee') {
    query.$or = [
      { requestedBy: req.user._id },
      { fromUser: req.user._id },
      { toUser: req.user._id },
    ];
  } else if (req.user.role === 'Department Head') {
    const deptId = req.user.department?._id;
    query.$or = [
      { requestedBy: req.user._id },
      { fromDepartment: deptId },
      { toDepartment: deptId },
    ];
  }

  if (status) query.status = status;

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));

  const [transfers, total] = await Promise.all([
    Transfer.find(query)
      .populate('asset', 'assetTag name category trackingType location')
      .populate('fromUser', 'fullName email')
      .populate('toUser', 'fullName email')
      .populate('fromDepartment', 'name')
      .populate('toDepartment', 'name')
      .populate('requestedBy', 'fullName email')
      .sort({ createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .lean(),
    Transfer.countDocuments(query),
  ]);

  return sendSuccess(
    res,
    200,
    'Transfers retrieved',
    { transfers },
    { total, page: pageNum, totalPages: Math.ceil(total / limitNum) || 1 }
  );
});

const reviewTransfer = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { decision, rejectionReason, newLocation } = req.body;
  const orgId = req.user.organization._id;

  const transfer = await Transfer.findOne({ _id: id, organization: orgId });
  if (!transfer) throw new AppError('Transfer request not found', 404);

  if (['Rejected', 'Transferred'].includes(transfer.status)) {
    throw new AppError(`Transfer request is already ${transfer.status}`, 400);
  }

  if (decision === 'reject') {
    transfer.status = 'Rejected';
    transfer.rejectionReason = rejectionReason || 'Rejected by reviewer';
    transfer.approvedBy = req.user._id;
    await transfer.save();

    await createNotification({
      organization: orgId,
      recipient: transfer.requestedBy,
      title: 'Transfer Request Rejected',
      message: `Your transfer request was rejected: ${transfer.rejectionReason}`,
      type: 'warning',
      module: 'transfer',
      recordId: transfer._id,
    });

    await logActivity({
      organization: orgId,
      user: req.user._id,
      action: 'Rejected asset transfer request',
      module: 'transfer',
      recordId: transfer._id,
    });

    return sendSuccess(res, 200, 'Transfer request rejected', { transfer });
  }

  // Department Head step-up approval
  if (req.user.role === 'Department Head') {
    transfer.status = 'Department Approved';
    transfer.departmentApprovedBy = req.user._id;
    await transfer.save();

    await createNotification({
      organization: orgId,
      recipient: transfer.requestedBy,
      title: 'Department Approved Transfer',
      message: 'Department Head approved your transfer request. Pending Asset Manager finalization.',
      type: 'info',
      module: 'transfer',
      recordId: transfer._id,
    });

    return sendSuccess(res, 200, 'Department approval recorded', { transfer });
  }

  // Admin or Asset Manager final approval -> update asset ownership & location
  const asset = await Asset.findOne({ _id: transfer.asset, organization: orgId });
  if (!asset) throw new AppError('Associated asset not found', 404);

  if (transfer.toUser) asset.currentAssignedTo = transfer.toUser;
  if (transfer.toDepartment) asset.department = transfer.toDepartment;
  if (newLocation) asset.location = newLocation;
  await asset.save();

  if (asset.trackingType === 'Individual') {
    await Allocation.updateMany(
      { asset: asset._id, organization: orgId, status: 'Active' },
      {
        $set: {
          allocatedToUser: transfer.toUser || null,
          allocatedToDepartment: transfer.toDepartment || null,
        },
      }
    );
  }

  transfer.status = 'Transferred';
  transfer.approvedBy = req.user._id;
  transfer.transferredAt = new Date();
  await transfer.save();

  await createNotification({
    organization: orgId,
    recipient: transfer.requestedBy,
    title: 'Transfer Completed',
    message: `Transfer for ${asset.name} (${asset.assetTag}) has been approved and completed.`,
    type: 'success',
    module: 'transfer',
    recordId: transfer._id,
  });

  if (transfer.toUser && transfer.toUser.toString() !== transfer.requestedBy.toString()) {
    await createNotification({
      organization: orgId,
      recipient: transfer.toUser,
      title: 'Asset Transferred to You',
      message: `${asset.name} (${asset.assetTag}) has been transferred to you.`,
      type: 'info',
      module: 'transfer',
      recordId: transfer._id,
    });
  }

  await logActivity({
    organization: orgId,
    user: req.user._id,
    action: `Approved and completed transfer of ${asset.name} (${asset.assetTag})`,
    module: 'transfer',
    recordId: transfer._id,
  });

  const populated = await Transfer.findById(transfer._id)
    .populate('asset', 'assetTag name category location')
    .populate('fromUser', 'fullName')
    .populate('toUser', 'fullName')
    .populate('fromDepartment', 'name')
    .populate('toDepartment', 'name');

  return sendSuccess(res, 200, 'Transfer approved and completed', { transfer: populated });
});

module.exports = {
  requestTransfer,
  listTransfers,
  reviewTransfer,
};
