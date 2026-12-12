const Asset = require('../models/Asset');
const Maintenance = require('../models/Maintenance');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess, AppError } = require('../utils/apiResponse');
const { createNotification, notifyRoles } = require('../services/notificationService');
const { logActivity } = require('../services/activityLogService');

const submitMaintenance = asyncHandler(async (req, res) => {
  const orgId = req.user.organization._id;
  const { assetId, issueTitle, issueDescription, priority, quantity } = req.body;

  const asset = await Asset.findOne({ _id: assetId, organization: orgId });
  if (!asset) throw new AppError('Asset not found', 404);

  const qty = asset.trackingType === 'Individual' ? 1 : quantity;
  const evidenceImage = req.file ? `/uploads/maintenance/${req.file.filename}` : '';

  const request = await Maintenance.create({
    organization: orgId,
    asset: asset._id,
    reportedBy: req.user._id,
    issueTitle,
    issueDescription,
    priority,
    quantity: qty,
    evidenceImage,
    status: 'Pending',
  });

  await notifyRoles({
    organization: orgId,
    roles: ['Admin', 'Asset Manager'],
    excludeUserId: req.user._id,
    title: 'New Maintenance Request',
    message: `${req.user.fullName} reported "${issueTitle}" for ${asset.name} (${asset.assetTag}).`,
    type: priority === 'Critical' || priority === 'High' ? 'warning' : 'info',
    module: 'maintenance',
    recordId: request._id,
  });

  await logActivity({
    organization: orgId,
    user: req.user._id,
    action: `Submitted maintenance request for ${asset.name} (${asset.assetTag})`,
    module: 'maintenance',
    recordId: request._id,
  });

  const populated = await Maintenance.findById(request._id)
    .populate('asset', 'assetTag name category status')
    .populate('reportedBy', 'fullName email');

  return sendSuccess(res, 201, 'Maintenance request submitted', { maintenance: populated });
});

const listMaintenance = asyncHandler(async (req, res) => {
  const orgId = req.user.organization._id;
  const { status = '', priority = '', page = 1, limit = 20 } = req.query;

  const query = { organization: orgId };
  if (req.user.role === 'Employee') {
    query.reportedBy = req.user._id;
  }
  if (status) query.status = status;
  if (priority) query.priority = priority;

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));

  const [requests, total] = await Promise.all([
    Maintenance.find(query)
      .populate('asset', 'assetTag name category trackingType status location')
      .populate('reportedBy', 'fullName email')
      .populate('reviewedBy', 'fullName')
      .sort({ createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .lean(),
    Maintenance.countDocuments(query),
  ]);

  return sendSuccess(
    res,
    200,
    'Maintenance requests retrieved',
    { requests },
    { total, page: pageNum, totalPages: Math.ceil(total / limitNum) || 1 }
  );
});

const reviewMaintenance = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { decision, rejectionReason } = req.body;
  const orgId = req.user.organization._id;

  const request = await Maintenance.findOne({ _id: id, organization: orgId });
  if (!request) throw new AppError('Maintenance request not found', 404);
  if (request.status !== 'Pending') {
    throw new AppError('Only pending maintenance requests can be reviewed', 400);
  }

  const asset = await Asset.findOne({ _id: request.asset, organization: orgId });
  if (!asset) throw new AppError('Associated asset not found', 404);

  if (decision === 'reject') {
    request.status = 'Rejected';
    request.reviewedBy = req.user._id;
    request.rejectionReason = rejectionReason || 'Rejected by Asset Manager';
    await request.save();

    await createNotification({
      organization: orgId,
      recipient: request.reportedBy,
      title: 'Maintenance Request Rejected',
      message: `Your maintenance request "${request.issueTitle}" was rejected.`,
      type: 'warning',
      module: 'maintenance',
      recordId: request._id,
    });

    await logActivity({
      organization: orgId,
      user: req.user._id,
      action: `Rejected maintenance request for ${asset.name} (${asset.assetTag})`,
      module: 'maintenance',
      recordId: request._id,
    });

    return sendSuccess(res, 200, 'Maintenance request rejected', { maintenance: request });
  }

  // Only approved maintenance requests change asset status to Under Maintenance
  if (asset.trackingType === 'Individual') {
    asset.status = 'Under Maintenance';
    await asset.save();
  } else {
    const updatedBulk = await Asset.findOneAndUpdate(
      { _id: asset._id, availableQuantity: { $gte: request.quantity } },
      {
        $inc: {
          availableQuantity: -request.quantity,
          maintenanceQuantity: request.quantity,
        },
      },
      { new: true }
    );
    if (!updatedBulk) {
      throw new AppError('Insufficient available quantity to send to maintenance', 409);
    }
  }

  request.status = 'Approved';
  request.reviewedBy = req.user._id;
  await request.save();

  await createNotification({
    organization: orgId,
    recipient: request.reportedBy,
    title: 'Maintenance Request Approved',
    message: `Your maintenance request "${request.issueTitle}" for ${asset.name} has been approved.`,
    type: 'success',
    module: 'maintenance',
    recordId: request._id,
  });

  await logActivity({
    organization: orgId,
    user: req.user._id,
    action: `Approved maintenance for ${asset.name} (${asset.assetTag})`,
    module: 'maintenance',
    recordId: request._id,
  });

  return sendSuccess(res, 200, 'Maintenance request approved', { maintenance: request });
});

const assignTechnician = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { technicianName, technicianContact } = req.body;
  const orgId = req.user.organization._id;

  const request = await Maintenance.findOne({ _id: id, organization: orgId });
  if (!request) throw new AppError('Maintenance request not found', 404);
  if (!['Approved', 'Technician Assigned'].includes(request.status)) {
    throw new AppError('Maintenance request must be approved before assigning a technician', 400);
  }

  request.technicianName = technicianName;
  request.technicianContact = technicianContact || '';
  request.status = 'Technician Assigned';
  await request.save();

  await createNotification({
    organization: orgId,
    recipient: request.reportedBy,
    title: 'Technician Assigned',
    message: `Technician ${technicianName} assigned to "${request.issueTitle}".`,
    type: 'info',
    module: 'maintenance',
    recordId: request._id,
  });

  await logActivity({
    organization: orgId,
    user: req.user._id,
    action: `Assigned technician ${technicianName} to maintenance ${request._id}`,
    module: 'maintenance',
    recordId: request._id,
  });

  return sendSuccess(res, 200, 'Technician assigned', { maintenance: request });
});

const updateMaintenanceProgress = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status, repairDetails, cost, fitForUse } = req.body;
  const orgId = req.user.organization._id;

  const request = await Maintenance.findOne({ _id: id, organization: orgId });
  if (!request) throw new AppError('Maintenance request not found', 404);
  if (['Pending', 'Rejected', 'Resolved'].includes(request.status)) {
    throw new AppError(`Cannot update progress when status is ${request.status}`, 400);
  }

  request.status = status;
  if (repairDetails !== undefined) request.repairDetails = repairDetails;
  if (cost !== undefined) request.cost = cost;

  if (status === 'Resolved') {
    request.fitForUse = Boolean(fitForUse);
    request.resolvedAt = new Date();

    const asset = await Asset.findOne({ _id: request.asset, organization: orgId });
    if (asset) {
      if (asset.trackingType === 'Individual') {
        if (request.fitForUse) {
          asset.status = asset.currentAssignedTo ? 'Allocated' : 'Available';
          asset.condition = 'Good';
        } else {
          asset.status = 'Retired';
        }
        await asset.save();
      } else {
        if (request.fitForUse) {
          await Asset.findByIdAndUpdate(asset._id, {
            $inc: {
              maintenanceQuantity: -request.quantity,
              availableQuantity: request.quantity,
            },
          });
        } else {
          await Asset.findByIdAndUpdate(asset._id, {
            $inc: {
              maintenanceQuantity: -request.quantity,
              totalQuantity: -request.quantity,
            },
          });
        }
      }
    }
  }

  await request.save();

  await createNotification({
    organization: orgId,
    recipient: request.reportedBy,
    title: `Maintenance ${status}`,
    message: `Your maintenance request "${request.issueTitle}" is now ${status}.`,
    type: status === 'Resolved' ? 'success' : 'info',
    module: 'maintenance',
    recordId: request._id,
  });

  await logActivity({
    organization: orgId,
    user: req.user._id,
    action: `Updated maintenance ${request._id} to ${status}`,
    module: 'maintenance',
    recordId: request._id,
  });

  return sendSuccess(res, 200, `Maintenance updated to ${status}`, { maintenance: request });
});

module.exports = {
  submitMaintenance,
  listMaintenance,
  reviewMaintenance,
  assignTechnician,
  updateMaintenanceProgress,
};
