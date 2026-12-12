const Asset = require('../models/Asset');
const Allocation = require('../models/Allocation');
const User = require('../models/User');
const Department = require('../models/Department');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess, AppError } = require('../utils/apiResponse');
const { createNotification } = require('../services/notificationService');
const { logActivity } = require('../services/activityLogService');

const allocateAsset = asyncHandler(async (req, res) => {
  const orgId = req.user.organization._id;
  const {
    assetId,
    allocatedToUserId,
    allocatedToDepartmentId,
    quantity,
    allocationDate,
    expectedReturnDate,
    notes,
  } = req.body;

  const targetAsset = await Asset.findOne({ _id: assetId, organization: orgId });
  if (!targetAsset) throw new AppError('Asset not found', 404);

  if (['Retired', 'Disposed', 'Lost', 'Under Maintenance'].includes(targetAsset.status)) {
    throw new AppError(`Cannot allocate an asset with status "${targetAsset.status}"`, 400);
  }

  if (targetAsset.trackingType === 'Individual' && quantity !== 1) {
    throw new AppError('Individual assets can only be allocated with quantity 1', 400);
  }

  let targetDeptId = allocatedToDepartmentId || null;
  if (allocatedToUserId) {
    const recipientUser = await User.findOne({ _id: allocatedToUserId, organization: orgId });
    if (!recipientUser) throw new AppError('Recipient employee not found', 404);
    if (!targetDeptId && recipientUser.department) {
      targetDeptId = recipientUser.department;
    }
  }
  if (targetDeptId) {
    const dept = await Department.findOne({ _id: targetDeptId, organization: orgId });
    if (!dept) throw new AppError('Target department not found', 404);
  }

  // Atomic conditional update to prevent concurrent over-allocation or double allocation
  const atomicFilter = {
    _id: assetId,
    organization: orgId,
    availableQuantity: { $gte: quantity },
  };
  if (targetAsset.trackingType === 'Individual') {
    atomicFilter.status = 'Available';
  }

  const updateFields = {
    $inc: {
      availableQuantity: -quantity,
      allocatedQuantity: quantity,
    },
  };

  if (targetAsset.trackingType === 'Individual') {
    updateFields.$set = {
      status: 'Allocated',
      currentAssignedTo: allocatedToUserId || null,
      department: targetDeptId || targetAsset.department,
    };
  }

  const updatedAsset = await Asset.findOneAndUpdate(atomicFilter, updateFields, { new: true });
  if (!updatedAsset) {
    throw new AppError('Insufficient available stock or asset is already allocated', 409);
  }

  if (updatedAsset.trackingType === 'Bulk' && updatedAsset.availableQuantity === 0) {
    updatedAsset.status = 'Allocated';
    await updatedAsset.save();
  }

  const allocation = await Allocation.create({
    organization: orgId,
    asset: updatedAsset._id,
    allocatedToUser: allocatedToUserId || null,
    allocatedToDepartment: targetDeptId,
    quantity,
    allocationDate: allocationDate ? new Date(allocationDate) : new Date(),
    expectedReturnDate: expectedReturnDate ? new Date(expectedReturnDate) : null,
    status: 'Active',
    notes,
    allocatedBy: req.user._id,
  });

  if (allocatedToUserId) {
    await createNotification({
      organization: orgId,
      recipient: allocatedToUserId,
      title: 'Asset Allocated',
      message: `${updatedAsset.name} (${updatedAsset.assetTag}) x${quantity} has been allocated to you.`,
      type: 'info',
      module: 'allocation',
      recordId: allocation._id,
    });
  }

  await logActivity({
    organization: orgId,
    user: req.user._id,
    action: `Allocated ${updatedAsset.name} (${updatedAsset.assetTag}) x${quantity}`,
    module: 'allocation',
    recordId: allocation._id,
  });

  const populated = await Allocation.findById(allocation._id)
    .populate('asset', 'assetTag name category trackingType')
    .populate('allocatedToUser', 'fullName email')
    .populate('allocatedToDepartment', 'name')
    .populate('allocatedBy', 'fullName');

  return sendSuccess(res, 201, 'Asset allocated successfully', { allocation: populated });
});

const listAllocations = asyncHandler(async (req, res) => {
  const orgId = req.user.organization._id;
  const { status = '', mine = '', page = 1, limit = 20 } = req.query;

  // Mark overdue allocations automatically
  await Allocation.updateMany(
    {
      organization: orgId,
      status: 'Active',
      expectedReturnDate: { $lt: new Date(), $ne: null },
    },
    { $set: { status: 'Overdue' } }
  );

  const query = { organization: orgId };
  if (req.user.role === 'Employee' || mine === 'true') {
    query.allocatedToUser = req.user._id;
  } else if (req.user.role === 'Department Head') {
    query.$or = [
      { allocatedToDepartment: req.user.department?._id },
      { allocatedToUser: req.user._id },
    ];
  }

  if (status) query.status = status;

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));

  const [allocations, total] = await Promise.all([
    Allocation.find(query)
      .populate('asset', 'assetTag name category trackingType status location')
      .populate('allocatedToUser', 'fullName email')
      .populate('allocatedToDepartment', 'name')
      .populate('allocatedBy', 'fullName')
      .sort({ createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .lean(),
    Allocation.countDocuments(query),
  ]);

  return sendSuccess(
    res,
    200,
    'Allocations retrieved',
    { allocations },
    { total, page: pageNum, totalPages: Math.ceil(total / limitNum) || 1 }
  );
});

const returnAsset = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { returnCondition, notes } = req.body;
  const orgId = req.user.organization._id;

  const allocation = await Allocation.findOneAndUpdate(
    { _id: id, organization: orgId, status: { $in: ['Active', 'Overdue'] } },
    {
      $set: {
        status: 'Returned',
        returnDate: new Date(),
        returnedBy: req.user._id,
        returnCondition: returnCondition || '',
        ...(notes ? { notes } : {}),
      },
    },
    { new: true }
  );

  if (!allocation) {
    throw new AppError('Active allocation not found or already returned', 404);
  }

  const assetUpdate = {
    $inc: {
      availableQuantity: allocation.quantity,
      allocatedQuantity: -allocation.quantity,
    },
  };

  const asset = await Asset.findById(allocation.asset);
  if (asset) {
    if (asset.trackingType === 'Individual') {
      assetUpdate.$set = {
        status: 'Available',
        currentAssignedTo: null,
        ...(returnCondition ? { condition: returnCondition } : {}),
      };
    } else if (asset.status === 'Allocated') {
      assetUpdate.$set = { status: 'Available' };
    }
    await Asset.findByIdAndUpdate(asset._id, assetUpdate);
  }

  if (allocation.allocatedToUser) {
    await createNotification({
      organization: orgId,
      recipient: allocation.allocatedToUser,
      title: 'Asset Returned',
      message: `${asset?.name || 'Asset'} (${asset?.assetTag || ''}) return has been recorded.`,
      type: 'success',
      module: 'allocation',
      recordId: allocation._id,
    });
  }

  await logActivity({
    organization: orgId,
    user: req.user._id,
    action: `Returned ${asset?.name || 'asset'} x${allocation.quantity}`,
    module: 'allocation',
    recordId: allocation._id,
  });

  const populated = await Allocation.findById(allocation._id)
    .populate('asset', 'assetTag name category trackingType')
    .populate('allocatedToUser', 'fullName email')
    .populate('allocatedToDepartment', 'name');

  return sendSuccess(res, 200, 'Asset returned successfully', { allocation: populated });
});

module.exports = {
  allocateAsset,
  listAllocations,
  returnAsset,
};
